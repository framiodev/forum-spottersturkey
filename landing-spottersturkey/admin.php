<?php
session_start();
require_once __DIR__ . '/config_loader.php';

const ADMIN_EMAIL = 'spottersturkey@gmail.com';
const ADMIN_PASS_HASH = '$2y$12$GvyGUJ9grxEmKhsN0u2FHO3RQ3pj8RYXSMOuHVay.R8gdbWVE8w6m';

if (empty($_SESSION['st_csrf'])) {
    $_SESSION['st_csrf'] = bin2hex(random_bytes(24));
}

$error = '';
$success = '';

if (isset($_GET['logout'])) {
    session_destroy();
    header('Location: admin.php');
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'login') {
    $email = trim((string) ($_POST['email'] ?? ''));
    $pass = (string) ($_POST['password'] ?? '');
    if (hash_equals(ADMIN_EMAIL, strtolower($email)) && password_verify($pass, ADMIN_PASS_HASH)) {
        session_regenerate_id(true);
        $_SESSION['st_admin'] = true;
        $_SESSION['st_csrf'] = bin2hex(random_bytes(24));
        header('Location: admin.php');
        exit;
    }
    $error = 'E-posta veya şifre hatalı.';
}

$isLoggedIn = !empty($_SESSION['st_admin']);
$cfg = st_load_config();

function st_b64url(string $data): string
{
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function st_firebase_access_token(array $sa): ?string
{
    if (empty($sa['client_email']) || empty($sa['private_key'])) {
        return null;
    }
    $now = time();
    $header = st_b64url(json_encode(['alg' => 'RS256', 'typ' => 'JWT']));
    $claims = st_b64url(json_encode([
        'iss' => $sa['client_email'],
        'scope' => 'https://www.googleapis.com/auth/devstorage.read_write',
        'aud' => 'https://oauth2.googleapis.com/token',
        'iat' => $now,
        'exp' => $now + 3600,
    ]));
    $signingInput = $header . '.' . $claims;
    $sig = '';
    if (!openssl_sign($signingInput, $sig, $sa['private_key'], OPENSSL_ALGO_SHA256)) {
        return null;
    }
    $jwt = $signingInput . '.' . st_b64url($sig);

    $ch = curl_init('https://oauth2.googleapis.com/token');
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => ['Content-Type: application/x-www-form-urlencoded'],
        CURLOPT_POSTFIELDS => http_build_query([
            'grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            'assertion' => $jwt,
        ]),
        CURLOPT_TIMEOUT => 20,
    ]);
    $res = curl_exec($ch);
    curl_close($ch);
    $json = json_decode((string) $res, true);
    return $json['access_token'] ?? null;
}

function st_upload_to_firebase(string $tmpFile, string $filename, string $mime, string $bucket, string $folder): ?string
{
    $saPath = __DIR__ . '/data/firebase-service-account.json';
    if ($bucket === '' || !is_file($saPath)) {
        return null;
    }
    $sa = json_decode((string) file_get_contents($saPath), true);
    if (!is_array($sa)) {
        return null;
    }
    $token = st_firebase_access_token($sa);
    if (!$token) {
        return null;
    }

    $cleanFolder = trim($folder, '/');
    $objectPath = ($cleanFolder !== '' ? $cleanFolder . '/' : '') . $filename;
    $url = 'https://firebasestorage.googleapis.com/v0/b/' . rawurlencode($bucket)
        . '/o?uploadType=media&name=' . rawurlencode($objectPath);

    $bytes = file_get_contents($tmpFile);
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => [
            'Authorization: Bearer ' . $token,
            'Content-Type: ' . $mime,
            'Content-Length: ' . strlen((string) $bytes),
        ],
        CURLOPT_POSTFIELDS => $bytes,
        CURLOPT_TIMEOUT => 30,
    ]);
    $res = curl_exec($ch);
    $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($httpCode < 200 || $httpCode >= 300) {
        return null;
    }
    $data = json_decode((string) $res, true);
    $encodedPath = rawurlencode($objectPath);
    $dlToken = $data['downloadTokens'] ?? '';
    return 'https://firebasestorage.googleapis.com/v0/b/' . rawurlencode($bucket)
        . '/o/' . $encodedPath . '?alt=media' . ($dlToken !== '' ? '&token=' . rawurlencode($dlToken) : '');
}

