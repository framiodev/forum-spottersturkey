import app from 'flarum/admin/app';
import ExtensionPage from 'flarum/admin/components/ExtensionPage';
import Button from 'flarum/common/components/Button';
import type Mithril from 'mithril';
import { ARTICLE_TYPE_LABELS, BlogApi, BlogCategory, BlogTemplate } from '../api';

export default class BlogAdminPage extends ExtensionPage {
  activeTab: 'settings' | 'categories' | 'templates' = 'settings';
  categories: BlogCategory[] = [];
  templates: BlogTemplate[] = [];

  // Category form
  catName = '';
  catColor = '#e74c3c';
  catDesc = '';

  // Template form
  tplName = '';
  tplType: 'haber' | 'inceleme' | 'rehber' | 'analiz' | 'dosya' = 'haber';
  tplContent = '## Özet\n\n## Detaylar\n\n:::info Önemli Not\nBuraya önemli bilgi ekleyin.\n:::\n';

  oninit(vnode: Mithril.Vnode<any, this>) {
    super.oninit(vnode);
    this.loadData();
  }

  loadData() {
    Promise.all([BlogApi.listCategories(true), BlogApi.listTemplates(true)]).then(([cRes, tRes]) => {
      this.categories = cRes.data || [];
      this.templates = tRes.data || [];
      m.redraw();
    });
  }

  addCategory(e: Event) {
    e.preventDefault();
    if (!this.catName.trim()) return;
    BlogApi.saveCategory({
      name: this.catName,
      color: this.catColor,
      description: this.catDesc || null,
      isActive: true,
    }).then(() => {
      this.catName = '';
      this.catDesc = '';
      this.loadData();
    });
  }

  deleteCategory(id: number) {
    if (!confirm('Bu kategoriyi silmek istediğinize emin misiniz?')) return;
    BlogApi.deleteCategory(id).then(() => this.loadData());
  }

  addTemplate(e: Event) {
    e.preventDefault();
    if (!this.tplName.trim()) return;
    BlogApi.saveTemplate({
      name: this.tplName,
      articleType: this.tplType,
      defaultContentMarkdown: this.tplContent,
      isActive: true,
    }).then(() => {
      this.tplName = '';
      this.loadData();
    });
  }

  deleteTemplate(id: number) {
    if (!confirm('Bu şablonu silmek istediğinize emin misiniz?')) return;
    BlogApi.deleteTemplate(id).then(() => this.loadData());
  }

