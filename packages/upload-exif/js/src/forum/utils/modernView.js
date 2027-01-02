/** Framio Custom Homepage'in "Yeni tasarım"ı açık mı? Bilgisayar, tablet ve telefonda aynıdır; kapalıyken özgün görünüm çalışır. */
export const isModernView = () => !!(window.FramioShowcase && window.FramioShowcase.isShowcase());

/** Sitenin ortak büyük fotoğraf görünümü */
export const sharedViewer = () => (isModernView() ? window.FramioShowcase.Viewer : null);

/** Yan künye düzeni: Akış ve profilde de tartışmadaki kaydırmalı gönderi kullanılır, mozaik kurulmaz */
export const isSidePost = () => isModernView() && !!(window.FramioShowcase.isSidePost && window.FramioShowcase.isSidePost());
