import Component from 'flarum/common/Component';

const PLATFORM_META = {
  facebook: { label: 'Facebook', icon: 'fab fa-facebook', color: '#1877f2' },
  instagram: { label: 'Instagram', icon: 'fab fa-instagram', color: '#e1306c' },
  threads: { label: 'Threads', icon: 'fas fa-at', color: '#111827' },
};

const normalizeHandle = (name) =>
  String(name || '')
    .toLowerCase()
    .replace(/^@/, '')
    .replace(/[^a-z0-9._]/g, '');

/**
 * Aynı page_id'ye sahip FB + IG hesaplarını ve aynı kullanıcı adına sahip Threads hesabını
 * tek bir açılır-kapanır marka kartında gruplar.
 */
export function groupUserAccounts(accounts) {
  const groups = [];
  const byPageId = new Map();
  const byHandle = new Map();

  // 1. Önce Facebook ve Instagram hesaplarını page_id üzerinden grupla
  (accounts || []).forEach((acc) => {
    if (acc.platform === 'threads') return;
    const key = acc.page_id || `${acc.platform}:${acc.account_id}`;
    let group = byPageId.get(key);
    if (!group) {
      group = {
        key,
        title: acc.account_name,
        accounts: [],
        sortOrder: acc.sort_order ?? 0,
      };
      byPageId.set(key, group);
      groups.push(group);
    }
    group.accounts.push(acc);
    if (acc.platform === 'facebook' && acc.account_name) {
      group.title = acc.account_name;
    }
    const h = normalizeHandle(acc.account_name);
    if (h) byHandle.set(h, group);
  });

  // 2. Threads hesaplarını aynı kullanıcı adına sahip gruba ekle, yoksa kendi grubunu oluştur
  (accounts || []).forEach((acc) => {
    if (acc.platform !== 'threads') return;
    const h = normalizeHandle(acc.account_name);
    let group = h ? byHandle.get(h) : null;
    if (!group) {
      group = {
        key: `threads:${acc.account_id}`,
        title: acc.account_name,
        accounts: [],
        sortOrder: acc.sort_order ?? 0,
      };
      groups.push(group);
    }
    group.accounts.push(acc);
  });

  return groups;
}

