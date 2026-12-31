import app from 'flarum/forum/app';

/**
 * Firma ve çekim yeri adları: paneldeki liste ile forumda daha önce yazılmış adlar. Sayfa açıkken bir kez indirilir,
 * arama tarayıcıda yapılır; yanıt gelmezse alanlar düz yazı kutusu olarak çalışır.
 * Her öneri: { value, note, count, short, area }; area: il ya da ilçe; short: merkez ilçe, künyede yalnız ili yazılır.
 */
export const names = { company: [], place: [] };
let request = null;
let index = null;

export function loadNames() {
  if (request || !app.session.user) return;
  request = Promise.all(Object.keys(names).map((type) =>
    app.request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio-media/names', params: { type }, errorHandler: () => {} })
      .then((res) => {
        names[type] = (res.data || []).map(([value, note, count, short, area]) => ({ value, note, count, short: !!short, area: !!area }));
        index = null;
      })
      .catch(() => { request = null; })
  )).then(() => m.redraw());
}

const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
export const fold = (s) =>
  String(s || '').toLocaleLowerCase('tr').replace(/\u0307/g, '').replace(/[çğıöşüâîû]/g, (c) => FOLD[c]).replace(/[^a-z0-9]+/g, ' ').trim();

/** "Polatlı - Ankara" → ["Polatlı", "Ankara"]; il yazılmamışsa ikinci parça boştur */
const split = (text) => {
  const parts = String(text || '').split(/\s+[-–]\s+|\s*,\s*/).map((x) => x.trim()).filter(Boolean);
  return parts.length > 1 ? [parts.slice(0, -1).join(' - '), parts[parts.length - 1]] : [parts[0] || '', ''];
};

function places() {
  if (index) return index;
  index = { full: new Map(), first: new Map() };
  names.place.forEach((p) => {
    index.full.set(fold(p.value), p);
    const [place, city] = split(p.value);
    if (!city) return;
    const k = fold(place);
    index.first.set(k, (index.first.get(k) || []).concat(p));
  });
  return index;
}

/** Yol numarası: "O-31", "D-100", "E-80" */
const isRoad = (text) => /^[OED]-?\d+\b/i.test(text);

const cityLists = {};
/** Bir ilin şehir içi çekim yerleri (semt, istasyon, iskele, meydan, garaj); ilk istekte indirilir, gelince ekran yenilenir */
export function cityPlaces(city) {
  if (!city) return [];
  if (!cityLists[city]) {
    cityLists[city] = [];
    app.request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio-media/names', params: { type: 'cityplace', city }, errorHandler: () => {} })
      .then((res) => { cityLists[city] = (res.data || []).map(([value, note, count]) => ({ value, note, count, label: split(value)[0] })); m.redraw(); })
      .catch(() => {});
  }
  return cityLists[city];
}

/** "Sıhhiye - Ankara" → "Ankara"; tek parçaysa kendisi */
export const placeCity = (text) => split(text)[1] || split(text)[0];

/** Şehir içi künyede çekim yeri: il yazılmamışsa eklenir ("Kadıköy" → "Kadıköy - İstanbul"), yer boşsa yalnız il */
export function cityKunyePlace(text, city) {
  const raw = String(text || '').trim();
  if (!city) return raw;
  if (!raw) return city;
  if (isRoad(raw) || split(raw)[1] || fold(raw) === fold(city)) return raw;
  const known = cityPlaces(city).find((p) => fold(p.value) === fold(raw + ' ' + city));
  return known ? known.value : `${raw} - ${city}`;
}

/**
 * Künyeye yazılacak çekim yeri: merkez ilçede yalnız il ("Çankaya - Ankara" → "Ankara"),
 * uzak ilçe, terminal, tesis ve bayide tamamı ("Polatlı - Ankara"). İl yazılmamış ilçeye ("Polatlı") ili eklenir.
 * Liste inmemişse ya da yazılan tanınmıyorsa null döner.
 */
export function kunyePlace(text) {
  const raw = String(text || '').trim();
  if (!raw || !names.place.length) return null;
  if (isRoad(raw)) return raw;
  const { full, first } = places();
  const [place, city] = split(raw);
  const known = full.get(fold(raw)) || (city && full.get(fold(place + ' ' + city)));
  if (known) return known.short ? split(known.value)[1] || known.value : known.value;
  if (city) return null;
  const same = first.get(fold(raw)) || [];
  if (same.length !== 1) return null; // tanınmıyor ya da birden çok ilde var ("Gölbaşı")
  return same[0].short ? split(same[0].value)[1] : same[0].value;
}

/** Haritadaki noktanın adresinden (Nominatim) listedeki ilçe: "Polatlı - Ankara"; bulunamazsa yalnız il */
export function placeFromAddress(address, province) {
  const { full } = places();
  const hit = Object.values(address || {}).map((v) => full.get(fold(v + ' ' + province))).find(Boolean);
  return hit ? hit.value : province;
}

/**
 * Haritadan gelen yer, yazılmış olanın yerine geçsin mi? Aynı ilde daha ayrıntılı bir ad yazılmışsa
 * ("SÇ Park Zafer Tesisleri - Afyonkarahisar") o kalır.
 */
export function mergePlace(current, picked) {
  const [place, city] = split(current);
  const target = split(picked)[1] || picked;
  if (!place || !city || fold(city) !== fold(target)) return picked;
  const known = places().full.get(fold(place + ' ' + city));
  return known && known.area ? picked : current;
}
