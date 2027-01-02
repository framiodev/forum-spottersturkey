import Component from 'flarum/common/Component';
import app from 'flarum/forum/app';
import { track } from '../insights/tracker';
import { isModernView, isSidePost } from '../utils/modernView';

// SpotterCarousel component wraps the actual images into a slider.
// It will render the EXIF card (SpotterImageCard) for the currently visible image.
export default class SpotterCarousel extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    // this.attrs.images should be an array of { id, originalElement }
    this.images = this.attrs.images || [];
    this.currentIndex = 0;
    
    // We pass the SpotterImageCard component class as an attr to avoid circular dependency issues
    this.SpotterImageCard = this.attrs.SpotterImageCard;
    this.dotsContainer = this.attrs.dotsContainer;
    this.isExifOpen = false; // Carousel genelinde EXIF açık/kapalı durumu
  }

  nextSlide(e) {
    e.preventDefault();
    e.stopPropagation();
    if (this.currentIndex < this.images.length - 1) {
      this.currentIndex++;
      m.redraw();
    }
  }

  prevSlide(e) {
    e.preventDefault();
    e.stopPropagation();
    if (this.currentIndex > 0) {
      this.currentIndex--;
      m.redraw();
    }
  }

  setSlide(index) {
    this.currentIndex = index;
    m.redraw();
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.renderDots();
    this.updateContainerHeight();
    this.syncKunye();
    
    this.resizeHandler = () => this.updateContainerHeight();
    window.addEventListener('resize', this.resizeHandler);
    // Görsel sonradan inince ya da sütun daralınca yükseklik eski ölçüde kalmasın (altta boşluk)
    if (window.ResizeObserver && this.containerEl) {
      this.sizeObserver = new ResizeObserver(() => this.updateContainerHeight());
      this.containerEl.querySelectorAll('.SpotterCarousel-Slide').forEach((slide) => this.sizeObserver.observe(slide));
    }

    // Dokunmatik kaydırma: kaydırıcının kendi elemanına, kaydırıcı oluşurken bağlanır
    // (bileşen oluşurken eleman henüz yoksa dinleyiciler hiç bağlanmıyordu).
    this.bindTouch(this.containerEl);
  }

  /**
   * Yatay parmak kaydırması: şerit parmağı izler, bırakınca en yakın fotoğrafa oturur (tek seferde bir fotoğraf).
   * Dikey hareket sayfayı kaydırır (touch-action: pan-y), kayma hızı ne olursa olsun en fazla bir fotoğraf geçilir.
   */
  bindTouch(el) {
    if (!el || el._uaTouchBound) return;
    el._uaTouchBound = true;

    let sx = 0;
    let sy = 0;
    let t0 = 0;
    let dragging = false;
    let locked = false; // yön belirlendi mi
    let track = null;

    const reset = (animate) => {
      if (!track) return;
      track.style.transition = animate ? 'transform 0.3s ease-out' : 'none';
      track.style.transform = `translateX(-${this.currentIndex * 100}%)`;
    };

    el._uaTouchStart = (e) => {
      if (e.touches && e.touches.length > 1) { dragging = false; return; }
      const t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      sx = t.clientX;
      sy = t.clientY;
      t0 = Date.now();
      dragging = true;
      locked = false;
      track = el.querySelector('.SpotterCarousel-Track');
    };

    el._uaTouchMove = (e) => {
      if (!dragging || !track) return;
      const t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;
      if (!locked) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dy) > Math.abs(dx)) { dragging = false; return; } // dikey: sayfa kayar
        locked = true;
      }
      const last = this.images.length - 1;
      const w = el.clientWidth || 1;
      let off = dx;
      if ((this.currentIndex === 0 && dx > 0) || (this.currentIndex === last && dx < 0)) off = dx * 0.3; // uçlarda direnç
      track.style.transition = 'none';
      track.style.transform = `translateX(${-this.currentIndex * w + off}px)`;
      if (e.cancelable) e.preventDefault();
    };

    const finish = (e, cancelled) => {
      if (!dragging) return;
      dragging = false;
      if (!locked) return;
      const t = e.changedTouches && e.changedTouches[0];
      const dx = t ? t.clientX - sx : 0;
      const w = el.clientWidth || 1;
      const fast = Date.now() - t0 < 300 && Math.abs(dx) > 30;
      let next = this.currentIndex;
      if (!cancelled && (Math.abs(dx) > w * 0.2 || fast)) next = dx < 0 ? next + 1 : next - 1;
      next = Math.max(0, Math.min(this.images.length - 1, next));
      this.currentIndex = next;
      reset(true);
      m.redraw();
    };
    el._uaTouchEnd = (e) => finish(e, false);
    el._uaTouchCancel = (e) => finish(e, true);

    el.addEventListener('touchstart', el._uaTouchStart, { passive: true });
    el.addEventListener('touchmove', el._uaTouchMove, { passive: false });
    el.addEventListener('touchend', el._uaTouchEnd, { passive: true });
    el.addEventListener('touchcancel', el._uaTouchCancel, { passive: true });
  }

  unbindTouch(el) {
    if (!el || !el._uaTouchBound) return;
    el.removeEventListener('touchstart', el._uaTouchStart);
    el.removeEventListener('touchmove', el._uaTouchMove);
    el.removeEventListener('touchend', el._uaTouchEnd);
    el.removeEventListener('touchcancel', el._uaTouchCancel);
    el._uaTouchBound = false;
  }

  onupdate(vnode) {
    super.onupdate(vnode);
    // Gönderi istatistikleri: kaydırma (ulaşılan fotoğraf sırası, geri dönüş)
    if (this.lastIndex !== undefined && this.lastIndex !== this.currentIndex) {
      const post = this.element && this.element.closest('.Post[data-id]');
      const img = this.images[this.currentIndex];
      if (post) track('slide', post.getAttribute('data-id'), { n: this.currentIndex, l: this.currentIndex < this.lastIndex ? 'back' : 'next', i: img && img.id });
    }
    this.lastIndex = this.currentIndex;
    this.renderDots();
    this.updateContainerHeight();
    this.syncKunye();
  }

  /**
   * Birden çok açıklamalı mesaj: yalnızca açık fotoğrafın künye kartı
   * görünür. Kartlar HTML'de yerinde kalır (arama motorları hepsini okur);
   * gizli fotoğrafların ardındaki kartlar 1px'e indirildiği için açık kart
   * her zaman kaydırıcının hemen altına düşer.
   */
  syncKunye() {
    const kunyes = this.attrs.kunyes;
    if (!kunyes) return;
    const current = kunyes[this.currentIndex];
    kunyes.forEach((node) => {
      if (node) node.style.display = node === current ? '' : 'none';
    });
  }

  onremove(vnode) {
    if (this.resizeHandler) {
      window.removeEventListener('resize', this.resizeHandler);
    }
    if (this.sizeObserver) this.sizeObserver.disconnect();
    this.unbindTouch(this.containerEl);
  }

  updateContainerHeight() {
    // Künye yandayken fotoğraf alanının oranını stil belirler: ölçmek kaydırmayı duraksatır
    if (isSidePost()) return;
    if (!this.containerEl) return;
    const slides = this.containerEl.querySelectorAll('.SpotterCarousel-Slide');
    if (slides.length > this.currentIndex) {
      const currentSlide = slides[this.currentIndex];
      const updateHeight = () => {
        this.containerEl.style.height = currentSlide.offsetHeight + 'px';
      };
      
      const img = currentSlide.querySelector('img');
      if (img && !img.complete) {
        img.onload = updateHeight;
      } else {
        updateHeight();
      }
    }
  }

  renderDots() {
    if (!this.dotsContainer) return;
    m.render(this.dotsContainer, 
      <div className="SpotterCarousel-Dots" style={{ display: 'flex', justifyContent: 'center', gap: '8px', margin: '15px 0' }}>
        {this.images.map((_, idx) => (
          <div 
            key={idx}
            className={`SpotterCarousel-Dot ${idx === this.currentIndex ? 'active' : ''}`}
            onclick={this.setSlide.bind(this, idx)}
            style={{ 
              width: '10px', height: '10px', borderRadius: '50%', cursor: 'pointer',
              backgroundColor: idx === this.currentIndex ? 'var(--primary-color, #333)' : '#ccc',
              transition: 'background-color 0.3s'
            }}
          ></div>
        ))}
      </div>
    );
  }

  view() {
    if (!this.images || this.images.length === 0) return null;

    const currentItem = this.images[this.currentIndex];

    let src = '';
    let alt = '';
    
    const imgEl = currentItem.originalElement.tagName === 'IMG' 
                  ? currentItem.originalElement 
                  : currentItem.originalElement.querySelector('img');
                  
    if (imgEl) {
      src = imgEl.src;
      alt = imgEl.alt;
    }

    return (
      <div className="SpotterCarousel-Wrapper" style={{ margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
        
        {/* CAROUSEL CONTAINER */}
        <div 
          className="SpotterCarousel-Container" 
          oncreate={v => { this.containerEl = v.dom; this.bindTouch(v.dom); this.updateContainerHeight(); }}
          onremove={v => { this.unbindTouch(v.dom); }}
          onupdate={v => { this.updateContainerHeight(); }}
          style={{ position: 'relative', overflow: 'hidden', background: 'transparent', transition: 'height 0.4s ease-in-out', touchAction: 'pan-y' }}
        >
          
          {/* The Track */}
          <div className="SpotterCarousel-Track" style={{ 
            display: 'flex', 
            alignItems: 'flex-start',
            transition: 'transform 0.4s ease-in-out', 
            transform: `translateX(-${this.currentIndex * 100}%)`,
            width: '100%' 
          }}>
            {this.images.map((imgData, idx) => {
              let slideSrc = '';
              let slideAlt = '';
              const slideImgEl = imgData.originalElement.tagName === 'IMG' 
                            ? imgData.originalElement 
                            : imgData.originalElement.querySelector('img');
              if (slideImgEl) {
                slideSrc = slideImgEl.src;
                slideAlt = slideImgEl.alt;
              }
              return (
                <div key={idx} className="SpotterCarousel-Slide" style={{ flex: '0 0 100%', display: 'flex', justifyContent: 'center', alignItems: 'flex-start', width: '100%' }}>
                  <img
                    src={slideSrc}
                    alt={slideAlt}
                    width={slideImgEl ? slideImgEl.getAttribute('width') || undefined : undefined}
                    height={slideImgEl ? slideImgEl.getAttribute('height') || undefined : undefined}
                    decoding="async"
                    className={'spotter-lazy' + (slideImgEl && slideImgEl.complete && slideImgEl.naturalWidth ? ' is-loaded' : '')}
                    style={{ width: '100%', height: 'auto', display: 'block', margin: '0 auto', maxHeight: '850px', objectFit: 'cover' }}
                  />
                </div>
              );
            })}
          </div>

          {/* Navigation Arrows */}
          {this.currentIndex > 0 && (
            <div 
              className="SpotterCarousel-Arrow SpotterCarousel-Prev" 
              onclick={this.prevSlide.bind(this)}
              style={{ position: 'absolute', top: '50%', left: '10px', transform: 'translateY(-50%)', backgroundColor: 'rgba(0,0,0,0.5)', color: 'white', width: '40px', height: '40px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', zIndex: 10 }}
            >
              <i className="fas fa-chevron-left"></i>
            </div>
          )}
          
          {this.currentIndex < this.images.length - 1 && (
            <div 
              className="SpotterCarousel-Arrow SpotterCarousel-Next" 
              onclick={this.nextSlide.bind(this)}
              style={{ position: 'absolute', top: '50%', right: '10px', transform: 'translateY(-50%)', backgroundColor: 'rgba(0,0,0,0.5)', color: 'white', width: '40px', height: '40px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', zIndex: 10 }}
            >
              <i className="fas fa-chevron-right"></i>
            </div>
          )}

        </div>

        {/* Yeni tasarım: fotoğrafla kartın arasında ince çizgiler; dokununca o fotoğrafa geçer */}
        {isModernView() && this.images.length > 1 ? (
          <div className="SpotterCarousel-Bar">
            {this.images.map((_, idx) => (
              <button
                type="button"
                className={idx === this.currentIndex ? 'is-on' : ''}
                aria-label={`${idx + 1}. fotoğraf`}
                aria-current={idx === this.currentIndex ? 'true' : undefined}
                onclick={(e) => { e.stopPropagation(); this.setSlide(idx); }}
              ></button>
            ))}
          </div>
        ) : null}

        {/* EXIF CARD (updates based on currently visible image ID) */}
        {/* Anahtarlı öğe kendi dizisinde: kardeşleri anahtarsız, karışık anahtar hatası vermesin */}
        {this.SpotterImageCard && currentItem.id ? [(
          <div key={`exif-${currentItem.id}`} className="SpotterCarousel-ExifCard" style={{ margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
            {m(this.SpotterImageCard, {
              photoId: currentItem.id,
              post: this.attrs.post,
              disableImage: true,
              // Lightbox EXIF temasında (i) düğmesi carousel alanına yerleşir (görsel kartın içinde değil)
              imageWrapper: this.containerEl,
              currentIndex: this.currentIndex,
              totalCount: this.images.length,
              initialExifOpen: this.isExifOpen,
              onToggleExif: (state) => { this.isExifOpen = state; }
            })}
          </div>
        )] : null}

      </div>
    );
  }
}
