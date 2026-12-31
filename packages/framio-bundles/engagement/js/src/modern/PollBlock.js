import app from 'flarum/forum/app';
import { icon, paragraphs } from './util';

/**
 * Anketin mesajdaki ve anket sayfasındaki görünümü (yeni tasarım). state: PollState (oy verme orada).
 * tools: başlığın sağındaki düğmeler [{ icon, label, onclick }] ya da hazır menü
 */
export default class PollBlock {
  view({ attrs: { poll, state, tools, badges } }) {
    const options = poll.options();
    const voted = state.hasVoted();
    const ended = poll.hasEnded();
    const open = !ended && (poll.canVote() || !app.session.user) && (!voted || poll.canChangeVote());
    const known = options.some((o) => typeof o.voteCount() === 'number');
    const picks = options.filter((o) => state.hasVotedFor(o)).length;
    const results = known && (voted || ended || !open || this.peek) && !state.hasSelectedOptions();
    const max = state.getMaxVotes();
    const total = Number(poll.voteCount()) || 0;
    const photos = options.some((o) => o.imageUrl());
    const many = poll.allowMultipleVotes() && max > 1;

    const info = [
      ended ? 'anket bitti' : poll.endDate() ? dayjs(poll.endDate()).fromNow() + ' bitiyor' : null,
      known && total ? `${total} oy` : null,
      open && many ? (max >= options.length ? 'istediğiniz kadar seçebilirsiniz' : `en çok ${max} seçim`) : null,
      open && !poll.canChangeVote() && !voted ? 'oyunuz sonradan değişmez' : null,
      !known && !ended && (poll.hideVotes() || voted) ? 'sonuçlar anket bitince açılır' : null,
      app.session.user && !poll.canVote() && !ended && !voted ? 'oy verme yetkiniz yok' : null,
    ].filter(Boolean);

    const pick = (o) => (e) => {
      if (!open || state.loadingOptions) return;
      if (many && !state.hasVotedFor(o) && picks >= max) return;
      this.peek = false;
      state.changeVote(o, e);
    };

    const item = (o) => {
      const on = state.hasVotedFor(o);
      const share = total ? Math.round(((o.voteCount() || 0) / total) * 100) : 0;
      const mark = open ? <span className={'Ek-mark' + (many ? '' : ' is-round') + (on ? ' is-on' : '')}>{on ? icon('check') : null}</span> : on ? <span className="Ek-mark is-on">{icon('check')}</span> : null;
      return (
        <button type="button" className={'Ek-option' + (on ? ' is-on' : '')} role={many ? 'checkbox' : 'radio'} aria-checked={String(on)} disabled={!open || state.loadingOptions} title={results ? `${o.voteCount() || 0} oy` : undefined} onclick={pick(o)}>
          {photos ? (o.imageUrl() ? <img src={o.imageUrl()} srcset={o.imageSrcset() || undefined} sizes="340px" alt="" loading="lazy" /> : <span className="Ek-noPhoto"></span>) : null}
          <span className="Ek-answer">{mark}<span>{o.answer()}</span>{results ? <b>%{share}</b> : null}</span>
          {results ? <span className="Ek-share"><i style={{ width: share + '%' }}></i></span> : null}
        </button>
      );
    };

    const voters = poll.canSeeVoters() && total > 0;
    return (
      <section className={'Ek-poll' + (photos ? ' has-photos' : '')} data-id={poll.id()}>
        <header>
          <div>
            {badges}
            <h3>{poll.question()}</h3>
            {poll.subtitle() ? <div className="Ek-pollNote">{paragraphs(poll.subtitle())}</div> : null}
            {info.length ? <p>{info.join(', ').replace(/^./, (c) => c.toLocaleUpperCase('tr-TR'))}</p> : null}
          </div>
          {Array.isArray(tools) ? tools.map((t) => <button type="button" className="Ek-tool" title={t.label} aria-label={t.label} onclick={t.onclick}>{icon(t.icon)}</button>) : tools}
        </header>
        {poll.imageUrl() ? <img className="Ek-pollCover" src={poll.imageUrl()} srcset={poll.imageSrcset() || undefined} sizes="700px" alt={poll.imageAlt() || ''} loading="lazy" /> : null}
        <div className="Ek-options" role={many ? 'group' : 'radiogroup'} aria-label={poll.question()}>{options.map(item)}</div>
        {state.useSubmitUI && open ? <button type="button" className="Ek-go" disabled={!state.hasSelectedOptions() || state.loadingOptions} onclick={() => state.onsubmit()}>{state.loadingOptions ? 'Oyunuz gönderiliyor' : 'Oy ver'}</button> : null}
        {voters || (open && known && !results && total) || (open && voted) || this.peek ? (
          <footer>
            {voters ? <button type="button" onclick={() => state.showVoters()}>Oy verenler</button> : null}
            {open && !voted && known && total ? <button type="button" onclick={() => { this.peek = !this.peek; state.touch(); }}>{this.peek ? 'Seçeneklere dön' : 'Sonuçları gör'}</button> : null}
            {open && voted ? <button type="button" className="is-end" disabled={state.loadingOptions} onclick={() => state.submit(new Set(), () => {})}>Oyumu geri al</button> : null}
          </footer>
        ) : null}
      </section>
    );
  }
}
