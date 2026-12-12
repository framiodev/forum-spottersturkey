import Modal from 'flarum/common/components/Modal';
import type Mithril from 'mithril';

export interface PortfolioEmbedModalAttrs {
  url: string;
  title?: string;
}

export default class PortfolioEmbedModal extends Modal<PortfolioEmbedModalAttrs> {
  className() {
    return 'PortfolioEmbedModal Modal--large';
  }

  title() {
    return this.attrs.title || 'Portfolyo Fotoğraf Yükleme';
  }

  content(): Mithril.Children {
    return (
      <div className="Modal-body" style="padding: 0; height: 82vh; overflow: hidden;">
        <iframe
          src={this.attrs.url}
          style="width: 100%; height: 100%; border: none; display: block;"
          allow="clipboard-read; clipboard-write"
        />
      </div>
    );
  }
}
