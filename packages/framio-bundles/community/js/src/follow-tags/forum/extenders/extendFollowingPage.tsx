import app from 'flarum/forum/app';
import { extend, override } from 'flarum/common/extend';
import IndexPage from 'flarum/forum/components/IndexPage';
import DiscussionListState from 'flarum/forum/states/DiscussionListState';
import Button from 'flarum/common/components/Button';
import ItemList from 'flarum/common/utils/ItemList';
import type Mithril from 'mithril';
import isFollowingPage from '../utils/isFollowingPage';
import { followingPage } from '../../../modern/Following';
import { isModern } from '../../../modern/util';

export default function extendFollowingPage() {
  // Yeni tasarım: konular ve kategoriler tek sayfada (modern/Following.js)
  override(IndexPage.prototype, 'view', function (original: any, ...args: any[]) {
    return isModern() && app.session.user && app.current.get('routeName') === 'following' ? followingPage() : original(...args);
  });

  extend(DiscussionListState.prototype, 'requestParams', function (params: any) {
    if (!isFollowingPage() || app.session.user || !app.forum.attribute('fofFollowTagsAllDiscussionsForGuests')) return;

    // If this is the following page and we are a guest, show all discussions as
    // if it was the homepage. That way the following page can be used as the
    // homepage without a negative impact on guests.
    delete params.filter['following-tag'];
    delete params.filter.subscription;
  });

  extend(IndexPage.prototype, 'viewItems', function (items: ItemList<Mithril.Children>) {
    if (!isFollowingPage() || !app.session.user || !app.forum.attribute('fofFollowTagsPromptButton')) return;

    items.add(
      'chooseTagsToFollow',
      <Button className="Button Button--primary" onclick={() => app.modal.show(() => import('../components/ChooseTagsToFollowModal'))}>
        {app.translator.trans('fof-follow-tags.forum.prompt.choose_button')}
      </Button>,
      -10
    );
  });
}
