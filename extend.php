<?php

/*
 * Flarum Gelişmiş SEO - Post Bazlı Dinamik Alt Etiketi
 * Her gönderiyi ayrı tarar ve o gönderideki listelerden (Firma, Plaka) veri çeker.
 */

use Flarum\Extend;
use Flarum\Frontend\Document;

// Bütün eklentilerin stilleri tek dosyada derlenir ve 512 MB'a sığmaz: önbellek temizlenince ya da görünüm ayarı kaydedilince
// derleme yarıda kalıyordu. Yalnız üst sınırdır, kullanılmadıkça yer kaplamaz.
if (($limit = ini_parse_quantity((string) ini_get('memory_limit'))) > 0 && $limit < 1536 * 1024 * 1024) {
    @ini_set('memory_limit', '1536M');
}

$autoDismissAlerts = function (Document $document) {
    $document->head[] = '
        <style>
            .AlertManager-alert {
                transition: opacity 0.6s ease, transform 0.6s ease;
            }
            .AlertManager-alert.AlertManager-alert--fading {
                opacity: 0 !important;
                transform: translateY(8px);
                pointer-events: none;
            }
        </style>';

    $document->foot[] = '
        <script>
        (function() {
            var DISPLAY_MS = 5500;
            var FADE_MS = 600;

            function scheduleAlert(alertEl) {
                if (!alertEl || alertEl.dataset.autoDismissBound) return;
                var dismissBtn = alertEl.querySelector(".Alert-dismiss");
                if (!dismissBtn) return;

                alertEl.dataset.autoDismissBound = "1";

                setTimeout(function() {
                    if (!document.body.contains(alertEl)) return;
                    alertEl.classList.add("AlertManager-alert--fading");

                    setTimeout(function() {
                        if (!document.body.contains(alertEl)) return;
                        var btn = alertEl.querySelector(".Alert-dismiss");
                        if (btn) {
                            btn.click();
                        } else {
                            alertEl.remove();
                        }
                    }, FADE_MS);
                }, DISPLAY_MS);
            }

            function scanAlerts() {
                document.querySelectorAll(".AlertManager-alert").forEach(scheduleAlert);
            }

            function init() {
                scanAlerts();
                var observer = new MutationObserver(function(mutations) {
                    for (var i = 0; i < mutations.length; i++) {
                        if (mutations[i].addedNodes.length) {
                            scanAlerts();
                            break;
                        }
                    }
                });
                observer.observe(document.body, { childList: true, subtree: true });
            }

            if (document.readyState === "loading") {
                document.addEventListener("DOMContentLoaded", init);
            } else {
                init();
            }
        })();
        </script>';
};

return [
    new Extend\Locales(__DIR__.'/vendor/framio/engagement/modules/who-read/resources/locale'),

    (new Extend\Frontend('admin'))
        ->content($autoDismissAlerts),

    (new Extend\Frontend('forum'))
        ->content($autoDismissAlerts)
        ->content(function (Document $document) {
            $document->foot[] = '
                <script>
                document.addEventListener("DOMContentLoaded", function() {
                    
                    function advancedAutoAltTags() {
                        // 1. Sayfa Başlığını Yedek Olarak Al (Eğer kullanıcı bilgi girmemişse bunu kullanacağız)
                        var globalTitleEl = document.querySelector(".Hero-titleContents h1");
                        var globalTitle = globalTitleEl ? globalTitleEl.innerText.trim() : "Spotters Turkey";

                        // 2. Sayfadaki TÜM gönderileri (Post-body) tek tek gez
                        var posts = document.querySelectorAll(".Post-body");

                        posts.forEach(function(post) {
                            // A. Bu gönderinin içindeki resimleri bul
                            var images = post.querySelectorAll("img");
                            if (images.length === 0) return; // Resim yoksa geç

                            // B. Bu gönderinin içindeki BİLGİ LİSTESİNİ (ul li) bul
                            // Sizin forum yapınızda bilgiler <ul><li>...</li></ul> içinde duruyor.
                            var listItems = post.querySelectorAll("ul li");
                            var specificText = "";

                            if (listItems.length > 0) {
                                // Listeleri topla: "Firma | Plaka" + "Model" + "Konum"
                                listItems.forEach(function(li) {
                                    specificText += li.innerText + " ";
                                });
                                
                                // Temizlik Yap: | işaretini, gereksiz boşlukları ve tireleri temizle
                                // Örnek Çıktı: "Malatya Beydağı Turizm 44 AER 444 Mercedes-Benz Travego 16 SHD"
                                specificText = specificText.replace(/\|/g, "").replace(/\//g, "").replace(/\s+/g, " ").trim();
                            }

                            // C. Eğer liste yoksa veya boşsa, genel Sayfa Başlığını kullan
                            var finalAltText = (specificText.length > 5) ? specificText : globalTitle + " - Detay";

                            // D. Bu gönderideki resimlere etiketi bas
                            images.forEach(function(img) {
                                // Sadece boş olanlara veya otomatik doldurduklarımıza işlem yap
                                if (!img.alt || img.alt === "" || img.alt.includes("Detay")) {
                                    img.alt = finalAltText;
                                    img.title = finalAltText;
                                }
                            });
                        });
                    }

                    // Flarum SPA olduğu için sayfa değişimlerini ve yeni yüklenen postları izle
                    const observer = new MutationObserver(function(mutations) {
                        // Performans için sürekli çalıştırma, sadece node eklendiğinde çalıştır
                        var shouldRun = false;
                        mutations.forEach(function(mutation) {
                            if (mutation.addedNodes.length) shouldRun = true;
                        });
                        
                        if (shouldRun) {
                            advancedAutoAltTags();
                        }
                    });

                    // Gözlemciyi başlat
                    observer.observe(document.body, { childList: true, subtree: true });

                    // İlk yüklemede çalıştır
                    setTimeout(advancedAutoAltTags, 500);
                });
                </script>';
        })
];