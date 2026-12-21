import app from 'flarum/admin/app';
import AdsSettingsPage from './components/AdsSettingsPage';

app.initializers.add('framio-ads', () => {
  (app.registry || app.extensionData)
    .for('framio-ads')
    .registerPage(AdsSettingsPage)
    .registerPermission(
      {
        icon: 'fas fa-ban',
        label: app.translator.trans('framio-ads.admin.permissions.hide_ads'),
        permission: 'framio-ads.hideAds',
      },
      'view'
    );
});
