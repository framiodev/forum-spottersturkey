<?php

namespace Framio\SocialShare\Api\Controller;

use Carbon\Carbon;
use Flarum\Http\RequestUtil;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class AccessRequestController implements RequestHandlerInterface
{
    private const TABLE = 'framio_social_access_requests';

    protected ConnectionInterface $db;

    public function __construct(ConnectionInterface $db)
    {
        $this->db = $db;
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $this->ensureTable();

        $method = strtoupper($request->getMethod());
        $path = $request->getUri()->getPath();

        // Kullanıcı kendi erişim isteğini sorgular
        if ($method === 'GET' && str_ends_with($path, '/user/access-request')) {
            $row = $this->db->table(self::TABLE)->where('user_id', (int) $actor->id)->first();
            return new JsonResponse(['request' => $row ?: null]);
        }

        // Kullanıcı yeni erişim isteği gönderir / günceller
        if ($method === 'POST' && str_ends_with($path, '/user/access-request')) {
            $body = (array) $request->getParsedBody();
            $handle = trim((string) ($body['facebook_handle'] ?? ''));
            if ($handle === '' || mb_strlen($handle) > 250) {
                return new JsonResponse(['error' => 'Geçerli bir Facebook kullanıcı adı veya profil linki girin.'], 400);
            }

            $now = Carbon::now('Europe/Istanbul')->toDateTimeString();
            $existing = $this->db->table(self::TABLE)->where('user_id', (int) $actor->id)->first();
            if ($existing) {
                $this->db->table(self::TABLE)->where('id', $existing->id)->update([
                    'facebook_handle' => $handle,
                    'status' => 'pending',
                    'updated_at' => $now,
                ]);
            } else {
                $this->db->table(self::TABLE)->insert([
                    'user_id' => (int) $actor->id,
                    'facebook_handle' => $handle,
                    'status' => 'pending',
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }

            $row = $this->db->table(self::TABLE)->where('user_id', (int) $actor->id)->first();
            return new JsonResponse(['ok' => true, 'request' => $row]);
        }

        // Admin tüm erişim isteklerini listeler
        if ($method === 'GET' && str_ends_with($path, '/admin/access-requests')) {
            $actor->assertAdmin();
            $rows = $this->db->table(self::TABLE . ' as r')
                ->leftJoin('users as u', 'u.id', '=', 'r.user_id')
                ->select(['r.*', 'u.username as owner_username'])
                ->orderBy('r.updated_at', 'desc')
                ->get()
                ->all();

            $order = ['pending' => 0, 'invited' => 1, 'approved' => 2];
            usort($rows, fn ($a, $b) => ($order[$a->status ?? 'pending'] ?? 9) <=> ($order[$b->status ?? 'pending'] ?? 9));

            return new JsonResponse(['requests' => array_values($rows)]);
        }

        $id = (int) Arr::get($request->getQueryParams(), 'id', 0);

        // Admin durum günceller (pending | invited | approved)
        if ($method === 'PATCH' && $id > 0) {
            $actor->assertAdmin();
            $body = (array) $request->getParsedBody();
            $status = (string) ($body['status'] ?? 'invited');
            if (!in_array($status, ['pending', 'invited', 'approved'], true)) {
                return new JsonResponse(['error' => 'Geçersiz durum.'], 400);
            }
            $this->db->table(self::TABLE)->where('id', $id)->update([
                'status' => $status,
                'updated_at' => Carbon::now('Europe/Istanbul')->toDateTimeString(),
            ]);
            return new JsonResponse(['ok' => true, 'status' => $status]);
        }

        // Admin isteği siler
        if ($method === 'DELETE' && $id > 0) {
            $actor->assertAdmin();
            $this->db->table(self::TABLE)->where('id', $id)->delete();
            return new JsonResponse(['ok' => true]);
        }

        return new JsonResponse(['error' => 'Desteklenmeyen istek.'], 405);
    }

    private function ensureTable(): void
    {
        try {
            if (!method_exists($this->db, 'getSchemaBuilder')) {
                return;
            }
            $schema = $this->db->getSchemaBuilder();
            if (!$schema->hasTable(self::TABLE)) {
                $schema->create(self::TABLE, function (\Illuminate\Database\Schema\Blueprint $table) {
                    $table->bigIncrements('id');
                    $table->unsignedInteger('user_id')->unique();
                    $table->string('facebook_handle', 255);
                    $table->enum('status', ['pending', 'invited', 'approved'])->default('pending');
                    $table->timestamps();
                });
            }
        } catch (\Throwable $e) {
            // Tablo zaten varsa veya schema builder desteklenmiyorsa devam et
        }
    }
}
