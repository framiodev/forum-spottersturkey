<?php
require_once __DIR__ . '/config_loader.php';
$cfg = st_load_config();

$allowedFonts = ['Cairo', 'Inter', 'Poppins', 'Montserrat', 'Plus Jakarta Sans', 'Outfit', 'Roboto'];
$font = in_array($cfg['font_family'] ?? 'Cairo', $allowedFonts, true) ? $cfg['font_family'] : 'Cairo';
$fontParam = str_replace(' ', '+', $font);

$primaryColor = preg_match('/^#[0-9a-fA-F]{6}$/', (string) ($cfg['primary_color'] ?? '')) ? $cfg['primary_color'] : '#b91c1c';
$bgColor = preg_match('/^#[0-9a-fA-F]{6}$/', (string) ($cfg['bg_color'] ?? '')) ? $cfg['bg_color'] : '#0f0708';
$pubId = trim((string) ($cfg['adsense_pub_id'] ?? ''));
?>
<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title><?= st_e($cfg['site_title']) ?></title>
  <meta name="description" content="<?= st_e($cfg['site_description']) ?>" />
  <?php if ($pubId !== ''): ?>
  <meta name="google-adsense-account" content="<?= st_e($pubId) ?>" />
  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=<?= st_e($pubId) ?>" crossorigin="anonymous"></script>
  <?php endif; ?>
  <?php if (!empty($cfg['favicon_url'])): ?>
  <link rel="icon" href="<?= st_e($cfg['favicon_url']) ?>" />
  <?php endif; ?>
  <link rel="canonical" href="https://spottersturkey.com/" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=<?= $fontParam ?>:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="styles.css" />
  <style>
    :root {
      --primary: <?= $primaryColor ?>;
      --primary-hover: <?= $primaryColor ?>;
      --bg: <?= $bgColor ?>;
    }
    body {
      font-family: '<?= $font ?>', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    }
    .brand-logo-img {
      height: 36px;
      width: auto;
      object-fit: contain;
      display: block;
    }
    <?php if (!empty($cfg['hero_bg_url'])): ?>
    .hero {
      background: linear-gradient(180deg, rgba(15, 7, 8, 0.72), rgba(15, 7, 8, 0.92)), url('<?= st_e($cfg['hero_bg_url']) ?>') center/cover no-repeat;
    }
    <?php endif; ?>
  </style>
