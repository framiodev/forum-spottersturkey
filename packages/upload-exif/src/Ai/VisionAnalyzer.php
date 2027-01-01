<?php

namespace Framio\UploadExif\Ai;

use Flarum\Settings\SettingsRepositoryInterface;
use Flarum\User\User;
use GuzzleHttp\Client;
use GuzzleHttp\Promise\PromiseInterface;
use GuzzleHttp\Promise\Utils;
use Illuminate\Contracts\Cache\Repository as Cache;

/**
 * Vision AI künye analizi.
 *
 * Hız için:
 *  - görsel en fazla 768 px'e küçültülür (tarayıcı zaten küçültüp gönderir; sunucu emniyet için tekrar bakar),
 *  - tanımlı sağlayıcıların hepsine AYNI ANDA istek atılır, ilk geçerli yanıt kazanır (yarış),
 *  - aynı görsel için sonuç önbellekten döner.
 *
 * Sağlayıcı sırası: kullanıcının kendi anahtarı (izin verilmişse) → sitenin sağlayıcı listesi.
 */
class VisionAnalyzer
{
    // Kasım 2026 itibarıyla her sağlayıcının hızlı ve güncel görsel modeli
    public const PROVIDERS = [
        'gemini' => ['name' => 'Google Gemini', 'model' => 'gemini-3.8-flash'],
        'groq' => ['name' => 'Groq', 'model' => 'qwen/qwen3.8-27b'],
        'nvidia' => ['name' => 'NVIDIA NIM', 'model' => 'nvidia/nemotron-3.5-super-vl-120b-a12b'],
        'openrouter' => ['name' => 'OpenRouter', 'model' => 'nvidia/nemotron-3.5-super-vl:free'],
        'openai' => ['name' => 'OpenAI ChatGPT', 'model' => 'gpt-6-luna'],
        'claude' => ['name' => 'Anthropic Claude', 'model' => 'claude-haiku-5-5'],
        'grok' => ['name' => 'xAI Grok', 'model' => 'grok-4.7'],
    ];

    // OpenAI uyumlu uç noktalar
    protected const CHAT_URLS = [
        'openai' => 'https://api.openai.com/v1/chat/completions',
        'groq' => 'https://api.groq.com/openai/v1/chat/completions',
        'grok' => 'https://api.x.ai/v1/chat/completions',
        'nvidia' => 'https://integrate.api.nvidia.com/v1/chat/completions',
        'openrouter' => 'https://openrouter.ai/api/v1/chat/completions',
    ];

    // Kaldırılmış, yeni hesaplara kapalı ya da yanlış yazılmış (eski sürümlerin kaydettiği) model adları:
    // bunlar kayıtlıysa sağlayıcının güncel varsayılanı kullanılır
    protected const INVALID_MODELS = ['default', 'custom',
        'google/gemma-4-31b-it',
        'gemini-3.1-pro', 'gemini-3.1-flash', 'gemini-3.0-pro', 'gemini-3.0-flash', 'gemini-2.0-flash', 'gemini-2.0-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro', 'gemini-1.5-pro', 'gemini-1.5-flash',
        'claude-sonnet-4.6', 'claude-opus-4.6', 'claude-3-7-sonnet-20250219', 'claude-3-5-sonnet-20241022', 'claude-3-5-haiku-20241022',
        'gpt-oss-120b', 'gpt-4.5-preview', 'gpt-4-turbo',
        'grok-2-vision-1212', 'grok-2-vision', 'grok-vision-beta', 'grok-beta',
        'meta-llama/llama-4-scout-17b-16e-instruct', 'meta-llama/llama-4-maverick-17b-128e-instruct'];

    public function __construct(protected SettingsRepositoryInterface $settings, protected Cache $cache)
    {
    }

    protected function setting(string $key, $default = null)
    {
        $v = $this->settings->get('framio-upload-exif.' . $key);

        return $v === null || $v === '' ? $default : $v;
    }

    public function enabled(): bool
    {
        return $this->setting('ai_enabled', '1') !== '0';
    }

    protected function entry(?string $provider, ?string $key, ?string $model, string $source): ?array
    {
        $provider = strtolower(trim((string) $provider));
        $key = trim((string) $key);
        if (!isset(self::PROVIDERS[$provider]) || $key === '') {
            return null;
        }
        $model = trim((string) $model);
        if ($model === '' || in_array($model, self::INVALID_MODELS, true)) {
            $model = self::PROVIDERS[$provider]['model'];
        }

        return ['provider' => $provider, 'key' => $key, 'model' => $model, 'source' => $source];
    }

    /** Doğruluk kipi (varsayılan): hız yerine en doğru sonuç — güçlü model düşünerek yanıtlar, tüm yanıtlar oylanır */
    /** Kullanıcının asistanda seçtiği model ("gemini|gemini-3.8-flash"): o sağlayıcı/model önce ve güçlü kipte */
    public ?string $pick = null;

    protected function applyPick(array $candidates): array
    {
        [$prov, $model] = array_pad(explode('|', (string) $this->pick, 2), 2, '');
        foreach ($candidates as $i => $c) {
            if ($c['provider'] === $prov) {
                $first = ['model' => $model !== '' ? $model : $c['model'], 'deep' => true] + $c;
                unset($candidates[$i]);

                return array_merge([$first], array_values($candidates));
            }
        }

        return $candidates;
    }

    /** Panelde yazılmadıysa bir yedek projenin günlük soru sınırı */
    public const BACKUP_LIMIT = 100;

    /** Bu istek için en uzun bekleme (sn); künye penceresinde 6 */
    public ?float $cap = null;

    /**
     * true: soru önce hafif modele gider (yazı okuma, koleksiyon). Güçlü modellerin günlük hakkı çok azdır;
     * yalnız aracı yakından tanımaya harcanır. Biri dolunca öbürü devreye girer.
     */
    public bool $light = false;

    /** Yapay zekâya giden görselin uzun kenarı (px) */
    public int $side = 1024;

    /** true: bu istek için hızlı kip (çok fotoğraf taranırken) */
    public bool $fast = false;

    public function accurate(): bool
    {
        if ($this->fast) return false;

        return $this->setting('ai_quality', 'accurate') !== 'fast';
    }

    /** Doğruluk kipinde listeye, Gemini anahtarıyla çalışan güçlü (düşünen) model eklenir */
    public function withDeep(array $candidates): array
    {
        if (!$this->accurate()) return $candidates;
        foreach ($candidates as $c) {
            if ($c['provider'] === 'gemini') {
                $model = trim((string) $this->setting('ai_accurate_model', '')) ?: 'gemini-3.8-flash';
                array_unshift($candidates, ['model' => $model, 'deep' => true] + $c);
                break;
            }
            if (in_array($c['provider'], ['claude', 'openai', 'grok'], true)) {
                array_unshift($candidates, ['deep' => true] + $c);
                break;
            }
        }

        return $candidates;
    }

    /** Alan bazında ağırlıklı oylama: güçlü model 3, diğerleri 1 oy */
    protected function vote(array $results): array
    {
        $out = [];
        $fields = [];
        foreach ($results as $r) $fields = array_merge($fields, array_keys($r['data']));
        foreach (array_unique($fields) as $f) {
            $tally = [];
            foreach ($results as $r) {
                $v = $r['data'][$f] ?? null;
                if (!is_scalar($v) || trim((string) $v) === '') continue;
                $k = preg_replace('/[^\p{L}\p{N}]/u', '', mb_strtolower((string) $v, 'UTF-8'));
                $tally[$k] ??= ['v' => $v, 'w' => 0];
                $tally[$k]['w'] += !empty($r['deep']) ? 3 : 1;
                if (!empty($r['deep'])) $tally[$k]['w'] += 0.5;
            }
            if ($tally) {
                usort($tally, fn ($a, $b) => $b['w'] <=> $a['w']);
                $out[$f] = $tally[0]['v'];
            } else {
                $out[$f] = '';
            }
        }

        return $out;
    }

