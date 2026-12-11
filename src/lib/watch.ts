import type { Entry } from './store.ts';
import { addCalendarDays, isCalendarDay } from './calendar.ts';
import { bookCoverUrl, bookIsbnKey, normalizeIsbn, normalizeReadingCoverUrl, readingCoverIdentity, savedReadingCoverUrl, type BookCoverSource } from './reading.ts';
import { savedWebtoonCoverUrl, validateWebtoonCatalog, validateWebtoonCover, type WebtoonCatalog, type WebtoonCover } from './webtoon.ts';

export const watchTypes = { movie: '영화', tv: '드라마', anime: '애니', webtoon: '웹툰', novel: '웹소설', book: '도서' } as const;
export const watchRatingSteps = Array.from({ length: 11 }, (_, index) => index / 2);
export const watchStatuses = { planned: '볼 예정', watching: '보는 중', completed: '완료' } as const;
export const readingStatuses = { planned: '읽을 예정', watching: '읽는 중', completed: '읽기 완료' } as const;
const workStatuses = { planned: '예정', watching: '진행 중', completed: '완료' } as const;
export const maxWatchProgress = 99999;
export const watchDays = ['월', '화', '수', '목', '금', '토', '일'] as const;
export const webtoonNewsEvents = { start: '연재 시작', resume: '연재 재개', hiatus: '휴재', completion: '완결' } as const;
export type WebtoonNewsEvent = keyof typeof webtoonNewsEvents;
export const webtoonNewsEventKeys = Object.keys(webtoonNewsEvents) as WebtoonNewsEvent[];
export type WatchType = keyof typeof watchTypes;
export type WatchStatus = keyof typeof watchStatuses;
export const isReadingType = (type: WatchType | 'all'): type is 'novel' | 'book' => type === 'novel' || type === 'book';
export const isScreenType = (type: WatchType | 'all'): type is 'movie' | 'tv' | 'anime' => type === 'movie' || type === 'tv' || type === 'anime';
export const watchStatusLabels = (type: WatchType | 'all') => type === 'all' ? workStatuses : isReadingType(type) ? readingStatuses : watchStatuses;
export function watchTypeFilter(value: string | null): WatchType | 'all' {
  return value && Object.hasOwn(watchTypes, value) ? value as WatchType : 'all';
}

export type WatchDetails = {
  type: WatchType;
  status: WatchStatus;
  progress?: number;
  season?: number;
  rating?: number;
  weekday?: number;
  plannedDate?: string;
  updatedAt: string;
  catalog?: WatchCatalogItem;
  newsEvents?: WebtoonNewsEvent[];
  webtoonCover?: WebtoonCover;
  webtoonCatalog?: WebtoonCatalog;
  author?: string;
  readingPlatform?: string;
  publisher?: string;
  isbn?: string;
  totalPages?: number;
  readingCoverUrl?: string;
  readingCoverHidden?: true;
  readingCoverSource?: BookCoverSource;
  edition?: string;
  /** Anime only: the TMDB season picked as 기수, its name, poster and first air year. */
  seasonName?: string;
  seasonPosterPath?: string;
  seasonYear?: string;
};
/** A TMDB title, or for anime an AniList one (source 'anilist', its cover in coverUrl). media says whether an anime is a series or a film. */
export type WatchCatalogItem = { id: number; title: string; year?: string; posterPath?: string; media?: 'tv' | 'movie'; source?: 'anilist'; coverUrl?: string };
const anilistCover = /^https:\/\/s4\.anilist\.co\/file\/anilistcdn\/media\/anime\/cover\/(?:small|medium|large)\/[a-zA-Z0-9_-]{1,100}\.(?:jpg|png|webp)$/;
export const watchPosterUrl = (path?: string) => path ? `https://image.tmdb.org/t/p/w342${path}` : '';
export type AnimeSeason = { number: number; name?: string; posterPath?: string; year?: string; episodes?: number };
/** '1기', or the season's own name such as '무한열차편'. TMDB's plain '시즌 2' becomes '2기'; '2기: 환락의 거리편' loses its colon. */
export function animeSeasonLabel(number: number | undefined, name?: string) {
  if (number === undefined) return '';
  const trimmed = name?.trim().replace(/\s*:\s*/, ' ') ?? '';
  return !trimmed || /^(시즌|season)\s*\d+$/i.test(trimmed) ? `${number}기` : trimmed;
}
export const watchSeasonLabel = (watch: Pick<WatchDetails, 'type' | 'season' | 'seasonName'>) =>
  watch.type === 'anime' ? animeSeasonLabel(watch.season, watch.seasonName) : '';
