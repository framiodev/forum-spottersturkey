import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import ShareModal from '../ShareModal';
import { api, fmtDate, toLocalInput, errorText } from './api';

const STATUS = { draft: 'Taslak', pending: 'Planlandı', success: 'Yayınlandı', failed: 'Hata' };

export default class CalendarTab extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.load();
  }

  load() {
    this.loading = true;
    api.get('/desk/calendar').then((d) => {
      this.data = d;
      this.loading = false;
      m.redraw();
    });
  }

  accName(ig) {
    const a = (this.data.accounts || []).find((x) => x.ig_id === ig);
    return a ? '@' + a.name : ig || '—';
  }

  view() {
    if (this.loading) return <LoadingIndicator />;
    const items = this.data.items;
    const drafts = items.filter((i) => i.status === 'draft');
    const rest = items.filter((i) => i.status !== 'draft');
    return (
      <div className="AgencyTab">
        <h3>Onay bekleyen taslaklar ({drafts.length})</h3>
        {drafts.length === 0 ? <p className="AgencyEmpty">Bekleyen taslak yok. Adaylar sekmesinden oluşturabilirsiniz.</p> : drafts.map((i) => this.draft(i))}
        <h3>Takvim</h3>
        {rest.length === 0 ? <p className="AgencyEmpty">Henüz planlanmış veya yayınlanmış gönderi yok.</p> : (
        <table className="AgencyTable">
          <thead><tr><th>Zaman</th><th>Hesap</th><th>Tür</th><th>Durum</th><th>Metin</th></tr></thead>
          <tbody>
            {rest.map((i) => (
              <tr className={'is-' + i.status}>
                <td>{fmtDate(i.scheduled_at)}</td>
                <td>{this.accName(i.ig_id)}</td>
                <td>{i.platform}{i.from_desk ? ' · Masa' : ''}</td>
                <td>{STATUS[i.status] || i.status}</td>
                <td>{(i.message || '').slice(0, 90)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        )}
      </div>
    );
  }

  draft(i) {
    i._msg = i._msg === undefined ? i.message : i._msg;
    i._at = i._at === undefined ? toLocalInput(i.scheduled_at) : i._at;
    const rawUrls = (i.images || []).map((u) => (typeof u === 'string' ? u : u.url)).filter(Boolean);
    const seen = new Set();
    const urls = rawUrls.filter((u) => {
      let name = String(u).split('?')[0].split('/').pop() || String(u);
      try { name = decodeURIComponent(name); } catch (e) {}
      const key = name.toLowerCase().replace(/(_thumb|_wm|_preview|-1024|-1920)(?=\.\w+$)/i, '').trim();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const mainImg = urls[0] || '';
    return (
      <div className="AgencyDraft">
        <div className="AgencyDraft-media">
          {mainImg ? <div className="AgencyDraft-hero" style={{ backgroundImage: `url(${mainImg})` }} /> : null}
          {urls.length > 1 ? (
            <div className="AgencyDraft-strip">
              {urls.slice(0, 6).map((u) => <img src={u} loading="lazy" />)}
            </div>
          ) : null}
        </div>
        <div className="AgencyDraft-body">
          <div className="AgencyMeta">
            <span className="AgencyTag AgencyTag--showcase"><i className="fab fa-instagram" /> {this.accName(i.ig_id)}</span>
            <span className={'AgencyTag ' + (i.target === 'showcase' ? 'AgencyTag--showcase' : 'AgencyTag--feed')}>
              {i.target === 'showcase' ? 'Vitrin' : i.target === 'feed_story' ? 'Yayın hikâyesi' : 'Yayın'}
            </span>
            <span className="AgencyTag">{(i._msg || '').length} karakter</span>
          </div>
          <textarea className="FormControl AgencyDraft-text" rows="7" value={i._msg} oninput={(e) => (i._msg = e.target.value)} />
          <div className="AgencyDraft-footer">
            <input className="FormControl AgencyDate" type="datetime-local" value={i._at} oninput={(e) => (i._at = e.target.value)} />
            <Button className="Button Button--primary" icon="fas fa-check" loading={i._busy} onclick={() => this.approve(i)}>Onayla ve Planla</Button>
            <Button className="Button" icon="fas fa-share-alt" loading={i._opening} onclick={() => this.openShareModal(i, urls)}>
              Paylaşım Modalında Aç
            </Button>
            <Button className="Button AgencyBtn-dismiss" icon="fas fa-trash" onclick={() => this.reject(i)}>Reddet</Button>
          </div>
        </div>
      </div>
    );
  }

  openShareModal(i, urls) {
    const show = (post) => {
      i._opening = false;
      m.redraw();
      app.modal.show(ShareModal, {
        post: post || null,
        images: urls,
        initialMessage: i._msg,
        initialIgId: i.ig_id,
        initialSchedule: i._at,
        canGoBack: false,
      });
    };
    if (i.post_id) {
      i._opening = true;
      m.redraw();
      app.store.find('posts', i.post_id).then((post) => show(post)).catch(() => show(null));
    } else {
      show(null);
    }
  }

  approve(i) {
    i._busy = true;
    api.post(`/drafts/${i.id}/approve`, { message: i._msg, scheduled_at: i._at ? i._at.replace('T', ' ') + ':00' : null })
      .then(() => { app.alerts.show({ type: 'success' }, 'Planlandı.'); this.load(); })
      .catch((e) => { i._busy = false; app.alerts.show({ type: 'error' }, errorText(e)); m.redraw(); });
  }

  reject(i) {
    if (!confirm('Taslak silinsin ve aday listeye geri dönsün mü?')) return;
    api.post(`/drafts/${i.id}/approve`, { action: 'reject' }).then(() => this.load());
  }
}