    /** @return array<int,array{provider:string,key:string,model:string,source:string}> */
    public function candidates(?User $actor): array
    {
        $list = [];

        if ($actor && !$actor->isGuest() && $this->setting('allow_user_ai_keys', '1') !== '0') {
            $k = trim((string) $actor->getPreference('framio_personal_ai_key'));
            $p = (string) $actor->getPreference('framio_personal_ai_provider');
            if ($k !== '') {
                if (!$p || $p === 'default') $p = 'gemini';
                $list[] = $this->entry($p, $k, $actor->getPreference('framio_personal_ai_model'), 'user');
            }
        }

        $site = json_decode((string) $this->setting('ai_providers', '[]'), true);
        if (is_array($site) && $site) {
            foreach ($site as $row) {
                if (is_array($row) && ($row['enabled'] ?? true)) {
                    $list[] = $this->entry($row['provider'] ?? '', $row['key'] ?? '', $row['model'] ?? '', 'site');
                }
            }
        } else {
            // Eski tek sağlayıcılı ayar
            $list[] = $this->entry($this->setting('ai_provider', 'gemini'), $this->setting('ai_api_key', ''), $this->setting('ai_model', ''), 'site');
        }

        $list = array_values(array_filter($list));
        // Aynı sağlayıcı + anahtar + model üçlüsü iki kez denenmesin (aynı anahtarla farklı modeller denenebilir)
        $seen = [];

        return array_values(array_filter($list, function ($c) use (&$seen) {
            $k = $c['provider'] . '|' . $c['key'] . '|' . $c['model'];
            if (isset($seen[$k])) return false;

            return $seen[$k] = true;
        }));
    }

    /**
     * Paneldeki yedek projeler, sırasıyla. Anahtarı boş, kapalı, birinci anahtarla ya da önceki bir satırla aynı olanlar atlanır.
     *
     * @return array<int,array{i:int, name:string, key:string, use:string, limit:int, source:string}>
     */
    public function backups(): array
    {
        $taken = array_column(array_filter($this->candidates(null), fn ($c) => $c['provider'] === 'gemini'), 'key');
        $out = [];
        foreach ((array) json_decode((string) $this->setting('ai_backups', '[]'), true) as $i => $r) {
            $key = is_array($r) ? trim((string) ($r['key'] ?? '')) : '';
            if ($key === '' || !($r['enabled'] ?? true) || in_array($key, $taken, true)) continue;
            $taken[] = $key;
            $limit = trim((string) ($r['limit'] ?? ''));
            $out[] = [
                'i' => (int) $i,
                'name' => trim((string) ($r['name'] ?? '')) ?: 'Yedek ' . ($i + 1),
                'key' => $key,
                'use' => in_array($r['use'] ?? '', ['vehicle', 'place', 'test'], true) ? $r['use'] : 'all',
                'limit' => $limit === '' ? self::BACKUP_LIMIT : max(0, (int) $limit),
                // Kullanım sayacındaki ad; anahtarın kendisi kaydedilmez
                'source' => 'y' . substr(sha1($key), 0, 8),
            ];
        }

        return $out;
    }

    /**
     * Listeye yedek projeleri ekler; her biri birinci projedeki Gemini modellerini kullanır. Genel yedekler (all) birinci
     * projeden sonra, panel sırasıyla gelir. Yalnız bu işe ayrılan proje ise önce gelir, dolunca birinciye geçilir.
     * Sınamaya ayrılmış proje varsa sınama yalnız onu kullanır. Günlük sınırı dolan proje o gün eklenmez.
     *
     * @param string $use all | vehicle | place | test
     */
    public function withBackup(array $candidates, string $use = 'all'): array
    {
        $rows = array_filter($this->backups(), fn ($r) => $r['use'] === $use || ($r['use'] === 'all' && $use !== 'test'));
        $models = array_unique(array_column(array_filter($candidates, fn ($c) => $c['source'] === 'site' && $c['provider'] === 'gemini'), 'model'));
        if (!$rows || !$models) return $candidates;
        $used = resolve(AiUsage::class)->todayBySource();
        if ($use === 'test') $candidates = [];
        $n = 0;
        foreach ($rows as $r) {
            $n++;
            if (($used[$r['source']] ?? 0) >= $r['limit']) continue;
            // fastOrder() sırası: ayrılan proje birinciden az önce, genel yedek aynı türdeki birincilerden sonra
            $rank = ($r['use'] === 'all' ? 0.5 : -0.3) + min($n, 40) * 0.004;
            foreach ($models as $m) $candidates[] = ['provider' => 'gemini', 'key' => $r['key'], 'model' => $m, 'source' => $r['source'], 'rank' => $rank];
        }

        return $candidates;
    }

    /** Bu işe ayrılmış ve bugünkü sınırı dolmamış proje var mı */
    public function hasDedicated(string $use): bool
    {
        $rows = array_filter($this->backups(), fn ($r) => $r['use'] === $use);
        $used = $rows ? resolve(AiUsage::class)->todayBySource() : [];

        return (bool) array_filter($rows, fn ($r) => ($used[$r['source']] ?? 0) < $r['limit']);
    }

    /** Görseli en fazla $max px'e küçültüp JPEG yapar (GD yoksa olduğu gibi döner) */
    public function shrink(string $bytes, string $mime, int $max = 1024, bool $forceJpeg = false): array
    {
        if (!function_exists('imagecreatefromstring') || (!$forceJpeg && strlen($bytes) < 150 * 1024)) {
            return [$bytes, $mime];
        }
        $img = @imagecreatefromstring($bytes);
        if (!$img) {
            return [$bytes, $mime];
        }
        $w = imagesx($img);
        $h = imagesy($img);
        $scale = min(1, $max / max($w, $h));
        $nw = max(1, (int) round($w * $scale));
        $nh = max(1, (int) round($h * $scale));
        $out = imagecreatetruecolor($nw, $nh);
        imagecopyresampled($out, $img, 0, 0, 0, 0, $nw, $nh, $w, $h);
        ob_start();
        imagejpeg($out, null, 82);
        $jpeg = ob_get_clean();
        imagedestroy($img);
        imagedestroy($out);

        return [$jpeg ?: $bytes, $jpeg ? 'image/jpeg' : $mime];
    }

    /**
     * @return array{data:array, provider:string, model:string, source:string, cached:bool, ms:int}|null
     *
     * @throws \RuntimeException tüm sağlayıcılar başarısız olursa (ilk hata mesajıyla)
     */
    public function analyze(array $candidates, string $bytes, string $mime, string $prompt, ?callable $parallel = null): ?array
    {
        if (!$candidates) {
            return null;
        }
        $start = microtime(true);
        $original = $bytes;
        [$bytes, $mime] = $this->shrink($bytes, $mime, $this->side);
        $b64 = base64_encode($bytes);

        $timeout = max(3, min(30, (float) $this->setting('ai_timeout', 10)));
        $accurate = $this->accurate();
        if ($this->pick && !$this->fast) {
            $candidates = $this->applyPick($candidates);
            $accurate = true;
            $timeout = max($timeout, 30);
        } elseif ($accurate) {
            $candidates = $this->withDeep($candidates);
            $timeout = max($timeout, 30);
        }
        if ($this->cap) $timeout = min($timeout, $this->cap);
        $client = new Client(['timeout' => $timeout, 'connect_timeout' => 3]);

        // Yan işler (görsel benzerlik, konum sorusu, ters adres) aynı istemcide, yapay zeka isteğiyle
        // eşzamanlı yürür. Tek söz (promise) ya da adlandırılmış söz dizisi olabilir.
        $side = $parallel ? $parallel($client, $original, $b64, $mime) : null;
        $sideValue = function () use ($side) {
            if (!$side) return null;
            $one = function ($p) {
                try {
                    return $p ? $p->wait() : null;
                } catch (\Throwable $e) {
                    return null;
                }
            };

            return is_array($side) ? array_map($one, $side) : $one($side);
        };

        $cacheKey = 'framio_vision_' . ($accurate ? 'acc_' : '') . sha1($b64 . '|' . $prompt);
        if ($hit = $this->cache->get($cacheKey)) {
            return $hit + ['cached' => true, 'side' => $sideValue(), 'ms' => (int) ((microtime(true) - $start) * 1000)];
        }

        $errors = [];
        $makePromise = function (array $c) use ($client, $b64, $mime, $prompt, &$errors) {
            return $this->request($client, $c, $b64, $mime, $prompt)->then(
                function ($response) use ($c) {
                    $data = $this->parse($c['provider'], (string) $response->getBody());
                    if (!$data) {
                        throw new \RuntimeException(self::PROVIDERS[$c['provider']]['name'] . ': boş yanıt');
                    }

                    return ['data' => $data, 'provider' => $c['provider'], 'model' => $c['model'], 'source' => $c['source'], 'deep' => !empty($c['deep'])];
                },
                function ($e) use ($c, &$errors) {
                    $errors[] = self::PROVIDERS[$c['provider']]['name'] . ': ' . $this->errorMessage($e);
                    throw $e instanceof \Throwable ? $e : new \RuntimeException((string) $e);
                }
            );
        };

        try {
            if ($accurate) {
                // Doğruluk: tüm yanıtlar beklenir, alanlar oylanır (güçlü modelin oyu ağır basar)
                $promises = array_map($makePromise, array_slice($candidates, 0, 3));
                $ok = [];
                foreach (Utils::settle($promises)->wait() as $s) {
                    if (($s['state'] ?? '') === 'fulfilled') $ok[] = $s['value'];
                }
                if (!$ok) throw new \RuntimeException('yanıt yok');
                usort($ok, fn ($a, $b) => (int) $b['deep'] <=> (int) $a['deep']);
                $result = $ok[0];
                $result['data'] = count($ok) > 1 ? $this->vote($ok) : $ok[0]['data'];
                $result['votes'] = count($ok);
            } else {
                // Hızlı kip: hep listenin ilk modeli; gecikirse ya da hata verirse sıradaki devreye girer
                $result = $this->race(
                    fn (array $c, array $options) => $this->request($client, $c, $b64, $mime, $prompt, $options)->then(function ($response) use ($c) {
                        $data = $this->parse($c['provider'], (string) $response->getBody());
                        if (!$data) throw new \RuntimeException(self::PROVIDERS[$c['provider']]['name'] . ': boş yanıt');

                        return ['data' => $data, 'provider' => $c['provider'], 'model' => $c['model'], 'source' => $c['source'], 'deep' => false];
                    }),
                    $candidates,
                    $timeout,
                    $errors
                )->wait();
                if (!$result) {
                    throw new \RuntimeException('yanıt yok');
                }
            }
        } catch (\Throwable $e) {
            $message = $errors ? implode(' · ', $errors) : $this->errorMessage($e);
            // Yapay zeka yanıt veremese de benzer fotoğraf veya yan veri bulunduysa o kullanılır
            $sv = $sideValue();
            $hasSide = is_array($sv) ? (bool) array_filter($sv, fn ($v) => !empty($v)) : ($sv !== null);
            if ($hasSide) {
                return ['data' => [], 'provider' => '', 'model' => '', 'source' => '', 'cached' => false, 'side' => $sv, 'error' => $message, 'ms' => (int) ((microtime(true) - $start) * 1000)];
            }
            throw new \RuntimeException($message);
        }

        $this->cache->put($cacheKey, $result, 7 * 86400);

        return $result + ['cached' => false, 'side' => $sideValue(), 'ms' => (int) ((microtime(true) - $start) * 1000)];
    }

