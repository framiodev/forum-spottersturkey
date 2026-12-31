/*
 * This file is part of Flamoji.
 *
 * For detailed copyright and license information, please view the
 * LICENSE file that was distributed with this source code.
 */

import { extend } from 'flarum/common/extend';

import app from 'flarum/common/app';
import CustomEmojiListState from './states/CustomEmojiListState';
import CustomEmojiSection from './components/CustomEmojiSection';
import Emoji from '../common/models/Emoji';
import ExtensionPage from 'flarum/admin/components/ExtensionPage';
import getEmojiCategories from '../common/utils/getEmojiCategories';
import Select from 'flarum/common/components/Select';
import Stream from 'flarum/common/utils/Stream';
import Switch from 'flarum/common/components/Switch';

export { default as extend } from './extend';

app.initializers.add('pianotell-flamoji', (app) => {
  app.store.models['flamojis'] = Emoji;
  app.customEmojiListState = new CustomEmojiListState();

  extend(ExtensionPage.prototype, 'sections', function (items) {
    if (this.extension.id != 'pianotell-flamoji') return;

    items.has('permissions') ? items.remove('permissions') : '';

    items.add('customFlamoji', <CustomEmojiSection />);
  });

  app.registry.for('pianotell-flamoji').registerSetting(function () {
    // Seçili kategoriler de öbür ayarlar gibi sayfanın kendi kaydında durur (paket içinde de çalışsın)
    const categories = this.setting('pianotell-flamoji.specify_categories', '[]');
    const chosen = JSON.parse(categories() || '[]');

    return (
      <div className="Flamoji--settingsContainer">
        <div className="Flamoji--generalUISettingsContainer">
          <h3>{app.translator.trans('pianotell-flamoji.admin.settings.general_ui_settings_heading')}</h3>
          <hr />
          <div className="Flamoji--generalUISetting">
            <div className="Form-group">
              <Switch
                state={!!this.setting(['pianotell-flamoji.auto_hide'])() && this.setting(['pianotell-flamoji.auto_hide'])() !== '0'}
                onchange={this.settings['pianotell-flamoji.auto_hide']}
              >
                {app.translator.trans('pianotell-flamoji.admin.settings.auto_hide_label')}
              </Switch>
            </div>
            <div className="helpText">{app.translator.trans('pianotell-flamoji.admin.settings.auto_hide_text')}</div>
          </div>
          <div className="Flamoji--generalUISetting">
            <div className="Form-group">
              <Switch
                state={!!this.setting(['pianotell-flamoji.show_preview'])() && this.setting(['pianotell-flamoji.show_preview'])() !== '0'}
                onchange={this.settings['pianotell-flamoji.show_preview']}
              >
                {app.translator.trans('pianotell-flamoji.admin.settings.show_preview_label')}
              </Switch>
            </div>
            <div className="helpText">{app.translator.trans('pianotell-flamoji.admin.settings.show_preview_text')}</div>
          </div>
          <div className="Flamoji--generalUISetting">
            <div className="Form-group">
              <Switch
                state={!!this.setting(['pianotell-flamoji.show_search'])() && this.setting(['pianotell-flamoji.show_search'])() !== '0'}
                onchange={this.settings['pianotell-flamoji.show_search']}
              >
                {app.translator.trans('pianotell-flamoji.admin.settings.show_search_label')}
              </Switch>
            </div>
            <div className="helpText">{app.translator.trans('pianotell-flamoji.admin.settings.show_search_text')}</div>
          </div>
          <div className="Flamoji--generalUISetting">
            <div className="Form-group">
              <Switch
                state={!!this.setting(['pianotell-flamoji.use_cdn'])() && this.setting(['pianotell-flamoji.use_cdn'])() !== '0'}
                onchange={this.settings['pianotell-flamoji.use_cdn']}
              >
                {app.translator.trans('pianotell-flamoji.admin.settings.use_cdn_label')}
              </Switch>
            </div>
            <div className="helpText">{app.translator.trans('pianotell-flamoji.admin.settings.use_cdn_text')}</div>
          </div>
          {!!this.setting(['pianotell-flamoji.use_cdn'])() && this.setting(['pianotell-flamoji.use_cdn'])() !== '0' && (
            <div className="Flamoji--generalUISetting">
              <div className="Form-group">
                <label>{app.translator.trans('pianotell-flamoji.admin.settings.cdn_js_url_label')}</label>
                <input className="FormControl" type="text" bidi={this.setting('pianotell-flamoji.cdn_js_url')} />
              </div>
              <div className="Form-group">
                <label>{app.translator.trans('pianotell-flamoji.admin.settings.cdn_js_sri_label')}</label>
                <input className="FormControl" type="text" bidi={this.setting('pianotell-flamoji.cdn_js_sri')} />
              </div>
              <div className="Form-group">
                <label>{app.translator.trans('pianotell-flamoji.admin.settings.cdn_data_url_label')}</label>
                <input className="FormControl" type="text" bidi={this.setting('pianotell-flamoji.cdn_data_url')} />
              </div>
              <div className="Form-group">
                <label>{app.translator.trans('pianotell-flamoji.admin.settings.cdn_data_sri_label')}</label>
                <input className="FormControl" type="text" bidi={this.setting('pianotell-flamoji.cdn_data_sri')} />
              </div>
              <div className="helpText">{app.translator.trans('pianotell-flamoji.admin.settings.cdn_advanced_text')}</div>
            </div>
          )}
        </div>

        <div className="Flamoji--emojiSettingsContainer">
          <h3>{app.translator.trans('pianotell-flamoji.admin.settings.emoji_settings_heading')}</h3>
          <hr />
          <div className="Flamoji--emojiSetting">
            <div className="Form-group">
              <Switch
                state={!!this.setting(['pianotell-flamoji.show_variants'])() && this.setting(['pianotell-flamoji.show_variants'])() !== '0'}
                onchange={this.settings['pianotell-flamoji.show_variants']}
              >
                {app.translator.trans('pianotell-flamoji.admin.settings.show_variants_label')}
              </Switch>
            </div>
            <div className="helpText">{app.translator.trans('pianotell-flamoji.admin.settings.show_variants_text')}</div>
          </div>
          <div className="Flamoji--emojiSetting">
            <div className="Form-group">
              <Switch
                state={!!this.setting(['pianotell-flamoji.sticker_mode'])() && this.setting(['pianotell-flamoji.sticker_mode'])() !== '0'}
                onchange={this.settings['pianotell-flamoji.sticker_mode']}
              >
                {app.translator.trans('pianotell-flamoji.admin.settings.sticker_mode_label')}
              </Switch>
            </div>
            <div className="helpText">{app.translator.trans('pianotell-flamoji.admin.settings.sticker_mode_text')}</div>
          </div>
          <div className="Flamoji--emojiSetting">
            <div className="Form-group">
              <label>{app.translator.trans('pianotell-flamoji.admin.settings.picker_set_label')}</label>
              <Select
                value={this.setting(['pianotell-flamoji.picker_set'])() || 'auto'}
                options={{
                  auto: app.translator.trans('pianotell-flamoji.admin.settings.picker_set_auto', {}, true),
                  twemoji: app.translator.trans('pianotell-flamoji.admin.settings.picker_set_twemoji', {}, true),
                  native: app.translator.trans('pianotell-flamoji.admin.settings.picker_set_native', {}, true),
                }}
                buttonClassName="Button"
                onchange={this.settings['pianotell-flamoji.picker_set']}
              />
            </div>
            <div className="helpText">{app.translator.trans('pianotell-flamoji.admin.settings.picker_set_text')}</div>
          </div>
        </div>

        <div className="Flamoji--categorySettingsContainer">
          <h3>{app.translator.trans('pianotell-flamoji.admin.settings.category_settings_heading')}</h3>
          <hr />
          <div className="Flamoji--categorySetting">
            <div className="Form-group">
              <Switch
                state={
                  !!this.setting(['pianotell-flamoji.show_category_buttons'])() && this.setting(['pianotell-flamoji.show_category_buttons'])() !== '0'
                }
                onchange={this.settings['pianotell-flamoji.show_category_buttons']}
              >
                {app.translator.trans('pianotell-flamoji.admin.settings.show_category_buttons_label')}
              </Switch>
            </div>
            <div className="helpText">{app.translator.trans('pianotell-flamoji.admin.settings.show_category_buttons_text')}</div>
          </div>
          <div className="Flamoji--categorySetting">
            <div className="Form-group">
              <Switch
                state={!!this.setting(['pianotell-flamoji.show_recents'])() && this.setting(['pianotell-flamoji.show_recents'])() !== '0'}
                onchange={this.settings['pianotell-flamoji.show_recents']}
              >
                {app.translator.trans('pianotell-flamoji.admin.settings.show_recents_label')}
              </Switch>
            </div>
            <div className="helpText">{app.translator.trans('pianotell-flamoji.admin.settings.show_recents_text')}</div>
          </div>
          {!!this.setting(['pianotell-flamoji.show_recents'])() && this.setting(['pianotell-flamoji.show_recents'])() !== '0' && (
            <div className="Flamoji--categorySetting recentsCountSetting">
              <div className="Form-group recentsCountGroup">
                <label>{app.translator.trans('pianotell-flamoji.admin.settings.frequent_rows_label')}</label>
                <input className="FormControl" type="number" min="1" max="10" bidi={this.setting('pianotell-flamoji.frequent_rows')} />
              </div>
              <div className="helpText">{app.translator.trans('pianotell-flamoji.admin.settings.frequent_rows_text')}</div>
            </div>
          )}
          <div className="Flamoji--categorySetting specifyCategoriesSetting">
            <div className="Form-group specifyCategoriesGroup">
              <label>{app.translator.trans('pianotell-flamoji.admin.settings.specify_categories_label')}</label>
              <div className="helpText">{app.translator.trans('pianotell-flamoji.admin.settings.specify_categories_text')}</div>
              <div className="options">
                {getEmojiCategories().map((category) => {
                  return (
                    <div className="cat-checkbox">
                      <input
                        type="checkbox"
                        name="specifyCats[]"
                        checked={chosen.includes(category)}
                        onchange={(change) => categories(JSON.stringify(getEmojiCategories().filter((c) => (c === category ? change.target.checked : chosen.includes(c)))))}
                      />
                      <label for={category}>{app.translator.trans('pianotell-flamoji.admin.settings.emoji_categories.' + category)}</label>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
        {/* Paket sayfası bölümlerini kendisi çizer: özel emojiler oraya buradan eklenir */}
        {this.extension.id !== 'pianotell-flamoji' ? <CustomEmojiSection /> : null}
      </div>
    );
  });
});
