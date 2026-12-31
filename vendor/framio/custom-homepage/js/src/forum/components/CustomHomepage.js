import { siteLabel, loadingText, emptyText, shareText, photoFallbackTitle } from '../texts';
import app from 'flarum/forum/app';
import rememberShownUrl from '../utils/shownUrl';
import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import renderMobileHome from './MobileHomeFeed';
import PhotoViewer from './PhotoViewer';
import { isShowcase } from '../utils/newDesign';

const icon = (iconName, attrs = {}) => {
  attrs.className = (attrs.className || '') + ' icon ' + iconName;
  return m('i', attrs);
};

export default class CustomHomepage extends Component {
    oninit(vnode) {
        super.oninit(vnode);
        this.galleryPosts = [];
        this.loadingGallery = true;
        this.visibleLimit = 6;
        
        this.galleryMode = app.forum.attribute('framioCustomHomepageGalleryMode') || 'recent';
        this.clickBehavior = app.forum.attribute('framioCustomHomepageClickBehavior') || 'lightbox';
        
        this.curatedIds = JSON.parse(app.forum.attribute('framioCustomHomepageCurated') || '[]');
        
        try {
            this.coverOverrides = JSON.parse(app.forum.attribute('framioCustomHomepageCoverOverrides') || '{}');
        } catch(e) {
            this.coverOverrides = {};
        }
        
        this.lightboxOpen = false;
        this.infoPanelOpen = false;
        this.shareOpen = false;
        this.topicsOpen = false;
        this.activePostIndex = 0;
        this.activeImageIndex = 0;
        
        this.originalUrl = window.location.href;
        
        if (!app.store.all('tags').length) {
            app.store.find('tags').then(() => m.redraw()).catch(() => {});
        }
        this.initGalleryLoad();
    }

    oncreate(vnode) {
        super.oncreate(vnode);
        this.boundHandleKeydown = this.handleKeydown.bind(this);
        document.addEventListener('keydown', this.boundHandleKeydown);

        this.boundBeforeUnload = () => {
            if (this.lightboxOpen) {
                window.history.replaceState(null, '', this.originalUrl);
            }
        };
        window.addEventListener('beforeunload', this.boundBeforeUnload);
    }

    onremove(vnode) {
        super.onremove(vnode);
        document.removeEventListener('keydown', this.boundHandleKeydown);
        window.removeEventListener('beforeunload', this.boundBeforeUnload);
        $('body').removeClass('SpottersGallery-NoScroll');
    }