    /** Bu istekte harcanan: soru sayısı ve birim (token) */
    /** Son sorunun neden yanıtsız kaldığı; yanıt geldiyse boş */
    public string $lastError = '';

    public array $spent = ['requests' => 0, 'in' => 0, 'cached' => 0, 'out' => 0];

    /** İsteği gönderir ve kullanımı sayar */
    protected function request(Client $client, array $c, string $b64, string $mime, string $prompt, array $options = []): PromiseInterface
    {
        return $this->dispatch($client, $c, $b64, $mime, $prompt, $options)->then(function ($res) use ($c) {
            $used = AiUsage::read((string) $res->getBody());
            $this->spent['requests']++;
            foreach ($used as $k => $n) $this->spent[$k] += $n;
            resolve(AiUsage::class)->add($c['provider'], $c['model'], $c['source'] ?? 'site', $used);

            return $res;
        }, function ($e) use ($c) {
            if ($e instanceof \GuzzleHttp\Exception\RequestException && $e->hasResponse() && $e->getResponse()->getStatusCode() === 429) {
                $quota = AiUsage::quota((string) $e->getResponse()->getBody());
                // Dolan model, sınırı açılana kadar hiç denenmez
                $this->cache->put($this->restKey($c), $quota['kind'], $quota['rest']);
                resolve(AiUsage::class)->add($c['provider'], $c['model'], $c['source'] ?? 'site', null, $quota);
            }
            throw $e instanceof \Throwable ? $e : new \RuntimeException((string) $e);
        });
    }

    protected function dispatch(Client $client, array $c, string $b64, string $mime, string $prompt, array $options = []): PromiseInterface
    {
        // Model referans görselleri (varsa): "Örnek: <model>" etiketiyle, en sonda asıl fotoğraf
        $refs = $options['refs'] ?? [];
        unset($options['refs']);
        // Aynı fotoğrafın adlandırılmış parçaları (ikinci bakış): sonuncusu asıl görselin yerine geçer
        $tag = 'Örnek: ';
        $lastLabel = 'İncelenecek fotoğraf:';
        if (!empty($options['shots'])) {
            $refs = $options['shots'];
            $last = array_pop($refs);
            [$b64, $mime, $tag, $lastLabel] = [$last['b64'], $last['mime'], '', $last['label'] . ':'];
            unset($options['shots']);
        } elseif ($refs) $prompt = "Önce karşılaştırma için bilinen modellerin ÖRNEK fotoğrafları geliyor; her örneğin adı üstünde yazıyor. EN SONDAKİ fotoğraf incelenecek fotoğraftır.\n" . $prompt;
        switch ($c['provider']) {
            case 'claude':
                $body = [
                    'model' => $c['model'],
                    'max_tokens' => empty($c['deep']) ? 500 : 6000,
                    // Hız için düşünme kapalı (güçlü çağrıda açık); model kabul etmezse ayarsız tekrar denenir
                    'thinking' => empty($c['deep']) ? ['type' => 'disabled'] : ['type' => 'enabled', 'budget_tokens' => 3000],
                    'messages' => [['role' => 'user', 'content' => array_merge(
                        $refs ? array_merge(...array_map(fn ($r) => [['type' => 'text', 'text' => $tag . $r['label']], ['type' => 'image', 'source' => ['type' => 'base64', 'media_type' => $r['mime'], 'data' => $r['b64']]]], $refs)) : [],
                        $refs ? [['type' => 'text', 'text' => $lastLabel]] : [],
                        [['type' => 'image', 'source' => ['type' => 'base64', 'media_type' => $mime, 'data' => $b64]], ['type' => 'text', 'text' => $prompt]]
                    )]],
                ];

                return $this->send($client, 'https://api.anthropic.com/v1/messages', ['x-api-key' => $c['key'], 'anthropic-version' => '2023-06-01'], $body, ['thinking' => ['thinking']], $options);

            case 'gemini':
                $config = [
                    'temperature' => 0,
                    'maxOutputTokens' => !empty($c['deep']) ? 6000 : (empty($c['think']) ? 500 : 2000),
                    'responseMimeType' => 'application/json',
                ];
                // Hızlı kipte düşünme en aza indirilir; güçlü (deep) çağrıda model düşünerek yanıtlar
                $config['thinkingConfig'] = str_starts_with($c['model'], 'gemini-2.5') ? ['thinkingBudget' => empty($c['deep']) ? 0 : 2048] : ['thinkingLevel' => empty($c['deep']) ? ($c['think'] ?? 'minimal') : 'high'];
                $body = [
                    'contents' => [['parts' => array_merge(
                        [['text' => $prompt]],
                        $refs ? array_merge(...array_map(fn ($r) => [['text' => $tag . $r['label']], ['inline_data' => ['mime_type' => $r['mime'], 'data' => $r['b64']]]], $refs)) : [],
                        $refs ? [['text' => $lastLabel]] : [],
                        [['inline_data' => ['mime_type' => $mime, 'data' => $b64]]]
                    )]],
                    'generationConfig' => $config,
                ];

                return $this->send($client, 'https://generativelanguage.googleapis.com/v1beta/models/' . rawurlencode($c['model']) . ':generateContent', ['x-goog-api-key' => $c['key']], $body, ['generationConfig.thinkingConfig' => ['thinking']], $options);

            default:
                $p = $c['provider'];
                if ($p === 'groq') {
                    [$gBytes, $gMime] = $this->shrink(base64_decode($b64) ?: '', $mime, 768, true);
                    if ($gBytes !== '') {
                        $b64 = base64_encode($gBytes);
                        $mime = $gMime;
                    }
                }
                $body = [
                    'model' => $c['model'],
                    'messages' => [['role' => 'user', 'content' => array_merge(
                        [['type' => 'text', 'text' => $prompt]],
                        $refs ? array_merge(...array_map(fn ($r) => [['type' => 'text', 'text' => $tag . $r['label']], ['type' => 'image_url', 'image_url' => ['url' => "data:{$r['mime']};base64,{$r['b64']}"] + ($p === 'openai' ? ['detail' => 'low'] : [])]], $refs)) : [],
                        $refs ? [['type' => 'text', 'text' => $lastLabel]] : [],
                        [['type' => 'image_url', 'image_url' => ['url' => "data:{$mime};base64,{$b64}"] + ($p === 'openai' ? ['detail' => 'low'] : [])]]
                    )]],
                    'response_format' => ['type' => 'json_object'],
                ];
                if ($p === 'openai') {
                    // Yeni OpenAI modelleri max_tokens ve temperature kabul etmez
                    $body['max_completion_tokens'] = 500;
                    $body['reasoning_effort'] = 'minimal';
                } else {
                    $body['max_tokens'] = 500;
                    $body['temperature'] = 0;
                }
                if ($p === 'groq' || $p === 'nvidia' || $p === 'grok') {
                    $body['reasoning_effort'] = $p === 'grok' ? 'low' : 'none';
                }
                $headers = ['Authorization' => 'Bearer ' . $c['key']];
                if ($p === 'openrouter') {
                    $headers['X-Title'] = 'Framio AI';
                }

                return $this->send($client, self::CHAT_URLS[$p], $headers, $body, ['reasoning_effort' => ['reasoning'], 'response_format' => ['response_format', 'json_object', 'response format'], 'temperature' => ['temperature']], $options);
        }
    }

