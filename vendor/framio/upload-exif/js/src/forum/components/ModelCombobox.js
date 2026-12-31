import Component from 'flarum/common/Component';
import { isModernView } from '../utils/modernView';

const normalizeTr = (str) =>
    String(str || '')
        .toLocaleLowerCase('tr-TR')
        .replace(/ı/g, 'i')
        .replace(/İ/g, 'i')
        .replace(/ş/g, 's')
        .replace(/ğ/g, 'g')
        .replace(/ü/g, 'u')
        .replace(/ö/g, 'o')
        .replace(/ç/g, 'c')
        .replace(/â/g, 'a')
        .replace(/î/g, 'i')
        .replace(/û/g, 'u')
        .trim();

const SHOWN = 40;
const FREQUENT = 8;

/**
 * Uzun öneri listesinde arama (firma, çekim yeri). Her öneri: { value, note, count, label }; label listede görünen kısa addır.
 * Kelimeler ayrı ayrı da aranır ("burdur bucak"), yol numarası tiresiz de bulunur ("o31").
 * Sıra: adı yazılanla başlayanlar, bir kelimesi başlayanlar, içinde geçenler; her grupta forumda çok kullanılan önce.
 */
function findSuggestions(options, text, first = []) {
    const q = normalizeTr(text);
    // Kutu boşken forumda en çok kullanılanlar; hiç kullanılmamışsa listenin başı
    if (!q) {
        const used = options.filter((o) => o.count);
        const likely = first.map((v) => options.find((o) => o.value === v) || { value: v });
        return likely.concat((used.length ? used : options).filter((o) => !first.includes(o.value))).slice(0, FREQUENT);
    }
    const words = q.split(/[\s-]+/).filter(Boolean);
    const groups = [[], [], [], []];
    options.forEach((o) => {
        o.key = o.key || normalizeTr(o.value + ' ' + (o.note || '') + (/^[a-z]-\d/i.test(o.value) ? ' ' + o.value.replace('-', '') : ''));
        const at = o.key.indexOf(q);
        if (at === -1) {
            if (words.length && words.every((w) => o.key.includes(w))) groups[3].push(o);
            return;
        }
        groups[at === 0 ? 0 : o.key.includes(' ' + q) ? 1 : 2].push(o);
    });
    return [].concat(...groups).slice(0, SHOWN);
}

const isTouch = () => window.matchMedia('(pointer: coarse)').matches;

/**
 * Yazarak süzülen açılır liste. strict: yalnız listedeki değerler seçilir (marka); yazılan metin aramadır, seçim
 * yapılmadan kapanırsa eski değer kalır.
 * suggest: serbest yazılan alan (firma, çekim yeri); liste yalnız öneridir, eşleşme yoksa hiç açılmaz.
 */
export default class ModelCombobox extends Component {
    oninit(vnode) {
        super.oninit(vnode);
        this.isOpen = false;
        this.isFiltering = false;
        this.highlightIndex = -1;
        this.query = '';
        this._handleOutsideClick = (e) => {
            if (this.isOpen && this.element && !this.element.contains(e.target)) {
                this.isOpen = false;
                this.isFiltering = false;
                this.highlightIndex = -1;
                m.redraw();
            }
        };
    }

    oncreate(vnode) {
        super.oncreate(vnode);
        document.addEventListener('mousedown', this._handleOutsideClick);
    }

    onremove(vnode) {
        super.onremove(vnode);
        document.removeEventListener('mousedown', this._handleOutsideClick);
    }

    onupdate(vnode) {
        super.onupdate(vnode);
        const menu = this.isOpen && isModernView() ? this.element.querySelector('.FramioModelCombobox-menu') : null;
        if (!menu) {
            this.menuShown = false;
            return;
        }
        if (!this.menuShown) {
            this.menuShown = true;
            // Liste ekrana sığar: altta yer azsa yukarı açılır
            const box = this.element.getBoundingClientRect();
            const below = window.innerHeight - box.bottom - 20;
            const above = box.top - 20;
            const up = getComputedStyle(menu).top === 'auto' || menu.getBoundingClientRect().bottom <= box.top || (below < 230 && above > below);
            menu.classList.toggle('is-up', up);
            menu.style.maxHeight = Math.max(150, Math.min(336, up ? above : below)) + 'px';
            const selected = menu.querySelector('.is-selected');
            if (selected) menu.scrollTop = selected.offsetTop - (menu.clientHeight - selected.offsetHeight) / 2;
        } else if (this.byKey) {
            const row = menu.querySelector('.is-active');
            if (row) row.scrollIntoView({ block: 'nearest' });
        }
        this.byKey = false;
    }

    getFilteredOptions(options, value) {
        if (!this.isFiltering || !value) return options;
        const q = normalizeTr(value);
        if (!q) return options;
        return options.filter((opt) => normalizeTr(opt).includes(q));
    }

    selectValue(val, onChange) {
        onChange(val);
        this.isOpen = false;
        this.isFiltering = false;
        this.highlightIndex = -1;
        m.redraw();
    }