function st_handle_upload(string $field, string $prefix, array $cfg): ?string
{
    if (empty($_FILES[$field]['name']) || ($_FILES[$field]['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        return null;
    }
    $tmp = $_FILES[$field]['tmp_name'];
    $ext = strtolower(pathinfo($_FILES[$field]['name'], PATHINFO_EXTENSION));
    $mimeMap = [
        'png' => 'image/png',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'webp' => 'image/webp',
        'svg' => 'image/svg+xml',
        'ico' => 'image/x-icon',
    ];
    if (!isset($mimeMap[$ext])) {
        return null;
    }
    $filename = $prefix . '-' . time() . '.' . $ext;

    // 1. Öncelik: Firebase Storage
    $bucket = trim((string) ($cfg['firebase_bucket'] ?? ''));
    $folder = trim((string) ($cfg['firebase_folder'] ?? 'landing'));
    if ($bucket !== '') {
        $fbUrl = st_upload_to_firebase($tmp, $filename, $mimeMap[$ext], $bucket, $folder);
        if ($fbUrl !== null) {
            return $fbUrl;
        }
    }

    // 2. Yedek: Yerel uploads/ klasörü
    $dir = __DIR__ . '/uploads';
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
    }
    if (move_uploaded_file($tmp, $dir . '/' . $filename)) {
        return 'uploads/' . $filename;
    }
    return null;
}

if ($isLoggedIn && $_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'save') {
    if (!hash_equals((string) $_SESSION['st_csrf'], (string) ($_POST['csrf'] ?? ''))) {
        $error = 'Güvenlik doğrulaması başarısız. Sayfayı yenileyip tekrar deneyin.';
    } else {
        $fields = [
            'site_title', 'site_description', 'brand_name', 'adsense_pub_id',
            'firebase_bucket', 'firebase_folder',
            'font_family', 'primary_color', 'bg_color',
            'hero_pill', 'hero_title', 'hero_desc',
            'hero_cta1_label', 'hero_cta1_url', 'hero_cta2_label', 'hero_cta2_url',
            'about_title', 'about_p1', 'about_p2',
            'contact_email', 'footer_copy',
            'logo_url', 'favicon_url', 'hero_bg_url',
        ];
        foreach ($fields as $f) {
            if (isset($_POST[$f])) {
                $cfg[$f] = trim((string) $_POST[$f]);
            }
        }

        // Firebase Service Account JSON yükleme
        if (!empty($_FILES['firebase_sa_file']['name']) && ($_FILES['firebase_sa_file']['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK) {
            $rawSa = (string) file_get_contents($_FILES['firebase_sa_file']['tmp_name']);
            $parsedSa = json_decode($rawSa, true);
            if (is_array($parsedSa) && !empty($parsedSa['client_email']) && !empty($parsedSa['private_key'])) {
                if (!is_dir(__DIR__ . '/data')) {
                    @mkdir(__DIR__ . '/data', 0755, true);
                }
                file_put_contents(__DIR__ . '/data/firebase-service-account.json', $rawSa);
            }
        }

        if ($u = st_handle_upload('logo_file', 'logo', $cfg)) $cfg['logo_url'] = $u;
        if ($u = st_handle_upload('favicon_file', 'favicon', $cfg)) $cfg['favicon_url'] = $u;
        if ($u = st_handle_upload('hero_bg_file', 'hero', $cfg)) $cfg['hero_bg_url'] = $u;

        foreach (['platforms', 'socials', 'footer_links'] as $jsonKey) {
            if (isset($_POST[$jsonKey . '_json'])) {
                $decoded = json_decode((string) $_POST[$jsonKey . '_json'], true);
                if (is_array($decoded)) {
                    $cfg[$jsonKey] = $decoded;
                }
            }
        }

        if (st_save_config($cfg)) {
            $success = 'Ayarlar başarıyla kaydedildi ve canlı sayfaya uygulandı.';
        } else {
            $error = 'data/config.json dosyasına yazılamadı. Klasör izinlerini kontrol edin.';
        }
    }
}

$fonts = ['Cairo', 'Inter', 'Poppins', 'Montserrat', 'Plus Jakarta Sans', 'Outfit', 'Roboto'];
$hasFirebaseSa = is_file(__DIR__ . '/data/firebase-service-account.json');
?>
<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Spotters Turkey — Ana Sayfa Yönetim Paneli</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #0f1115; color: #f1f5f9; }
    .wrap { max-width: 920px; margin: 36px auto; padding: 0 16px; }
    .card { background: #181b22; border: 1px solid #2a2f3a; border-radius: 12px; padding: 24px; margin-bottom: 20px; }
    h1, h2 { margin: 0 0 14px; }
    h2 { font-size: 17px; color: #f87171; border-bottom: 1px solid #2a2f3a; padding-bottom: 8px; }
    .top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    .grid3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 14px; }
    label { display: block; font-size: 13px; color: #cbd5e1; margin-bottom: 6px; font-weight: 600; }
    input[type="text"], input[type="email"], input[type="password"], select, textarea {
      width: 100%; padding: 10px 12px; border-radius: 8px; border: 1px solid #333a47;
      background: #0f1115; color: #fff; font-size: 14px; margin-bottom: 14px;
    }
    input[type="color"] { width: 100%; height: 40px; border: 1px solid #333a47; border-radius: 8px; background: #0f1115; cursor: pointer; margin-bottom: 14px; }
    input[type="file"] { margin-bottom: 14px; font-size: 13px; color: #cbd5e1; }
    textarea { font-family: monospace; font-size: 12.5px; }
    .btn { display: inline-block; padding: 11px 20px; border-radius: 8px; border: 0; background: #dc2626; color: #fff; font-weight: 600; cursor: pointer; text-decoration: none; font-size: 14px; }
    .btn:hover { background: #ef4444; }
    .btn-ghost { background: #262b36; color: #e2e8f0; }
    .alert { padding: 12px 16px; border-radius: 8px; margin-bottom: 16px; font-size: 14px; }
    .alert-ok { background: rgba(16,185,129,.15); border: 1px solid #10b981; color: #6ee7b7; }
    .alert-err { background: rgba(239,68,68,.15); border: 1px solid #ef4444; color: #fca5a5; }
    .preview { max-height: 44px; margin-bottom: 10px; border-radius: 6px; display: block; }
    @media (max-width: 720px) { .grid2, .grid3 { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
<div class="wrap">
  <?php if (!$isLoggedIn): ?>
    <div class="card" style="max-width:420px;margin:80px auto;">
      <h1>Yönetim Paneli Girişi</h1>
      <?php if ($error): ?><div class="alert alert-err"><?= st_e($error) ?></div><?php endif; ?>
      <form method="post">
        <input type="hidden" name="action" value="login" />
        <label>E-posta</label>
        <input type="email" name="email" required autofocus />
        <label>Şifre</label>
        <input type="password" name="password" required />
        <button type="submit" class="btn" style="width:100%;">Giriş Yap</button>
      </form>
    </div>
  <?php else: ?>
    <div class="top">
      <h1>Spotters Turkey — Ana Sayfa Yönetimi</h1>
      <div style="display:flex;gap:10px;">
        <a href="index.php" target="_blank" class="btn btn-ghost">Siteyi Gör ↗</a>
        <a href="admin.php?logout=1" class="btn btn-ghost">Çıkış</a>
      </div>
    </div>

    <?php if ($success): ?><div class="alert alert-ok"><?= st_e($success) ?></div><?php endif; ?>
    <?php if ($error): ?><div class="alert alert-err"><?= st_e($error) ?></div><?php endif; ?>

    <form method="post" enctype="multipart/form-data">
      <input type="hidden" name="action" value="save" />
      <input type="hidden" name="csrf" value="<?= st_e($_SESSION['st_csrf']) ?>" />

      <div class="card">
        <h2>Firebase Storage (Görsel Yükleme Hedefi)</h2>
        <div class="grid3">
          <div>
            <label>Firebase Storage Bucket</label>
            <input type="text" name="firebase_bucket" value="<?= st_e($cfg['firebase_bucket']) ?>" placeholder="proje-id.firebasestorage.app" />
          </div>
          <div>
            <label>Klasör Öneki</label>
            <input type="text" name="firebase_folder" value="<?= st_e($cfg['firebase_folder']) ?>" placeholder="landing" />
          </div>
          <div>
            <label>Service Account JSON <?= $hasFirebaseSa ? '(Yüklü ✓)' : '(Henüz yok)' ?></label>
            <input type="file" name="firebase_sa_file" accept=".json" />
          </div>
        </div>
      </div>

      <div class="card">
        <h2>Görseller (Logo, Favicon, Hero Arka Plan)</h2>
        <div class="grid3">
          <div>
            <label>Logo Yükle (PNG/SVG/WEBP)</label>
            <?php if (!empty($cfg['logo_url'])): ?><img src="<?= st_e($cfg['logo_url']) ?>" class="preview" /><?php endif; ?>
            <input type="file" name="logo_file" accept=".png,.jpg,.jpeg,.webp,.svg" />
            <input type="text" name="logo_url" value="<?= st_e($cfg['logo_url']) ?>" placeholder="veya görsel URL" />
          </div>
          <div>
            <label>Favicon Yükle (ICO/PNG)</label>
            <?php if (!empty($cfg['favicon_url'])): ?><img src="<?= st_e($cfg['favicon_url']) ?>" class="preview" /><?php endif; ?>
            <input type="file" name="favicon_file" accept=".ico,.png,.svg" />
            <input type="text" name="favicon_url" value="<?= st_e($cfg['favicon_url']) ?>" placeholder="veya favicon URL" />
          </div>
          <div>
            <label>Hero Arka Plan Görseli</label>
            <?php if (!empty($cfg['hero_bg_url'])): ?><img src="<?= st_e($cfg['hero_bg_url']) ?>" class="preview" /><?php endif; ?>
            <input type="file" name="hero_bg_file" accept=".png,.jpg,.jpeg,.webp" />
            <input type="text" name="hero_bg_url" value="<?= st_e($cfg['hero_bg_url']) ?>" placeholder="veya görsel URL" />
          </div>
        </div>
      </div>

      <div class="card">
        <h2>Tasarım, Font &amp; AdSense</h2>
        <div class="grid3">
          <div>
            <label>Google Font</label>
            <select name="font_family">
              <?php foreach ($fonts as $f): ?>
                <option value="<?= st_e($f) ?>" <?= ($cfg['font_family'] === $f ? 'selected' : '') ?>><?= st_e($f) ?></option>
              <?php endforeach; ?>
            </select>
          </div>
          <div>
            <label>Ana Vurgu Rengi</label>
            <input type="color" name="primary_color" value="<?= st_e($cfg['primary_color']) ?>" />
          </div>
          <div>
            <label>Arka Plan Rengi</label>
            <input type="color" name="bg_color" value="<?= st_e($cfg['bg_color']) ?>" />
          </div>
        </div>
        <div class="grid2">
          <div>
            <label>Marka Adı</label>
            <input type="text" name="brand_name" value="<?= st_e($cfg['brand_name']) ?>" />
          </div>
          <div>
            <label>Google AdSense Publisher ID</label>
            <input type="text" name="adsense_pub_id" value="<?= st_e($cfg['adsense_pub_id']) ?>" />
          </div>
        </div>
        <label>SEO Sayfa Başlığı (&lt;title&gt;)</label>
        <input type="text" name="site_title" value="<?= st_e($cfg['site_title']) ?>" />
        <label>SEO Meta Açıklama</label>
        <input type="text" name="site_description" value="<?= st_e($cfg['site_description']) ?>" />
      </div>

      <div class="card">
        <h2>Hero (Karşılama) Alanı</h2>
        <label>Üst Rozet Metni</label>
        <input type="text" name="hero_pill" value="<?= st_e($cfg['hero_pill']) ?>" />
        <label>Ana Başlık (H1)</label>
        <input type="text" name="hero_title" value="<?= st_e($cfg['hero_title']) ?>" />
        <label>Açıklama</label>
        <textarea name="hero_desc" rows="3"><?= st_e($cfg['hero_desc']) ?></textarea>
        <div class="grid2">
          <div>
            <label>1. Buton Metni</label>
            <input type="text" name="hero_cta1_label" value="<?= st_e($cfg['hero_cta1_label']) ?>" />
            <label>1. Buton URL</label>
            <input type="text" name="hero_cta1_url" value="<?= st_e($cfg['hero_cta1_url']) ?>" />
          </div>
          <div>
            <label>2. Buton Metni</label>
            <input type="text" name="hero_cta2_label" value="<?= st_e($cfg['hero_cta2_label']) ?>" />
            <label>2. Buton URL</label>
            <input type="text" name="hero_cta2_url" value="<?= st_e($cfg['hero_cta2_url']) ?>" />
          </div>
        </div>
      </div>

      <div class="card">
        <h2>Hakkımızda &amp; İletişim</h2>
        <label>Hakkımızda Başlığı</label>
        <input type="text" name="about_title" value="<?= st_e($cfg['about_title']) ?>" />
        <label>1. Paragraf</label>
        <textarea name="about_p1" rows="3"><?= st_e($cfg['about_p1']) ?></textarea>
        <label>2. Paragraf</label>
        <textarea name="about_p2" rows="3"><?= st_e($cfg['about_p2']) ?></textarea>
        <div class="grid2">
          <div>
            <label>İletişim E-postası</label>
            <input type="email" name="contact_email" value="<?= st_e($cfg['contact_email']) ?>" />
          </div>
          <div>
            <label>Footer Telif Metni</label>
            <input type="text" name="footer_copy" value="<?= st_e($cfg['footer_copy']) ?>" />
          </div>
        </div>
      </div>

      <div class="card">
        <h2>Platform Kartları, Sosyal Medya &amp; Footer (JSON)</h2>
        <label>Platform Kartları (Yeni alt site eklemek için yeni obje ekleyin)</label>
        <textarea name="platforms_json" rows="7"><?= st_e(json_encode($cfg['platforms'], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)) ?></textarea>

        <label>Sosyal Medya Bağlantıları</label>
        <textarea name="socials_json" rows="5"><?= st_e(json_encode($cfg['socials'], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)) ?></textarea>

        <label>Footer Yasal Linkleri</label>
        <textarea name="footer_links_json" rows="5"><?= st_e(json_encode($cfg['footer_links'], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)) ?></textarea>
      </div>

      <button type="submit" class="btn" style="padding:14px 28px;font-size:15px;">Tüm Değişiklikleri Kaydet</button>
    </form>
  <?php endif; ?>
</div>
</body>
</html>
