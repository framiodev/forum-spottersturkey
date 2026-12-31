/** Framio Custom Homepage'in "Yeni tasarım"ı açık mı (768px ve üstü)? Kapalıyken ve telefonda özgün görünüm çalışır. */
export const isModernView = () => !!(window.FramioShowcase && window.FramioShowcase.isShowcase());

/** Sitenin ortak büyük fotoğraf görünümü */
export const sharedViewer = () => (isModernView() ? window.FramioShowcase.Viewer : null);
