import { parseArchivePath } from './planner';

/**
 * Framio Asistan Hızlı Arama İndeksi (framio-drive/findex.rs esinli).
 * Taranan yerel ve Google Drive dosyalarını IndexedDB'de hafif bir indeks olarak saklar;
 * plaka, marka, model, yıl ve bölüm aramalarını milisaniyeler içinde döndürür.
 */
const DB_NAME = 'framio_assistant_findex_v1';
const STORE = 'files';

function openDb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return resolve(null);
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const norm = (s) =>
  String(s || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıöşü]/g, (c) => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' })[c])
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export async function indexFiles(list) {
  if (!Array.isArray(list) || !list.length) return 0;
  try {
    const db = await openDb();
    if (!db) return 0;
    const tx = db.transaction(STORE, 'readwrite');
    const st = tx.objectStore(STORE);
    const now = Date.now();
    let count = 0;
    for (const c of list) {
      if (!c || !c.name) continue;
      const key = (c.source || 'local') + '|' + (c.id || c.path || c.name);
      const parsed = parseArchivePath(c.path || '', c.name) || {};
      st.put({
        key,
        id: c.id || null,
        name: c.name,
        path: c.path || '',
        source: c.source || 'local',
        brand: parsed.brand || '',
        model: parsed.model || '',
        company: parsed.company || '',
        plate: parsed.plate || '',
        year: parsed.year || '',
        section: parsed.section || '',
        location: parsed.location || '',
        haystack: norm([c.name, c.path, parsed.brand, parsed.model, parsed.company, parsed.plate, parsed.year, parsed.location].join(' ')),
        updatedAt: now,
      });
      count++;
    }
    await new Promise((res, rej) => {
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
    return count;
  } catch (e) {
    return 0;
  }
}

export async function searchIndex({ query = '', brand = '', model = '', plate = '', year = '', section = '', limit = 50 } = {}) {
  try {
    const db = await openDb();
    if (!db) return [];
    const tx = db.transaction(STORE, 'readonly');
    const st = tx.objectStore(STORE);
    const all = await new Promise((res, rej) => {
      const r = st.getAll();
      r.onsuccess = () => res(r.result || []);
      r.onerror = () => rej(r.error);
    });
    const tokens = norm([query, brand, model, plate, year, section].filter(Boolean).join(' '))
      .split(' ')
      .filter((w) => w.length > 1);
    const out = [];
    for (const row of all) {
      if (tokens.length && !tokens.every((w) => row.haystack.includes(w))) continue;
      out.push(row);
      if (out.length >= limit) break;
    }
    return out;
  } catch (e) {
    return [];
  }
}

export async function indexStats() {
  try {
    const db = await openDb();
    if (!db) return { count: 0 };
    const tx = db.transaction(STORE, 'readonly');
    const count = await new Promise((res) => {
      const r = tx.objectStore(STORE).count();
      r.onsuccess = () => res(r.result || 0);
      r.onerror = () => res(0);
    });
    return { count };
  } catch (e) {
    return { count: 0 };
  }
}