    /**
     * İsteği gönderir; sağlayıcı isteğe bağlı bir ayarı reddederse (400, hata metninde ayarın adı geçer)
     * o ayarı çıkarıp bir kez daha dener. Modeller değiştikçe kod kırılmasın diye.
     */
    protected function send(Client $client, string $url, array $headers, array $body, array $optional, array $options = []): PromiseInterface
    {
        return $client->postAsync($url, ['headers' => $headers, 'json' => $body] + $options)
            ->otherwise(function ($e) use ($client, $url, $headers, $body, $optional, $options) {
                if (!$e instanceof \GuzzleHttp\Exception\ClientException || $e->getResponse()->getStatusCode() !== 400) {
                    throw $e;
                }
                $msg = strtolower((string) $e->getResponse()->getBody());
                $stripped = false;
                foreach ($optional as $path => $words) {
                    foreach ($words as $w) {
                        if (str_contains($msg, $w)) {
                            $body = $this->forget($body, $path);
                            $stripped = true;
                            break;
                        }
                    }
                }
                if (!$stripped) {
                    throw $e;
                }

                return $client->postAsync($url, ['headers' => $headers, 'json' => $body] + $options);
            });
    }

    protected function forget(array $body, string $path): array
    {
        $keys = explode('.', $path);
        $last = array_pop($keys);
        $ref = &$body;
        foreach ($keys as $k) {
            if (!isset($ref[$k]) || !is_array($ref[$k])) return $body;
            $ref = &$ref[$k];
        }
        unset($ref[$last]);

        return $body;
    }

    /**
     * Admin: her sağlayıcıyı küçük bir görselle ayrı ayrı dener (anahtar ve model doğru mu, ne kadar sürüyor).
     *
     * @return array<int,array{provider:string, model:string, ok:bool, ms:int, message:string}>
     */
    public function test(array $candidates, string $bytes): array
    {
        [$bytes, $mime] = $this->shrink($bytes, 'image/jpeg', 512, true);
        $b64 = base64_encode($bytes);
        $client = new Client(['timeout' => 15, 'connect_timeout' => 5]);
        $prompt = 'Görseldeki aracın markasını JSON olarak döndür: {"brand": ""}';
        $promises = [];
        $started = [];
        foreach ($candidates as $i => $c) {
            $started[$i] = microtime(true);
            $promises[$i] = $this->request($client, $c, $b64, $mime, $prompt)->then(function ($res) use ($i, &$started) {
                return (int) ((microtime(true) - $started[$i]) * 1000);
            });
        }
        $out = [];
        foreach (Utils::settle($promises)->wait() as $i => $r) {
            $c = $candidates[$i];
            $ok = $r['state'] === 'fulfilled';
            $out[] = [
                'provider' => $c['provider'],
                'model' => $c['model'],
                'ok' => $ok,
                'ms' => $ok ? $r['value'] : (int) ((microtime(true) - $started[$i]) * 1000),
                'message' => $ok ? 'Çalışıyor' : $this->errorMessage($r['reason']),
            ];
        }

        return $out;
    }

    /**
     * Görselsiz metin sorusu (ör. asistan komutunu anlama). Sağlayıcılar yarışır; ilk geçerli JSON döner.
     * Ham JSON (iç içe alanlar korunur) döndürülür; hiçbiri yanıt veremezse null.
     *
     * @param array<int, array{role:string, content:string}> $messages Çok turlu sohbet geçmişi
     */
    public function completeJson(array $candidates, string $prompt, float $timeout = 8, ?string $system = null, array $messages = []): ?array
    {
        if (!$candidates) return null;
        $accurate = $this->accurate();
        if ($this->pick) {
            $candidates = $this->applyPick($candidates);
            $accurate = true;
            $timeout = max($timeout, 25);
        } elseif ($accurate) {
            $candidates = $this->withDeep($candidates);
            $timeout = max($timeout, 25);
        }
        $client = new Client(['timeout' => $timeout, 'connect_timeout' => 3]);
        $promises = [];
        foreach ($candidates as $i => $c) {
            $promises[$i] = $this->textRequest($client, $c, $prompt, $system, $messages)->then(function ($res) use ($c) {
                $raw = json_decode((string) $res->getBody(), true) ?: [];
                $text = match ($c['provider']) {
                    'claude' => collect($raw['content'] ?? [])->firstWhere('type', 'text')['text'] ?? '',
                    'gemini' => $this->extractGeminiText($raw),
                    default => $raw['choices'][0]['message']['content'] ?? '',
                };
                $text = trim(preg_replace('#<think>.*?</think>#s', '', (string) $text));
                if (preg_match('/\{.*\}/s', $text, $m)) $text = $m[0];
                $data = json_decode($text, true);
                if (!is_array($data)) throw new \RuntimeException('JSON değil');

                return $data;
            });
        }
        try {
            if ($accurate && !empty($candidates[0]['deep'])) {
                // Güçlü model yanıt verir vermez o kullanılır (diğerleri beklenmez); vermezse ilk başarılı diğer yanıt
                try {
                    return $promises[0]->wait();
                } catch (\Throwable $e) {
                    $rest = array_slice($promises, 1);

                    return $rest ? Utils::any($rest)->wait() : null;
                }
            }

            return Utils::any($promises)->wait();
        } catch (\Throwable $e) {
            return null;
        }
    }

    /** Gemini yanıtından düşünce (thought) parçalarını atlayarak asıl metni çıkarır */
    protected function extractGeminiText(array $raw): string
    {
        $parts = $raw['candidates'][0]['content']['parts'] ?? [];
        if (!is_array($parts)) return '';
        $answer = '';
        foreach ($parts as $p) {
            if (!is_array($p) || !isset($p['text']) || !empty($p['thought'])) continue;
            $answer .= (string) $p['text'];
        }
        if ($answer !== '') return $answer;

        return (string) ($parts[0]['text'] ?? '');
    }

    /**
     * Çok turlu mesaj geçmişini sağlayıcıya uygun şekilde normalize eder (ardışık aynı roller birleştirilir).
     *
     * @param array<int, array{role:string, content:string}> $messages
     * @return array<int, array{role:string, content:string}>
     */
    protected function normalizeTurns(array $messages, string $prompt): array
    {
        $turns = [];
        foreach ($messages as $m) {
            $role = ($m['role'] ?? '') === 'assistant' ? 'assistant' : 'user';
            $content = trim((string) ($m['content'] ?? ''));
            if ($content === '') continue;
            if ($turns && $turns[count($turns) - 1]['role'] === $role) {
                $turns[count($turns) - 1]['content'] .= "\n" . $content;
            } else {
                $turns[] = ['role' => $role, 'content' => $content];
            }
        }
        // İlk mesaj assistant ise baştan at (Claude/Gemini user ile başlamayı ister)
        while ($turns && $turns[0]['role'] !== 'user') {
            array_shift($turns);
        }
        if ($turns && $turns[count($turns) - 1]['role'] === 'user') {
            $turns[count($turns) - 1]['content'] .= "\n" . $prompt;
        } else {
            $turns[] = ['role' => 'user', 'content' => $prompt];
        }

        return $turns;
    }