export const catalogCoverUrl = (item?: WatchCatalogItem) => item?.posterPath ? watchPosterUrl(item.posterPath) : item?.coverUrl ?? '';
/** The catalog page of a title: TMDB, or AniList for an anime found there. */
export function catalogLink(type: 'movie' | 'tv' | 'anime', item: WatchCatalogItem) {
  if (item.source === 'anilist') return `https://anilist.co/anime/${item.id}`;
  return `https://www.themoviedb.org/${type === 'anime' ? item.media ?? 'tv' : type}/${item.id}?language=ko-KR`;
}
export function watchCoverUrl(watch: WatchDetails, entry?: Pick<Entry, 'id' | 'url'>) {
  if (watch.type === 'webtoon') return watch.webtoonCover ? savedWebtoonCoverUrl(watch.webtoonCover) : '';
  if (watch.type === 'anime' && watch.seasonPosterPath) return watchPosterUrl(watch.seasonPosterPath);
  if (isScreenType(watch.type)) return catalogCoverUrl(watch.catalog);
  if (watch.readingCoverHidden) return '';
  if (watch.readingCoverUrl) return watch.readingCoverSource
    ? bookCoverUrl(watch.readingCoverUrl, watch.readingCoverSource) ?? '' : savedReadingCoverUrl(watch.readingCoverUrl);
  const work = entry && readingCoverIdentity(watch.type, entry.url, watch.isbn);
  return entry && work ? `/api/watch/reading-cover?${new URLSearchParams({ id: entry.id, work })}` : '';
}
export type WatchEntry = Entry & { kind: 'watch'; watch: WatchDetails };

export const isWatchEntry = (entry: Entry): entry is WatchEntry => entry.kind === 'watch' && !!entry.watch;

export function validateWatchCatalog(value: unknown): WatchCatalogItem {
  if (!value || typeof value !== 'object') throw new Error('작품 검색 정보를 확인해주세요.');
  const { id, title, year, posterPath, media, source, coverUrl } = value as WatchCatalogItem;
  if (!Number.isSafeInteger(id) || id < 1 || typeof title !== 'string' || !title.trim() || title.length > 200 ||
    (year !== undefined && (typeof year !== 'string' || !/^\d{4}$/.test(year))) ||
    (posterPath !== undefined && (typeof posterPath !== 'string' || !/^\/[a-zA-Z0-9_-]{1,100}\.(jpg|png|webp)$/.test(posterPath))) ||
    (media !== undefined && media !== 'tv' && media !== 'movie') || (source !== undefined && source !== 'anilist') ||
    (coverUrl !== undefined && (source !== 'anilist' || typeof coverUrl !== 'string' || !anilistCover.test(coverUrl)))) {
    throw new Error('작품 검색 정보를 확인해주세요.');
  }
  return { id, title, ...(year && { year }), ...(posterPath && { posterPath }), ...(media && { media }), ...(source && { source }), ...(coverUrl && { coverUrl }) };
}

