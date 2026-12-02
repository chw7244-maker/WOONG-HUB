export type ReadingCandidate = {
  title: string;
  author?: string;
  publisher?: string;
  platform?: string;
  isbn?: string;
  url?: string;
  thumbnail?: string;
};

export function normalizeIsbn(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const isbn = value.trim().replace(/[\s-]/g, '').toUpperCase();
  if (/^(?:\d{9}[\dX]|97[89]\d{10})$/.test(isbn)) return isbn;
}

export function normalizeReadingCoverUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value || value.length > 2000) return;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !/\.(?:pstatic\.net|daumcdn\.net|kakaocdn\.net)$/.test(url.hostname) ||
      (url.hostname === 'page.kakaocdn.net' && url.pathname.startsWith('/pageweb/shared/'))) return;
    url.hash = '';
    if (url.href.length <= 2000) return url.href;
  } catch { return; }
}

export const savedReadingCoverUrl = (source?: string) => source ? `/api/watch/reading-cover?${new URLSearchParams({ src: source })}` : '';