    protected function textRequest(Client $client, array $c, string $prompt, ?string $system = null, array $messages = []): PromiseInterface
    {
        $turns = $this->normalizeTurns($messages, $prompt);
        switch ($c['provider']) {
            case 'claude':
                $body = [
                    'model' => $c['model'],
                    'max_tokens' => 1200,
                    'thinking' => ['type' => 'disabled'],
                    'messages' => $turns,
                ];
                if ($system) $body['system'] = $system;

                return $this->send($client, 'https://api.anthropic.com/v1/messages', ['x-api-key' => $c['key'], 'anthropic-version' => '2023-06-01'],
                    $body, ['thinking' => ['thinking']]);
            case 'gemini':
                $contents = array_map(fn ($t) => [
                    'role' => $t['role'] === 'assistant' ? 'model' : 'user',
                    'parts' => [['text' => $t['content']]],
                ], $turns);
                $body = [
                    'contents' => $contents,
                    'generationConfig' => [
                        'temperature' => empty($c['deep']) ? 0.2 : 0.4,
                        'maxOutputTokens' => empty($c['deep']) ? 1200 : 6000,
                        'responseMimeType' => 'application/json',
                        'thinkingConfig' => str_starts_with($c['model'], 'gemini-2.5')
                            ? ['thinkingBudget' => empty($c['deep']) ? 0 : 2048]
                            : ['thinkingLevel' => empty($c['deep']) ? 'minimal' : 'medium'],
                    ],
                ];
                if ($system) {
                    $body['systemInstruction'] = ['parts' => [['text' => $system]]];
                }

                return $this->send($client, 'https://generativelanguage.googleapis.com/v1beta/models/' . rawurlencode($c['model']) . ':generateContent', ['x-goog-api-key' => $c['key']],
                    $body, ['generationConfig.thinkingConfig' => ['thinking']]);
            default:
                $p = $c['provider'];
                $chatMessages = $system ? array_merge([['role' => 'system', 'content' => $system]], $turns) : $turns;
                $body = ['model' => $c['model'], 'messages' => $chatMessages, 'response_format' => ['type' => 'json_object']];
                if ($p === 'openai') {
                    $body['max_completion_tokens'] = 1200;
                    $body['reasoning_effort'] = 'minimal';
                } else {
                    $body['max_tokens'] = 1200;
                    $body['temperature'] = 0.2;
                    if (in_array($p, ['groq', 'nvidia', 'grok'], true)) $body['reasoning_effort'] = $p === 'grok' ? 'low' : 'none';
                }
                $headers = ['Authorization' => 'Bearer ' . $c['key']];

                return $this->send($client, self::CHAT_URLS[$p], $headers, $body, ['reasoning_effort' => ['reasoning'], 'response_format' => ['response_format', 'json_object', 'response format'], 'temperature' => ['temperature']]);
        }
    }

    /**
     * Doğal Türkçe sesli yanıt (TTS): mevcut Gemini veya OpenAI API anahtarıyla ses üretir.
     *
     * @return array{audio:string, mime:string, provider:string}|null
     */
    public function synthesizeSpeech(array $candidates, string $text, string $voice = ''): ?array
    {
        $text = trim(mb_substr($text, 0, 600));
        if ($text === '' || !$candidates) return null;

        $cacheKey = 'framio_tts_v2_' . sha1($text . '|' . $voice);
        if ($hit = $this->cache->get($cacheKey)) {
            return $hit;
        }

        // Önce OpenAI (MP3, çok hızlı) veya Gemini TTS (WAV/PCM) anahtarlarını dene
        $ttsCandidates = [];
        foreach ($candidates as $c) {
            if (in_array($c['provider'], ['openai', 'gemini'], true)) {
                $ttsCandidates[] = $c;
            }
        }
        if (!$ttsCandidates) return null;

        $client = new Client(['timeout' => 15, 'connect_timeout' => 4]);

        foreach ($ttsCandidates as $c) {
            try {
                if ($c['provider'] === 'openai') {
                    $res = $client->post('https://api.openai.com/v1/audio/speech', [
                        'headers' => [
                            'Authorization' => 'Bearer ' . $c['key'],
                            'Content-Type' => 'application/json',
                        ],
                        'json' => [
                            'model' => 'gpt-4o-mini-tts',
                            'voice' => $voice ?: 'coral',
                            'input' => $text,
                            'instructions' => 'Doğal, sıcak, akıcı ve net bir Türkçe diksiyonla konuş.',
                            'response_format' => 'mp3',
                        ],
                    ]);
                    $bytes = (string) $res->getBody();
                    if (strlen($bytes) > 256) {
                        $out = ['audio' => $bytes, 'mime' => 'audio/mpeg', 'provider' => 'openai'];
                        $this->cache->put($cacheKey, $out, 86400);
                        return $out;
                    }
                } elseif ($c['provider'] === 'gemini') {
                    $ttsModels = $this->listGeminiModels($c['key'])['tts'] ?? [];
                    // Flash TTS modellerini öne al (daha hızlı ve yüksek kotalı)
                    usort($ttsModels, fn ($a, $b) => (int) str_contains($b, 'flash') <=> (int) str_contains($a, 'flash'));
                    if (!$ttsModels) $ttsModels = ['gemini-2.5-flash-preview-tts'];
                    foreach ($ttsModels as $ttsModel) {
                        $tSkip = 'framio_tts_skip_' . sha1($c['key'] . '|' . $ttsModel);
                        if ($this->cache->get($tSkip)) continue;
                        try {
                            $res = $client->post('https://generativelanguage.googleapis.com/v1beta/models/' . rawurlencode($ttsModel) . ':generateContent', [
                                'headers' => [
                                    'x-goog-api-key' => $c['key'],
                                    'Content-Type' => 'application/json',
                                ],
                                'json' => [
                                    'contents' => [['parts' => [['text' => $text]]]],
                                    'generationConfig' => [
                                        'responseModalities' => ['AUDIO'],
                                        'speechConfig' => [
                                            'voiceConfig' => [
                                                'prebuiltVoiceConfig' => [
                                                    'voiceName' => $voice ?: 'Kore',
                                                ],
                                            ],
                                        ],
                                    ],
                                ],
                            ]);
                            $raw = json_decode((string) $res->getBody(), true) ?: [];
                            $inline = $raw['candidates'][0]['content']['parts'][0]['inlineData'] ?? null;
                            if (!empty($inline['data'])) {
                                $pcm = base64_decode((string) $inline['data'], true);
                                if ($pcm !== false && strlen($pcm) > 256) {
                                    $mime = (string) ($inline['mimeType'] ?? '');
                                    if (str_contains(strtolower($mime), 'pcm') || str_contains(strtolower($mime), 'l16')) {
                                        $rate = preg_match('/rate=(\d+)/i', $mime, $m) ? (int) $m[1] : 24000;
                                        $wav = $this->pcmToWav($pcm, $rate, 1, 16);
                                        $out = ['audio' => $wav, 'mime' => 'audio/wav', 'provider' => 'gemini:' . $ttsModel];
                                    } else {
                                        $out = ['audio' => $pcm, 'mime' => $mime ?: 'audio/wav', 'provider' => 'gemini:' . $ttsModel];
                                    }
                                    $this->cache->put($cacheKey, $out, 86400);
                                    return $out;
                                }
                            }
                        } catch (\Throwable $te) {
                            $this->maybeCacheSkip($tSkip, $te);
                            continue;
                        }
                    }
                }
            } catch (\Throwable $e) {
                continue;
            }
        }

        return null;
    }

    /** Kullanıcının kendi Gemini API anahtarını döner (yoksa null) */
    public function personalGeminiKey(?User $actor): ?string
    {
        if (!$actor || $actor->isGuest() || $this->setting('allow_user_ai_keys', '1') === '0') return null;
        $k = trim((string) $actor->getPreference('framio_personal_ai_key'));
        $p = strtolower(trim((string) $actor->getPreference('framio_personal_ai_provider')));
        if ($k === '' || ($p !== '' && $p !== 'default' && $p !== 'gemini')) return null;

        return $k;
    }

