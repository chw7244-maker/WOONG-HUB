'use client';

import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { ArrowUpRight, BookMarked, BookOpen, Check, ChevronRight, Clapperboard, Feather, Pencil, Plus, Search, Star, Trash2, Tv, Sparkles } from 'lucide-react';
import { koreanDate, safeUrl, type Entry } from '@/lib/store';
import { daumBookCoverGuide, daumBookCoverSource, nationalLibraryCoverSource, nationalLibraryIsbnGuide, type BookCoverSource } from '@/lib/reading';
import { catalogLink, isReadingType, splitTitleTags, watchCountUnit, watchCoverUrl, watchTypeOrder, watchDays, watchStatusLabels, watchStatuses, watchTypes, watchSeasonLabel, webtoonNewsEventKeys, type WatchCatalogItem, type WatchEntry, type WatchStatus, type WatchType } from '@/lib/watch';
import Dialog from './dialog';
import { shrinkSavedCover } from '@/lib/cover-shrink';

export const icons = { movie: Clapperboard, tv: Tv, anime: Sparkles, webtoon: BookOpen, novel: Feather, book: BookMarked };
export const types = watchTypeOrder;
export const statuses = Object.keys(watchStatuses) as WatchStatus[];
export const tmdbTitle = (type: 'movie' | 'tv' | 'anime', item: WatchCatalogItem) => catalogLink(type, item);
export type ChangeStatus = (entry: WatchEntry, status: WatchStatus) => void;
export type Rate = (entry: WatchEntry, rating: number) => void;

export function TmdbCredit() {
  return <section className="watch-source" aria-label="작품 데이터 출처">
    <a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer">
      <img src="https://www.themoviedb.org/assets/2/v4/logos/v2/blue_long_2-9665a76b1ae401a510ec1e0ca40ddcb3b0cfe45f1d51b77a308fea0845885648.svg" alt="TMDB" width={84} height={12}/>
    </a>
    <span>This product uses the TMDB API but is not endorsed or certified by TMDB.</span>
  </section>;
}

export function KmasCredit() {
  return <p className="watch-feedback">웹툰 데이터 <a href="https://www.kmas.or.kr/guide/openapi" target="_blank" rel="noreferrer">한국만화영상진흥원 만화규장각</a></p>;
}

export function AnilistCredit() {
  return <p className="watch-feedback">애니 정보 <a href="https://anilist.co/" target="_blank" rel="noreferrer">AniList</a></p>;
}

export function NaverCoverCredit() {
  return <p className="watch-feedback">표지 출처 <a href="https://comic.naver.com/" target="_blank" rel="noreferrer">네이버웹툰</a></p>;
}

export const sourceLinks = {
  kmas: ['한국만화영상진흥원 만화규장각', 'https://www.kmas.or.kr/guide/openapi'],
  naver: ['네이버웹툰', 'https://comic.naver.com/'],
  anilist: ['AniList', 'https://anilist.co/'],
  [daumBookCoverSource]: ['다음 책', 'https://search.daum.net/search?w=book'],
  [nationalLibraryCoverSource]: ['국립중앙도서관', 'https://www.nl.go.kr/seoji/'],
} as Record<string, [string, string]>;

/** Every data and cover source a list uses, on one line. TMDB keeps its own logo and notice, as its terms ask. */
export function WorkSources({ works }: { works: WatchEntry[] }) {
  const used = new Set(works.flatMap(item => [item.watch.webtoonCatalog || item.watch.webtoonCover?.source === 'kmas' ? 'kmas' : '',
    item.watch.webtoonCover?.source === 'naver' ? 'naver' : '', item.watch.type === 'book' ? item.watch.readingCoverSource ?? '' : '',
    item.watch.catalog?.source ?? '']));
  const links = Object.entries(sourceLinks).filter(([key]) => used.has(key));
  return <>
    {links.length > 0 && <p className="watch-feedback work-source-line">출처 {links.map(([key, [name, href]], index) => <span key={key}>
      {index > 0 && ' · '}<a href={href} target="_blank" rel="noreferrer">{name}</a></span>)}</p>}
    {works.some(item => item.watch.catalog && !item.watch.catalog.source) && <TmdbCredit/>}
  </>;
}