export function validateWatch(value: unknown): WatchDetails {
  if (!value || typeof value !== 'object') throw new Error('작품 기록을 확인해주세요.');
  const { type, status, progress, season, rating, weekday, plannedDate, updatedAt, catalog, newsEvents, webtoonCover, webtoonCatalog,
    author, readingPlatform, publisher, isbn, totalPages, readingCoverUrl, readingCoverHidden, readingCoverSource, edition, seasonName, seasonPosterPath, seasonYear } = value as WatchDetails;
  const integer = (number: number | undefined, min: number, max: number) => number === undefined || (Number.isInteger(number) && number >= min && number <= max);
  const optionalText = (value: string | undefined) => value === undefined || (typeof value === 'string' && value.trim().length <= 120);
  const validRating = rating === undefined || (typeof rating === 'number' && rating >= 0 && rating <= 5 && Number.isInteger(rating * 2));
  if (!Object.hasOwn(watchTypes, type) || !Object.hasOwn(watchStatuses, status) ||
    typeof updatedAt !== 'string' || updatedAt.length > 50 || !Number.isFinite(Date.parse(updatedAt)) ||
    !integer(progress, 0, maxWatchProgress) || !integer(season, 1, 999) || !validRating || !integer(weekday, 0, 6) ||
    (type !== 'tv' && type !== 'anime' && season !== undefined) || (type === 'movie' && progress !== undefined) ||
    (type !== 'webtoon' && (weekday !== undefined || webtoonCover !== undefined || webtoonCatalog !== undefined)) ||
    (!isScreenType(type) && catalog !== undefined)) {
    throw new Error('작품 분류, 별점 또는 회차를 확인해주세요.');
  }
  if ((seasonName !== undefined || seasonPosterPath !== undefined || seasonYear !== undefined) && (type !== 'anime' || season === undefined ||
    (seasonName !== undefined && (typeof seasonName !== 'string' || !seasonName.trim() || seasonName.length > 60)) ||
    (seasonPosterPath !== undefined && (typeof seasonPosterPath !== 'string' || !/^\/[a-zA-Z0-9_-]{1,100}\.(jpg|png|webp)$/.test(seasonPosterPath))) ||
    (seasonYear !== undefined && (typeof seasonYear !== 'string' || !/^\d{4}$/.test(seasonYear))))) {
    throw new Error('애니 기수 정보를 확인해주세요.');
  }
  if (newsEvents !== undefined && (type !== 'webtoon' || !Array.isArray(newsEvents) || newsEvents.length > webtoonNewsEventKeys.length ||
    newsEvents.some(event => typeof event !== 'string' || !Object.hasOwn(webtoonNewsEvents, event)))) {
    throw new Error('웹툰 소식 설정을 확인해주세요.');
  }
  if (plannedDate !== undefined && (type === 'webtoon' || !isCalendarDay(plannedDate))) throw new Error('감상 예정일을 확인해주세요.');
  const normalizedIsbn = normalizeIsbn(isbn);
  if (isbn !== undefined && (type !== 'book' || !normalizedIsbn)) throw new Error('도서 ISBN을 확인해주세요.');
  const coverUrl = readingCoverSource !== undefined
    ? bookCoverUrl(readingCoverUrl, readingCoverSource) : normalizeReadingCoverUrl(readingCoverUrl);
  if (readingCoverSource !== undefined &&
    (type !== 'book' || !coverUrl)) {
    throw new Error('도서 표지 출처를 확인해주세요.');
  }
  if (readingCoverUrl !== undefined && (!isReadingType(type) || !coverUrl)) throw new Error('독서 표지 주소를 확인해주세요.');
  if (readingCoverHidden !== undefined && (!isReadingType(type) || readingCoverHidden !== true || coverUrl)) {
    throw new Error('독서 표지 표시 설정을 확인해주세요.');
  }
  if (!optionalText(author) || !optionalText(readingPlatform) || !optionalText(publisher) || !optionalText(edition) ||
    (edition !== undefined && type !== 'book') ||
    (author !== undefined && !isReadingType(type)) || (readingPlatform !== undefined && type !== 'novel') ||
    (publisher !== undefined && type !== 'book') || (totalPages !== undefined &&
      (type !== 'book' || !integer(totalPages, 1, maxWatchProgress) || (progress ?? 0) > totalPages))) {
    throw new Error('독서 정보와 쪽수를 확인해주세요.');
  }
  return { type, status, updatedAt, ...(progress !== undefined && { progress }), ...(season !== undefined && { season }),
    ...(rating !== undefined && { rating }), ...(weekday !== undefined && { weekday }), ...(catalog !== undefined && { catalog: validateWatchCatalog(catalog) }),
    ...(plannedDate !== undefined && { plannedDate }),
    ...(newsEvents?.length && { newsEvents: webtoonNewsEventKeys.filter(event => newsEvents.includes(event)) }),
    ...(webtoonCover !== undefined && { webtoonCover: validateWebtoonCover(webtoonCover) }),
    ...(webtoonCatalog !== undefined && { webtoonCatalog: validateWebtoonCatalog(webtoonCatalog) }),
    ...(author?.trim() && { author: author.trim() }), ...(readingPlatform?.trim() && { readingPlatform: readingPlatform.trim() }),
    ...(publisher?.trim() && { publisher: publisher.trim() }), ...(normalizedIsbn && { isbn: normalizedIsbn }),
    ...(edition?.trim() && { edition: edition.trim() }), ...(totalPages !== undefined && { totalPages }),
    ...(coverUrl && { readingCoverUrl: coverUrl }), ...(readingCoverSource && { readingCoverSource }), ...(readingCoverHidden && { readingCoverHidden }),
    ...(seasonName !== undefined && { seasonName: seasonName.trim() }), ...(seasonPosterPath && { seasonPosterPath }), ...(seasonYear && { seasonYear }) };
}