    /**
     * Verilen Gemini API anahtarının erişebildiği güncel sohbet (Pro/Flash), Live (canlı ses) ve TTS modellerini listeler.
     *
     * @return array{chat:array<int,array{id:string,name:string}>, live:array<int,string>, tts:array<int,string>}
     */
    public function listGeminiModels(string $key): array
    {
        $key = trim($key);
        if ($key === '') return ['chat' => [], 'live' => [], 'tts' => []];
        $cacheKey = 'framio_gemini_models_' . sha1($key);
        if ($hit = $this->cache->get($cacheKey)) return $hit;

        try {
            $client = new Client(['timeout' => 12, 'connect_timeout' => 4]);
            $res = $client->get('https://generativelanguage.googleapis.com/v1beta/models', [
                'query' => ['pageSize' => 1000],
                'headers' => ['x-goog-api-key' => $key],
            ]);
            $raw = json_decode((string) $res->getBody(), true) ?: [];
        } catch (\Throwable $e) {
            return ['chat' => [], 'live' => [], 'tts' => []];
        }

        $skipChat = ['image', 'tts', 'embedding', 'live', 'audio', 'robotics', 'computer', 'vision', 'imagen', 'native', 'transcribe'];
        $chat = [];
        $live = [];
        $tts = [];

        foreach ((array) ($raw['models'] ?? []) as $m) {
            $id = preg_replace('#^models/#', '', (string) ($m['name'] ?? ''));
            if (!str_starts_with($id, 'gemini-')) continue;
            $methods = (array) ($m['supportedGenerationMethods'] ?? []);

            if (in_array('bidiGenerateContent', $methods, true)) {
                $live[] = $id;
            }
            if (in_array('generateContent', $methods, true)) {
                if (str_contains($id, 'tts')) {
                    $tts[] = $id;
                } else {
                    $skip = false;
                    foreach ($skipChat as $s) {
                        if (str_contains($id, $s)) { $skip = true; break; }
                    }
                    if (!$skip) {
                        $chat[] = ['id' => $id, 'name' => (string) ($m['displayName'] ?? $id)];
                    }
                }
            }
        }

        $ver = function (string $id): float {
            return preg_match('/(\d+\.\d+)/', $id, $m) ? (float) $m[1] : 0.0;
        };
        usort($chat, fn ($a, $b) => $ver($b['id']) <=> $ver($a['id']) ?: strcmp($b['id'], $a['id']));
        usort($live, fn ($a, $b) => $ver($b) <=> $ver($a) ?: ((int) str_contains($a, 'preview') <=> (int) str_contains($b, 'preview')));
        usort($tts, fn ($a, $b) => $ver($b) <=> $ver($a));

        $out = ['chat' => $chat, 'live' => $live, 'tts' => $tts];
        $this->cache->put($cacheKey, $out, 900);

        return $out;
    }

    /** Anahtarın erişebildiği en güncel Gemini Live (canlı ses) modelini seçer */
    public function pickLiveModel(string $key): ?string
    {
        $models = $this->listGeminiModels($key);

        return $models['live'][0] ?? null;
    }

    /** Son completeWithTools hata mesajı (tanı için) */
    public ?string $lastToolError = null;

    /**
     * Evrensel Multi-Provider Native Function Calling + Agent Loop.
     * Gemini (dinamik model keşfi + 404/429 skip cache), Claude ve OpenAI-uyumlu tüm sağlayıcıları
     * (OpenAI, Groq, OpenRouter, NVIDIA NIM, Grok) destekler.
     * Salt-okunur sunucu araçlarını ($serverExecutor) kendi içinde zincirleme çalıştırır (en fazla 4 tur).
     *
     * @param array<int, array<string, mixed>> $declarations Gemini formatında functionDeclarations listesi
     * @param array<int, array{role:string, content:string}> $messages Çok turlu geçmiş
     * @param callable(string, array): ?array $serverExecutor Sunucu aracıysa sonuç dizisi, istemci aracıysa null döner
     * @return array{type:'text'|'action', text:string, name?:string, args?:array, trace?:array, model?:string, provider?:string}|null
     */
    public function completeWithTools(
        array $candidates,
        string $prompt,
        array $declarations,
        ?string $system,
        array $messages,
        callable $serverExecutor,
        float $timeout = 20
    ): ?array {
        $this->lastToolError = null;
        if (!$candidates) return null;

        $accurate = $this->accurate();
        if ($this->pick) {
            $candidates = $this->applyPick($candidates);
            $accurate = true;
        } elseif ($accurate) {
            $candidates = $this->withDeep($candidates);
        }

        // Gemini adaylarını dinamik aktif model listesiyle genişlet (404/429'da kendi kendini onarır)
        $expanded = [];
        $seenKeyModel = [];
        foreach ($candidates as $c) {
            $k = ($c['provider'] ?? '') . '|' . ($c['key'] ?? '') . '|' . ($c['model'] ?? '');
            if (!isset($seenKeyModel[$k])) {
                $seenKeyModel[$k] = true;
                $expanded[] = $c;
            }
            if (($c['provider'] ?? '') === 'gemini' && !empty($c['key'])) {
                foreach (array_slice($this->listGeminiModels($c['key'])['chat'] ?? [], 0, 4) as $m) {
                    $mid = (string) ($m['id'] ?? '');
                    if ($mid === '') continue;
                    $mk = 'gemini|' . $c['key'] . '|' . $mid;
                    if (!isset($seenKeyModel[$mk])) {
                        $seenKeyModel[$mk] = true;
                        $expanded[] = ['model' => $mid, 'deep' => false] + $c;
                    }
                }
            }
        }

        $turns = $this->normalizeTurns($messages, $prompt);
        $client = new Client(['timeout' => 12, 'connect_timeout' => 4]);

        foreach ($expanded as $c) {
            $p = (string) ($c['provider'] ?? '');
            $skipKey = 'framio_tool_skip_' . sha1($p . '|' . ($c['key'] ?? '') . '|' . ($c['model'] ?? ''));
            if ($this->cache->get($skipKey)) continue;

            $res = match ($p) {
                'gemini' => $this->runGeminiToolLoop($client, $c, $turns, $declarations, $system, $serverExecutor, $skipKey),
                'claude' => $this->runClaudeToolLoop($client, $c, $turns, $declarations, $system, $serverExecutor, $skipKey),
                default => isset(self::CHAT_URLS[$p])
                    ? $this->runOpenAiToolLoop($client, $c, $turns, $declarations, $system, $serverExecutor, $skipKey)
                    : null,
            };

            if ($res !== null) return $res;
        }

        return null;
    }

    /** Gemini schema tiplerini (OBJECT/STRING/INTEGER/BOOLEAN) standart JSON Schema küçük harfe çevirir */
    protected function toJsonSchema(?array $params): array
    {
        if (!$params || empty($params['properties'])) {
            return ['type' => 'object', 'properties' => new \stdClass()];
        }
        $props = [];
        foreach ($params['properties'] as $k => $v) {
            $props[$k] = ['type' => strtolower((string) ($v['type'] ?? 'string'))];
            if (!empty($v['description'])) $props[$k]['description'] = $v['description'];
        }
        $out = ['type' => 'object', 'properties' => $props];
        if (!empty($params['required'])) $out['required'] = $params['required'];

        return $out;
    }

    protected function maybeCacheSkip(string $skipKey, \Throwable $e): void
    {
        if ($e instanceof \GuzzleHttp\Exception\RequestException && $e->hasResponse()) {
            $code = $e->getResponse()->getStatusCode();
            if (in_array($code, [404, 429], true)) {
                $this->cache->put($skipKey, 1, 600);
            }
        }
    }

