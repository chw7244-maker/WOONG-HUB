import type { Entry } from './store.ts';

export type WebtoonCover = { source: 'kmas'; imageUrl: string };
export type WebtoonCoverCandidate = {
  title: string;
  platform: string;
  creator: string;
  cover: WebtoonCover;
};
export type WebtoonCatalog = { source: 'kmas'; id?: string; platform: string; creator: string };
export type WebtoonCandidate = { title: string; catalog: WebtoonCatalog; cover?: WebtoonCover };
export const webtoonPlatforms = ['네이버웹툰', '카카오웹툰', '카카오페이지'];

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
  if (source !== 'kmas' || typeof imageUrl !== 'string' || imageUrl.length > 500) {
    throw new Error('웹툰 표지 정보를 확인해주세요.');
  }
  const url = new URL(imageUrl);
  if (url.protocol !== 'https:' || !['www.kmas.or.kr', 'kmas.or.kr'].includes(url.hostname) ||
    url.href.length > 500 || url.username || url.password || url.port || url.hash ||
    [...url.searchParams.keys()].some(key => /prvkey|token|secret/i.test(key))) {
    throw new Error('웹툰 표지 주소를 확인해주세요.');
  }
  return { source, imageUrl: url.href };
}

export function webtoonPlatform(link: string): string {
  try {
    const { protocol, hostname, pathname, searchParams } = new URL(link);
    if (!['http:', 'https:'].includes(protocol)) return '';
    if (['comic.naver.com', 'm.comic.naver.com'].includes(hostname) &&
      /^\/webtoon\/(list|detail)\/?$/.test(pathname) && /^\d+$/.test(searchParams.get('titleId') ?? '')) return '네이버웹툰';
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
