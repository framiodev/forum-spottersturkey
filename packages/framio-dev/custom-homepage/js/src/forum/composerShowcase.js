import app from 'flarum/forum/app';
import { extend, override } from 'flarum/common/extend';
import Button from 'flarum/common/components/Button';
import Avatar from 'flarum/common/components/Avatar';
import ComposerState from 'flarum/forum/states/ComposerState';
import DiscussionControls from 'flarum/forum/utils/DiscussionControls';
import { split, join, groupsOf, fromGroups, kunyeLines } from './utils/composerParts';
import { isShowcase } from './utils/newDesign';

const TOPIC = 'flarum/forum/components/DiscussionComposer';
const REPLY = 'flarum/forum/components/ReplyComposer';
const EDIT = 'flarum/forum/components/EditPostComposer';
const REPLY_HEIGHT = 372;
const REPLY_HEIGHT_PHOTOS = 500;
const TOPIC_HEIGHT = 640;

/** 'topic' | 'quick' (üst menüdeki İçerik Paylaş) | 'reply' | 'edit'; öbür yazma ekranları (blog) kendi görünümünde kalır */
function kindOf(composer) {
  if (!composer || !composer.body || !composer.body.componentClass || !isShowcase()) return null;
  if (composer.body.componentClass.isQuickShareComposer) return 'quick';
  if (composer.bodyMatches(TOPIC)) return 'topic';
  if (composer.bodyMatches(REPLY)) return 'reply';
  return composer.bodyMatches(EDIT) ? 'edit' : null;
}

/**
 * Yazma ekranının metin parçaları. Ekran açılırken, var olan metin (düzenleme, taslak) yerleştikten sonra belirlenir ve
 * kapanana kadar aynı kalır (pencere daralsa da). Öncesinde null: pencere, metin gelmeden bir kez çizilir.
 */
const opened = new WeakMap();
const partsOf = (composer) => (composer && composer.body && opened.get(composer.body)) || null;

/** Ortada açılanlar */
const isCentered = (kind) => kind === 'topic' || kind === 'quick';

function store(composer, parts) {
  composer.fields.content(join(parts));
  m.redraw();
}

const upload = (parts) => parts.editor && parts.editor._framioUploadBtn;

function pickPhotos(parts, anchor) {
  // Bağlı Drive'ı olan üyeye kaynak bu düğmenin yanında sorulur
  if (upload(parts) && upload(parts).choose) {
    upload(parts).choose(anchor);
    return;
  }
  const button = upload(parts) && upload(parts).element;
  if (button) (button.matches('button') ? button : button.querySelector('button')).click();
}

function dropPhotos(parts, e) {
  const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []).filter((f) => f.type.startsWith('image/'));
  parts.over = false;
  if (!files.length || !upload(parts) || upload(parts).loading) return;
  e.preventDefault();
  upload(parts).process({ target: { files, value: '' } });
}

/** Üstüne fotoğraf sürüklenebilen alan */
const dropzone = (parts) => ({
  ondragover: (e) => {
    // Yazının kendisi de sürüklenebilir: yalnız dosyalar
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('Files')) {
      e.redraw = false;
      return;
    }
    e.preventDefault();
    e.redraw = !parts.over;
    parts.over = true;
  },
  ondragleave: (e) => {
    if (e.currentTarget.contains(e.relatedTarget)) e.redraw = false;
    else parts.over = false;
  },
  ondrop: (e) => dropPhotos(parts, e),
});

