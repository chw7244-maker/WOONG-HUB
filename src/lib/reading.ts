export type ReadingCandidate = {
  title: string;
  author?: string;
  publisher?: string;
  platform?: string;
  isbn?: string;
  url?: string;
  thumbnail?: string;
  edition?: string;
  format?: string;
};

export const nationalLibraryCoverSource = 'nl-isbn';
export const daumBookCoverSource = 'daum-book';
export type BookCoverSource = typeof nationalLibraryCoverSource | typeof daumBookCoverSource;
export const nationalLibraryIsbnGuide = 'https://www.nl.go.kr/NL/contents/N31101030500.do';
export const daumBookCoverGuide = 'https://developers.kakao.com/docs/ko/daum-search/dev-guide#search-book';

export function normalizeIsbn(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const isbn = value.trim().replace(/[\s-]/g, '').toUpperCase();
  if (/^(?:\d{9}[\dX]|97[89]\d{10})$/.test(isbn)) return isbn;
}

export function bookIsbnKey(value: unknown): string | undefined {
  const isbn = normalizeIsbn(value);
  if (!isbn || isbn.length === 13) return isbn;
  const digits = '978' + isbn.slice(0, 9);
  const sum = [...digits].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return digits + (10 - sum % 10) % 10;
}

export function nationalLibraryCoverUrl(value: unknown) {
  if (typeof value !== 'string' || !/^(?:https?:\/\/|\/)/i.test(value) || /\\/.test(value)) return;
  const url = readingHttpsUrl(value.replace(/^http:\/\//i, 'https://'), 'https://www.nl.go.kr');
  if (!url || (url.hostname !== 'nl.go.kr' && !url.hostname.endsWith('.nl.go.kr')) ||
    [...url.searchParams.keys()].some(key => /(?:key|token|auth|secret)/i.test(key))) return;
  url.hash = '';
  return url.href.length <= 2000 ? url.href : undefined;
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

export function bookCoverUrl(value: unknown, source: BookCoverSource) {
  if (source === nationalLibraryCoverSource) return nationalLibraryCoverUrl(value);
  if (source !== daumBookCoverSource) return;
  const url = normalizeReadingCoverUrl(value);
  if (url && /\.(?:daumcdn\.net|kakaocdn\.net)$/.test(new URL(url).hostname)) return url;
}

export const savedReadingCoverUrl = (source?: string) => source ? `/api/watch/reading-cover?${new URLSearchParams({ src: source })}` : '';

export function readingHttpsUrl(value: unknown, base?: string) {
  if (typeof value !== 'string' || !value || value.length > 2000) return;
  try {
    const url = new URL(value, base);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port) return url;
  } catch { return; }
}

export const naverSeriesOrigin = 'https://series.naver.com';
const kakaoPage = 'https://page.kakao.com';

export function readingNovelLink(value: unknown, base?: string) {
  const url = readingHttpsUrl(value, base);
  if (!url) return;
  if (['series.naver.com', 'm.series.naver.com'].includes(url.hostname) && /^\/novel\/detail\.(?:series|nhn)$/.test(url.pathname)) {
    const id = url.searchParams.get('productNo');
    if (/^[1-9]\d{0,11}$/.test(id ?? '')) return { url: `${naverSeriesOrigin}/novel/detail.series?productNo=${id}`, id, platform: '네이버 시리즈' };
  }
  if (url.origin === kakaoPage) {
    const id = url.pathname.match(/^\/(?:content\/([1-9]\d{0,11})(?:\/(?:product-list|home))?|home\/(?:[^/]+\/)?([1-9]\d{0,11}))\/?$/)?.slice(1).find(Boolean);
    if (id) return { url: `${kakaoPage}/content/${id}`, id, platform: '카카오페이지' };
  }
}

export function daumBookId(value: unknown) {
  const url = readingHttpsUrl(value);
  const id = url?.origin === 'https://search.daum.net' && url.pathname === '/search' && url.searchParams.get('bookId');
  if (id && /^\d+$/.test(id)) return id;
}

export function readingCoverIdentity(type: string, link: string, isbn?: string) {
  if (type === 'novel') return readingNovelLink(link)?.url;
  if (type !== 'book') return;
  const number = normalizeIsbn(isbn);
  if (number) return `isbn:${number}`;
  const bookId = daumBookId(link);
  if (bookId) return `daum:${bookId}`;
}
