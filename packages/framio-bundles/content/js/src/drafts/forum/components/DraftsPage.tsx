/*
 *
 *  This file is part of fof/drafts.
 *
 *  Copyright (c) 2019 FriendsOfFlarum.
 *
 *  For the full copyright and license information, please view the LICENSE.md
 *  file that was distributed with this source code.
 *
 */

import app from 'flarum/forum/app';
import Page from 'flarum/common/components/Page';
import DraftsList from './DraftsList';
import { draftsPage, isModern } from '../../../modern/Pages';

export default class DraftsPage extends Page {
  oninit(vnode: any) {
    super.oninit(vnode);

    app.history.push('drafts', app.translator.trans('fof-drafts.forum.dropdown.title') as string);

    app.drafts.load();

    this.bodyClass = 'App--drafts';
  }

  view() {
    if (isModern()) return draftsPage(<DraftsList state={app.drafts} />);

    return (
      <div className="DraftsPage">
        <DraftsList state={app.drafts} />
      </div>
    );
  }
}
