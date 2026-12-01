import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const plannerPath = path.resolve(__dirname, '../js/src/forum/assistant/planner.js');
const plannerSrc = fs.readFileSync(plannerPath, 'utf8').replace(/export /g, '');
const fn = new Function(`${plannerSrc}; return { parseArchivePath, plateKey, isAny, isYes };`);
const { parseArchivePath, plateKey, isAny, isYes } = fn();

const cases = [
  {
    name: 'Ankara AŞTİ Mercedes-Benz Travego 16 SHD',
    path: "Drive'ım/Medya/Fotoğraflar/Ulaşım Araçları/Karayolu/Otobüs/2026/Şehirler/Ankara/Şehirlerarası Otobüsler/AŞTİ Otogar/Otogar İçi/Peron Çıkışı/Mercedes-Benz/Travego/Yeni Kasa/16 SHD/Pamukkale/06 FTA 598/IMG_1234.JPG",
    file: 'IMG_1234.JPG',
    expect: { year: '2026', brand: 'Mercedes-Benz', model: 'Travego 16 SHD', company: 'Pamukkale', plate: '06 FTA 598', location: 'AŞTİ Otogar, Ankara', note: 'Yeni Kasa' },
  },
  {
    name: 'Antalya Tourismo 16 RHD',
    path: 'Medya/Fotoğraflar/Ulaşım Araçları/Karayolu/Otobüs/2026/Şehirler/Antalya/Şehirlerarası Otobüsler/Antalya-Konya Yolu/Havalimanı Önü/Mercedes-Benz/Tourismo/Yeni Kasa/16 RHD/Özkaymak/42 AFV 361/42 AFV 361.jpg',
    file: '42 AFV 361.jpg',
    expect: { year: '2026', brand: 'Mercedes-Benz', model: 'Tourismo 16 RHD', company: 'Özkaymak', plate: '42 AFV 361', location: 'Antalya-Konya Yolu' },
  },
  {
    name: 'İstanbul Esenler Setra S 516 HDH',
    path: '2025/Şehirler/İstanbul/Şehirlerarası Otobüsler/Esenler Otogarı/Setra/S 516 HDH/Metro Turizm/34 ABC 123/foto.webp',
    file: 'foto.webp',
    expect: { year: '2025', brand: 'Setra', model: 'S 516 HDH', company: 'Metro Turizm', plate: '34 ABC 123', location: 'Esenler Otogarı, İstanbul' },
  },
  {
    name: 'Düzensiz klasörde dosya adından plaka',
    path: 'Ulaşım Arşiv Deneme/35 CYL 783-13.jpg',
    file: '35 CYL 783-13.jpg',
    expect: { plate: '35 CYL 783' },
  },
];

let passed = 0;
for (const tc of cases) {
  const got = parseArchivePath(tc.path, tc.file);
  for (const [k, v] of Object.entries(tc.expect)) {
    assert.equal(got[k], v, `${tc.name} → ${k}: expected "${v}", got "${got[k]}"`);
  }
  passed++;
  console.log(`PASS: ${tc.name}`);
}

assert.equal(plateKey('06 FTA 598-2.jpg'), '06FTA598');
assert.equal(isAny('fark etmez'), true);
assert.equal(isYes('evet başla'), true);
console.log(`\nAll ${passed + 3} assistant eval checks passed!`);
