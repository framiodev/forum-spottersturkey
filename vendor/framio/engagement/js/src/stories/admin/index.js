import app from 'flarum/admin/app';

app.initializers.add('framio-engagement:stories', () => {
  app.extensionData
    .for('framio-engagement:stories')
    .registerPermission(
      {
        icon: 'fas fa-circle-play',
        label: app.translator.trans('framio-stories.admin.permissions.create'),
        permission: 'framio-stories.create',
      },
      'start'
    )
    .registerPermission(
      {
        icon: 'fas fa-trash-alt',
        label: app.translator.trans('framio-stories.admin.permissions.moderate'),
        permission: 'framio-stories.moderate',
      },
      'moderate'
    );
});