export const bookEntryIsbn = (entry?: Entry) =>
  entry?.kind === 'watch' && entry.watch?.type === 'book' ? bookIsbnKey(entry.watch.isbn) : undefined;

export function hasNewDuplicateBook(previous: Entry[], next: Entry[]) {
  const before = new Map(previous.map(entry => [entry.id, bookEntryIsbn(entry)]));
  const seen = new Set<string>(), changed = new Set<string>();
  for (const entry of next) {
    const isbn = bookEntryIsbn(entry);
    if (!isbn) continue;
    const changedIsbn = before.get(entry.id) !== isbn;
    if (seen.has(isbn) && (changedIsbn || changed.has(isbn))) return true;
    seen.add(isbn);
    if (changedIsbn) changed.add(isbn);
  }
  return false;
}

export function watchingNow(entries: Entry[]) {
  return entries.filter(isWatchEntry).filter(entry => entry.watch.status === 'watching')
    .sort((a, b) => Date.parse(b.watch.updatedAt) - Date.parse(a.watch.updatedAt));
}

export function progressLabel(watch: WatchDetails) {
  if (watch.type === 'book' && watch.progress !== undefined) {
    return watch.totalPages ? `${watch.progress} / ${watch.totalPages}쪽` : `${watch.progress}쪽까지 읽음`;
  }
  if (!watch.progress) return watchStatusLabels(watch.type)[watch.status];
  if (watch.type === 'novel') return `${watch.progress}화까지 읽음`;
  return `${watch.season === undefined ? '' : `시즌 ${watch.season} · `}${watch.progress}화까지`;
}

export function advanceWatch(entry: WatchEntry, now = new Date()): WatchEntry {
  const { watch } = entry;
  if (watch.type === 'movie' || watch.type === 'book' || watch.status === 'completed' || (watch.progress ?? 0) >= maxWatchProgress) return entry;
  return { ...entry, watch: { ...watch, status: 'watching', progress: (watch.progress ?? 0) + 1, updatedAt: now.toISOString() } };
}

export function recordBookPage(entry: WatchEntry, page: number, now = new Date()): WatchEntry {
  const { watch } = entry;
  if (watch.type !== 'book' || watch.status === 'completed' || watch.progress === page ||
    !Number.isInteger(page) || page < 0 || page > (watch.totalPages ?? maxWatchProgress)) return entry;
  return { ...entry, watch: { ...watch, progress: page, status: page > 0 ? 'watching' : watch.status, updatedAt: now.toISOString() } };
}