    protected function runGeminiToolLoop(Client $client, array $c, array $turns, array $declarations, ?string $system, callable $serverExecutor, string $skipKey): ?array
    {
        $contents = array_map(fn ($t) => [
            'role' => $t['role'] === 'assistant' ? 'model' : 'user',
            'parts' => [['text' => $t['content']]],
        ], $turns);
        $url = 'https://generativelanguage.googleapis.com/v1beta/models/' . rawurlencode($c['model']) . ':generateContent';
        $trace = [];

        for ($step = 0; $step < 4; $step++) {
            $body = [
                'contents' => $contents,
                'tools' => [['functionDeclarations' => $declarations]],
                'generationConfig' => [
                    'temperature' => 0.25,
                    'maxOutputTokens' => 1600,
                ],
            ];
            if ($system) $body['systemInstruction'] = ['parts' => [['text' => $system]]];

            try {
                $res = $client->post($url, [
                    'headers' => ['x-goog-api-key' => $c['key'], 'Content-Type' => 'application/json'],
                    'json' => $body,
                ]);
                $raw = json_decode((string) $res->getBody(), true) ?: [];
            } catch (\Throwable $e) {
                $this->maybeCacheSkip($skipKey, $e);
                $this->lastToolError = $c['model'] . ': ' . $this->errorMessage($e);
                return null;
            }

            $parts = $raw['candidates'][0]['content']['parts'] ?? [];
            if (!is_array($parts) || !$parts) return null;

            $textOut = '';
            $calls = [];
            foreach ($parts as $p) {
                if (!is_array($p) || !empty($p['thought'])) continue;
                if (isset($p['text'])) $textOut .= (string) $p['text'];
                if (isset($p['functionCall']) && is_array($p['functionCall'])) $calls[] = $p['functionCall'];
            }

            if (!$calls) {
                return ['type' => 'text', 'text' => trim($textOut), 'trace' => $trace, 'model' => $c['model'], 'provider' => 'gemini'];
            }

            $contents[] = ['role' => 'model', 'parts' => $parts];
            $responseParts = [];
            foreach ($calls as $fc) {
                $name = (string) ($fc['name'] ?? '');
                $args = is_array($fc['args'] ?? null) ? $fc['args'] : [];
                $serverResult = $serverExecutor($name, $args);
                if ($serverResult === null) {
                    return ['type' => 'action', 'name' => $name, 'args' => $args, 'text' => trim($textOut), 'trace' => $trace, 'model' => $c['model'], 'provider' => 'gemini'];
                }
                $trace[] = ['tool' => $name, 'args' => $args];
                $responseParts[] = ['functionResponse' => ['name' => $name, 'response' => ['result' => $serverResult]]];
            }
            $contents[] = ['role' => 'user', 'parts' => $responseParts];
        }

        return null;
    }

    protected function runOpenAiToolLoop(Client $client, array $c, array $turns, array $declarations, ?string $system, callable $serverExecutor, string $skipKey): ?array
    {
        $p = $c['provider'];
        $chatMessages = $system ? array_merge([['role' => 'system', 'content' => $system]], $turns) : $turns;
        $tools = array_map(fn ($d) => [
            'type' => 'function',
            'function' => [
                'name' => $d['name'],
                'description' => $d['description'] ?? '',
                'parameters' => $this->toJsonSchema($d['parameters'] ?? null),
            ],
        ], $declarations);
        $trace = [];

        for ($step = 0; $step < 4; $step++) {
            $body = [
                'model' => $c['model'],
                'messages' => $chatMessages,
                'tools' => $tools,
                'tool_choice' => 'auto',
            ];
            if ($p === 'openai') $body['max_completion_tokens'] = 1600;
            else {
                $body['max_tokens'] = 1600;
                $body['temperature'] = 0.25;
            }

            try {
                $res = $client->post(self::CHAT_URLS[$p], [
                    'headers' => ['Authorization' => 'Bearer ' . $c['key'], 'Content-Type' => 'application/json'],
                    'json' => $body,
                ]);
                $raw = json_decode((string) $res->getBody(), true) ?: [];
            } catch (\Throwable $e) {
                $this->maybeCacheSkip($skipKey, $e);
                $this->lastToolError = $p . '/' . $c['model'] . ': ' . $this->errorMessage($e);
                return null;
            }

            $msg = $raw['choices'][0]['message'] ?? null;
            if (!is_array($msg)) return null;

            $textOut = trim(preg_replace('#<think>.*?</think>#s', '', (string) ($msg['content'] ?? '')));
            $calls = is_array($msg['tool_calls'] ?? null) ? $msg['tool_calls'] : [];

            if (!$calls) {
                return ['type' => 'text', 'text' => $textOut, 'trace' => $trace, 'model' => $c['model'], 'provider' => $p];
            }

            $chatMessages[] = $msg;
            foreach ($calls as $tc) {
                $name = (string) ($tc['function']['name'] ?? '');
                $args = json_decode((string) ($tc['function']['arguments'] ?? '{}'), true);
                if (!is_array($args)) $args = [];
                $serverResult = $serverExecutor($name, $args);
                if ($serverResult === null) {
                    return ['type' => 'action', 'name' => $name, 'args' => $args, 'text' => $textOut, 'trace' => $trace, 'model' => $c['model'], 'provider' => $p];
                }
                $trace[] = ['tool' => $name, 'args' => $args];
                $chatMessages[] = [
                    'role' => 'tool',
                    'tool_call_id' => (string) ($tc['id'] ?? 'call_' . $step),
                    'content' => json_encode($serverResult, JSON_UNESCAPED_UNICODE),
                ];
            }
        }

        return null;
    }

    protected function runClaudeToolLoop(Client $client, array $c, array $turns, array $declarations, ?string $system, callable $serverExecutor, string $skipKey): ?array
    {
        $chatMessages = $turns;
        $tools = array_map(fn ($d) => [
            'name' => $d['name'],
            'description' => $d['description'] ?? '',
            'input_schema' => $this->toJsonSchema($d['parameters'] ?? null),
        ], $declarations);
        $trace = [];

        for ($step = 0; $step < 4; $step++) {
            $body = [
                'model' => $c['model'],
                'max_tokens' => 1600,
                'tools' => $tools,
                'messages' => $chatMessages,
            ];
            if ($system) $body['system'] = $system;

            try {
                $res = $client->post('https://api.anthropic.com/v1/messages', [
                    'headers' => ['x-api-key' => $c['key'], 'anthropic-version' => '2023-06-01', 'Content-Type' => 'application/json'],
                    'json' => $body,
                ]);
                $raw = json_decode((string) $res->getBody(), true) ?: [];
            } catch (\Throwable $e) {
                $this->maybeCacheSkip($skipKey, $e);
                $this->lastToolError = 'claude/' . $c['model'] . ': ' . $this->errorMessage($e);
                return null;
            }

            $content = $raw['content'] ?? [];
            if (!is_array($content) || !$content) return null;

            $textOut = '';
            $calls = [];
            foreach ($content as $b) {
                if (($b['type'] ?? '') === 'text') $textOut .= (string) ($b['text'] ?? '');
                if (($b['type'] ?? '') === 'tool_use') $calls[] = $b;
            }

            if (!$calls) {
                return ['type' => 'text', 'text' => trim($textOut), 'trace' => $trace, 'model' => $c['model'], 'provider' => 'claude'];
            }

            $chatMessages[] = ['role' => 'assistant', 'content' => $content];
            $results = [];
            foreach ($calls as $tu) {
                $name = (string) ($tu['name'] ?? '');
                $args = is_array($tu['input'] ?? null) ? $tu['input'] : [];
                $serverResult = $serverExecutor($name, $args);
                if ($serverResult === null) {
                    return ['type' => 'action', 'name' => $name, 'args' => $args, 'text' => trim($textOut), 'trace' => $trace, 'model' => $c['model'], 'provider' => 'claude'];
                }
                $trace[] = ['tool' => $name, 'args' => $args];
                $results[] = [
                    'type' => 'tool_result',
                    'tool_use_id' => (string) ($tu['id'] ?? ''),
                    'content' => json_encode($serverResult, JSON_UNESCAPED_UNICODE),
                ];
            }
            $chatMessages[] = ['role' => 'user', 'content' => $results];
        }

        return null;
    }

    /** Ham 16-bit PCM verisini tarayıcıların doğrudan çalabileceği WAV formatına sarar */
    protected function pcmToWav(string $pcm, int $sampleRate = 24000, int $channels = 1, int $bitsPerSample = 16): string
    {
        $byteRate = $sampleRate * $channels * ($bitsPerSample / 8);
        $blockAlign = $channels * ($bitsPerSample / 8);
        $dataSize = strlen($pcm);

        return 'RIFF'
            . pack('V', 36 + $dataSize)
            . 'WAVEfmt '
            . pack('V', 16)
            . pack('v', 1)
            . pack('v', $channels)
            . pack('V', $sampleRate)
            . pack('V', $byteRate)
            . pack('v', $blockAlign)
            . pack('v', $bitsPerSample)
            . 'data'
            . pack('V', $dataSize)
            . $pcm;
    }