const thumb = (url) => (/^https?:\/\/img\./.test(url) ? url.split('?')[0] + '?w=480' : url);
const escape = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** Künye penceresi (upload-exif) kayıtlı mesaj bekler: yazılmakta olan grup ona mesaj gibi gösterilir */
function editKunye(composer, parts, groups, index) {
  const g = groups[index];
  if (!window.FramioKunyeEdit) return;
  const { selectedDiscussion } = parts.body; // hızlı paylaşımda seçilen konu
  const discussion = selectedDiscussion || composer.body.attrs.discussion || (composer.body.attrs.post && composer.body.attrs.post.discussion());
  window.FramioKunyeEdit({
    id: () => null,
    discussion: () => discussion || false,
    content: () => fromGroups([{ ...g, extra: [] }]),
    contentHtml: () => g.images.map((i) => `<div class="framio-image-container" data-id="${escape(i.id)}"><img src="${escape(thumb(i.url))}"></div>`).join(''),
    save: ({ content }) => {
      const next = split(content);
      const [changed] = groupsOf(next.photos);
      if (changed) {
        // Grup hâlâ aynı yerdeyse künyesi değişir; pencere açıkken silindiyse hiçbir şey yapılmaz
        const now = groupsOf(parts.photos);
        const at = now.findIndex((x) => x.images[0] && x.images[0].raw === g.images[0].raw);
        if (at >= 0) {
          now[at].kunye = changed.kunye;
          parts.photos = fromGroups(now);
        }
      }
      // Pencerede eklenen "Meraklısına Info" yazının parçasıdır
      if (next.rest.trim() && parts.driver) parts.driver.insertAt(parts.rest.length, (parts.rest.trim() ? '\n\n' : '') + next.rest);
      store(composer, parts);
      return Promise.resolve();
    },
  });
}

function photoStrip(composer, parts, kind) {
  const groups = groupsOf(parts.photos);
  const button = upload(parts);
  const busy = button && button.loading;
  if (!groups.length && !isCentered(kind) && !busy && !parts.over) return null;

  const label = busy ? (button.progressPercent >= 100 ? 'İşleniyor' : 'Yükleniyor, %' + button.progressPercent) : groups.length ? 'Fotoğraf ekle' : 'Fotoğraflarınızı buraya bırakın ya da seçin';

  return (
    <div className={'Compose-photos' + (groups.length ? '' : ' is-empty') + (parts.over ? ' is-over' : '')}>
      {groups.flatMap((g, gi) => {
        const lines = kunyeLines(g.kunye);
        return g.images.map((image, ii) => (
          <figure key={image.id || image.url}>
            <img src={thumb(image.url)} alt="" />
            <button
              type="button"
              className="Compose-remove"
              aria-label="Fotoğrafı mesajdan çıkar"
              title="Mesajdan çıkar"
              onclick={() => {
                g.images.splice(ii, 1);
                parts.photos = fromGroups(groups);
                store(composer, parts);
              }}
            >
              <i className="fas fa-times" aria-hidden="true"></i>
            </button>
            <button type="button" className={'Compose-kunye' + (lines.length ? '' : ' is-missing')} title="Künyeyi düzenle" onclick={() => editKunye(composer, parts, groups, gi)}>
              <strong>{lines[0] || 'Künyeyi doldur'}</strong>
              <small>{lines.length ? lines.slice(1).join(', ') : 'Firma, plaka ve model'}</small>
            </button>
          </figure>
        ));
      })}
      {[
        <button key="add" type="button" className="Compose-add" disabled={busy} onclick={(e) => pickPhotos(parts, e.currentTarget)}>
          <i className={busy ? 'fas fa-spinner fa-spin' : 'fas fa-camera'} aria-hidden="true"></i>
          {label}
        </button>,
      ]}
    </div>
  );
}

/** Yanıtlanan gönderi: metnin başındaki @"üye"#p12 yerine */
function replyTarget(composer, parts) {
  const hit = parts.mention.match(/^@"([^"]+)"#p(\d+)/);
  if (!hit) return null;
  const post = app.store.getById('posts', hit[2]);
  const user = post && post.user();
  const html = (post && post.contentHtml && post.contentHtml()) || '';
  const alt = (html.match(/<img(?![^>]*\bemoji\b)[^>]*\balt="([^"]+)"/i) || [])[1];
  const text = alt ? new DOMParser().parseFromString(alt, 'text/html').body.textContent : post && post.contentPlain ? (post.contentPlain() || '').trim().slice(0, 140) : '';
  return (
    <div className="Compose-target">
      {user ? <Avatar user={user} /> : null}
      <strong>{user ? user.displayName() : hit[1]}</strong>
      <span>{text}</span>
      <button
        type="button"
        aria-label="Bu gönderiye yanıt vermekten vazgeç"
        title="Yalnızca konuya yanıt ver"
        onclick={() => {
          parts.mention = '';
          composer.body.attrs.originalContent = '';
          store(composer, parts);
        }}
      >
        <i className="fas fa-times" aria-hidden="true"></i>
      </button>
    </div>
  );
}