  content() {
    return (
      <div className="ExtensionPage-settings FramioBlogAdmin">
        <div className="container">
          <div className="FramioBlogAdmin-tabs">
            <Button
              className={`Button ${this.activeTab === 'settings' ? 'Button--primary' : ''}`}
              onclick={() => (this.activeTab = 'settings')}
            >
              Genel Ayarlar
            </Button>
            <Button
              className={`Button ${this.activeTab === 'categories' ? 'Button--primary' : ''}`}
              onclick={() => (this.activeTab = 'categories')}
            >
              Kategoriler ({this.categories.length})
            </Button>
            <Button
              className={`Button ${this.activeTab === 'templates' ? 'Button--primary' : ''}`}
              onclick={() => (this.activeTab = 'templates')}
            >
              Yazı Şablonları ({this.templates.length})
            </Button>
          </div>

          {this.activeTab === 'settings' && (
            <div className="Form">
              {this.buildSettingComponent({
                setting: 'framio_blog_title',
                type: 'text',
                label: 'Blog / Haber Bölümü Başlığı',
                help: 'Örn: Ulaşım Haberleri & Arşiv Blogu veya Spotters Turkey Havacılık Haberleri',
              })}
              {this.buildSettingComponent({
                setting: 'framio_blog_description',
                type: 'textarea',
                label: 'Blog Açıklaması (SEO & Üst Bant)',
              })}
              {this.buildSettingComponent({
                setting: 'framio_blog_featured_count',
                type: 'number',
                label: 'Manşet Vitrin Yazı Sayısı',
              })}
              {this.buildSettingComponent({
                setting: 'framio_blog_default_image',
                type: 'text',
                label: 'Varsayılan Kapak Görseli URL',
              })}
              {this.buildSettingComponent({
                setting: 'framio_blog_add_sidebar_nav',
                type: 'boolean',
                label: 'Forum sol menüsüne Blog bağlantısı ekle',
              })}
              {this.buildSettingComponent({
                setting: 'framio_blog_moderate_comments',
                type: 'boolean',
                label: 'Yorumlar yayınlanmadan önce moderatör onayı gerektirsin',
              })}
              <div className="Form-group">{this.submitButton()}</div>
            </div>
          )}

          {this.activeTab === 'categories' && (
            <div>
              <form className="FramioBlogAdmin-inlineForm" onsubmit={(e: Event) => this.addCategory(e)}>
                <input
                  type="text"
                  className="FormControl"
                  placeholder="Yeni kategori adı (ör. Filo Haberleri)"
                  value={this.catName}
                  oninput={(e: InputEvent) => (this.catName = (e.target as HTMLInputElement).value)}
                />
                <input
                  type="color"
                  value={this.catColor}
                  onchange={(e: Event) => (this.catColor = (e.target as HTMLInputElement).value)}
                />
                <input
                  type="text"
                  className="FormControl"
                  placeholder="Kısa açıklama"
                  value={this.catDesc}
                  oninput={(e: InputEvent) => (this.catDesc = (e.target as HTMLInputElement).value)}
                />
                <Button type="submit" className="Button Button--primary">
                  Kategori Ekle
                </Button>
              </form>

              <table className="FramioBlogAdmin-table">
                <thead>
                  <tr>
                    <th>Renk</th>
                    <th>Ad</th>
                    <th>Slug</th>
                    <th>Yazı</th>
                    <th>İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {this.categories.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <span className="FramioBlogAdmin-dot" style={{ backgroundColor: c.color }} />
                      </td>
                      <td><strong>{c.name}</strong></td>
                      <td><code>{c.slug}</code></td>
                      <td>{c.articleCount ?? 0}</td>
                      <td>
                        <Button className="Button Button--danger" onclick={() => this.deleteCategory(c.id)}>
                          Sil
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {this.activeTab === 'templates' && (
            <div>
              <form className="FramioBlogAdmin-stackForm" onsubmit={(e: Event) => this.addTemplate(e)}>
                <div className="FramioBlogAdmin-row">
                  <input
                    type="text"
                    className="FormControl"
                    placeholder="Şablon adı (ör. Araç İnceleme Şablonu)"
                    value={this.tplName}
                    oninput={(e: InputEvent) => (this.tplName = (e.target as HTMLInputElement).value)}
                  />
                  <select
                    className="FormControl"
                    value={this.tplType}
                    onchange={(e: Event) => (this.tplType = (e.target as HTMLSelectElement).value as any)}
                  >
                    {Object.entries(ARTICLE_TYPE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  className="FormControl"
                  rows={5}
                  value={this.tplContent}
                  oninput={(e: InputEvent) => (this.tplContent = (e.target as HTMLTextAreaElement).value)}
                />
                <Button type="submit" className="Button Button--primary">
                  Şablon Ekle
                </Button>
              </form>

              <table className="FramioBlogAdmin-table">
                <thead>
                  <tr>
                    <th>Şablon Adı</th>
                    <th>Tür</th>
                    <th>İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {this.templates.map((t) => (
                    <tr key={t.id}>
                      <td><strong>{t.name}</strong></td>
                      <td>{ARTICLE_TYPE_LABELS[t.articleType] || t.articleType}</td>
                      <td>
                        <Button className="Button Button--danger" onclick={() => this.deleteTemplate(t.id)}>
                          Sil
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }
}
