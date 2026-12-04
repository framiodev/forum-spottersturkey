import app from 'flarum/admin/app';
import BlogAdminPage from '../cms/admin/BlogAdminPage';

app.initializers.add('framio-blog', () => {
  app.registry
    .for('framio-blog')
    .registerPage(BlogAdminPage)
    .registerPermission(
      {
        icon: 'fas fa-pen-nib',
        label: 'Blog makalesi yazabilir',
        permission: 'framio-blog.write',
      },
      'start'
    )
    .registerPermission(
      {
        icon: 'fas fa-paper-plane',
        label: 'Onaysız makale yayınlayabilir ve zamanlayabilir',
        permission: 'framio-blog.publish',
      },
      'start'
    )
    .registerPermission(
      {
        icon: 'fas fa-check-double',
        label: 'Makaleleri onaylayabilir, düzenleyebilir ve manşete taşıyabilir',
        permission: 'framio-blog.approve',
      },
      'moderate'
    )
    .registerPermission(
      {
        icon: 'fas fa-folder-open',
        label: 'Blog kategorilerini ve şablonlarını yönetebilir',
        permission: 'framio-blog.manageCategories',
      },
      'moderate'
    )
    .registerPermission(
      {
        icon: 'fas fa-comment',
        label: 'Blog makalelerine yorum yapabilir',
        permission: 'framio-blog.comment',
      },
      'reply'
    )
    .registerPermission(
      {
        icon: 'fas fa-shield-alt',
        label: 'Blog yorumlarını yönetebilir',
        permission: 'framio-blog.moderateComments',
      },
      'moderate'
    );
});