    view(vnode) {
        const {
            value = '',
            options: all = [],
            disabled = false,
            placeholder = 'Model seçin veya yazın',
            style = {},
            label = 'Model',
            strict = false,
            suggest = false,
            first = [], // yapay zekânın kesinleştiremediği adaylar: listenin başında, "olası" notuyla
            onTouch,
            onChange = () => {},
        } = vnode.attrs;

        const options = suggest || !first.length ? all : first.filter((x) => all.includes(x) || !strict).concat(all.filter((x) => !first.includes(x)));
        const shown = strict && this.isFiltering ? this.query : value;
        // Dolu alana girince liste açılmaz; yazınca ya da oka basınca açılır
        const items = suggest ? (this.isOpen && (this.isFiltering || !value || this.byArrow) ? findSuggestions(options, this.isFiltering ? shown : '', first) : []) : null;
        const details = items && new Map(items.map((o) => [o.value, o]));
        const filtered = items ? items.map((o) => o.value) : this.getFilteredOptions(options, shown);
        const trimmedVal = String(value || '').trim();
        const hasExactMatch = options.some((opt) => normalizeTr(opt) === normalizeTr(trimmedVal));
        const showCustomRow = !strict && !suggest && this.isFiltering && trimmedVal.length > 0 && !hasExactMatch;

        const handleKeyDown = (e) => {
            if (disabled) return;
            this.byKey = e.key === 'ArrowDown' || e.key === 'ArrowUp';
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (!this.isOpen) {
                    this.isOpen = true;
                    this.highlightIndex = 0;
                } else {
                    const max = filtered.length - 1;
                    this.highlightIndex = max >= 0 ? Math.min(this.highlightIndex + 1, max) : -1;
                }
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (this.isOpen) {
                    this.highlightIndex = Math.max(this.highlightIndex - 1, 0);
                }
            } else if (e.key === 'Enter') {
                if (this.isOpen) {
                    e.preventDefault();
                    if (this.highlightIndex >= 0 && this.highlightIndex < filtered.length) {
                        this.selectValue(filtered[this.highlightIndex], onChange);
                    } else {
                        this.isOpen = false;
                        this.isFiltering = false;
                    }
                }
            } else if (e.key === 'Escape') {
                if (this.isOpen) {
                    e.preventDefault();
                    e.stopPropagation();
                    this.isOpen = false;
                    this.isFiltering = false;
                    this.highlightIndex = -1;
                }
            }
        };