    /**
     * Hızlı kipin sırası: panel listesindeki sıra (kullanıcının kendi anahtarı en başta), Gemini önce. Aynı modelin birden
     * çok anahtarı varsa yük aralarında dağıtılır. Az önce kotası dolan ya da bulunamayan model sona bırakılır.
     */
    public function fastOrder(array $candidates): array
    {
        $groups = [];
        foreach ($candidates as $c) $groups[$c['source'] . '|' . $c['provider'] . '|' . $c['model']][] = $c;
        foreach ($groups as &$g) shuffle($g);
        unset($g);
        $flat = array_merge(...(array_values($groups) ?: [[]]));
        $rank = fn ($c) => ($this->cache->get($this->restKey($c)) ? 100 : 0) + ($c['source'] === 'user' ? 0 : ($c['provider'] === 'gemini' ? 10 : 20)) + ($c['rank'] ?? 0) + (self::isLight($c['model']) === $this->light ? 0 : 1);
        $ranked = array_map(fn ($c, $i) => [$rank($c), $i, $c], $flat, array_keys($flat));
        usort($ranked, fn ($a, $b) => [$a[0], $a[1]] <=> [$b[0], $b[1]]);

        return array_map(fn ($r) => $r[2], $ranked);
    }

    /** Günlük hakkı bol, hafif model mi ("gemini-3.5-flash-lite") */
    public static function isLight(string $model): bool
    {
        return (bool) preg_match('/(^|[-_.])lite([-_.]|$)/i', $model);
    }

    /** Kota dolunca yedeğe geçen hafif modeller: okudukları sayılır, biçimden tahminleri tek başına kesinleşmez */
    public static function isWeak(string $model): bool
    {
        return self::isLight($model) || (bool) preg_match('/qwen|nemotron/i', $model);
    }

    protected function restKey(array $c): string
    {
        return 'framio_ai_rest_' . sha1($c['provider'] . '|' . $c['key'] . '|' . $c['model']);
    }

    /**
     * Soruyu ilk modele sorar. Hata gelirse beklemeden sıradakine geçer; $gap saniyede yanıt gelmezse (kota boşa gitmesin
     * diye geniş tutulur) ikinci bir modele de sorar ve ilk geçerli yanıtı alır. Kotası dolmuş modellere istek hiç gitmez.
     *
     * @param callable $make fn(array $candidate, array $options): PromiseInterface
     */
    public function race(callable $make, array $candidates, float $timeout, array &$errors = [], float $gap = 4.0): PromiseInterface
    {
        $this->lastError = '';
        $order = array_values(array_filter($this->fastOrder($candidates), fn ($c) => !in_array($this->cache->get($this->restKey($c)), ['day', 'minute'], true)));
        if (!$order) {
            $this->lastError = $errors[] = 'Bütün modellerin kotası dolu';

            return new \GuzzleHttp\Promise\RejectedPromise(new \RuntimeException($this->lastError));
        }
        $start = microtime(true);
        $next = 0;
        $spare = null;
        $run = function (float $delay) use (&$run, &$next, &$spare, &$errors, $order, $make, $timeout, $start, $gap): PromiseInterface {
            $c = $order[$next++];

            return $make($c, ['timeout' => $timeout] + ($delay ? ['delay' => (int) ($delay * 1000)] : []))->otherwise(function ($e) use (&$run, &$next, &$spare, &$errors, $order, $c, $start, $gap, $timeout) {
                $this->lastError = $errors[] = self::PROVIDERS[$c['provider']]['name'] . ' ' . $c['model'] . ': ' . $this->errorMessage($e);
                $code = $e instanceof \GuzzleHttp\Exception\RequestException && $e->hasResponse() ? $e->getResponse()->getStatusCode() : 0;
                if (in_array($code, [401, 403, 404, 503], true)) $this->cache->put($this->restKey($c), 'error', $code === 503 ? 60 : 300);
                $passed = microtime(true) - $start;
                // Yedek henüz yola çıkmadıysa onun sırası şimdi gelir
                if ($spare && $passed < $gap) {
                    $spare->cancel();
                    $spare = null;
                    $next--;
                }
                if (isset($order[$next]) && $passed < $timeout) return $run(0);
                throw $e instanceof \Throwable ? $e : new \RuntimeException((string) $e);
            });
        };
        $first = $run(0);
        $promises = [$first];
        if (isset($order[$next]) && $gap < $timeout) $promises[] = $spare = $run($gap);

        return Utils::any($promises)->then(function ($value) use ($promises) {
            foreach ($promises as $p) $p->cancel();
            $this->lastError = '';

            return $value;
        });
    }

    /** Fotoğraf hakkında ayrı bir soru, race() ile; $think: Gemini'nin düşünme düzeyi (minimal | low) */
    public function askFast(Client $client, array $candidates, string $b64, string $mime, string $prompt, float $timeout = 6, string $think = 'low', array $shots = []): PromiseInterface
    {
        $errors = [];

        return $this->race(fn (array $c, array $options) => $this->request($client, ['think' => $think] + $c, $b64, $mime, $prompt, $options + ($shots ? ['shots' => $shots] : []))
            ->then(function ($res) use ($c) {
                $data = $this->parse($c['provider'], (string) $res->getBody());
                if (!$data) throw new \RuntimeException('boş yanıt');

                return $data + ['_model' => $c['model']];
            }), $candidates, $timeout, $errors);
    }

    /**
     * İnternette arayarak yanıtlanan soru (Gemini, Google arama). Yanıt arama sonucuna dayanmıyorsa null.
     */
    public function searchText(array $candidates, string $prompt, float $timeout = 40): ?string
    {
        $client = new Client(['timeout' => $timeout, 'connect_timeout' => 5]);
        foreach ($this->fastOrder($candidates) as $c) {
            if ($c['provider'] !== 'gemini' || $this->cache->get($this->restKey($c))) continue;
            try {
                $res = $client->post('https://generativelanguage.googleapis.com/v1beta/models/' . rawurlencode($c['model']) . ':generateContent', [
                    'headers' => ['x-goog-api-key' => $c['key']],
                    'json' => ['contents' => [['parts' => [['text' => $prompt]]]], 'tools' => [['google_search' => (object) []]], 'generationConfig' => ['temperature' => 0]],
                ]);
                $raw = json_decode((string) $res->getBody(), true) ?: [];
                $text = trim($this->extractGeminiText($raw));

                return $text !== '' && !empty($raw['candidates'][0]['groundingMetadata']['groundingChunks']) ? $text : null;
            } catch (\Throwable $e) {
                continue;
            }
        }

        return null;
    }

    /** Tek sağlayıcıya ayrı bir soru (ör. yalnızca konum); ayrıştırılmış JSON döner */
    public function askAsync(Client $client, array $c, string $b64, string $mime, string $prompt, float $timeout = 2.5, array $refs = []): PromiseInterface
    {
        // Yan soru ana yanıtı bekletmesin: kısa süre sınırı
        return $this->request($client, $c, $b64, $mime, $prompt, ['timeout' => $timeout, 'refs' => $refs])
            ->then(fn ($res) => $this->parse($c['provider'], (string) $res->getBody()));
    }

    protected function parse(string $provider, string $raw): array
    {
        $res = json_decode($raw, true) ?: [];
        $text = match ($provider) {
            // Claude yanıtında düşünme bloğu varsa metin bloğu sonradır
            'claude' => collect($res['content'] ?? [])->firstWhere('type', 'text')['text'] ?? '',
            'gemini' => $this->extractGeminiText($res),
            default => $res['choices'][0]['message']['content'] ?? '',
        };
        // Düşünme bloğu döndüyse at
        $text = trim(preg_replace('#<think>.*?</think>#s', '', (string) $text));
        // Yanıt kod bloğu ya da açıklamayla gelirse içindeki JSON nesnesini al
        if (preg_match('/\{.*\}/s', $text, $m)) {
            $text = $m[0];
        }
        $data = json_decode($text, true);
        if (!is_array($data)) {
            return [];
        }
        $data = array_filter(array_map(fn ($v) => is_scalar($v) ? trim((string) $v) : (is_array($v) && $v === array_filter($v, 'is_scalar') ? implode(', ', $v) : ''), $data), fn ($v) => $v !== '' && !in_array(mb_strtolower($v), ['null', 'yok', 'bilinmiyor', 'unknown', 'n/a', '-'], true));

        return $data;
    }

    protected function errorMessage($e): string
    {
        if ($e instanceof \GuzzleHttp\Exception\RequestException && $e->hasResponse()) {
            $body = json_decode((string) $e->getResponse()->getBody(), true);
            $msg = $body['error']['message'] ?? $body['message'] ?? null;
            if ($msg) return mb_substr($msg, 0, 200);

            return 'HTTP ' . $e->getResponse()->getStatusCode();
        }
        if ($e instanceof \GuzzleHttp\Exception\ConnectException) {
            return 'zaman aşımı / bağlantı kurulamadı';
        }

        return $e instanceof \Throwable ? mb_substr($e->getMessage(), 0, 200) : 'bilinmeyen hata';
    }
}
