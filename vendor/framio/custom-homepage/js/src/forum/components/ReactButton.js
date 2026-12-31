import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import haptic from 'flarum/common/utils/haptic';

const HOLD_MS = 350;

/** İfadenin görseli (ifade eklentisinin kendi eşlemesi) */
export function reactionImage(id) {
  const reaction = app.store.getById('reactions', String(id));
  const emoji = window.flarum.reg.get('framio-engagement', 'reactions/common/util/emoji');
  const url = reaction && emoji && (emoji.default || emoji)(reaction.identifier()).url;
  const name = reactionName(id);
  return url ? <img src={url} alt={name} title={name} draggable="false" /> : <i className="icon far fa-thumbs-up" aria-hidden="true"></i>;
}

export function reactionName(id) {
  const reaction = app.store.getById('reactions', String(id));
  return reaction ? reaction.display() || reaction.identifier() : 'Beğen';
}

/** Mesajın birleşik beğeni/ifade özeti. Ziyaretçinin kendi ifadesi oturumundan gelir. */
export function reactionsOf(post) {
  const r = post.attribute('framioReactions');
  if (!r) return null;
  return { ...r, mine: r.mine || (!app.session.user && post.attribute('userReaction')) || null };
}

export const canReact = (post) => !!(post.attribute('canLike') || post.attribute('canReact'));

/**
 * Tek "Beğen" düğmesi: tıklayınca beğenir ya da geri alır, üstüne gelince (dokunmatikte basılı tutunca) ifadeler açılır.
 * 👍 forumun beğenisidir (flarum/likes): profildeki Beğeniler sekmesi ve bildirimler çalışmaya devam eder.
 * attrs: post
 */
export default class ReactButton extends Component {
  choose(id) {
    const { post } = this.attrs;
    const now = reactionsOf(post);
    if (!now || this.saving) return;
    if (!canReact(post)) {
      if (!app.session.user) app.modal.show(() => import('flarum/forum/components/LogInModal'));
      return;
    }

    const next = id === now.mine ? null : id;
    const like = next !== null && next === now.like;
    const body = {};
    if (post.attribute('canLike')) body.isLiked = like;
    if (post.attribute('canReact')) {
      const wanted = like && post.attribute('canLike') ? null : next;
      const current = post.attribute('userReaction') || null;
      // Aynı ifadeyi yeniden göndermek onu kaldırır: yalnız değişiyorsa gönderilir
      if (wanted !== current) body.reaction = wanted === null ? null : String(wanted);
    }
    if (!Object.keys(body).length) return;
    if (next) haptic('success');

    // Hemen görünür; sunucunun yanıtı kesin sayıyı getirir
    const before = post.attribute('framioReactions');
    const counts = new Map(now.counts);
    if (now.mine) counts.set(now.mine, counts.get(now.mine) - 1);
    if (next) counts.set(next, (counts.get(next) || 0) + 1);
    const list = Array.from(counts).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    post.pushAttributes({ framioReactions: { ...before, mine: next, counts: list, total: list.reduce((n, x) => n + x[1], 0) } });

    this.saving = true;
    post
      .save(body)
      .catch(() => post.pushAttributes({ framioReactions: before }))
      .then(() => {
        this.saving = false;
        m.redraw();
      });
  }

  /** Seçimden sonra fare düğmenin üstünde kalsa da ifadeler kapanır */
  close() {
    const root = this.element;
    root.classList.remove('is-open');
    root.classList.add('is-done');
    if (document.activeElement && root.contains(document.activeElement)) document.activeElement.blur();
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    const root = this.element;
    ['mouseenter', 'mouseleave'].forEach((e) => root.addEventListener(e, () => root.classList.remove('is-done')));

    // Dokunmatik ekran: basılı tutma
    const main = root.querySelector('.React-main');
    let timer;
    const stop = () => clearTimeout(timer);
    main.addEventListener(
      'touchstart',
      () => {
        this.held = false;
        root.classList.remove('is-done');
        timer = setTimeout(() => {
          this.held = true;
          root.classList.add('is-open');
          haptic('selection');
        }, HOLD_MS);
      },
      { passive: true }
    );
    ['touchend', 'touchmove', 'touchcancel'].forEach((e) => main.addEventListener(e, stop, { passive: true }));
    main.addEventListener('contextmenu', (e) => this.held && e.preventDefault());
    this.outside = (e) => root.contains(e.target) || root.classList.remove('is-open');
    document.addEventListener('touchstart', this.outside, { passive: true });
  }

  onremove(vnode) {
    super.onremove(vnode);
    document.removeEventListener('touchstart', this.outside);
  }

  view() {
    const { post } = this.attrs;
    const { mine, like } = reactionsOf(post);
    const options = post.attribute('canReact') ? (app.forum.reactions() || []).filter((r) => r && r.enabled()) : [];

    return (
      <div className="React">
        <button
          type="button"
          className={'React-main' + (mine ? ' is-mine' : '')}
          aria-pressed={mine ? 'true' : 'false'}
          title={mine ? 'Geri al' : null}
          onclick={() => {
            // Basılı tutup bırakınca gelen tıklama seçim değildir
            if (this.held) {
              this.held = false;
              return;
            }
            this.close();
            this.choose(mine || like || (options[0] && Number(options[0].id())));
          }}
        >
          {mine ? reactionImage(mine) : <i className="icon far fa-thumbs-up" aria-hidden="true"></i>}
          <span>{mine ? reactionName(mine) : 'Beğen'}</span>
        </button>
        {options.length > 1 ? (
          <div className="React-picker" role="group" aria-label="İfadeler">
            {options.map((r) => (
              <button
                type="button"
                className={Number(r.id()) === mine ? 'is-mine' : ''}
                onclick={() => {
                  this.close();
                  this.choose(Number(r.id()));
                }}
              >
                {reactionImage(r.id())}
                <span>{reactionName(r.id())}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  }
}