function place(el) {
  if (!el) return;
  const column = document.querySelector('.DiscussionPage .PostStream');
  // Tablette gönderi sütunu dar kalır: pencere ekranı kaplar
  const box = window.innerWidth > 991 && column && column.getBoundingClientRect();
  const fits = box && box.width > 300;
  const width = fits ? box.width : Math.min(760, window.innerWidth - 32);
  el.style.setProperty('--compose-left', (fits ? box.left : (window.innerWidth - width) / 2) + 'px');
  el.style.setProperty('--compose-width', width + 'px');
}

/** Yeni tasarımın yazma penceresi (768px ve üstü): konu ortada, yanıt gönderilerin altında. Görünüm: less/compose.less */
export default function installComposer() {
  // ── Metnin parçaları: düzenleyici yalnız yazıyı görür, kaydedilen metin bütündür ──
  extend('flarum/forum/components/ComposerBody', 'oninit', function () {
    if (kindOf(this.composer)) opened.set(this.composer.body, { ...split(this.composer.fields.content()), body: this });
  });

  extend('flarum/common/components/TextEditor', 'buildEditorParams', function (params) {
    const parts = partsOf(this.attrs.composer);
    if (!parts) return;
    // Açılışla düzenleyicinin kurulması arasında metin değiştiyse (taslak geri yükleme) son hali geçerlidir
    const full = this.attrs.composer.fields.content() || '';
    if (join(parts) !== full) Object.assign(parts, split(full));
    parts.editor = this;
    params.value = parts.rest;
  });

  override('flarum/common/components/TextEditor', 'oninput', function (original, value) {
    const parts = partsOf(this.attrs.composer);
    if (!parts) return original(value);
    parts.rest = value;
    original(join(parts));
  });

  extend('flarum/common/components/TextEditor', 'buildEditor', function (driver) {
    const { composer } = this.attrs;
    const parts = partsOf(composer);
    if (!parts || !driver) return;
    parts.driver = driver;
    const insert = driver.insertAtCursor.bind(driver);
    driver.insertAtCursor = (text, ...rest) => {
      const added = split(text);
      if (added.photos) {
        parts.photos = [parts.photos, added.photos].filter(Boolean).join('\n\n');
        parts.gap = '\n\n';
        store(composer, parts);
        if (!added.rest.trim()) return;
        // Fotoğrafla gelen "Meraklısına Info" alıntısı yazının sonuna, kendi paragrafına
        driver.insertAt(parts.rest.length, (parts.rest.trim() ? '\n\n' : '') + added.rest);
        return;
      } else if (added.mention && !added.rest && !parts.mention && !parts.rest.trim()) {
        parts.mention = added.mention;
        store(composer, parts);
        return;
      }
      insert(text, ...rest);
    };
  });

  extend('flarum/forum/components/ComposerBody', 'headerItems', function (items) {
    const parts = partsOf(this.composer);
    if (!parts) return;
    if (parts.mention) items.add('framio-target', replyTarget(this.composer, parts), -40);
    const strip = photoStrip(this.composer, parts, kindOf(this.composer));
    if (strip) items.add('framio-photos', strip, -50);
  });

  // ── Pencere ──
  extend('flarum/forum/components/Composer', 'view', function (vnode) {
    const kind = kindOf(this.state);
    if (!kind) {
      // Kapanırken içerik hemen gider, çekirdek boş kutuyu bir süre daha indirir: eski görünümle belirmesin
      if (this.composeClass && !this.state.body.componentClass) vnode.attrs.className += this.composeClass + ' is-closed';
      return;
    }
    this.composeClass = ' Compose Compose--' + (isCentered(kind) ? 'topic' : 'reply') + (kind === 'quick' ? ' Compose--quick' : '');
    vnode.attrs.className += this.composeClass;
    const parts = partsOf(this.state);
    if (parts) Object.assign(vnode.attrs, dropzone(parts));
  });
  extend('flarum/forum/components/Composer', ['oncreate', 'onupdate'], function () {
    if (kindOf(this.state)) place(this.element);
  });
  window.addEventListener('resize', () => place(document.querySelector('.Compose--reply')));

  override(ComposerState.prototype, 'computedHeight', function (original) {
    const kind = kindOf(this);
    const { NORMAL, HIDDEN } = ComposerState.Position;
    if (!kind || (this.position !== NORMAL && this.position !== HIDDEN)) return original();
    if (isCentered(kind)) return Math.min(TOPIC_HEIGHT, window.innerHeight - 100);
    const parts = partsOf(this);
    const least = parts && parts.photos ? Math.min(REPLY_HEIGHT_PHOTOS, window.innerHeight - 140) : REPLY_HEIGHT;
    return Math.max(least, Math.min(Number(this.height) || 0, window.innerHeight - 140));
  });

  // Yanıt okunan yerin altında açılır: çekirdek önce konunun sonuna götürür
  override(DiscussionControls, 'replyAction', function (original, goToLast, ...rest) {
    return original(goToLast && !isShowcase(), ...rest);
  });

  // ── Araçlar ──
  extend('flarum/common/components/TextEditor', 'view', function (vnode) {
    if (this.formatOpen && partsOf(this.attrs.composer)) vnode.attrs.className += ' is-formatting';
  });

  extend('flarum/common/components/TextEditor', 'toolbarItems', function (items) {
    const { composer } = this.attrs;
    const kind = composer && partsOf(composer) && kindOf(composer);
    if (!kind) return;
    items.add(
      'framio-format',
      <Button
        className={'Button Button--icon Button--link Compose-tool' + (this.formatOpen ? ' is-on' : '')}
        icon="fas fa-font"
        title="Yazı biçimi"
        aria-label="Yazı biçimi"
        aria-expanded={String(!!this.formatOpen)}
        onclick={() => (this.formatOpen = !this.formatOpen)}
      />,
      -5
    );
    // Anket: üstteki bağlantı yerine araçların sonunda
    if (this.element && this.element.closest('.ComposerBody')?.querySelector('.ComposerBody-poll')) {
      items.add(
        'framio-poll',
        <Button
          className={'Button Button--icon Button--link Compose-tool' + (composer.fields.poll ? ' is-on' : '')}
          icon="fas fa-poll-h"
          title={composer.fields.poll ? 'Anketi düzenle' : 'Anket ekle'}
          aria-label={composer.fields.poll ? 'Anketi düzenle' : 'Anket ekle'}
          onclick={() => this.element.closest('.ComposerBody').querySelector('.ComposerBody-poll').click()}
        />,
        -10
      );
    }
  });

  extend('flarum/common/components/TextEditor', 'controlItems', function (items) {
    if (!items.has('preview') || !partsOf(this.attrs.composer)) return;
    items.setContent(
      'preview',
      <Button className="Button Button--link Compose-preview" icon="far fa-eye" onclick={this.attrs.preview}>
        Önizle
      </Button>
    );
  });

  // Üye önerisinde unvan
  extend('ext:flarum/mentions/forum/mentionables/UserMention', 'suggestion', (vnode, user) => {
    if (!isShowcase() || !user.groups) return;
    const role = (user.groups() || []).find((g) => g && g.nameSingular());
    if (role && vnode && Array.isArray(vnode.children)) vnode.children.push(<small>{role.nameSingular()}</small>);
  });
  // Gönderi önerisi: "20. gönderi" ve içeriğinin başı
  extend('ext:flarum/mentions/forum/mentionables/PostMention', 'suggestion', (vnode, post) => {
    if (!isShowcase() || !vnode || !Array.isArray(vnode.children)) return;
    vnode.children.splice(2, vnode.children.length, <span>{post.number()}. gönderi</span>, <small>{(post.contentPlain() || '').trim().slice(0, 80)}</small>);
  });
}
