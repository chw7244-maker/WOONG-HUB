import type { Entry } from './store.ts';

export type WebtoonCover = { source: 'kmas' | 'naver'; imageUrl: string };
export type WebtoonCoverCandidate = {
  title: string;
  platform: string;
  creator: string;
  cover: WebtoonCover;
};
export type WebtoonCatalog = { source: 'kmas'; id?: string; platform: string; creator: string };
export type WebtoonCandidate = { title: string; catalog: WebtoonCatalog; cover?: WebtoonCover };
export const webtoonPlatforms = ['네이버웹툰', '카카오웹툰', '카카오페이지'];

export function webtoonCoverLoads(url: string, signal: AbortSignal, createImage = () => new Image()): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise(resolve => {
    const image = createImage();
    const abort = () => finish(false);
    const timeout = setTimeout(abort, 9000);
    function finish(loaded: boolean) {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      image.onload = image.onerror = null;
      if (!loaded) image.removeAttribute('src');
      resolve(loaded);
    }
    signal.addEventListener('abort', abort, { once: true });
    image.referrerPolicy = 'no-referrer';
    image.onload = () => finish(image.naturalWidth > 0);
    image.onerror = abort;
    image.src = url;
  });
}

export async function usableWebtoonCovers(
  items: WebtoonCoverCandidate[], recommended: number | null, currentUrl: string | undefined, signal: AbortSignal,
  loads = webtoonCoverLoads,
) {
  const suggested = recommended === null ? undefined : items[recommended];
  const alternatives = items.filter(item => item.cover.imageUrl !== currentUrl);
  const available = await Promise.all(alternatives.map(item => loads(item.cover.imageUrl, signal)));
  const usable = alternatives.filter((_, index) => available[index]);
  const index = suggested ? usable.indexOf(suggested) : -1;
  return { items: usable, selected: index === -1 ? null : index };
}

export const savedWebtoonCoverUrl = (cover: WebtoonCover) => `/api/watch/webtoon-cover?${new URLSearchParams({ src: cover.imageUrl })}`;

export function validateWebtoonCatalog(value: unknown): WebtoonCatalog {
  if (!value || typeof value !== 'object') throw new Error('만화규장각 작품 정보를 확인해주세요.');
  const { source, id, platform, creator } = value as WebtoonCatalog;
  if (source !== 'kmas' || (id !== undefined && (typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id))) ||
    typeof platform !== 'string' || platform.length > 100 || typeof creator !== 'string' || creator.length > 243) {
    throw new Error('만화규장각 작품 정보를 확인해주세요.');
  }
  return { source, ...(id !== undefined && { id }), platform: platform.trim(), creator: creator.trim() };
}

export function validateWebtoonCover(value: unknown): WebtoonCover {
  if (!value || typeof value !== 'object') throw new Error('웹툰 표지 정보를 확인해주세요.');
  const { source, imageUrl } = value as WebtoonCover;
  const cover = webtoonCoverFromUrl(imageUrl);
  if (source !== cover.source) throw new Error('웹툰 표지 출처를 확인해주세요.');
  return cover;
}

export function webtoonCoverFromUrl(imageUrl: unknown): WebtoonCover {
  if (typeof imageUrl !== 'string' || imageUrl.length > 500) throw new Error('웹툰 표지 주소를 확인해주세요.');
  const url = new URL(imageUrl);
  if (url.protocol !== 'https:' || url.href.length > 500 || url.username || url.password || url.port || url.hash) {
    throw new Error('웹툰 표지 주소를 확인해주세요.');
  }
  if (['www.kmas.or.kr', 'kmas.or.kr'].includes(url.hostname) &&
    ![...url.searchParams.keys()].some(key => /prvkey|token|secret/i.test(key))) return { source: 'kmas', imageUrl: url.href };
  if (url.hostname === 'shared-comic.pstatic.net' &&
    /^\/thumb\/webtoon\/\d{1,12}\/thumbnail\/[\w.-]+\.(?:jpe?g|png|webp|gif)$/i.test(url.pathname) &&
    (!url.search || /^\?type=[\w-]+$/.test(url.search))) return { source: 'naver', imageUrl: url.href };
  throw new Error('웹툰 표지 주소를 확인해주세요.');
}

export function naverWebtoonTitleId(link: string) {
  try {
    const url = new URL(link);
    const id = url.searchParams.get('titleId');
    if (['http:', 'https:'].includes(url.protocol) && ['comic.naver.com', 'm.comic.naver.com'].includes(url.hostname) &&
      !url.username && !url.password && !url.port && /^\/webtoon\/(list|detail)\/?$/.test(url.pathname) && id && /^\d{1,12}$/.test(id)) return id;
  } catch {}
}

export function webtoonPlatform(link: string): string {
  if (naverWebtoonTitleId(link)) return '네이버웹툰';
  try {
    const { protocol, hostname, pathname, searchParams } = new URL(link);
    if (!['http:', 'https:'].includes(protocol)) return '';
    if (hostname === 'webtoon.kakao.com' && /^\/content\/.+\/\d+\/?$/.test(pathname)) return '카카오웹툰';
    if (['page.kakao.com', 'm.page.kakao.com'].includes(hostname) &&
      (/^\/content\/\d+\/?$/.test(pathname) || (/^\/home\/?$/.test(pathname) && /^\d+$/.test(searchParams.get('seriesId') ?? '')))) return '카카오페이지';
  } catch {}
  return '';
}

export const webtoonMatchKey = (value: string) => value.normalize('NFC').toLowerCase().replace(/\s+/g, '');

export function webtoonEntryPlatform(entry: Entry) {
  const savedPlatform = entry.watch?.webtoonCatalog?.platform;
  return webtoonPlatform(entry.url) ||
    (savedPlatform ? webtoonPlatforms.find(platform => webtoonMatchKey(platform) === webtoonMatchKey(savedPlatform)) ?? '' : '');
}

export function existingWebtoon(entries: Entry[], candidate: WebtoonCandidate, exceptId?: string) {
  const title = webtoonMatchKey(candidate.title);
  const platform = webtoonMatchKey(candidate.catalog.platform);
  return entries.find(entry => {
    if (entry.id === exceptId || entry.watch?.type !== 'webtoon') return false;
    const existing = entry.watch.webtoonCatalog;
    if (existing?.id && candidate.catalog.id) return existing.id === candidate.catalog.id;
    const previousPlatform = webtoonMatchKey(existing?.platform || webtoonPlatform(entry.url));
    return webtoonMatchKey(entry.title) === title && (!platform || !previousPlatform || platform === previousPlatform);
  });
}