    handleKeydown(e) {
        if (!this.lightboxOpen) return;
        if (e.key === 'Escape') this.closeLightbox();
        if (isShowcase() && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return this.step(e.key === 'ArrowLeft' ? -1 : 1);
        if (e.key === 'ArrowLeft') this.prevPost(e);
        if (e.key === 'ArrowRight') this.nextPost(e);
        if (e.key === 'i' || e.key === 'I') this.toggleInfoPanel(e);
    }

    decodeHtml(text) {
        if (!text) return '';
        const txt = document.createElement("textarea");
        txt.innerHTML = text;
        return txt.value;
    }

    initGalleryLoad() {
        this.loadGalleryImagesParallel();
    }

    async loadGalleryImagesParallel() {
        try {
            const postPromises = [];
            for (let i = 0; i < 2; i++) { 
                postPromises.push(app.request({
                    method: 'GET',
                    url: app.forum.attribute('apiUrl') + '/posts',
                    params: { filter: { type: 'comment' }, sort: '-createdAt', include: 'discussion,user', page: { limit: 50, offset: i * 50 } } 
                }).catch(() => ({ data: [], included: [] })));
            }

            // Eski /api/spotter-images uç noktası kaldırıldı (ve hiçbir zaman
            // { data } biçiminde yanıt vermediği için bu listeye katkısı yoktu).
            // Görsel bilgisi homepage-posts yanıtındaki meta.spotterExifMap'ten gelir.
            const imgPromises = [];

            const customResPromise = app.request({
                method: 'GET',
                url: app.forum.attribute('apiUrl') + '/framio/homepage-posts',
                params: { include: 'discussion,user', page: { limit: 100 } }
            }).catch(() => ({ data: [], included: [], meta: {} }));

            const [postResults, imgResults, customRes] = await Promise.all([
                Promise.all(postPromises),
                Promise.all(imgPromises),
                customResPromise
            ]);

            let rawPosts = customRes.data || [];
            const metaExif = (customRes.meta && customRes.meta.spotterExifMap) ? customRes.meta.spotterExifMap : {};
            const includedMap = { users: new Map(), discussions: new Map() };
            const collectIncluded = (incList) => {
                for (const item of (incList || [])) {
                    if (item.type === 'users') includedMap.users.set(String(item.id), item.attributes || {});
                    if (item.type === 'discussions') includedMap.discussions.set(String(item.id), item.attributes || {});
                }
            };
            collectIncluded(customRes.included);

            for (const res of postResults) {
                if (res && res.data) rawPosts = rawPosts.concat(res.data);
                if (res && res.included) collectIncluded(res.included);
            }

            let rawImages = [];
            for (const res of imgResults) {
                if (res && res.data) rawImages = rawImages.concat(res.data);
            }

            let allGroups = this.buildGroups(rawPosts, metaExif, rawImages, includedMap);

            if (this.galleryMode === 'curated' && this.curatedIds.length > 0) {
                allGroups = allGroups.filter(post => 
                    post.images.some(img => this.curatedIds.includes(String(img.id)) || this.curatedIds.includes(parseInt(img.id)))
                );
            }

            this.galleryPosts = allGroups;

            this.loadingGallery = false;
            m.redraw();
        } catch (error) {
            this.loadingGallery = false;
            m.redraw();
        }
    }

    /**
     * Galeri belgesindeki mesajları kart/lightbox gruplarına çevirir (mesaj başına bir grup,
     * görseller ve EXIF eşleşmesiyle). Keşfet sayfası da aynı yapıyı kullanır.
     */
    buildGroups(rawPosts, metaExif = {}, rawImages = [], includedMap = null) {
        const uniquePosts = [];
        const seenPostIds = new Set();
        for (const p of rawPosts) {
            if (!seenPostIds.has(p.id)) {
                seenPostIds.add(p.id);
                uniquePosts.push(p);
            }
        }
        rawPosts = uniquePosts;

        const imageMap = new Map();
        for (const img of rawImages) {
            imageMap.set(String(img.id), img);
        }

        const groupedPosts = [];
        const processedImageIds = new Set();

        const extractBaseName = (url) => {
            if (!url) return '';
            let fileName = url.split('/').pop().split('?')[0];
            try { fileName = decodeURIComponent(fileName); } catch(e) {}
            return fileName.replace(/^thumb_/i, '').trim(); 
        };

        const cleanUrlFn = (rawUrl) => {
            let cleanUrl = this.decodeHtml(rawUrl); 
            try { 
                cleanUrl = decodeURI(cleanUrl); 
                cleanUrl = encodeURI(cleanUrl).replace(/\(/g, '%28').replace(/\)/g, '%29'); 
            } catch(e){}
            return cleanUrl;
        };

        for (const post of rawPosts) {
            // SADECE HTML FORMATINA ODAKLANIYORUZ (Sırrı çözen kısım burası!)
            const contentHtml = post.attributes?.contentHtml || '';
            const postNumber = post.attributes?.number;
            
            const postImages = [];
            const addedBaseNames = new Set();

            const addImage = (id, rawUrl) => {
                if (rawUrl && rawUrl.includes('firebasestorage') && !rawUrl.includes('thumb')) return;

                const cleanUrl = rawUrl ? cleanUrlFn(rawUrl) : null;
                let imgObj = null;
                
                if (id && imageMap.has(String(id))) {
                    imgObj = imageMap.get(String(id));
                    processedImageIds.add(String(id));
                } else if (cleanUrl) {
                    let mappedImg = null;
                    imageMap.forEach((img, imgId) => {
                        let mapUrl = cleanUrlFn((img.attributes ? img.attributes.url : img.url) || '');
                        if (mapUrl === cleanUrl && !processedImageIds.has(imgId)) mappedImg = img;
                    });

                    if (mappedImg) {
                        imgObj = mappedImg;
                        processedImageIds.add(String(mappedImg.id));
                    }
                }

                // EXIF KUSURSUZ EŞLEŞTİRİCİSİ
                let filename = cleanUrl ? cleanUrl.split('/').pop().split('?')[0] : '';
                try { filename = decodeURIComponent(filename); } catch(e){}
                let cleanFileName = filename.replace(/^thumb_/i, '').trim();
                
                let matchedExif = null;
                if (id && metaExif['id_' + id]) {
                    matchedExif = metaExif['id_' + id];
                } else if (metaExif['file_' + filename]) {
                    matchedExif = metaExif['file_' + filename];
                } else if (metaExif['file_' + cleanFileName]) {
                    matchedExif = metaExif['file_' + cleanFileName];
                } else if (metaExif['file_thumb_' + cleanFileName]) {
                    matchedExif = metaExif['file_thumb_' + cleanFileName];
                } else if (cleanUrl) {
                    let decodedTargetUrl = cleanUrl;
                    try { decodedTargetUrl = decodeURIComponent(cleanUrl); } catch(e){}
                    
                    for (let dbKey in metaExif) {
                        if (dbKey.startsWith('path_')) {
                            let cleanDbKey = dbKey.replace('path_', '');
                            try { cleanDbKey = decodeURIComponent(cleanDbKey); } catch(e){}
                            
                            if (decodedTargetUrl.includes(cleanDbKey) || decodedTargetUrl.endsWith(cleanDbKey)) {
                                matchedExif = metaExif[dbKey];
                                break;
                            }
                        }
                    }
                }

                if (!imgObj) {
                    imgObj = {
                        id: id || `virtual_${post.id}_${postImages.length}`,
                        attributes: {
                            url: cleanUrl,
                            original_url: cleanUrl ? cleanUrl.replace('thumb_', '') : '',
                            filename: this.decodeHtml(filename),
                            exif: matchedExif 
                        }
                    };
                } else if (matchedExif) {
                    if (imgObj.attributes) imgObj.attributes.exif = matchedExif;
                    else imgObj.exif = matchedExif;
                }

                if (imgObj) {
                    const finalUrl = cleanUrl || cleanUrlFn((imgObj.attributes ? imgObj.attributes.url : imgObj.url) || '');
                    const baseName = extractBaseName(finalUrl);
                    
                    if (baseName && !addedBaseNames.has(baseName)) {
                        postImages.push(imgObj);
                        addedBaseNames.add(baseName);
                    }
                }
            };

            // BBCODE TARAYICI BURADAN SİLİNDİ, RİSK SIFIRLANDI!
            // Yalnızca render edilmiş kusursuz HTML hedefleniyor.
            const imgRegex = /<img[^>]+src=["']?([^"'>]+)["']?/gi;
            let match;
            while ((match = imgRegex.exec(contentHtml)) !== null) {
                addImage(null, match[1]);
            }

            const spotterRegex = /\[spotter-image[^\]]*url=["']?([^\]"'\s]+)["']?[^\]]*\]/gi;
            while ((match = spotterRegex.exec(contentHtml)) !== null) {
                addImage(null, match[1]);
            }

            const mdRegex = /!\[[^\]]*\]\(([^)]+)\)/gi;
            while ((match = mdRegex.exec(contentHtml)) !== null) {
                addImage(null, match[1]);
            }

            if (postImages.length > 0) {
                let existingGroup = groupedPosts.find(g => g.real_post_id === post.id);

                if (existingGroup) {
                    postImages.forEach(newImg => {
                        const newUrl = cleanUrlFn((newImg.attributes ? newImg.attributes.url : newImg.url) || '');
                        const newBase = extractBaseName(newUrl);
                        const isDuplicate = existingGroup.images.some(exImg => {
                            const exUrl = cleanUrlFn((exImg.attributes ? exImg.attributes.url : exImg.url) || '');
                            return extractBaseName(exUrl) === newBase;
                        });
                        if (!isDuplicate) existingGroup.images.push(newImg);
                    });
                } else {
                    const userId = post.relationships?.user?.data?.id ? String(post.relationships.user.data.id) : null;
                    const discId = post.relationships?.discussion?.data?.id ? String(post.relationships.discussion.data.id) : null;
                    const userAttr = (includedMap && userId && includedMap.users.get(userId)) || null;
                    const discAttr = (includedMap && discId && includedMap.discussions.get(discId)) || null;
                    groupedPosts.push({
                        group_id: `post_${post.id}`,
                        real_post_id: post.id,
                        discussion_id: discId,
                        discussionTitle: (discAttr && discAttr.title) || '',
                        username: (userAttr && (userAttr.displayName || userAttr.username)) || '',
                        avatarUrl: (userAttr && userAttr.avatarUrl) || '',
                        userSlug: (userAttr && (userAttr.slug || userAttr.username)) || '',
                        post_number: postNumber,
                        images: postImages,
                        createdAt: post.attributes?.createdAt || null,
                        replies: discAttr && typeof discAttr.commentCount === 'number' ? Math.max(0, discAttr.commentCount - 1) : null,
                        postContentHtml: post.attributes?.contentHtml || '',
                        postContentLoaded: true,
                        postContentLoading: false,
                        autoCollections: Array.isArray(post.attributes?.autoCollections) ? post.attributes.autoCollections : []
                    });
                }
            }
        }

        const fallbackGroups = new Map();
        for (const img of rawImages) {
            if (!processedImageIds.has(String(img.id))) {
                const attr = img.attributes || img;
                let real_pid = attr.postId || attr.post_id || (img.relationships?.post?.data?.id);
                let disc_id = attr.discussionId || attr.discussion_id || (img.relationships?.discussion?.data?.id);
                let post_num = attr.number || attr.postNumber || attr.post_number || null;
                
                let timeStr = attr.createdAt || attr.created_at || '';
                let minuteGroup = timeStr ? timeStr.substring(0, 16) : 'none'; 
                
                let timestampMatch = (attr.url || '').match(/(?:thumb_)?(\d{10})_/);
                let uploadBatch = timestampMatch ? Math.floor(parseInt(timestampMatch[1]) / 60) : null;

                let groupId;
                if (real_pid) {
                    groupId = `post_${real_pid}`;
                } else {
                    let batchKey = uploadBatch || minuteGroup;
                    if (disc_id) {
                        groupId = `disc_${disc_id}_${batchKey}`;
                    } else if (uploadBatch) {
                        groupId = `batch_${uploadBatch}`; 
                    } else {
                        groupId = `img_${img.id}`;
                    }
                }
                
                if (!fallbackGroups.has(groupId)) {
                    fallbackGroups.set(groupId, {
                        group_id: groupId,
                        real_post_id: real_pid,
                        discussion_id: disc_id,
                        post_number: post_num,
                        images: [],
                        postContentHtml: null,
                        postContentLoading: false,
                        postContentLoaded: false
                    });
                }
                
                const group = fallbackGroups.get(groupId);
                const imgUrl = cleanUrlFn(attr.url || '');
                const imgBase = extractBaseName(imgUrl);
                const isDuplicate = group.images.some(exImg => {
                    const exUrl = cleanUrlFn((exImg.attributes ? exImg.attributes.url : exImg.url) || '');
                    return extractBaseName(exUrl) === imgBase;
                });
                
                if (!isDuplicate) {
                    group.images.push(img);
                }
            }
        }

        let allGroups = groupedPosts.concat(Array.from(fallbackGroups.values()));

        for (let group of allGroups) {
            if (group.images.length > 1 && group.real_post_id) {
                let coverIdx = -1;
                
                if (!Array.isArray(this.coverOverrides) && this.coverOverrides[group.real_post_id]) {
                    const savedCoverUrl = this.coverOverrides[group.real_post_id];
                    coverIdx = group.images.findIndex(img => cleanUrlFn((img.attributes ? img.attributes.url : img.url) || '') === savedCoverUrl);
                }
                
                if (coverIdx === -1 && Array.isArray(this.coverOverrides)) {
                    coverIdx = group.images.findIndex(img => this.coverOverrides.includes(String(img.id)) || this.coverOverrides.includes(parseInt(img.id)));
                }

                if (coverIdx > 0) {
                    let coverImg = group.images.splice(coverIdx, 1)[0];
                    group.images.unshift(coverImg);
                }
            }
        }

        return allGroups;
    }

    fetchPostContent(post) {
        if (post && post.real_post_id && !post.postContentLoaded && !post.postContentLoading) {
            post.postContentLoading = true;
            app.store.find('posts', post.real_post_id).then(postRecord => {
                post.postContentHtml = postRecord.contentHtml();
                post.postContentLoaded = true;
                post.postContentLoading = false;
                m.redraw();
            }).catch(() => {
                post.postContentLoaded = true;
                post.postContentLoading = false;
                m.redraw();
            });
        }
    }

    getAestheticTitle(post, fallbackTitle) {
        let cleanFallback = fallbackTitle;
        try {
            const txt = document.createElement('textarea');
            txt.innerHTML = fallbackTitle;
            cleanFallback = txt.value;
        } catch(e){}

        if (!post) return cleanFallback;
        
        let extractedTitle = null;
        let contentHtml = post.postContentHtml || (post.attributes ? post.attributes.contentHtml : null) || (typeof post.contentHtml === 'function' ? post.contentHtml() : null);

        if (contentHtml) {
            const temp = document.createElement('div');
            temp.innerHTML = contentHtml.replace(/<img[^>]*>/gi, '').replace(/<figure[^>]*>.*?<\/figure>/gi, '');
            
            const lis = temp.querySelectorAll('li');
            if (lis.length >= 2) {
                let company = lis[0].textContent.trim();
                if (company.includes('|')) company = company.split('|')[0].trim();
                else if (company.includes(' - ')) company = company.split(' - ')[0].trim();
                extractedTitle = `${company} & ${lis[1].textContent.trim()}`;
            } else if (lis.length === 1) {
                extractedTitle = lis[0].textContent.trim();
            }

            if (!extractedTitle) {
                const strongs = temp.querySelectorAll('strong, b');
                if (strongs.length >= 2) {
                    let company = strongs[0].textContent.trim();
                    if (company.includes('|')) company = company.split('|')[0].trim();
                    else if (company.includes(' - ')) company = company.split(' - ')[0].trim();
                    extractedTitle = `${company} & ${strongs[1].textContent.trim()}`;
                }
            }

            if (!extractedTitle) {
                const htmlLines = temp.innerHTML.split(/<br\s*\/?>|<\/p>|<\/div>|\n/i);
                const textLines = htmlLines.map(l => {
                    const div = document.createElement('div');
                    div.innerHTML = l;
                    return div.textContent.trim().replace(/^[-•*]+\s*/, '').trim(); 
                }).filter(l => l.length > 2 && !l.includes('[spotter'));

                if (textLines.length >= 2) {
                    let company = textLines[0];
                    if (company.includes('|')) company = company.split('|')[0].trim();
                    else if (company.includes(' - ')) company = company.split(' - ')[0].trim();
                    extractedTitle = `${company} & ${textLines[1]}`;
                }
            }
        }

        if (extractedTitle) return extractedTitle;

        let discussionId = post.discussion_id || (post.relationships && post.relationships.discussion && post.relationships.discussion.data ? post.relationships.discussion.data.id : null);
        if (!discussionId && typeof post.discussion === 'function' && post.discussion()) discussionId = post.discussion().id();

        if (discussionId) {
            const discussion = app.store.getById('discussions', discussionId);
            if (discussion && discussion.title()) {
                const dTitle = discussion.title();
                if (!dTitle.toLowerCase().includes('fotoğraf')) {
                    return dTitle;
                }
            }
        }

        return cleanFallback;
    }

    loadMore() {
        this.visibleLimit += 6;
        m.redraw();
    }

    updateBrowserUrl(post) {
        if (!post) return;
        const discussionId = post.discussion_id;
        const postNumber = post.post_number;
        if (discussionId) {
            let discussionUrl = app.route('discussion', { id: discussionId });
            if (postNumber) {
                discussionUrl += '/' + postNumber;
            }
            window.history.replaceState(null, '', discussionUrl);
            rememberShownUrl(discussionUrl);
        }
    }

    handlePostClick(e, postIndex) {
        e.preventDefault();
        const post = this.galleryPosts[postIndex];
        const discussionId = post.discussion_id;
        const postNumber = post.post_number;
        
        if (this.clickBehavior === 'link' && discussionId) {
            let routeUrl = app.route('discussion', { id: discussionId });
            if (postNumber) {
                routeUrl += '/' + postNumber;
            }
            m.route.set(routeUrl);
        } else {
            this.activePostIndex = postIndex;
            this.activeImageIndex = 0;
            this.lightboxOpen = true;
            this.infoPanelOpen = false;
            this.shareOpen = false;
        this.topicsOpen = false;
            $('body').addClass('SpottersGallery-NoScroll');
            document.cookie = "framio_lightbox_open=1; path=/";
            document.cookie = "framio_original_url=" + encodeURIComponent(this.originalUrl) + "; path=/";
            this.fetchPostContent(post);
            this.updateBrowserUrl(post);
            m.redraw();
        }
    }

    closeLightbox() {
        this.lightboxOpen = false;
        this.shareOpen = false;
        this.topicsOpen = false;
        $('body').removeClass('SpottersGallery-NoScroll');
        document.cookie = "framio_lightbox_open=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
        document.cookie = "framio_original_url=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
        window.history.replaceState(null, '', this.originalUrl);
        m.redraw();
    }

    nextPost(e) {
        if(e) e.stopPropagation();
        this.activePostIndex = (this.activePostIndex + 1) % this.galleryPosts.length;
        this.activeImageIndex = 0;
        this.shareOpen = false;
        this.topicsOpen = false;
        this.fetchPostContent(this.galleryPosts[this.activePostIndex]);
        this.updateBrowserUrl(this.galleryPosts[this.activePostIndex]);
        m.redraw();
    }

    prevPost(e) {
        if(e) e.stopPropagation();
        this.activePostIndex = (this.activePostIndex - 1 + this.galleryPosts.length) % this.galleryPosts.length;
        this.activeImageIndex = 0;
        this.shareOpen = false;
        this.topicsOpen = false;
        this.fetchPostContent(this.galleryPosts[this.activePostIndex]);
        this.updateBrowserUrl(this.galleryPosts[this.activePostIndex]);
        m.redraw();
    }

    nextImageInPost(e) {
        if(e) e.stopPropagation();
        const post = this.galleryPosts[this.activePostIndex];
        this.activeImageIndex = (this.activeImageIndex + 1) % post.images.length;
        m.redraw();
    }

    prevImageInPost(e) {
        if(e) e.stopPropagation();
        const post = this.galleryPosts[this.activePostIndex];
        this.activeImageIndex = (this.activeImageIndex - 1 + post.images.length) % post.images.length;
        m.redraw();
    }

    setImageIndex(idx, e) {
        if(e) e.stopPropagation();
        this.activeImageIndex = idx;
        m.redraw();
    }

    /** Yeni görünüm: oklar önce paylaşımın kendi fotoğraflarını, sonra sıradaki paylaşımı gezer */
    step(dir) {
        const next = this.activeImageIndex + dir;
        if (next >= 0 && next < this.galleryPosts[this.activePostIndex].images.length) return this.setImageIndex(next);
        if (dir > 0) return this.nextPost();
        this.prevPost();
        this.activeImageIndex = this.galleryPosts[this.activePostIndex].images.length - 1;
    }

    toggleInfoPanel(e) {
        if(e) e.stopPropagation();
        this.infoPanelOpen = !this.infoPanelOpen;
        m.redraw();
    }

    toggleShare(e) {
        if(e) e.stopPropagation();
        this.shareOpen = !this.shareOpen;
        if (this.shareOpen) this.topicsOpen = false;
        m.redraw();
    }

    toggleTopics(e) {
        if(e) e.stopPropagation();
        this.topicsOpen = !this.topicsOpen;
        if (this.topicsOpen) this.shareOpen = false;
        m.redraw();
    }

    copyBBCode(image, e) {
        if(e) e.stopPropagation();
        const attr = image.attributes || image;
        const bbcode = String(image.id).includes('virtual') 
            ? `[img]${attr.original_url || attr.url}[/img]` 
            : `[spotter-image id=${image.id} url=${attr.url} alt=${attr.filename}]`;
            
        const textArea = document.createElement("textarea");
        textArea.value = bbcode;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("Copy");
        textArea.remove();
        app.alerts.show({ type: 'success' }, 'BBCode kopyalandı!');
        this.shareOpen = false;
        this.topicsOpen = false; 
    }

    shareSocial(platform, image) {
        const url = encodeURIComponent(window.location.href); 
        const text = encodeURIComponent(shareText());
        let shareUrl = '';
        switch(platform) {
            case 'twitter': shareUrl = `https://twitter.com/intent/tweet?url=${url}&text=${text}`; break;
            case 'facebook': shareUrl = `https://www.facebook.com/sharer/sharer.php?u=${url}`; break;
            case 'whatsapp': shareUrl = `https://api.whatsapp.com/send?text=${text} ${url}`; break;
        }
        if (shareUrl) window.open(shareUrl, '_blank', 'width=600,height=400');
        this.shareOpen = false;
        this.topicsOpen = false;
    }

    /**
     * Kart ve küçük resimler için hafif görsel: görsel sunucusu ?w= ile boyutlandırıyorsa istenen genişlik kullanılır
     * (büyük görüntüleyici tam boyutu kullanmaya devam eder). Boyutlandırmayan adresler olduğu gibi kalır.
     */
    getSizedUrl(item, width) {
        const url = this.getDisplayUrl(item);
        if (/[?&]w=\d+/.test(url)) return url.replace(/([?&]w=)\d+/, '$1' + width);
        // Boyut parametresi olmayan bulut görseli (eski kayıt): görsel sunucusu ?w= ile küçültür (desteklemiyorsa yok sayar)
        if (/^https?:\/\//.test(url) && /\.(webp|jpe?g|png)$/i.test(url.split('?')[0])) return url + (url.includes('?') ? '&' : '?') + 'w=' + width;
        return url;
    }

    getDisplayUrl(item) {
        return (item.attributes ? item.attributes.url : item.url) || '';
    }

    getOriginalUrl(item) {
        return (item.attributes ? item.attributes.original_url || item.attributes.url : item.url) || '';
    }

    getExifDisplay(exifData) {
        let parsed = { camera: 'Bilinmiyor', lens: '-', exposure: '-', aperture: '-', iso: '-', focal: '-', date: 'Bilinmiyor' };
        if (exifData) {
            try {
                let data = typeof exifData === 'string' ? JSON.parse(exifData) : exifData;
                
                let make = data.make || data.Make || '';
                let model = data.model || data.Model || '';
                
                if (data.camera) {
                    parsed.camera = data.camera;
                } else if (make && model) {
                    if (model.toLowerCase().includes(make.toLowerCase())) {
                        parsed.camera = model;
                    } else {
                        parsed.camera = make + ' ' + model;
                    }
                } else {
                    parsed.camera = model || make || 'Bilinmiyor';
                }

                parsed.lens = data.lens || data.LensModel || data.Lens || '-';
                parsed.exposure = data.exposure || data.exposure_time || data.ExposureTime || '-';
                parsed.aperture = data.aperture || data.f_number || data.FNumber || '-';
                parsed.iso = data.iso || data.ISOSpeedRatings || data.ISO || '-';
                parsed.focal = data.focal || data.focal_length || data.FocalLength || '-';
                parsed.lat = data.lat || data.GPSLatitude;
                parsed.lon = data.lon || data.GPSLongitude;
                
                parsed.date = data.datetime_original || data.DateTimeOriginal || data.datetime || data.DateTime || data.date || 'Bilinmiyor';
            } catch(e) {}
        }
        return parsed;
    }

    renderCard(post, index) {
        const firstImage = post.images[0];
        const attr = firstImage.attributes || firstImage;
        const defaultTitle = attr.title || attr.filename || photoFallbackTitle();
        const title = this.getAestheticTitle(post, defaultTitle);

        return (
            <div 
                className={`LayoutA-Card ${post.isHovered ? 'is-hovered' : ''}`} 
                onclick={(e) => this.handlePostClick(e, index)}
                onmouseenter={() => { post.isHovered = true; m.redraw(); }}
                onmouseleave={() => { post.isHovered = false; m.redraw(); }}
            >
                <img 
                    src={this.getSizedUrl(firstImage, 480)} 
                    alt={title} 
                    title={title}
                    loading="lazy" 
                    className="framio-lazy-img"
                    oncreate={(vnode) => {
                        if (vnode.dom.complete) vnode.dom.classList.add('loaded');
                    }}
                    onload={(e) => e.target.classList.add('loaded')}
                />
                {post.images.length > 1 && (
                    <div className="MultiImageIcon">{icon('fas fa-clone')}</div>
                )}
                <div className="LayoutA-Overlay" style={{ zIndex: 9999 }}>
                    <div className="Title">{title}</div>
                </div>
            </div>
        );
    }

    renderLightbox() {
        const currentPost = this.galleryPosts[this.activePostIndex];
        if (!currentPost) return null;
        const currentImage = currentPost.images[this.activeImageIndex];
        const attr = currentImage.attributes || currentImage;
        const fileName = attr.filename || 'Fotoğraf';
        const displayTitle = this.getAestheticTitle(currentPost, attr.title || fileName);
        const description = attr.description || '';
        const discussionId = currentPost.discussion_id;
        const postNumber = currentPost.post_number;
        
        let discussionUrl = '';
        if (discussionId) {
            discussionUrl = app.route('discussion', { id: discussionId });
            if (postNumber) {
                discussionUrl += '/' + postNumber;
            }
        }
        
        // EĞER API'DEN GELEN NATIVE EXIF VARSA ONU KULLANMAK İÇİN GÜVENLİK AĞI!
        let rawExif = attr.exif || attr.exifData || attr.exif_data || attr.exifdata || null;
        const exif = this.getExifDisplay(rawExif);
        
        let dateTaken = exif.date;
        if (dateTaken !== 'Bilinmiyor') {
            try {
                const parts = dateTaken.split(' ');
                const dParts = parts[0].split(':');
                dateTaken = `${dParts[2]}.${dParts[1]}.${dParts[0]}` + (parts[1] ? ' ' + parts[1].substring(0,8) : '');
            } catch(e) {}
        }

        let cleanHtml = currentPost.postContentHtml || '';
        if (cleanHtml) {
            cleanHtml = cleanHtml.replace(/<img[^>]*>/gi, '')
                                 .replace(/<figure[^>]*>.*?<\/figure>/gi, '')
                                 .replace(/<hr[^>]*>/gi, '')
                                 .replace(/<p>\s*(<a[^>]*>\s*<\/a>\s*)?<\/p>/gi, '')
                                 .replace(/^(?:<br\s*\/?>\s*)+|(?:<br\s*\/?>\s*)+$/gi, '');
            
            const triviaRegex = /(T[\s\u00A0]*R[\s\u00A0]*[Iİ][\s\u00A0]*V[\s\u00A0]*[Iİ][\s\u00A0]*A|Merakl[ıi]s[ıi]na[\s\u00A0]*[Iİiı]nfo)/i;
            const triviaMatch = cleanHtml.match(triviaRegex);

            if (triviaMatch && discussionUrl) {
                let cutIndex = triviaMatch.index;
                let matchedText = triviaMatch[0]; 
                
                let displayHeader = matchedText.toLowerCase().includes('merak') ? 'MERAKLISINA INFO' : 'T R I V I A';
                
                const lastBlockquote = cleanHtml.lastIndexOf('<blockquote', cutIndex);
                const lastP = cleanHtml.lastIndexOf('<p', cutIndex);
                const lastBr = cleanHtml.lastIndexOf('<br', cutIndex);
                const lastHr = cleanHtml.lastIndexOf('<hr', cutIndex);
                
                const closestTag = Math.max(lastBlockquote, lastP, lastBr, lastHr);
                
                if (closestTag !== -1 && (cutIndex - closestTag) < 150) {
                    cutIndex = closestTag; 
                }

                cleanHtml = cleanHtml.substring(0, cutIndex);
                
                cleanHtml += `
                    <div style="margin-top: 15px; padding-top: 15px; border-top: 1px solid rgba(150,150,150,0.2); text-align: center;">
                        <span style="display: block; font-weight: bold; font-style: italic; font-size: 14px; color: inherit; letter-spacing: 2px; margin-bottom: 12px;">${displayHeader}</span>
                        <a href="${discussionUrl}" target="_blank" class="Button Button--primary" style="font-size: 12px; padding: 6px 12px; border-radius: 4px; text-decoration: none; display: inline-block;">
                            <i class="fas fa-external-link-square-alt" style="margin-right: 5px;"></i> Okumak İçin Konuya Git
                        </a>
                    </div>
                `;
            }
        }

        if (isShowcase()) {
            return (
                <PhotoViewer
                    title={displayTitle}
                    author={{ name: currentPost.username, avatar: currentPost.avatarUrl, href: app.route('user', { username: currentPost.userSlug || currentPost.username }) }}
                    topic={discussionId ? { title: currentPost.discussionTitle, href: discussionUrl } : null}
                    topics={(currentPost.autoCollections || []).map((c) => ({ title: c.title, href: c.url }))}
                    html={currentPost.postContentHtml}
                    postId={currentPost.real_post_id}
                    exif={exif}
                    photos={currentPost.images.map((img) => ({ id: img.id, src: this.getSizedUrl(img, 2048), thumb: this.getSizedUrl(img, 480), original: this.getOriginalUrl(img) }))}
                    index={this.activeImageIndex}
                    onphoto={(i) => this.setImageIndex(i)}
                    onstep={this.galleryPosts.length > 1 || currentPost.images.length > 1 ? (dir) => this.step(dir) : null}
                    onclose={() => this.closeLightbox()}
                    shareUrl={window.location.origin + discussionUrl}
                />
            );
        }

        const panelOpenClass = this.infoPanelOpen ? 'PanelOpen' : '';

        return (
            <div className="SpottersGallery-Lightbox" onclick={() => this.closeLightbox()}>
                <button className="SpottersGallery-CloseBtn" onclick={() => this.closeLightbox()} title="Kapat">
                    {icon('fas fa-times')}
                </button>

                <div className="SpottersGallery-Lightbox-Wrapper" onclick={() => this.closeLightbox()}>
                    <button className="OuterNav Prev" onclick={(e) => { e.stopPropagation(); this.prevPost(e); }}>
                        {icon('fas fa-chevron-left')}
                    </button>

                    <div className={`SpottersGallery-Lightbox-Body ${panelOpenClass}`} onclick={(e) => e.stopPropagation()}>
                        <div className="SpottersGallery-Lightbox-ImageArea">
                            <div className="SpottersGallery-ImageContainer">
                                
                                <button className={`SpottersGallery-InfoToggle ${this.infoPanelOpen ? 'active' : ''}`} onclick={(e) => this.toggleInfoPanel(e)} title="Detaylar">
                                    {icon('fas fa-info')}
                                </button>

                                {currentPost.images.length > 1 && (
                                    <>
                                        <button className="SpottersGallery-InnerNav prev" onclick={(e) => this.prevImageInPost(e)}>{icon('fas fa-angle-left')}</button>
                                        <button className="SpottersGallery-InnerNav next" onclick={(e) => this.nextImageInPost(e)}>{icon('fas fa-angle-right')}</button>
                                    </>
                                )}

                                <div className="SpottersGallery-FloatingActions" onclick={(e) => e.stopPropagation()}>
                                    
                                    <div style={{position: 'relative'}}>
                                        <button className="SpottersGallery-FloatBtn" onclick={(e) => this.toggleShare(e)} data-tooltip="Paylaş">
                                            {icon('fas fa-share-alt')}
                                        </button>
                                        {this.shareOpen && (
                                            <div className="SpottersShare-Popup">
                                                <a className="SpottersShare-Item" onclick={() => this.shareSocial('twitter', currentImage)}>{icon('fab fa-twitter')} Twitter</a>
                                                <a className="SpottersShare-Item" onclick={() => this.shareSocial('facebook', currentImage)}>{icon('fab fa-facebook')} Facebook</a>
                                                <a className="SpottersShare-Item" onclick={() => this.shareSocial('whatsapp', currentImage)}>{icon('fab fa-whatsapp')} WhatsApp</a>
                                                <div className="SpottersShare-Item" onclick={(e) => this.copyBBCode(currentImage, e)}>{icon('fas fa-link')} BBCode Kopyala</div>
                                            </div>
                                        )}
                                    </div>

                                    {discussionId && (
                                        (currentPost.autoCollections && currentPost.autoCollections.length > 0) ? (
                                            <div style={{position: 'relative'}}>
                                                <button className="SpottersGallery-FloatBtn primary" onclick={(e) => this.toggleTopics(e)} data-tooltip="Konuya Git">
                                                    {icon('fas fa-external-link-square-alt')}
                                                </button>
                                                {this.topicsOpen && (
                                                    <div className="SpottersShare-Popup" style={{minWidth: '220px'}}>
                                                        <a href={discussionUrl} target="_blank" className="SpottersShare-Item" onclick={() => { this.topicsOpen = false; }}>
                                                            {icon('fas fa-comments')} {currentPost.discussionTitle || 'Ana Konu'}
                                                        </a>
                                                        {currentPost.autoCollections.map((col) => (
                                                            <a href={col.url} target="_blank" className="SpottersShare-Item" onclick={() => { this.topicsOpen = false; }}>
                                                                {icon('fas fa-object-group')} {col.title}
                                                            </a>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        ) : (
                                            <a href={discussionUrl} target="_blank" className="SpottersGallery-FloatBtn primary" data-tooltip="Konuya Git">
                                                {icon('fas fa-external-link-square-alt')}
                                            </a>
                                        )
                                    )}
                                    <a href={this.getOriginalUrl(currentImage)} target="_blank" className="SpottersGallery-FloatBtn" data-tooltip="Orijinal Boyut">
                                        {icon('fas fa-expand-arrows-alt')}
                                    </a>
                                </div>

                                <img src={this.getDisplayUrl(currentImage)} alt={displayTitle} />
                                
                                {!this.infoPanelOpen && (
                                    <div className="SpottersGallery-OverlayTitle">
                                        {displayTitle}
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className={`SpottersGallery-InfoPanel ${this.infoPanelOpen ? 'is-open' : ''}`}>
                            <div className="SpottersGallery-InfoContent">
                                
                                <div className="SpottersGallery-SideCard TitleCard">
                                    <h2>{displayTitle}</h2>
                                </div>

                                {(cleanHtml || description) && (
                                    <div className="SpottersGallery-SideCard DescCard">
                                        <div className="SpottersGallery-DescHeader">
                                            <h4>{cleanHtml ? 'MESAJ KÜNYESİ' : 'FOTOĞRAF AÇIKLAMASI'}</h4>
                                        </div>
                                        <div className="SpottersGallery-DescContent" data-post-id={currentPost && currentPost.real_post_id ? String(currentPost.real_post_id) : undefined}>
                                            {cleanHtml ? (
                                                m.trust(cleanHtml)
                                            ) : (
                                                <p>{description}</p>
                                            )}
                                        </div>
                                    </div>
                                )}

                                <div className="SpottersGallery-SideCard ExifCard">
                                    <div className="ExifCard-Header">
                                        <h4>FOTOĞRAF BİLGİLERİ (EXIF)</h4>
                                    </div>
                                    <div className="ExifCard-Body">
                                        <div className="Exif-Row"><span className="label">Kamera</span><span className="value">{exif.camera}</span></div>
                                        <div className="Exif-Row"><span className="label">Lens</span><span className="value">{exif.lens}</span></div>
                                        <div className="Exif-StatsGrid">
                                            <div className="Exif-Row"><span className="label">Enstantane</span><span className="value">{exif.exposure}</span></div>
                                            <div className="Exif-Row"><span className="label">Diyafram</span><span className="value">{exif.aperture}</span></div>
                                            <div className="Exif-Row"><span className="label">ISO</span><span className="value">{exif.iso}</span></div>
                                            <div className="Exif-Row"><span className="label">Odak Uzaklığı</span><span className="value">{exif.focal}</span></div>
                                        </div>
                                    </div>
                                    <div className="Exif-Footer">
                                        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%'}}>
                                            <div style={{display: 'flex', flexDirection: 'column'}}>
                                                <span className="label">Çekim Tarihi</span>
                                                <span className="value">{dateTaken}</span>
                                            </div>
                                            {(exif.lat && exif.lon) && (
                                                <a href={`http://googleusercontent.com/maps.google.com/?q=${exif.lat},${exif.lon}`} target="_blank" className="Button Button--primary" style={{fontSize: '12px', padding: '6px 12px', borderRadius: '4px', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '6px', height: 'fit-content'}}>
                                                    {icon('fas fa-map-marker-alt')} Haritada Gör
                                                </a>
                                            )}
                                        </div>
                                    </div>
                                </div>

                            </div>
                        </div>
                    </div>

                    <button className="OuterNav Next" onclick={(e) => { e.stopPropagation(); this.nextPost(e); }}>
                        {icon('fas fa-chevron-right')}
                    </button>
                </div>

                {currentPost.images.length > 1 && (
                    <div className="SpottersGallery-Filmstrip" onclick={(e) => e.stopPropagation()}>
                        {currentPost.images.map((img, idx) => (
                            <div 
                                className={`SpottersGallery-Thumb ${this.activeImageIndex === idx ? 'active' : ''}`}
                                onclick={(e) => this.setImageIndex(idx, e)}
                            >
                                <img src={this.getSizedUrl(img, 250)} alt="thumbnail" loading="lazy" />
                            </div>
                        ))}
                    </div>
                )}
            </div>
        );
    }

    openMobileLightbox(post, index, openInfo = false) {
        this.activePostIndex = index;
        this.activeImageIndex = 0;
        this.lightboxOpen = true;
        this.infoPanelOpen = openInfo;
        this.shareOpen = false;
        this.topicsOpen = false;
        $('body').addClass('SpottersGallery-NoScroll');
        document.cookie = 'framio_lightbox_open=1; path=/';
        document.cookie = 'framio_original_url=' + encodeURIComponent(this.originalUrl) + '; path=/';
        if (this.fetchPostContent) this.fetchPostContent(post);
        if (this.updateBrowserUrl) this.updateBrowserUrl(post);
        m.redraw();
    }

    // Eski (Aşama 1 öncesi) mobil akış; yerini components/MobileHomeFeed.js aldı. Kullanılmıyor.
    renderMobileFeedLegacy() {
        const tags = (app.store.all('tags') || []).filter(t => !t.isChild()).sort((a, b) => (a.position() ?? 999) - (b.position() ?? 999));
        const posts = this.galleryPosts.slice(0, Math.max(this.visibleLimit, 10));

        const svgHeart = m('svg', { width: 21, height: 21, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
            m('path', { d: 'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z' }),
        ]);
        const svgComment = m('svg', { width: 21, height: 21, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
            m('path', { d: 'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z' }),
        ]);
        const svgSend = m('svg', { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
            m('line', { x1: 22, y1: 2, x2: 11, y2: 13 }),
            m('polygon', { points: '22 2 15 22 11 13 2 9 22 2' }),
        ]);
        const svgBookmark = m('svg', { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
            m('path', { d: 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z' }),
        ]);
        const svgDots = m('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'currentColor' }, [
            m('circle', { cx: 5, cy: 12, r: 1.8 }),
            m('circle', { cx: 12, cy: 12, r: 1.8 }),
            m('circle', { cx: 19, cy: 12, r: 1.8 }),
        ]);

        return m('div.UA-MobileFeed', [
            // 1. Sticky Kategori Hapları
            m('div.UA-MobileCats', [
                m('button.UA-MobileCatPill.is-active', { type: 'button', onclick: () => m.route.set('/') }, 'Tümü'),
                tags.map(tag => m('button.UA-MobileCatPill', {
                    type: 'button',
                    onclick: () => m.route.set(app.route.tag(tag)),
                }, tag.name())),
            ]),

            // 2. Kompakt Flickr Başlık Şeridi
            m('div.UA-MobileStrip', [
                m('div.UA-MobileStrip-text', [
                    m('div.UA-MobileStrip-title', 'Ulaşım Arşiv — Son Gönderiler'),
                    m('div.UA-MobileStrip-sub', 'Yüksek kaliteli ulaşım araçları fotoğraf arşivi'),
                ]),
                m('button.UA-MobileStrip-btn', {
                    type: 'button',
                    onclick: () => m.route.set(app.route('index', { sort: 'gallery' })),
                }, 'Galeri'),
            ]),

            // 3. Kenardan Kenara Instagram + Flickr Fotoğraf Akışı
            this.loadingGallery
                ? m('div.UA-MobileLoading', loadingText())
                : m('div.UA-MobileStream', posts.map((post, index) => {
                    const img = post.images && post.images[0];
                    if (!img) return null;
                    const title = this.decodeHtml(post.discussionTitle || img.title || photoFallbackTitle());
                    const author = post.username || (post.user && post.user.username) || (app.forum.attribute('title') || '');
                    const initial = author.charAt(0).toUpperCase();
                    const discussionId = post.discussionId || post.discussion_id;
                    const discussionUrl = discussionId ? `/d/${discussionId}${post.number ? '/' + post.number : ''}` : '/';

                    return m('article.UA-MobilePost', [
                        m('div.UA-MobilePost-header', [
                            m('div.UA-MobilePost-author', { onclick: () => m.route.set(discussionUrl) }, [
                                post.avatarUrl
                                    ? m('img.UA-MobilePost-avatarImg', { src: post.avatarUrl, alt: author })
                                    : m('div.UA-MobilePost-avatar', initial),
                                m('div.UA-MobilePost-meta', [
                                    m('div.UA-MobilePost-user', author),
                                    m('div.UA-MobilePost-sub', title),
                                ]),
                            ]),
                            m('button.UA-MobilePost-dots', {
                                type: 'button',
                                'aria-label': 'Konuya Git',
                                onclick: () => m.route.set(discussionUrl),
                            }, svgDots),
                        ]),

                        m('div.UA-MobilePost-media', { onclick: () => this.openMobileLightbox(post, index, false) }, [
                            m('img', { src: this.getSizedUrl(img, 800), alt: title }),
                            m('span.UA-MobilePost-hq', 'Yüksek Kalite'),
                            m('button.UA-MobilePost-exif', {
                                type: 'button',
                                'aria-label': 'EXIF & Künye',
                                onclick: (e) => {
                                    e.stopPropagation();
                                    this.openMobileLightbox(post, index, true);
                                },
                            }, 'i'),
                        ]),

                        m('div.UA-MobilePost-actions', [
                            m('div.UA-MobilePost-actionsLeft', [
                                m('button.UA-MobilePost-actBtn', { type: 'button', onclick: () => m.route.set(discussionUrl) }, svgHeart),
                                m('button.UA-MobilePost-actBtn', { type: 'button', onclick: () => m.route.set(discussionUrl) }, svgComment),
                                m('button.UA-MobilePost-actBtn', {
                                    type: 'button',
                                    onclick: () => {
                                        if (navigator.share) {
                                            navigator.share({ title, url: window.location.origin + discussionUrl }).catch(() => {});
                                        } else {
                                            m.route.set(discussionUrl);
                                        }
                                    },
                                }, svgSend),
                            ]),
                            m('button.UA-MobilePost-actBtn', { type: 'button', onclick: () => m.route.set(discussionUrl) }, svgBookmark),
                        ]),

                        m('div.UA-MobilePost-caption', [
                            m('div.UA-MobilePost-captionTitle', { onclick: () => m.route.set(discussionUrl) }, [
                                m('strong', author + ' '),
                                m('span', title),
                            ]),
                            m('button.UA-MobilePost-moreLink', {
                                type: 'button',
                                onclick: () => m.route.set(discussionUrl),
                            }, 'Konuya git ve yanıtları gör'),
                        ]),
                    ]);
                })),

            !this.loadingGallery && this.galleryPosts.length > 0 && m('div.UA-MobileFeed-footer', [
                m('button.Button.Button--primary', {
                    type: 'button',
                    onclick: () => m.route.set('/all', { sort: 'gallery' }),
                }, 'Daha Fazla Göster'),
            ]),
        ]);
    }

    view() {
        return (
            <div className="CustomHomepage-BottomArea">
                {renderMobileHome(this)}
                <div className="UA-DesktopHomepageGallery">
                {window.FramioAds && window.FramioAds.renderSlot('homepage_before_gallery')}
                <h3 className="LayoutA-SectionTitle">Son Eklenenler</h3>
                    
                    {this.loadingGallery ? (
                        <div className="Spotters-Skeleton-Container" style={{ minHeight: '300px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', margin: '20px 0', borderRadius: '12px', padding: '20px', textAlign: 'center' }}>
                            {app.forum.attribute('logoUrl') ? (
                                <img src={app.forum.attribute('logoUrl')} alt="Logo" style={{ maxHeight: '60px', marginBottom: '15px', opacity: '0.9', filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.5))' }} />
                            ) : (
                                <div style={{ fontSize: '40px', color: 'var(--primary-color)', marginBottom: '15px', textShadow: '0 2px 4px rgba(0,0,0,0.5)' }}>{icon('fas fa-camera-retro')}</div>
                            )}
                            <h3 style={{ fontFamily: '"Cairo", sans-serif', margin: '0', color: 'var(--heading-color)', fontSize: '20px', fontWeight: '700', textShadow: '0 2px 4px rgba(0,0,0,0.8)' }}>
                                {loadingText()}
                            </h3>
                        </div>
                    ) : this.galleryPosts.length > 0 ? (
                        <>
                            <div className="LayoutA-Grid">
                                {this.galleryPosts.slice(0, this.visibleLimit).map((post, index) => this.renderCard(post, index))}
                            </div>
                            {this.visibleLimit < this.galleryPosts.length && (
                                <div style={{ textAlign: 'center', marginTop: '30px' }}>
                                    <Button className="Button Button--primary" onclick={() => m.route.set('/all', { sort: 'gallery' })}>
                                        Daha Fazla Göster
                                    </Button>
                                </div>
                            )}
                        </>
                    ) : (
                        <p>Henüz fotoğraf bulunmuyor.</p>
                    )}
                </div>

                    {this.lightboxOpen && this.renderLightbox()}
                </div>
        );
    }
}