export function Cover({ type, title, image, onError, placeholder }: { type: WatchType; title: string; image: string; onError?: () => void; placeholder?: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const Icon = icons[type];
  useEffect(() => {
    if (!failed || retry || !image.startsWith('/api/watch/reading-cover?')) return;
    const timer = window.setTimeout(() => { setRetry(true); setFailed(false); }, 1800);
    return () => window.clearTimeout(timer);
  }, [failed, image, retry]);
  const showing = Boolean(image) && !failed;
  return <span className={`watch-cover watch-cover-${type}${showing && !loaded ? ' is-loading' : ''}`} aria-hidden="true">
    {showing
      ? <img ref={element => { if (element?.complete && element.naturalWidth) setLoaded(true); }} src={retry ? `${image}&retry=1` : image} alt=""
        loading="lazy" decoding="async" referrerPolicy="no-referrer" onLoad={event => { setLoaded(true); shrinkSavedCover(event.currentTarget, event.currentTarget.getAttribute('src') ?? ''); }} onError={() => { setFailed(true); onError?.(); }}/>
      : placeholder ?? <span className="watch-cover-placeholder"><Icon strokeWidth={1.25}/>{title && <strong>{title}</strong>}</span>}
  </span>;
}

export function WatchCover({ entry, placeholder }: { entry: WatchEntry; placeholder?: ReactNode }) {
  const image = watchCoverUrl(entry.watch, entry);
  return <Cover key={image || entry.watch.type} type={entry.watch.type} title={entry.title} image={image} placeholder={placeholder}/>;
}

export function watchMeta(watch: WatchEntry['watch']) {
  if (isReadingType(watch.type)) return [watchTypes[watch.type], watch.author, watch.readingPlatform || watch.publisher, watch.edition].filter(Boolean).join(' · ');
  return [watchTypes[watch.type], watch.webtoonCatalog?.platform
    || watchSeasonLabel(watch) || (watch.season ? `시즌 ${watch.season}` : watch.catalog?.year)].filter(Boolean).join(' · ');
}


export function WatchTypeLink({ type, onNavigate, children, label }: {
  type: WatchType; onNavigate: (type: WatchType) => void; children: ReactNode; label?: string;
}) {
  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onNavigate(type);
  }

  return <a href={`/watch/?type=${type}`} onClick={navigate} aria-label={label}>{children}</a>;
}

export function WatchOverviewShelf({ type, count, items, onOpen, onNavigate }: {
  type: WatchType; count: number; items: WatchEntry[];
  onOpen: (id: string) => void; onNavigate: (type: WatchType) => void;
}) {
  const title = watchTypes[type];
  return <section className="watch-overview-shelf" aria-labelledby={`watch-overview-${type}`}>
    <header>
      <h2 id={`watch-overview-${type}`}>{title} <span>{count}{watchCountUnit(type)}</span></h2>
      <WatchTypeLink type={type} onNavigate={onNavigate} label={`${title} 전체 보기`}>
        전체 보기 <ChevronRight size={13} aria-hidden="true"/>
      </WatchTypeLink>
    </header>
    {items.length ? <ul className="watch-overview-grid">
      {items.slice(0, 6).map(entry => {
        const { name, tags: titleTags } = splitTitleTags(entry.title);
        const season = watchSeasonLabel(entry.watch);
        const tags = season ? [season, ...titleTags.filter(tag => tag !== season)] : titleTags;
        return <li key={entry.id}>
          <button type="button" className="watch-tile" aria-haspopup="dialog" aria-label={entry.title} onClick={() => onOpen(entry.id)}>
            <WatchCover entry={entry} placeholder={<span className="watch-overview-placeholder"><strong>{title}</strong>표지 없음</span>}/>
            <strong>{name}</strong>
            <span>{watchStatusLabels(type)[entry.watch.status]}</span>
            {tags.length > 0 && <span className="work-title-tags">{tags.map(tag => <i key={tag}>{tag}</i>)}</span>}
          </button>
        </li>;
      })}
    </ul> : <p className="watch-overview-empty">{count ? '검색 결과가 없어요.' : '등록된 작품이 없어요.'}</p>}
  </section>;
}


