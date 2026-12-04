import app from 'flarum/common/app';

export interface BlogUser {
  id: number;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface BlogCategory {
  id: number;
  parentId: number | null;
  name: string;
  slug: string;
  description: string | null;
  color: string;
  icon: string | null;
  sortOrder: number;
  isActive: boolean;
  metaTitle: string | null;
  metaDescription: string | null;
  articleCount?: number;
}

export interface BlogTag {
  id: number;
  name: string;
  slug: string;
}

export interface BlogArticle {
  id: number;
  authorId: number;
  categoryId: number | null;
  title: string;
  slug: string;
  subtitle: string | null;
  summary: string | null;
  contentMarkdown?: string;
  contentHtml?: string;
  featuredImage: string | null;
  featuredImageAlt: string | null;
  featuredImageCaption: string | null;
  articleType: 'haber' | 'inceleme' | 'rehber' | 'analiz' | 'dosya';
  status: 'draft' | 'pending' | 'scheduled' | 'published' | 'archived';
  isFeatured: boolean;
  isBreaking: boolean;
  allowComments: boolean;
  readingTimeMinutes: number;
  viewsCount: number;
  metaTitle: string | null;
  metaDescription: string | null;
  focusKeyword: string | null;
  canonicalUrl: string | null;
  publishedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  author: BlogUser | null;
  category: BlogCategory | null;
  tags: BlogTag[];
}

export interface BlogComment {
  id: number;
  articleId: number;
  userId: number;
  parentId: number | null;
  content: string;
  status: 'published' | 'pending' | 'hidden';
  createdAt: string | null;
  updatedAt: string | null;
  user: BlogUser | null;
}

export interface BlogTemplate {
  id: number;
  name: string;
  articleType: 'haber' | 'inceleme' | 'rehber' | 'analiz' | 'dosya';
  description: string | null;
  defaultContentMarkdown: string;
  isActive: boolean;
}

export const ARTICLE_TYPE_LABELS: Record<string, string> = {
  haber: 'Haber',
  inceleme: 'İnceleme',
  rehber: 'Rehber',
  analiz: 'Analiz',
  dosya: 'Özel Dosya',
};

export const STATUS_LABELS: Record<string, string> = {
  draft: 'Taslak',
  pending: 'Onay Bekliyor',
  scheduled: 'Zamanlandı',
  published: 'Yayında',
  archived: 'Arşiv',
};

function apiUrl(path: string): string {
  return `${app.forum.attribute('apiUrl')}${path}`;
}

export const BlogApi = {
  listArticles(params: Record<string, string | number | boolean | undefined> = {}) {
    const clean: Record<string, string> = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== null) {
        clean[k] = String(v);
      }
    });
    return app.request<{ data: BlogArticle[]; meta: { total: number; limit: number; offset: number; hasMore: boolean } }>({
      method: 'GET',
      url: apiUrl('/blog/articles'),
      params: clean,
    });
  },

  getArticle(slugOrId: string | number, edit = false) {
    return app.request<{ data: BlogArticle; related: BlogArticle[] }>({
      method: 'GET',
      url: apiUrl(`/blog/articles/${encodeURIComponent(String(slugOrId))}`),
      params: edit ? { edit: '1' } : {},
    });
  },

  saveArticle(payload: Record<string, unknown>, id?: number) {
    return app.request<{ data: BlogArticle }>({
      method: id ? 'PATCH' : 'POST',
      url: id ? apiUrl(`/blog/articles/${id}`) : apiUrl('/blog/articles'),
      body: payload,
    });
  },

  deleteArticle(id: number) {
    return app.request<{ deleted: boolean }>({
      method: 'DELETE',
      url: apiUrl(`/blog/articles/${id}`),
    });
  },

  listCategories(all = false) {
    return app.request<{ data: BlogCategory[] }>({
      method: 'GET',
      url: apiUrl('/blog/categories'),
      params: all ? { all: '1' } : {},
    });
  },

  saveCategory(payload: Record<string, unknown>, id?: number) {
    return app.request<{ data: BlogCategory }>({
      method: id ? 'PATCH' : 'POST',
      url: id ? apiUrl(`/blog/categories/${id}`) : apiUrl('/blog/categories'),
      body: payload,
    });
  },

  deleteCategory(id: number) {
    return app.request<{ deleted: boolean }>({
      method: 'DELETE',
      url: apiUrl(`/blog/categories/${id}`),
    });
  },

  listComments(articleId: number) {
    return app.request<{ data: BlogComment[] }>({
      method: 'GET',
      url: apiUrl(`/blog/articles/${articleId}/comments`),
    });
  },

  createComment(articleId: number, content: string, parentId?: number | null) {
    return app.request<{ data: BlogComment }>({
      method: 'POST',
      url: apiUrl(`/blog/articles/${articleId}/comments`),
      body: { content, parentId: parentId || null },
    });
  },

  updateComment(id: number, payload: { content?: string; status?: string }) {
    return app.request<{ data: BlogComment }>({
      method: 'PATCH',
      url: apiUrl(`/blog/comments/${id}`),
      body: payload,
    });
  },

  deleteComment(id: number) {
    return app.request<{ deleted: boolean }>({
      method: 'DELETE',
      url: apiUrl(`/blog/comments/${id}`),
    });
  },

  listTemplates(all = false) {
    return app.request<{ data: BlogTemplate[] }>({
      method: 'GET',
      url: apiUrl('/blog/templates'),
      params: all ? { all: '1' } : {},
    });
  },

  saveTemplate(payload: Record<string, unknown>, id?: number) {
    return app.request<{ data: BlogTemplate }>({
      method: id ? 'PATCH' : 'POST',
      url: id ? apiUrl(`/blog/templates/${id}`) : apiUrl('/blog/templates'),
      body: payload,
    });
  },

  deleteTemplate(id: number) {
    return app.request<{ deleted: boolean }>({
      method: 'DELETE',
      url: apiUrl(`/blog/templates/${id}`),
    });
  },

  previewMarkdown(markdown: string) {
    return app.request<{ html: string; readingTimeMinutes: number }>({
      method: 'POST',
      url: apiUrl('/blog/preview'),
      body: { markdown },
    });
  },

  uploadImage(file: File) {
    const formData = new FormData();
    formData.append('file', file);
    return app.request<{ url: string; path: string }>({
      method: 'POST',
      url: apiUrl('/blog/upload-image'),
      body: formData,
      serialize: (raw) => raw,
    });
  },
};

export function formatTurkishDate(iso: string | null): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}
