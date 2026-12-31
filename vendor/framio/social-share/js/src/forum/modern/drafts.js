/** Yarım kalan hikâyeler tarayıcıda (IndexedDB) saklanır: cihazdan eklenen fotoğraflar da taslakla birlikte durur */
const KEEP = 30 * 24 * 3600 * 1000;

const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('framio-hikaye', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('drafts');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});

const run = async (mode, fn) => {
  const db = await open();
  try {
    return await new Promise((ok, no) => {
      const t = db.transaction('drafts', mode);
      const r = fn(t.objectStore('drafts'));
      t.oncomplete = () => ok(r.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  } finally { db.close(); }
};

export const saveDraft = (key, value) => run('readwrite', (s) => s.put({ ...value, at: Date.now() }, key));
export const dropDraft = (key) => run('readwrite', (s) => s.delete(key)).catch(() => {});
export const loadDraft = (key) => run('readonly', (s) => s.get(key)).then((d) => (d && Date.now() - d.at < KEEP ? d : null)).catch(() => null);
