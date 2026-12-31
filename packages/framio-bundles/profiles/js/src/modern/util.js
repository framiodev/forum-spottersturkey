/** "Yeni tasarım" açık mı (768px ve üstü)? Kapalıyken ve telefonda özgün ekranlar çalışır. */
export const isModern = () => !!(window.FramioShowcase && window.FramioShowcase.isShowcase());
export const people = () => window.FramioShowcase.people;