export default class GroupedAccountCards extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.expandedKeys = new Set();
  }

  toggleExpand(key) {
    if (this.expandedKeys.has(key)) {
      this.expandedKeys.delete(key);
    } else {
      this.expandedKeys.add(key);
    }
  }

  moveGroup(groups, index, delta) {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= groups.length) return;
    const copy = groups.slice();
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    const orderedIds = copy.flatMap((g) => g.accounts.map((a) => a.id));
    if (typeof this.attrs.onReorder === 'function') {
      this.attrs.onReorder(orderedIds);
    }
  }

  view() {
    const accounts = this.attrs.accounts || [];
    const selectable = !!this.attrs.selectable;
    const manageable = this.attrs.manageable !== false;
    const selectedIds = this.attrs.selectedIds instanceof Set ? this.attrs.selectedIds : new Set();
    const onSelectionChange = this.attrs.onSelectionChange;
    const onToggleDefault = this.attrs.onToggleDefault;
    const onDelete = this.attrs.onDelete;

    const groups = groupUserAccounts(accounts);

    if (groups.length === 0) {
      return (
        <div className="FramioSocial-EmptyAccounts">
          Henüz bağlı sosyal medya hesabınız yok. Yukarıdaki butonlarla Meta (Facebook & Instagram) veya Threads hesabınızı tek tıkla bağlayabilirsiniz.
        </div>
      );
    }

    const allSelected = selectable && accounts.length > 0 && accounts.every((a) => selectedIds.has(a.id));

    return (
      <div className="FramioSocial-GroupedList">
        {selectable && (
          <div className="FramioSocial-SelectAllBar">
            <button
              type="button"
              className="Button Button--link"
              onclick={() => {
                if (!onSelectionChange) return;
                const next = new Set(allSelected ? [] : accounts.map((a) => a.id));
                onSelectionChange(next);
              }}
            >
              <i className={allSelected ? 'far fa-square' : 'fas fa-check-double'} />{' '}
              {allSelected ? 'Seçimi Temizle' : 'Tümünü Seç'}
            </button>
            <span className="FramioSocial-SelectedCount">
              {selectedIds.size} / {accounts.length} hesap seçili
            </span>
          </div>
        )}

        {groups.map((group, idx) => {
          const isExpanded = this.expandedKeys.has(group.key);
          const groupAccountIds = group.accounts.map((a) => a.id);
          const groupAllSelected = selectable && groupAccountIds.every((id) => selectedIds.has(id));
          const groupSomeSelected = selectable && !groupAllSelected && groupAccountIds.some((id) => selectedIds.has(id));

          return (
            <div className={`FramioSocial-GroupCard ${isExpanded ? 'is-expanded' : ''}`} key={group.key}>
              <div
                className="FramioSocial-GroupHeader"
                onclick={() => this.toggleExpand(group.key)}
              >
                {selectable && (
                  <input
                    type="checkbox"
                    className="FramioSocial-GroupCheckbox"
                    checked={groupAllSelected}
                    indeterminate={groupSomeSelected}
                    onclick={(e) => {
                      e.stopPropagation();
                      if (!onSelectionChange) return;
                      const next = new Set(selectedIds);
                      if (groupAllSelected) {
                        groupAccountIds.forEach((id) => next.delete(id));
                      } else {
                        groupAccountIds.forEach((id) => next.add(id));
                      }
                      onSelectionChange(next);
                    }}
                  />
                )}

                {/* Olimpiyat halkası mantığında iç içe geçen profil avatarları */}
                <div className="FramioSocial-OlympicAvatars">
                  {group.accounts.slice(0, 3).map((acc, aIdx) => (
                    <div
                      className="FramioSocial-AvatarRing"
                      style={{ zIndex: 10 - aIdx }}
                      title={`${acc.account_name} (${acc.platform})`}
                    >
                      {acc.profile_picture_url ? (
                        <img src={acc.profile_picture_url} alt={acc.account_name} />
                      ) : (
                        <i className={(PLATFORM_META[acc.platform] || PLATFORM_META.facebook).icon} />
                      )}
                    </div>
                  ))}
                </div>

                <div className="FramioSocial-GroupInfo">
                  <div className="FramioSocial-GroupTitle">{group.title}</div>
                  <div className="FramioSocial-PlatformBadges">
                    {group.accounts.map((acc) => {
                      const pm = PLATFORM_META[acc.platform] || PLATFORM_META.facebook;
                      return (
                        <span className="FramioSocial-PlatformPill" style={{ color: pm.color }} title={pm.label}>
                          <i className={pm.icon} /> {pm.label}
                        </span>
                      );
                    })}
                  </div>
                </div>

                <div className="FramioSocial-GroupActions" onclick={(e) => e.stopPropagation()}>
                  {manageable && groups.length > 1 && (
                    <div className="FramioSocial-OrderBtns">
                      <button
                        type="button"
                        className="Button Button--icon"
                        disabled={idx === 0}
                        title="Yukarı Taşı"
                        onclick={() => this.moveGroup(groups, idx, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="Button Button--icon"
                        disabled={idx === groups.length - 1}
                        title="Aşağı Taşı"
                        onclick={() => this.moveGroup(groups, idx, 1)}
                      >
                        ↓
                      </button>
                    </div>
                  )}
                  <span className={`FramioSocial-Chevron ${isExpanded ? 'is-open' : ''}`}>▾</span>
                </div>
              </div>

              <div className={`FramioSocial-GroupBody ${isExpanded ? 'is-open' : ''}`}>
                <div className="FramioSocial-HierarchyList">
                  {group.accounts.map((acc) => {
                    const pm = PLATFORM_META[acc.platform] || PLATFORM_META.facebook;
                    const isChecked = selectable && selectedIds.has(acc.id);
                    return (
                      <div className="FramioSocial-ChildRow" key={acc.id}>
                        {selectable && (
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onchange={() => {
                              if (!onSelectionChange) return;
                              const next = new Set(selectedIds);
                              if (next.has(acc.id)) next.delete(acc.id);
                              else next.add(acc.id);
                              onSelectionChange(next);
                            }}
                          />
                        )}
                        <span className="FramioSocial-ChildIcon" style={{ color: pm.color }}>
                          <i className={pm.icon} />
                        </span>
                        <div className="FramioSocial-ChildMeta">
                          <div className="FramioSocial-ChildName">{acc.account_name}</div>
                          <div className="FramioSocial-TokenTag">
                            {acc.token_type === 'permanent' ? (
                              <span className="is-permanent">Sınırsız (Kalıcı) Token</span>
                            ) : (
                              <span className="is-auto">Otomatik Yenilenen Token</span>
                            )}
                          </div>
                        </div>

                        {manageable && (
                          <div className="FramioSocial-ChildActions">
                            <button
                              type="button"
                              className={`Button Button--icon FramioSocial-StarBtn ${acc.is_default ? 'is-active' : ''}`}
                              title={acc.is_default ? 'Varsayılanı Kaldır' : 'Varsayılan Yap'}
                              onclick={() => onToggleDefault && onToggleDefault(acc)}
                            >
                              ★
                            </button>
                            <button
                              type="button"
                              className="Button Button--icon FramioSocial-DeleteBtn"
                              title="Bağlantıyı Kaldır"
                              onclick={() => onDelete && onDelete(acc)}
                            >
                              <i className="fas fa-trash-alt" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  }
}
