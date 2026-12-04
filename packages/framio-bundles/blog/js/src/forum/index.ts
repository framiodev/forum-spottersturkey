import app from 'flarum/forum/app';
import { extend } from 'flarum/common/extend';
import IndexSidebar from 'flarum/forum/components/IndexSidebar';
import LinkButton from 'flarum/common/components/LinkButton';
import NewsHomePage from '../cms/pages/NewsHomePage';
import ArticleViewPage from '../cms/pages/ArticleViewPage';
import ArticleEditorPage from '../cms/pages/ArticleEditorPage';

app.initializers.add('framio-blog', () => {
  app.routes['framio-blog.overview'] = { path: '/blog', component: NewsHomePage };
  app.routes['framio-blog.category'] = { path: '/blog/category/:category', component: NewsHomePage };
  app.routes['framio-blog.compose'] = { path: '/blog/compose', component: ArticleEditorPage };
  app.routes['framio-blog.edit'] = { path: '/blog/:slug/edit', component: ArticleEditorPage };
  app.routes['framio-blog.article'] = { path: '/blog/:slug', component: ArticleViewPage };

  extend(IndexSidebar.prototype, 'navItems', function (items) {
    if (app.forum.attribute('framioBlogAddSidebarNav')) {
      items.add(
        'framio-blog',
        LinkButton.component(
          { icon: 'fas fa-newspaper', href: '/blog' },
          (app.forum.attribute('framioBlogTitle') as string) || 'Haberler & Blog'
        ),
        80
      );
    }
  });
});
