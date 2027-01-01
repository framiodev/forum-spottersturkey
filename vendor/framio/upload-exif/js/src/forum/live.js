import app from 'flarum/forum/app';

/**
 * Canlı güncelleme (paylaşımlı barındırmada soket olmadığı için hafif yoklama):
 *  - Sitenin dosyaları güncellenince (yeni sürüm) sekme kendini yeniler; mesaj yazılıyorsa ya da
 *    bir pencere açıksa yazı kaybolmasın diye bunlar kapanınca yenilenir.
 *  - Açık başlığa yeni mesaj gelince sayfa yenilenmeden mesaj akışa eklenir; okunan yer konunun sonu değilse ya da yeni
 *    mesaj ekranda görünmüyorsa "bu konuya yeni gönderi ekledi" kartı çıkar, basınca o gönderiye gidilir.
 *  - Başka bir başlığa mesaj gelince sol altta 8 saniyelik kart: kim, hangi konu, gönderiye git.
 * Sekme arka plandayken yoklama yavaşlar; görünür olunca hemen kontrol edilir.
 */
export default function live() {
  if (app.forum.attribute('framioLiveEnabled') === false) return;
  const interval = Math.max(15, Number(app.forum.attribute('framioLiveInterval') || 30)) * 1000;

  let rev = null;
  let since = 0;
  let pendingReload = false;
  let timer = null;
  let busy = false;

  const busyUser = () => {
    const composer = app.composer && app.composer.isVisible && app.composer.isVisible() && app.composer.fields && app.composer.fields.content && app.composer.fields.content();
    return !!composer || !!(app.modal && app.modal.modal) || !!document.querySelector('.FramioAssistant');
  };

  const reloadIfIdle = () => {
    if (!pendingReload) return;
    if (busyUser()) return;
    window.location.reload();
  };

  /** Sol alttaki kart; bütünü düğmedir. Dönen işlev kartı kapatır. */
  const card = (p, { title, detail, seconds, onopen, onclose }) => {
    let host = document.querySelector('.FramioLiveToasts');
    if (!host) {
      host = document.createElement('div');
      host.className = 'FramioLiveToasts';
      host.setAttribute('aria-live', 'polite');
      document.body.appendChild(host);
    }
    const el = document.createElement('div');
    el.className = 'FramioLiveToast';
    el.innerHTML = `<button type="button" class="FramioLiveToast-open"><span class="FramioLiveToast-avatar is-letter"></span><span class="FramioLiveToast-text"><span class="FramioLiveToast-title"></span><span class="FramioLiveToast-detail"></span><span class="FramioLiveToast-go">Gönderiye git</span></span></button><button type="button" class="FramioLiveToast-close" aria-label="Kapat"><i class="fas fa-times" aria-hidden="true"></i></button>`;
    const av = el.querySelector('.FramioLiveToast-avatar');
    if (p.avatar) {
      const img = document.createElement('img');
      img.className = 'FramioLiveToast-avatar';
      img.alt = '';
      img.src = p.avatar;
      av.replaceWith(img);
    } else {
      av.textContent = (p.username || '?').charAt(0).toUpperCase();
    }
    const head = el.querySelector('.FramioLiveToast-title');
    const name = document.createElement('strong');
    name.textContent = title[0];
    head.append(name, ' ' + title[1]);
    el.querySelector('.FramioLiveToast-detail').textContent = detail || '';
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      if (onclose) onclose();
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 300);
    };
    el.querySelector('.FramioLiveToast-open').onclick = () => {
      close();
      onopen();
    };
    el.querySelector('.FramioLiveToast-close').onclick = close;
    host.appendChild(el);
    if (seconds) setTimeout(close, seconds * 1000);
    return close;
  };

  const toast = (p) =>
    card(p, {
      title: [p.username, 'yeni gönderi ekledi'],
      detail: p.title,
      seconds: 8,
      onopen: () => m.route.set(app.route('discussion.near', { id: p.discussion_id + (p.slug ? '-' + p.slug : ''), near: p.number })),
    });

  const currentDiscussion = () => {
    const d = app.current && app.current.get && app.current.get('discussion');
    return d ? Number(d.id()) : null;
  };

  const postElement = (id) => document.querySelector(`.PostStream-item[data-id="${id}"]`);
  const onScreen = (id) => {
    const el = postElement(id);
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.top < window.innerHeight - 120 && r.bottom > 80;
  };

  // Açık konudaki, henüz görülmemiş yeni gönderiler: tek kartta toplanır
  let waiting = null; // { discussion, posts, close, timer }
  const stopWaiting = () => {
    if (!waiting) return;
    const w = waiting;
    waiting = null;
    clearInterval(w.timer);
    w.close();
  };

  const arrived = async (discussionId, posts) => {
    try {
      const stream = app.current.get('stream');
      const atEnd = stream && stream.viewingEnd && stream.viewingEnd();
      // Gönderi sayısı ve sırası tazelenir
      await app.store.find('discussions', String(discussionId));
      if (currentDiscussion() !== discussionId || !stream) return;
      if (atEnd) await (stream.syncEnd ? stream.syncEnd() : stream.update());
      m.redraw();
      await new Promise((r) => setTimeout(r, 400));
      if (currentDiscussion() !== discussionId || onScreen(posts[posts.length - 1].id)) return;

      const known = waiting && waiting.discussion === discussionId ? waiting.posts : [];
      const all = [...known, ...posts.filter((p) => !known.some((k) => k.id === p.id))];
      stopWaiting();
      const first = all[0];
      const last = all[all.length - 1];
      const own = { discussion: discussionId, posts: all };
      own.close = card(last, {
        title: all.length > 1 ? [all.length + ' yeni gönderi', 'bu konuya eklendi'] : [last.username, 'bu konuya yeni gönderi ekledi'],
        detail: all.length > 1 ? [...new Set(all.map((p) => p.username))].join(', ') : '',
        onopen: () => stream.goToNumber(first.number),
        onclose: () => {
          clearInterval(own.timer);
          if (waiting === own) waiting = null;
        },
      });
      // Gönderi kaydırınca görüldüyse ya da konudan çıkıldıysa kart kendiliğinden kapanır
      own.timer = setInterval(() => {
        if (currentDiscussion() !== discussionId || onScreen(first.id)) own.close();
      }, 700);
      waiting = own;
    } catch (e) {}
  };

  const poll = async () => {
    if (busy) return;
    busy = true;
    try {
      const res = await app.request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio/live?since=' + since, background: true, errorHandler: () => {} });
      if (rev === null) rev = res.rev;
      else if (res.rev && res.rev !== rev) {
        pendingReload = true;
        reloadIfIdle();
      }

      const me = app.session.user ? Number(app.session.user.id()) : 0;
      const here = currentDiscussion();
      const fresh = [];
      (res.posts || []).forEach((p) => {
        if (here && p.discussion_id === here) {
          // Bu sekmede yazdığınız gönderi zaten akıştadır; planladığınız ya da başka cihazdan yazdığınız değildir
          if (!(p.user_id === me && app.store.getById('posts', String(p.id)))) fresh.push(p);
        } else if (p.user_id !== me) toast(p);
      });
      if (fresh.length) arrived(here, fresh);
      // Sayfadaki diğer bileşenler (ör. Son Gönderilen Mesajlar) kendini tazelesin
      if ((res.posts || []).length) window.dispatchEvent(new CustomEvent('framio:new-posts', { detail: res.posts }));
      since = Math.max(since, res.latest || 0);
    } catch (e) {
      // sessiz: bir sonraki yoklamada yeniden denenir
    } finally {
      busy = false;
    }
  };

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      await poll();
      schedule();
    }, document.hidden ? interval * 4 : currentDiscussion() ? Math.min(interval, 15000) : interval);
  };

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      poll();
      schedule();
    }
  });
  // Planlanan taslak yayımlandı: sıradaki yoklama beklenmez
  window.addEventListener('framio:check-live', () => poll());
  // Yazı ya da pencere kapanınca bekleyen yenileme yapılır
  document.addEventListener('click', () => setTimeout(reloadIfIdle, 500), true);

  poll();
  schedule();
}
