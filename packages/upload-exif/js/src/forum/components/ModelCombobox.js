import Component from 'flarum/common/Component';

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
        .trim();

export default class ModelCombobox extends Component {
    oninit(vnode) {
        super.oninit(vnode);
        this.isOpen = false;
        this.isFiltering = false;
        this.highlightIndex = -1;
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
            options = [],
            disabled = false,
            placeholder = 'Model seçin veya yazın',
            style = {},
            label = 'Model',
            onChange = () => {},
        } = vnode.attrs;

        const filtered = this.getFilteredOptions(options, value);
        const trimmedVal = String(value || '').trim();
        const hasExactMatch = options.some((opt) => normalizeTr(opt) === normalizeTr(trimmedVal));
        const showCustomRow = this.isFiltering && trimmedVal.length > 0 && !hasExactMatch;

        const handleKeyDown = (e) => {
            if (disabled) return;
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
                        value={value}
                        disabled={disabled}
                        placeholder={placeholder}
                        aria-label={label}
                        autocomplete="off"
                        style={{
                            ...style,
                            width: '100%',
                            paddingRight: value && !disabled ? '54px' : '32px',
                        }}
                        onfocus={() => {
                            if (disabled) return;
                            this.isOpen = true;
                            this.isFiltering = false;
                            this.highlightIndex = -1;
                        }}
                        onclick={() => {
                            if (disabled) return;
                            this.isOpen = true;
                            this.isFiltering = false;
                        }}
                        oninput={(e) => {
                            onChange(e.target.value);
                            this.isOpen = true;
                            this.isFiltering = true;
                            this.highlightIndex = -1;
                        }}
                        onkeydown={handleKeyDown}
                        onblur={() => {
                            // Listeye ve düğmelere basmak odağı almaz (mousedown engellenir); odak gidince liste kapanır
                            this.isOpen = false;
                            this.isFiltering = false;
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
                        title="Modelleri göster"
                        aria-label="Modelleri göster"
                        onmousedown={(e) => {
                            e.preventDefault();
                            if (disabled) return;
                            if (this.isOpen && !this.isFiltering) {
                                this.isOpen = false;
                            } else {
                                this.isOpen = true;
                                this.isFiltering = false;
                                this.highlightIndex = -1;
                                const input = this.element && this.element.querySelector('input');
                                if (input) input.focus();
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

                {this.isOpen && !disabled && (
                    <div
                        className="FramioModelCombobox-menu"
                        style={{
                            position: 'absolute',
                            top: 'calc(100% + 4px)',
                            left: 0,
                            right: 0,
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
                                            {opt}
                                        </span>
                                        {isSelected && <i className="fas fa-check" style={{ fontSize: '11px', flexShrink: 0 }} />}
                                    </div>
                                );
                            })
                        ) : !showCustomRow ? (
                            <div style={{ padding: '8px 10px', fontSize: '12px', color: 'var(--muted-color, #888)' }}>
                                Kayıtlı model bulunamadı — elle yazabilirsiniz.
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