export function StatusActions({ entry, onStatus }: { entry: WatchEntry; onStatus: ChangeStatus }) {
  const labels = watchStatusLabels(entry.watch.type);
  return <div className="watch-detail-status" role="group" aria-label={isReadingType(entry.watch.type) ? '읽기 상태' : '감상 상태'}>
    {statuses.map(value => <button key={value} type="button" aria-pressed={entry.watch.status === value}
      onClick={() => { if (entry.watch.status !== value) onStatus(entry, value); }}>{labels[value]}</button>)}
  </div>;
}

export function WatchDetails({ entry, onClose, onEdit, onDelete, onSave, onStatus }: {
  entry: WatchEntry; onClose: () => void; onEdit: (entry: Entry) => void; onDelete: (entry: Entry) => void;
  onSave: (entry: Entry) => boolean; onStatus: ChangeStatus;
}) {
  const { watch } = entry;
  const href = safeUrl(entry.url);
  const followingNews = Boolean(watch.newsEvents?.length);
  return <Dialog title={entry.title} onClose={onClose} className="watch-detail-dialog" focusField={false}>
    <div className="watch-detail-content">
      <WatchCover entry={entry}/>
      <div className="watch-detail-copy">
        <p>{watchMeta(watch)}{watch.webtoonCatalog?.creator && ` · ${watch.webtoonCatalog.creator}`}</p>
        {watch.type === 'book' && watch.isbn && <p>ISBN {watch.isbn}</p>}
        {watch.readingCoverSource && <BookCoverCredit source={watch.readingCoverSource}/>}
        <p>{watchStatusLabels(watch.type)[watch.status]}{watch.weekday !== undefined && ` · ${watchDays[watch.weekday]}요일 연재`}
          {watch.totalPages && ` · 총 ${watch.totalPages}쪽`}</p>
        {watch.rating !== undefined && <p><Star size={15} aria-hidden="true"/> {watch.rating} / 5</p>}
        {watch.plannedDate && <p>{koreanDate(watch.plannedDate)} {isReadingType(watch.type) ? '읽을 예정' : '감상 예정'}</p>}
        {entry.detail && <p className="watch-detail-note">{entry.detail}</p>}
        <div className="button-row watch-detail-actions">
          <StatusActions entry={entry} onStatus={onStatus}/>
          {watch.type === 'book' && <button type="button" className="button secondary" onClick={() => onEdit(entry)}>
            <Search size={15} aria-hidden="true"/>표지 찾기·교체
          </button>}
          {watch.type === 'webtoon' && <button type="button" className="button secondary" aria-pressed={followingNews}
            aria-label={`${entry.title} 작품 소식 팔로우`}
            onClick={() => onSave({ ...entry, watch: { ...watch, newsEvents: followingNews ? undefined : [...webtoonNewsEventKeys] } })}>
            {followingNews ? <Check size={15} aria-hidden="true"/> : <Plus size={15} aria-hidden="true"/>}{followingNews ? '소식 팔로우 중' : '이 작품 소식 팔로우'}
          </button>}
          {href && <a className="button secondary" href={href} target="_blank" rel="noreferrer">작품 열기<ArrowUpRight size={14} aria-hidden="true"/></a>}
        </div>
      </div>
    </div>
    <div className="dialog-footer">
      <button type="button" className="button secondary" onClick={() => onDelete(entry)}><Trash2 size={15} aria-hidden="true"/>삭제</button>
      <button type="button" className="button primary" onClick={() => onEdit(entry)}><Pencil size={15} aria-hidden="true"/>수정</button>
    </div>
  </Dialog>;
}

export function BookCoverCredit({ source }: { source: BookCoverSource }) {
  const daum = source === daumBookCoverSource;
  return <p className="watch-feedback">표지 출처 <a href={daum ? daumBookCoverGuide : nationalLibraryIsbnGuide} target="_blank" rel="noreferrer">{daum ? '다음 책' : '국립중앙도서관'}</a></p>;
}
