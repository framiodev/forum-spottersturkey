/**
 * Künye satırlarını alanlara ayırır (firma, plaka, model, çekim yeri, hat). Mesajın metni hiç değişmez: bilinmeyen satır
 * da kendi satırı olarak görünür. Forumdaki düzen: "Firma | Plaka", "Marka model", "Yer / 'yıl".
 */
const FIELDS = {
  company: { label: 'Firma', icon: 'far fa-building' },
  plate: { label: 'Plaka', icon: 'fas fa-hashtag' },
  model: { label: 'Model', icon: 'fas fa-bus' },
  place: { label: 'Çekim yeri', icon: 'fas fa-map-marker-alt' },
  year: { label: 'Çekim yılı', icon: 'far fa-calendar' },
  route: { label: 'Hat', icon: 'fas fa-route' },
  info: { label: 'Bilgi', icon: 'fas fa-info' },
};

const LIST = 'ul, .framio-kunye-card';
const BRAND = /^(mercedes|man\b|temsa|setra|neoplan|volvo|scania|ford|renault|daf\b|iveco|bmc|otokar|[ıi]suzu|karsan|[ıi]rizar|vdl|mitsubishi|güleryüz|tırsan|krone|schmitz|bozankaya|akia|solaris|van hool|bova|magirus|tezeller|anadolu)/i;
const PLATE = /^(\d{2}\s?[A-ZÇĞİÖŞÜ]{1,4}\s?\d{2,5}|\[[A-Z]{1,3}\]\s*[\w\- ]+)$/;
const DATED = /[/|]\s*(['’‘`]\s?\d{2}|(19|20)\d{2})$/;
const TRIVIA = /^\s*(?:(?:📷)?\s*Fotoğraf[\d,\s]*·\s*)?(t\s*r\s*[ıiİI]\s*v\s*[ıiİI]\s*a|merakl[ıi]s[ıi]na)/i;

/** @returns {string[]} satırın alanları: tek ya da ("Firma | Plaka") iki */
function classify(line, i, total, used) {
  if (DATED.test(line)) return ['place'];
  const [a, b] = line.split('|').map((s) => s.trim());
  if (b) {
    if (PLATE.test(b)) return ['company', 'plate'];
    if (/^\d{2,3}[A-ZÇĞİÖŞÜ]{0,3}$/.test(a)) return ['route'];
    return i === 0 ? ['company', 'plate'] : ['info'];
  }
  if (PLATE.test(line)) return ['plate'];
  if (BRAND.test(line) && !used.includes('model')) return ['model'];
  if (i === 0 && total > 2) return ['company'];
  if (!used.includes('model')) return ['model'];
  return [i === total - 1 && !used.includes('place') ? 'place' : 'info'];
}

const textOf = (el) => el.textContent.replace(/\s+/g, ' ').trim();

/** Fotoğraf künyesi mi? Rehber mesajlarındaki uzun listeler değil. */
function isKunye(list) {
  const items = Array.from(list.querySelectorAll('li'));
  return items.length > 0 && items.length <= 6 && items.every((li) => textOf(li).length <= 90) && items.some((li) => DATED.test(textOf(li)) || textOf(li).includes('|') || BRAND.test(textOf(li)));
}

const itemsOf = (list) => {
  const items = Array.from(list.querySelectorAll('li')).filter((li) => textOf(li));
  const used = [];
  return items.map((li, i) => {
    const keys = classify(textOf(li), i, items.length, used);
    used.push(...keys);
    return { li, keys };
  });
};

/** Büyük görünüm: [{ key, label, icon, value }] */
export function kunyeFields(list) {
  const out = [];
  itemsOf(list).forEach(({ li, keys }) => {
    const text = textOf(li);
    const parts = keys.length > 1 ? [text.slice(0, text.indexOf('|')), text.slice(text.indexOf('|') + 1)] : [text];
    // Tekrar yazılan bilgi bir kez
    parts.forEach((value, i) => value.trim() && !out.some((f) => f.key === keys[i] && f.value === value.trim()) && out.push({ key: keys[i], ...FIELDS[keys[i]], value: value.trim() }));
  });
  return out;
}

function cell(key, content) {
  const el = document.createElement('span');
  el.className = 'Kunye-cell is-' + key;
  el.dataset.label = FIELDS[key].label;
  el.innerHTML = '<i class="icon ' + FIELDS[key].icon + '" aria-hidden="true"></i>';
  const value = document.createElement('span');
  value.className = 'Kunye-value';
  value.appendChild(content);
  el.appendChild(value);
  return el;
}

function cut(li, end) {
  const range = document.createRange();
  range.setStart(li, 0);
  if (end) range.setEnd(end.node, end.offset);
  else range.setEnd(li, li.childNodes.length);
  return range.extractContents();
}

/** Satırı ikiye bölen işaretin yeri: firmada ilk "|", yer ve yılda son "/" ya da "|" */
function markIn(li, last) {
  const walker = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
  let found = null;
  while (walker.nextNode()) {
    const text = walker.currentNode.nodeValue;
    const offset = last ? Math.max(text.lastIndexOf('/'), text.lastIndexOf('|')) : text.indexOf('|');
    if (offset < 0) continue;
    found = { node: walker.currentNode, offset };
    if (!last) break;
  }
  return found;
}

/** Mesajın içindeki liste yerinde alanlara ayrılır; aradaki işaret metinde kalır (kopyalama, başlık ve paylaşım aynı metni okur) */
function decorateList(list) {
  if (list.classList.contains('Kunye') || !isKunye(list)) return;
  itemsOf(list).forEach(({ li, keys }) => {
    const dated = keys[0] === 'place' && DATED.exec(textOf(li));
    if (dated) keys = ['place', 'year'];
    const bar = keys.length > 1 ? markIn(li, dated) : null;
    if (!bar) {
      li.appendChild(cell(keys[0], cut(li)));
      return;
    }
    const first = cut(li, bar);
    const next = markIn(li, dated);
    const mark = cut(li, { node: next.node, offset: next.offset + 1 });
    const rest = cut(li);
    const hidden = document.createElement('span');
    hidden.className = 'Kunye-bar';
    hidden.appendChild(mark);
    const second = cell(keys[1], rest);
    li.append(cell(keys[0], first), hidden, second);
  });
  list.classList.add('Kunye');
  // İki plaka yazılmışsa telefonda firmanın altında kendi satırına geçer (phone.less)
  list.querySelectorAll('.Kunye-cell.is-plate').forEach((el) => textOf(el).length > 12 && el.classList.add('is-wide'));

  // Aynı bilgi yeniden yazılmışsa (iki kez firma, her modelin altında aynı yer) ekranda bir kez görünür; farklıysa ek satır olur
  const seen = {};
  list.querySelectorAll('.Kunye-cell').forEach((el) => {
    const key = el.className.split('is-')[1].trim();
    if (key === 'info' || key === 'route') return;
    const text = textOf(el);
    if (seen[key] === undefined) seen[key] = text;
    else el.className = 'Kunye-cell ' + (seen[key] === text ? 'is-repeat' : 'is-info');
  });
}

/** Başlık yazının içindeyse ("T R I V I A: Yurt içi…") metin sırası bozulmadan öne alınır */
function liftTriviaHead(quote) {
  const walker = document.createTreeWalker(quote, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.nodeValue.trim()) continue;
    const match = /^\s*T\s*R\s*[Iİ]\s*V\s*[Iİ]\s*A\s*:?\s*/i.exec(node.nodeValue);
    if (!match) return null;
    const head = document.createElement('span');
    head.textContent = match[0];
    node.nodeValue = node.nodeValue.slice(match[0].length);
    (quote.querySelector(':scope > div') || quote).prepend(head);
    return head;
  }
  return null;
}

/** Trivia: başlıklı, uzunsa açılır metin. Kısa alıntılar fotoğrafçının notu. */
export function decorateQuotes(root) {
  root.querySelectorAll(':scope > blockquote.uncited').forEach((quote) => {
    if (quote.classList.contains('Trivia') || quote.classList.contains('PhotoNote')) return;
    if (!TRIVIA.test(quote.textContent)) {
      quote.classList.add('PhotoNote');
      return;
    }
    quote.classList.add('Trivia');
    // Eski mesajlarda "Meraklısına Info" başlıklı alıntının içinde ikinci bir TRIVIA alıntısı durur: tek kart olur
    quote.querySelectorAll('blockquote.uncited').forEach((inner) => {
      if (TRIVIA.test(inner.textContent)) inner.replaceWith(...(inner.querySelector(':scope > div') || inner).childNodes);
    });
    // Eski mesajlarda başlık yazıyla aynı paragraftadır: "T R I V I A: …"
    const heads = Array.from(quote.querySelectorAll('p, b, strong, h1, h2, h3, h4')).filter((el) => TRIVIA.test(el.textContent) && textOf(el).length < 60);
    let head = heads[0];
    heads.slice(1).forEach((el) => !head.contains(el) && el.remove());
    if (!head) head = liftTriviaHead(quote);
    if (head) {
      head.classList.add('Trivia-head');
      head.dataset.label = 'T R I V I A';
    }
    if (quote.textContent.length > 620) {
      quote.classList.add('is-folded');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'Trivia-more';
      button.setAttribute('aria-label', 'Devamını oku');
      button.addEventListener('click', () => {
        const folded = quote.classList.toggle('is-folded');
        button.setAttribute('aria-label', folded ? 'Devamını oku' : 'Daralt');
      });
      quote.appendChild(button);
    }
  });
}

/** Fotoğraf: yeni yükleme sisteminin kutusu ya da eski mesajlarda paragraf içindeki görsel */
const isPhoto = (el) => el.matches('.framio-image-container, img:not(.emoji)') || (el.matches('p') && !!el.querySelector('img:not(.emoji)'));

/**
 * Alt metninde "[GR]" gibi yabancı plaka geçen görsel etiketi erken kapanır, kalanı yazı olarak dökülür:
 * NIT-9844 - Setra S 415 HD"] NIT-9844 - …
 */
const isLeftover = (el) => el.matches('p') && !el.children.length && /"\]\s*$/.test(el.textContent);

/** Liste bir fotoğrafın altında mı? Araya kısa bir satır girebilir; rehberdeki kural listeleri fotoğrafa bağlı değildir. */
function followsPhoto(list) {
  for (let el = list.previousElementSibling; el; el = el.previousElementSibling) {
    if (isPhoto(el)) return true;
    if (textOf(el).length > 80 && !el.matches('.Kunye') && !isLeftover(el)) return false;
  }
  return false;
}

/** Fotoğraflı mesajın gövdesi (tartışma, Akış, profil) */
export default function decoratePost(body) {
  if (!body || !Array.from(body.children).some(isPhoto)) return;
  Array.from(body.children).forEach((el) => isLeftover(el) && el.classList.add('Kunye-leftover'));
  body.querySelectorAll(':scope > ul, :scope > .framio-kunye-card').forEach((list) => {
    if (!list.classList.contains('Kunye') && followsPhoto(list)) decorateList(list);
  });
  decorateQuotes(body);
}

/** Mesajda Trivia ya da "Meraklısına" bölümü var mı */
export function hasTrivia(html) {
  const box = document.createElement('div');
  box.innerHTML = html || '';
  return Array.from(box.querySelectorAll('blockquote')).some((q) => TRIVIA.test(q.textContent));
}

/**
 * Büyük görünüm için gösterilen fotoğrafın künyesi.
 * Her fotoğrafın ayrı künyesi olabilir: fotoğraftan sonra, sıradaki fotoğraftan önce gelen liste onundur.
 *
 * @param urls gösterilen fotoğrafın adresleri (küçük, büyük, özgün)
 */
export function splitPost(html, urls) {
  const box = document.createElement('div');
  box.innerHTML = html || '';
  const stem = (url) => {
    const file = String(url || '').split('?')[0].split('/').pop().replace(/^thumb_/, '');
    try {
      return decodeURIComponent(file);
    } catch (e) {
      return file;
    }
  };
  const lists = Array.from(box.querySelectorAll(LIST)).filter((l) => !l.parentElement.closest(LIST) && isKunye(l));
  let list = lists[0];
  if (lists.length > 1) {
    const names = urls.filter(Boolean).map(stem);
    const img = Array.from(box.querySelectorAll('img')).find((i) => names.includes(stem(i.getAttribute('src'))));
    if (img) list = lists.find((l) => img.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING) || list;
  }
  const fields = list ? kunyeFields(list) : [];
  return { fields };
}
