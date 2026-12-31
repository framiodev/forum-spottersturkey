import type Mithril from 'mithril';
import app from 'flarum/forum/app';
import FormModal, { IFormModalAttrs } from 'flarum/common/components/FormModal';
import PollForm from './Poll/PollForm';
import PollModel from '../models/Poll';
import PollFormState from '../states/PollFormState';
import { isModern } from '../../../modern/util';

interface CreatePollModalAttrs extends IFormModalAttrs {
  poll: PollModel;
  onsubmit: (data: object) => Promise<void>;
}

export default class CreatePollModal extends FormModal<CreatePollModalAttrs> {
  title(): Mithril.Children {
    return app.translator.trans('fof-polls.forum.modal.add_title');
  }

  className(): string {
    return this.modern ? 'Ek-pollModal' : 'PollDiscussionModal Modal--medium';
  }

  modern: boolean = isModern();
  // Yazılanlar yanlışlıkla dışarı tıklayınca kaybolmasın
  static get isDismissibleViaBackdropClick() {
    return !isModern();
  }

  view() {
    if (!this.modern) return super.view();
    return (
      <div className={'Modal modal-dialog fade ' + this.className()}>
        <PollForm poll={this.attrs.poll} onsubmit={this.onFormSubmit.bind(this)} onclose={() => this.hide()}></PollForm>
      </div>
    );
  }

  content(): Mithril.Children {
    return [
      <div className="Modal-body">
        <PollForm poll={this.attrs.poll} onsubmit={this.onFormSubmit.bind(this)}></PollForm>
      </div>,
    ];
  }

  async onFormSubmit(data: object, state: PollFormState): Promise<void> {
    this.hide();
    await this.attrs.onsubmit(data);
  }
}