</head>
<body>
  <header class="topbar">
    <div class="container topbar-inner">
      <a href="https://spottersturkey.com/" class="brand">
        <?php if (!empty($cfg['logo_url'])): ?>
          <img src="<?= st_e($cfg['logo_url']) ?>" alt="<?= st_e($cfg['brand_name']) ?>" class="brand-logo-img" />
        <?php else: ?>
          <span class="brand-badge">ST</span>
          <span class="brand-name"><?= st_e($cfg['brand_name']) ?></span>
        <?php endif; ?>
      </a>
      <nav class="nav" aria-label="Ana Menü">
        <a href="#platformlar">Platformlar</a>
        <a href="#hakkimizda">Hakkımızda</a>
        <a href="#iletisim">İletişim</a>
        <a href="<?= st_e($cfg['hero_cta1_url']) ?>" class="nav-cta"><?= st_e($cfg['hero_cta1_label']) ?></a>
      </nav>
    </div>
  </header>

  <main>
    <section class="hero">
      <div class="container hero-inner">
        <?php if (!empty($cfg['hero_pill'])): ?>
          <div class="hero-pill"><?= st_e($cfg['hero_pill']) ?></div>
        <?php endif; ?>
        <h1><?= st_e($cfg['hero_title']) ?></h1>
        <p class="hero-desc"><?= st_e($cfg['hero_desc']) ?></p>
        <div class="hero-actions">
          <a href="<?= st_e($cfg['hero_cta1_url']) ?>" class="btn btn-primary"><?= st_e($cfg['hero_cta1_label']) ?></a>
          <?php if (!empty($cfg['hero_cta2_label']) && !empty($cfg['hero_cta2_url'])): ?>
            <a href="<?= st_e($cfg['hero_cta2_url']) ?>" class="btn btn-secondary"><?= st_e($cfg['hero_cta2_label']) ?></a>
          <?php endif; ?>
        </div>
      </div>
    </section>

    <section id="platformlar" class="section">
      <div class="container">
        <div class="section-head">
          <h2><?= st_e($cfg['brand_name']) ?> Ekosistemi</h2>
          <p>Ana alan adımıza bağlı tüm aktif platformlarımıza buradan ulaşabilirsiniz.</p>
        </div>

        <div class="cards-grid">
          <?php foreach (($cfg['platforms'] ?? []) as $p): ?>
            <article class="card">
              <?php if (!empty($p['tag'])): ?>
                <div class="card-tag"><?= st_e($p['tag']) ?></div>
              <?php endif; ?>
              <h3><?= st_e($p['title'] ?? '') ?></h3>
              <p><?= st_e($p['desc'] ?? '') ?></p>
              <a href="<?= st_e($p['url'] ?? '#') ?>" class="card-link"><?= st_e($p['link_text'] ?? ($p['url'] ?? '')) ?></a>
            </article>
          <?php endforeach; ?>
        </div>
      </div>
    </section>

    <section id="hakkimizda" class="section section-alt">
      <div class="container about-grid">
        <div>
          <h2><?= st_e($cfg['about_title']) ?></h2>
          <p><?= st_e($cfg['about_p1']) ?></p>
          <p><?= st_e($cfg['about_p2']) ?></p>
        </div>
        <div class="stats-box">
          <div class="stat">
            <strong>Yüksek Kalite</strong>
            <span>EXIF ve konum/model bilgili fotoğraf arşivciliği</span>
          </div>
          <div class="stat">
            <strong>Çoklu Platform</strong>
            <span>Forum, galeri ve editoryal portfolyo tek ekosistemde</span>
          </div>
          <div class="stat">
            <strong>Bağımsız Topluluk</strong>
            <span>Ulaşım ve ağır vasıta meraklıları için açık paylaşım</span>
          </div>
        </div>
      </div>
    </section>

    <section id="iletisim" class="section">
      <div class="container">
        <div class="section-head">
          <h2>Bize Ulaşın ve Takip Edin</h2>
          <p>İş birliği, telif bildirimleri veya topluluk soruları için e-posta ve sosyal medya kanallarımızdan ulaşabilirsiniz.</p>
        </div>

        <div class="social-grid">
          <?php if (!empty($cfg['contact_email'])): ?>
            <a href="mailto:<?= st_e($cfg['contact_email']) ?>" class="social-pill">E-posta: <?= st_e($cfg['contact_email']) ?></a>
          <?php endif; ?>
          <?php foreach (($cfg['socials'] ?? []) as $s): ?>
            <?php if (!empty($s['label']) && !empty($s['url'])): ?>
              <a href="<?= st_e($s['url']) ?>" target="_blank" rel="noopener noreferrer" class="social-pill"><?= st_e($s['label']) ?></a>
            <?php endif; ?>
          <?php endforeach; ?>
        </div>
      </div>
    </section>
  </main>

  <footer class="footer">
    <div class="container footer-inner">
      <div class="footer-links">
        <?php foreach (($cfg['footer_links'] ?? []) as $fl): ?>
          <?php if (!empty($fl['label']) && !empty($fl['url'])): ?>
            <a href="<?= st_e($fl['url']) ?>"><?= st_e($fl['label']) ?></a>
          <?php endif; ?>
        <?php endforeach; ?>
      </div>
      <div class="footer-copy"><?= st_e($cfg['footer_copy']) ?></div>
    </div>
  </footer>
</body>
</html>