export function restoreWatchProgress(entry: WatchEntry, before: WatchDetails, advanced: WatchDetails): WatchEntry | null {
  const { watch } = entry;
  const progressKeys = ['type', 'season', 'status', 'progress', 'updatedAt'] as const;
  if (progressKeys.some(key => watch[key] !== advanced[key])) return null;
  if (watch.type === 'book' && (before.progress ?? 0) > (watch.totalPages ?? maxWatchProgress)) return null;
  return { ...entry, watch: { ...watch, progress: before.progress, status: before.status, updatedAt: before.updatedAt } };
}

export function weeklyWatchPlan(entries: WatchEntry[], today: string) {
  if (!isCalendarDay(today)) return [];
  const weekday = koreanWeekday(new Date(`${today}T00:00:00+09:00`));
  const monday = addCalendarDays(today, -weekday);
  const days = watchDays.map((label, index) => ({ label, date: addCalendarDays(monday, index), entries: [] as WatchEntry[] }));
  const byDate = new Map(days.map(day => [day.date, day]));
  for (const entry of entries) {
    const { watch } = entry;
    if (watch.status === 'completed') continue;
    const date = watch.type === 'webtoon' ? days[watch.weekday ?? -1]?.date : watch.plannedDate;
    if (date) byDate.get(date)?.entries.push(entry);
  }
  return days;
}

export function koreanWeekday(now: Date) {
  const day = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Seoul', weekday: 'short' }).format(now);
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(day);
}

/** The order the works pages, the works home and the home widget all list the kinds of works in. */
export const watchTypeOrder: readonly WatchType[] = ['webtoon', 'novel', 'book', 'movie', 'tv', 'anime'];
/** Counts books in 권 and every other kind of work in 편. */
export const watchCountUnit = (type: WatchType | 'all') => type === 'book' ? '권' : '편';

/** Splits bracketed labels such as [독점] or [개정판] off a title, so they can show as badges. The stored title is left as it is. */
export function splitTitleTags(title: string) {
  const tags: string[] = [];
  const name = title.replace(/\s*\[([^\]\[]{1,20})\]/g, (_, tag: string) => { if (tag.trim()) tags.push(tag.trim()); return ' '; })
    .replace(/\s+/g, ' ').trim();
  return name ? { name, tags } : { name: title, tags: [] };
}

export const watchSortOrders = { rating: '별점 높은 순', added: '최근 추가순', updated: '최근 기록순', title: '제목순' } as const;
export type WatchSortOrder = keyof typeof watchSortOrders;
export const isWatchSortOrder = (value: unknown): value is WatchSortOrder => typeof value === 'string' && Object.hasOwn(watchSortOrders, value);

export function sortWatchEntries(entries: WatchEntry[], order: WatchSortOrder) {
  const time = (value: string | undefined) => Date.parse(value ?? '') || 0;
  const byTitle = (a: WatchEntry, b: WatchEntry) => splitTitleTags(a.title).name.localeCompare(splitTitleTags(b.title).name, 'ko');
  return [...entries].sort((a, b) => order === 'title' ? byTitle(a, b)
    : order === 'added' ? time(b.createdAt) - time(a.createdAt)
    : order === 'updated' ? time(b.watch.updatedAt) - time(a.watch.updatedAt)
    : (b.watch.rating ?? -1) - (a.watch.rating ?? -1));
}

/** The summary at the top of a works page: works added this year (Korean time), the average of the rated ones and how many sit in each state. */
export function watchSummary(entries: WatchEntry[], now = new Date()) {
  const year = new Date(now.getTime() + 9 * 3600000).getUTCFullYear();
  const rated = entries.flatMap(entry => entry.watch.rating === undefined ? [] : [entry.watch.rating]);
  const count = (status: WatchStatus) => entries.filter(entry => entry.watch.status === status).length;
  return {
    thisYear: entries.filter(entry => new Date(Date.parse(entry.createdAt) + 9 * 3600000).getUTCFullYear() === year).length,
    average: rated.length ? Math.round(rated.reduce((sum, value) => sum + value, 0) / rated.length * 10) / 10 : undefined,
    planned: count('planned'), watching: count('watching'), completed: count('completed'),
    coverless: entries.filter(entry => !watchCoverUrl(entry.watch, entry)).length,
  };
}
