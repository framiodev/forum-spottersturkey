import Form from 'flarum/common/components/Form';
import app from 'flarum/forum/app';
import { IFormModalAttrs } from 'flarum/common/components/FormModal';
import FormModal from 'flarum/common/components/FormModal';
import Button from 'flarum/common/components/Button';
import Avatar from 'flarum/common/components/Avatar';
import username from 'flarum/common/helpers/username';
import Stream from 'flarum/common/utils/Stream';
import withAttr from 'flarum/common/utils/withAttr';
import type Mithril from 'mithril';
import User from 'flarum/common/models/User';

import { isModern } from '../../../modern/util';

export interface ModeratorNotesCreateAttrs extends IFormModalAttrs {
  user?: User;
  callback?: () => void;
}

export default class ModeratorNotesCreate extends FormModal<ModeratorNotesCreateAttrs> {
  noteContent: Stream<string>;
  user?: User;

  oninit(vnode: Mithril.Vnode<ModeratorNotesCreateAttrs>) {
    super.oninit(vnode);

    this.user = this.attrs.user;
    this.noteContent = Stream('');
  }

  className() {
    return isModern() ? 'ModeratorNotesCreateModal Md-act' : 'ModeratorNotesCreateModal Modal--large';
  }

  title() {
    if (isModern()) return '';

    return app.translator.trans('fof-moderator-notes.forum.moderatorNotes.create-heading');
  }

  content() {
    // Yeni tasarım: uyarı penceresiyle aynı düzen (less/moderation.less)
    if (isModern()) {
      return (
        <div className="Md-actBody">
          <header>
            <nav>
              <span className="is-on">Not ekle</span>
            </nav>
          </header>
          <div className="Md-who">
            <Avatar user={this.user || null} />
            <div>
              <b>{this.user?.displayName()}</b>
              <small>Notu yalnız yetkililer görür</small>
            </div>
          </div>
          <label className="Md-field">
            <span>Not</span>
            <textarea rows="4" placeholder="Bu üye hakkında bilinmesi gerekenler" value={this.noteContent()} oninput={withAttr('value', this.noteContent)} />
          </label>
          <button type="submit" className="Md-go" disabled={this.loading || !this.noteContent().trim()}>
            {this.loading ? 'Kaydediliyor' : 'Notu kaydet'}
          </button>
        </div>
      );
    }

    return (
      <div className="Modal-body">
        <Form className="Form--centered">
          <div className="Form-group">
            <div>
              <label>
                {app.translator.trans('fof-moderator-notes.forum.moderatorNotes.input_heading', {
                  username: username(this.user),
                })}
                <textarea className="FormControl" value={this.noteContent()} oninput={withAttr('value', this.noteContent)} rows="6" />
              </label>
            </div>
          </div>
          <div className="Form-group">
            <Button className="Button Button--primary Button--block" type="submit" loading={this.loading}>
              {app.translator.trans('fof-moderator-notes.forum.moderatorNotes.submit_button')}
            </Button>
          </div>
        </Form>
      </div>
    );
  }

  onsubmit(e: Event) {
    e.preventDefault();

    this.loading = true;

    app.store
      .createRecord('moderatorNote')
      .save(
        {
          userId: this.user?.id(),
          note: this.noteContent(),
        },
        { errorHandler: this.onerror.bind(this) }
      )
      .then(this.hide.bind(this))
      .then(this.attrs.callback)
      .catch(() => {})
      .then(this.loaded.bind(this));
  }

  onerror(error: any) {
    if (error.status === 422) {
      error.alert.attrs = app.translator.trans('fof-moderator-notes.forum.no_content_given');
    }

    super.onerror(error);
  }
}