        return (
            <div className="FramioModelCombobox" style={{ position: 'relative', width: '100%' }}>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <input
                        type="text"
                        className="FormControl"
                        value={shown}
                        readonly={strict && isTouch()}
                        disabled={disabled}
                        placeholder={placeholder}
                        aria-label={label}
                        autocomplete="off"
                        style={{
                            ...style,
                            width: '100%',
                            paddingRight: value && !disabled ? '54px' : '32px',
                        }}
                        onfocus={(e) => {
                            if (disabled) return;
                            if (strict && !isTouch()) e.target.select();
                            this.isOpen = true;
                            this.isFiltering = false;
                            this.highlightIndex = -1;
                        }}
                        onclick={(e) => {
                            if (disabled) return;
                            if (onTouch && onTouch()) return;
                            if (strict && !isTouch()) e.target.select();
                            this.isOpen = true;
                            this.isFiltering = false;
                        }}
                        oninput={(e) => {
                            if (strict) this.query = e.target.value;
                            else onChange(e.target.value);
                            this.isOpen = true;
                            this.isFiltering = true;
                            // Listeden seçilecekse Enter ilk sonucu alır
                            this.highlightIndex = strict && e.target.value ? 0 : -1;
                        }}
                        onkeydown={handleKeyDown}
                        onblur={() => {
                            // Listeye ve düğmelere basmak odağı almaz (mousedown engellenir); odak gidince liste kapanır
                            this.isOpen = false;
                            this.isFiltering = false;
                            this.byArrow = false;
                            // "varan" yazılıp geçildiyse künyeye listedeki yazım girer: "Varan"
                            const listed = suggest && value ? options.find((o) => normalizeTr(o.value) === normalizeTr(value)) : null;
                            if (listed && listed.value !== value) onChange(listed.value);
                        }}
                    />

                    {value && !disabled && (
                        <button
                            type="button"
                            title="Temizle"
                            aria-label="Temizle"
                            onmousedown={(e) => {
                                e.preventDefault();
                                onChange('');
                                this.isOpen = true;
                                this.isFiltering = false;
                                this.highlightIndex = -1;
                                const input = this.element && this.element.querySelector('input');
                                if (input) input.focus();
                            }}
                            style={{
                                position: 'absolute',
                                right: '28px',
                                top: '50%',
                                transform: 'translateY(-50%)',
                                background: 'transparent',
                                border: 'none',
                                cursor: 'pointer',
                                color: 'var(--muted-color, #888)',
                                padding: '2px 5px',
                                fontSize: '13px',
                                lineHeight: 1,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                            }}
                        >
                            <i className="fas fa-times" />
                        </button>
                    )}

                    <button
                        type="button"
                        disabled={disabled}
                        title={label + ' listesi'}
                        aria-label={label + ' listesi'}
                        onmousedown={(e) => {
                            e.preventDefault();
                            if (disabled) return;
                            this.byArrow = suggest && !this.byArrow;
                            if (suggest ? !this.byArrow : this.isOpen && !this.isFiltering) {
                                this.isOpen = false;
                            } else {
                                this.isOpen = true;
                                this.isFiltering = false;
                                this.highlightIndex = -1;
                                const input = this.element && this.element.querySelector('input');
                                if (input) {
                                    input.focus();
                                    if (strict && !isTouch()) input.select();
                                }
                            }
                        }}
                        style={{
                            position: 'absolute',
                            right: '4px',
                            top: '50%',
                            transform: 'translateY(-50%)',
                            background: 'transparent',
                            border: 'none',
                            cursor: disabled ? 'not-allowed' : 'pointer',
                            color: 'var(--muted-color, #777)',
                            padding: '4px 6px',
                            fontSize: '12px',
                            lineHeight: 1,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            opacity: disabled ? 0.45 : 0.85,
                        }}
                    >
                        <i className={`fas ${this.isOpen ? 'fa-chevron-up' : 'fa-chevron-down'}`} />
                    </button>
                </div>

                {this.isOpen && !disabled && (!suggest || filtered.length > 0) && (
                    <div
                        className="FramioModelCombobox-menu"
                        style={{
                            position: 'absolute',
                            top: 'calc(100% + 4px)',
                            left: 0,
                            right: 0,
                            minWidth: first.length ? '210px' : undefined,
                            zIndex: 10050,
                            background: 'var(--body-bg, #fff)',
                            color: 'var(--text-color, #222)',
                            border: '1px solid var(--control-bg-shaded, rgba(128,128,128,0.28))',
                            borderRadius: '8px',
                            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.18)',
                            maxHeight: '220px',
                            overflowY: 'auto',
                            padding: '4px',
                        }}
                    >
                        {filtered.length > 0 ? (
                            filtered.map((opt, idx) => {
                                const isSelected = trimmedVal && normalizeTr(opt) === normalizeTr(trimmedVal);
                                const isHighlighted = idx === this.highlightIndex;
                                return (
                                    <div
                                        key={opt}
                                        className={(isSelected ? 'is-selected' : '') + (isHighlighted ? ' is-active' : '')}
                                        onmousedown={(e) => {
                                            e.preventDefault();
                                            this.selectValue(opt, onChange);
                                        }}
                                        onmouseenter={() => {
                                            this.highlightIndex = idx;
                                        }}
                                        style={{
                                            padding: '7px 10px',
                                            borderRadius: '6px',
                                            cursor: 'pointer',
                                            fontSize: '13px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: '8px',
                                            fontWeight: isSelected ? '600' : '400',
                                            background: isHighlighted
                                                ? 'var(--control-bg, rgba(128,128,128,0.14))'
                                                : isSelected
                                                  ? 'var(--control-bg, rgba(128,128,128,0.08))'
                                                  : 'transparent',
                                            color: isSelected ? 'var(--primary-color, inherit)' : 'inherit',
                                        }}
                                    >
                                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                            {(details && details.get(opt).label) || opt}
                                            {first.includes(opt) ? <small>olası</small> : details && details.get(opt).note ? <small>{details.get(opt).note}</small> : null}
                                        </span>
                                        {details && details.get(opt).count && !isSelected ? <em>{details.get(opt).count}</em> : null}
                                        {isSelected && <i className="fas fa-check" style={{ fontSize: '11px', flexShrink: 0 }} />}
                                    </div>
                                );
                            })
                        ) : !showCustomRow ? (
                            <div style={{ padding: '8px 10px', fontSize: '12px', color: 'var(--muted-color, #888)' }}>
                                {strict ? 'Listede yok' : 'Kayıtlı model bulunamadı, elle yazabilirsiniz.'}
                            </div>
                        ) : null}

                        {showCustomRow && (
                            <div
                                onmousedown={(e) => {
                                    e.preventDefault();
                                    this.selectValue(trimmedVal, onChange);
                                }}
                                style={{
                                    padding: '7px 10px',
                                    borderRadius: '6px',
                                    cursor: 'pointer',
                                    fontSize: '13px',
                                    borderTop: filtered.length > 0 ? '1px solid rgba(128,128,128,0.18)' : 'none',
                                    marginTop: filtered.length > 0 ? '4px' : '0',
                                    color: 'var(--primary-color, #4d698e)',
                                    fontWeight: '600',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                }}
                            >
                                <i className="fas fa-plus" style={{ fontSize: '11px' }} />
                                <span>"{trimmedVal}" olarak kullan</span>
                            </div>
                        )}
                    </div>
                )}
            </div>
        );
    }
}
