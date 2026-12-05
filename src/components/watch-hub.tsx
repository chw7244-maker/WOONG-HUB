'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { ArrowUpRight, BookMarked, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Clapperboard, Feather, Pencil, Plus, Search, Star, StarHalf, Trash2, Tv } from 'lucide-react';
import { isCalendarDay } from '@/lib/calendar';
import { koreanDate, safeUrl, type Entry } from '@/lib/store';
import { matchesSearch, searchTerms } from '@/lib/search';
import { bookCoverUrl, bookIsbnKey, daumBookCoverGuide, daumBookCoverSource, nationalLibraryCoverSource, nationalLibraryIsbnGuide, normalizeIsbn, readingCoverIdentity, savedReadingCoverUrl, type BookCoverSource, type ReadingCandidate } from '@/lib/reading';
import { hasNewDuplicateBook, isReadingType, isScreenType, isWatchEntry, maxWatchProgress, progressLabel, watchCoverUrl, watchDays, watchPosterUrl, watchRatingSteps, watchingNow, watchStatusLabels, watchStatuses, watchTypes, webtoonNewsEventKeys, webtoonNewsEvents, type WatchCatalogItem, type WatchEntry, type WatchStatus, type WatchType } from '@/lib/watch';
import { existingWebtoon, naverWebtoonTitleId, webtoonMatchKey, type WebtoonCandidate, type WebtoonCoverCandidate } from '@/lib/webtoon';
import Dialog from './dialog';
import { WebtoonCandidateImage } from './webtoon-covers';
import WebtoonLibrary from './webtoon-library';

const icons = { movie: Clapperboard, tv: Tv, webtoon: BookOpen, novel: Feather, book: BookMarked };
const types = Object.keys(watchTypes) as WatchType[];
const overviewTypes = ['webtoon', 'book', 'novel', 'movie', 'tv'] as const;
const statuses = Object.keys(watchStatuses) as WatchStatus[];
const tmdbTitle = (type: 'movie' | 'tv', item: WatchCatalogItem) => `https://www.themoviedb.org/${type}/${item.id}?language=ko-KR`;
type RecordProgress = (entry: WatchEntry, page?: number) => void;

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

export function NaverCoverCredit() {
  return <p className="watch-feedback">표지 출처 <a href="https://comic.naver.com/" target="_blank" rel="noreferrer">네이버웹툰</a></p>;
}

const watchGroups = ['watching', 'planned', 'completed'] as const;
const shelfLimit = 20;
const phoneShelfLimit = 10;

function Cover({ type, title, image, onError, placeholder }: { type: WatchType; title: string; image: string; onError?: () => void; placeholder?: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(false);
  const Icon = icons[type];
  useEffect(() => {
    if (!failed || retry || !image.startsWith('/api/watch/reading-cover?')) return;
    const timer = window.setTimeout(() => { setRetry(true); setFailed(false); }, 1800);
    return () => window.clearTimeout(timer);
  }, [failed, image, retry]);
  return <span className={`watch-cover watch-cover-${type}`} aria-hidden="true">
    {image && !failed
      ? <img src={retry ? `${image}&retry=1` : image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => { setFailed(true); onError?.(); }}/>
      : placeholder ?? <span className="watch-cover-placeholder"><Icon strokeWidth={1.25}/>{title && <strong>{title}</strong>}</span>}
  </span>;
}

function WatchCover({ entry, placeholder }: { entry: WatchEntry; placeholder?: ReactNode }) {
  const image = watchCoverUrl(entry.watch, entry);
  return <Cover key={image || entry.watch.type} type={entry.watch.type} title={entry.title} image={image} placeholder={placeholder}/>;
}

function watchMeta(watch: WatchEntry['watch']) {
  if (isReadingType(watch.type)) return [watchTypes[watch.type], watch.author, watch.readingPlatform || watch.publisher, watch.edition].filter(Boolean).join(' · ');
  return [watchTypes[watch.type], watch.webtoonCatalog?.platform
    || (watch.season ? `시즌 ${watch.season}` : watch.catalog?.year)].filter(Boolean).join(' · ');
}

function WatchTile({ entry, onOpen }: { entry: WatchEntry; onOpen: () => void }) {
  const { watch } = entry;
  const summary = watch.status === 'completed' && watch.rating !== undefined
    ? `별점 ${watch.rating} / 5`
    : watch.progress || (watch.type === 'book' && watch.progress !== undefined) ? progressLabel(watch)
      : watch.weekday !== undefined ? `${watchDays[watch.weekday]}요일 연재`
      : isReadingType(watch.type) && watch.plannedDate ? `${koreanDate(watch.plannedDate)} 읽을 예정` : '';
  return <button type="button" className="watch-tile" aria-haspopup="dialog" onClick={onOpen}>
    <WatchCover entry={entry}/>
    <strong>{entry.title}</strong>
    <span>{watchMeta(watch)}</span>
    {summary && <span className="watch-tile-summary">{summary}</span>}
  </button>;
}

function WatchTypeLink({ type, onNavigate, children, label }: {
  type: WatchType; onNavigate: (type: WatchType) => void; children: ReactNode; label?: string;
}) {
  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onNavigate(type);
  }

  return <a href={`/watch/?type=${type}`} onClick={navigate} aria-label={label}>{children}</a>;
}

function WatchOverviewShelf({ type, count, items, onOpen, onNavigate }: {
  type: WatchType; count: number; items: WatchEntry[];
  onOpen: (id: string) => void; onNavigate: (type: WatchType) => void;
}) {
  const title = watchTypes[type];
  return <section className="watch-overview-shelf" aria-labelledby={`watch-overview-${type}`}>
    <header>
      <h2 id={`watch-overview-${type}`}>{title} <span>{count}편</span></h2>
      <WatchTypeLink type={type} onNavigate={onNavigate} label={`${title} 전체 보기`}>
        전체 보기 <ChevronRight size={13} aria-hidden="true"/>
      </WatchTypeLink>
    </header>
    {items.length ? <ul className="watch-overview-grid">
      {items.slice(0, 6).map(entry => <li key={entry.id}>
        <button type="button" className="watch-tile" aria-haspopup="dialog" onClick={() => onOpen(entry.id)}>
          <WatchCover entry={entry} placeholder={<span className="watch-overview-placeholder"><strong>{title}</strong>표지 없음</span>}/>
          <strong>{entry.title}</strong>
          <span>{entry.watch.progress ? `${watchStatusLabels(type)[entry.watch.status]} · ${progressLabel(entry.watch)}`
            : watchStatusLabels(type)[entry.watch.status]}</span>
        </button>
      </li>)}
    </ul> : <p className="watch-overview-empty">{count ? '검색 결과가 없어요.' : '등록된 작품이 없어요.'}</p>}
  </section>;
}

function WatchShelf({ title, items, onOpen, onMore }: {
  title: string; items: WatchEntry[]; onOpen: (id: string) => void; onMore: () => void;
}) {
  const rail = useRef<HTMLUListElement>(null);
  const [scroll, setScroll] = useState({ previous: false, next: false });

  useEffect(() => {
    const element = rail.current;
    if (!element) return;
    const update = () => {
      const previous = element.scrollLeft > 1;
      const next = element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
      setScroll(current => current.previous === previous && current.next === next ? current : { previous, next });
    };
    const resize = new ResizeObserver(update);
    resize.observe(element);
    update();
    element.addEventListener('scroll', update, { passive: true });
    return () => { resize.disconnect(); element.removeEventListener('scroll', update); };
  }, [items.length]);

  function move(direction: -1 | 1) {
    if (rail.current) rail.current.scrollBy({ left: direction * rail.current.clientWidth,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }

  return <section className="watch-shelf" aria-label={title}>
    <header className="watch-shelf-heading">
      <h2>{title} <span>{items.length}</span></h2>
      {(scroll.previous || scroll.next) && <div className="watch-shelf-controls">
        <span>좌우로 넘겨보기</span>
        <button className="icon-button" type="button" aria-label={`${title} 이전 작품`} disabled={!scroll.previous} onClick={() => move(-1)}><ChevronLeft size={16}/></button>
        <button className="icon-button" type="button" aria-label={`${title} 다음 작품`} disabled={!scroll.next} onClick={() => move(1)}><ChevronRight size={16}/></button>
      </div>}
    </header>
    <ul className="watch-rail" ref={rail}>
      {items.slice(0, shelfLimit).map((entry, index) => <li key={entry.id} className={index >= phoneShelfLimit ? 'watch-rail-desktop' : undefined}>
        <WatchTile entry={entry} onOpen={() => onOpen(entry.id)}/>
      </li>)}
      {items.length > phoneShelfLimit && <li className={items.length <= shelfLimit ? 'watch-rail-mobile' : undefined}>
        <button type="button" className="watch-tile-more" aria-haspopup="dialog" aria-label={`${title} 전체 작품 보기`} onClick={onMore}>
          <strong>더 보기</strong><span>전체 작품 보기</span>
        </button>
      </li>}
    </ul>
  </section>;
}

function ProgressAction({ entry, onProgress }: { entry: WatchEntry; onProgress: RecordProgress }) {
  const { watch } = entry;
  if (watch.status === 'completed') return null;
  if (watch.type === 'movie') return <button type="button" className="button secondary" onClick={() => onProgress(entry)} aria-label={`${entry.title} 감상 완료`}><Check size={15} aria-hidden="true"/>감상 완료</button>;
  if (watch.type === 'book') return <form className="watch-page-progress" onSubmit={event => {
    event.preventDefault();
    onProgress(entry, Number(new FormData(event.currentTarget).get('page')));
  }}>
    <label>읽은 쪽수<input key={`${entry.id}:${watch.progress}`} name="page" type="number" inputMode="numeric" min={0}
      max={watch.totalPages ?? maxWatchProgress} defaultValue={watch.progress} required/></label>
    <button type="submit" className="button secondary">쪽수 기록</button>
  </form>;
  if ((watch.progress ?? 0) >= maxWatchProgress) return null;
  if (watch.type === 'novel') return <button type="button" className="button secondary" onClick={() => onProgress(entry)} aria-label={`${entry.title} +1화 기록`}>+1화 기록</button>;
  return <button type="button" className="button secondary" onClick={() => onProgress(entry)} aria-label={`${entry.title} 다음 회차 기록`}><Plus size={15} aria-hidden="true"/>다음 회차</button>;
}

export function WatchDetails({ entry, onClose, onEdit, onDelete, onSave, onProgress }: {
  entry: WatchEntry; onClose: () => void; onEdit: (entry: Entry) => void; onDelete: (entry: Entry) => void;
  onSave: (entry: Entry) => boolean; onProgress: RecordProgress;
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
        <p>{progressLabel(watch)}{watch.weekday !== undefined && ` · ${watchDays[watch.weekday]}요일 연재`}
          {watch.totalPages && watch.progress === undefined && ` · 총 ${watch.totalPages}쪽`}</p>
        {watch.rating !== undefined && <p><Star size={15} aria-hidden="true"/> {watch.rating} / 5</p>}
        {watch.plannedDate && <p>{koreanDate(watch.plannedDate)} {isReadingType(watch.type) ? '읽을 예정' : '감상 예정'}</p>}
        {entry.detail && <p className="watch-detail-note">{entry.detail}</p>}
        <div className="button-row watch-detail-actions">
          <ProgressAction entry={entry} onProgress={onProgress}/>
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

export function HomeWatch({ entries, onEdit }: { entries: Entry[]; onEdit: (entry: Entry) => void }) {
  const recent = watchingNow(entries)[0];
  const href = recent && safeUrl(recent.url);
  const Icon = recent ? icons[recent.watch.type] : Clapperboard;
  return <div className="hub-continuation-item watch-home-item">
    <span className="hub-continuation-icon" aria-hidden="true"><Icon size={17}/></span>
    <div className="hub-continuation-copy">
      <small>{recent ? `${watchTypes[recent.watch.type]} · ${progressLabel(recent.watch)}` : Object.values(watchTypes).join(' · ')}</small>
      {recent ? <button type="button" onClick={() => onEdit(recent)}>{recent.title}</button> : <Link href="/watch/">작품 보관함 열기</Link>}
    </div>
    {href && <a className="icon-button" href={href} target="_blank" rel="noreferrer" aria-label={`${recent.title} 작품 링크 열기`}><ArrowUpRight size={16}/></a>}
  </div>;
}

export default function WatchHub({ entries, type, onTypeChange, onAdd, onEdit, onDelete, onSave, onSaveCovers, onProgress, quickAdd }: {
  entries: Entry[]; onAdd: (type: WatchType) => void; onEdit: (entry: Entry) => void; onDelete: (entry: Entry) => void;
  type: WatchType | 'all'; onTypeChange: (type: WatchType | 'all') => void;
  onSave: (entry: Entry) => boolean;
  onSaveCovers: (entries: WatchEntry[], message: string) => boolean;
  onProgress: RecordProgress; quickAdd: ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [linkedId, setLinkedId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<WatchStatus | null>(null);
  useEffect(() => { setLinkedId(new URLSearchParams(window.location.search).get('work')); }, []);
  const collection = entries.filter(isWatchEntry).sort((a, b) => Date.parse(b.watch.updatedAt) - Date.parse(a.watch.updatedAt));
  if (type === 'webtoon') {
    const webtoons = collection.filter(item => item.watch.type === 'webtoon');
    return <WebtoonLibrary entries={webtoons} onBack={() => onTypeChange('all')} onAdd={() => onAdd('webtoon')} onEdit={onEdit} onSaveCovers={onSaveCovers}
      cover={entry => <WatchCover entry={entry}
        placeholder={<span className="webtoon-cover-empty"><strong>웹툰</strong>표지 없음</span>}/>}>
      {webtoons.some(item => item.watch.webtoonCover?.source === 'kmas' || item.watch.webtoonCatalog) && <KmasCredit/>}
      {webtoons.some(item => item.watch.webtoonCover?.source === 'naver') && <NaverCoverCredit/>}
    </WebtoonLibrary>;
  }

  const linked = linkedId ? collection.find(entry => entry.id === linkedId) : undefined;
  const selected = selectedId ? collection.find(entry => entry.id === selectedId) : undefined;
  const terms = searchTerms(query);
  const matches = collection.filter(item => (type === 'all' || item.watch.type === type) &&
    matchesSearch([item.title, item.detail, watchTypes[item.watch.type], item.watch.webtoonCatalog?.platform ?? '', item.watch.webtoonCatalog?.creator ?? '',
      item.watch.author ?? '', item.watch.readingPlatform ?? '', item.watch.publisher ?? '', item.watch.isbn ?? '', item.watch.edition ?? ''], terms));
  const overview = type === 'all';
  const reading = isReadingType(type);
  const recentReading = reading && !terms.length ? matches.find(entry => entry.watch.status === 'watching') : undefined;
  const statusLabels = watchStatusLabels(type);
  const shelfTitle = (group: WatchStatus) => type !== 'all' && !reading && group === 'completed' ? '감상 완료' : statusLabels[group];

  function openAction(action: (entry: Entry) => void, entry: Entry) {
    setSelectedId(null);
    setExpanded(null);
    action(entry);
  }

  const searchField = <label className="watch-library-search"><Search size={16} aria-hidden="true"/><input type="search" aria-label={type === 'book' ? '내 서재 검색' : '내 작품 검색'} placeholder={type === 'book' ? '내 서재 검색' : '내 작품 검색'} value={query} onChange={event => setQuery(event.target.value)}/></label>;

  return <div className={overview ? "watch-hub watch-hub-overview" : "watch-hub"}>
    <header className="watch-heading">
      <p>취미 / 작품</p>
      <h1>작품 보관함</h1>
      {overview && <p className="watch-overview-intro">종류별로 둘러보고, 찾는 제목은 바로 검색해 보세요.</p>}
      <div className="watch-heading-actions">
        {(type === 'all' || isScreenType(type)) && <details className="watch-quick-add"><summary className="button secondary">바로 추가</summary>{quickAdd}</details>}
        <button type="button" className="button primary watch-add" aria-haspopup="dialog" onClick={() => onAdd(type === 'all' ? 'movie' : type)}><Plus size={16} aria-hidden="true"/>{type === 'book' ? '도서 찾기' : reading ? `${watchTypes[type]} 추가` : '작품 추가'}</button>
      </div>
      {overview && searchField}
      {overview ? <nav className="watch-overview-types" aria-label="작품 종류">
        {overviewTypes.map(value => <WatchTypeLink key={value} type={value} onNavigate={onTypeChange}>{watchTypes[value]}</WatchTypeLink>)}
      </nav> : <div className="watch-segments watch-type-filter" role="group" aria-label="작품 종류">
        <button type="button" aria-pressed={false} onClick={() => onTypeChange('all')}>전체</button>
        {types.map(value => <button key={value} type="button" aria-pressed={type === value} onClick={() => onTypeChange(value)}>{watchTypes[value]}</button>)}
      </div>}
      {!overview && searchField}
    </header>
    {type === 'book' && <h2 className="watch-library-title">내 서재</h2>}
    {linked && <button type="button" className="watch-news-link" aria-haspopup="dialog" onClick={() => setSelectedId(linked.id)}><span>뉴스에서 연 작품</span><strong>{linked.title}</strong><ChevronRight size={16} aria-hidden="true"/></button>}
    {linkedId && !linked && <p className="watch-feedback" role="status">연결된 작품 기록을 찾을 수 없어요.</p>}
    {recentReading && <section className="watch-reading panel" aria-labelledby="watch-reading-title">
      <div className="watch-reading-copy">
        <h2 id="watch-reading-title">이어서 읽기</h2>
        <button type="button" aria-haspopup="dialog" onClick={() => setSelectedId(recentReading.id)}>{recentReading.title}</button>
        <p>{progressLabel(recentReading.watch)}</p>
      </div>
      <ProgressAction entry={recentReading} onProgress={onProgress}/>
    </section>}
    {!overview && matches.length === 0 && <section className="watch-empty panel">
      {reading ? <BookOpen size={28} aria-hidden="true"/> : <Clapperboard size={28} aria-hidden="true"/>}
      <h2>{terms.length ? '조건에 맞는 작품이 없어요' : reading ? `읽고 싶은 ${watchTypes[type]}부터 모아보세요` : collection.length ? '이 탭에 등록된 작품이 없어요' : '보고 싶은 작품부터 모아보세요'}</h2>
      {!terms.length && reading && <p>제목을 등록하고 {type === 'novel' ? '읽은 회차' : '읽은 쪽수'}를 기록해보세요.</p>}
      {!collection.length && !reading && <p>작품을 저장하고 감상과 독서 기록을 남겨보세요.</p>}
    </section>}
    {overview ? <div className="watch-overview-shelves">
      {overviewTypes.map(value => <WatchOverviewShelf key={value} type={value}
        count={collection.filter(entry => entry.watch.type === value).length}
        items={matches.filter(entry => entry.watch.type === value)} onOpen={setSelectedId} onNavigate={onTypeChange}/>)}
    </div> : watchGroups.map(group => {
      const items = matches.filter(item => item.watch.status === group);
      return items.length > 0 && <WatchShelf key={`${type}:${query}:${group}`} title={shelfTitle(group)} items={items} onOpen={setSelectedId} onMore={() => setExpanded(group)}/>;
    })}
    {collection.some(item => item.watch.catalog) && <TmdbCredit/>}
    {collection.some(item => item.watch.webtoonCover?.source === 'kmas' || item.watch.webtoonCatalog) && <KmasCredit/>}
    {collection.some(item => item.watch.webtoonCover?.source === 'naver') && <NaverCoverCredit/>}
    {expanded && <Dialog title={`${shelfTitle(expanded)} 작품`} className="watch-all-dialog" onClose={() => setExpanded(null)} focusField={false}>
      <ul className="watch-all-grid">
        {matches.filter(item => item.watch.status === expanded).map(entry => <li key={entry.id}><WatchTile entry={entry} onOpen={() => setSelectedId(entry.id)}/></li>)}
      </ul>
    </Dialog>}
    {selected && <WatchDetails key={selected.id} entry={selected} onClose={() => setSelectedId(null)}
      onEdit={entry => openAction(onEdit, entry)} onDelete={entry => openAction(onDelete, entry)} onSave={onSave} onProgress={onProgress}/>}
  </div>;
}

export function WatchEntryModal({ entry, entries, defaultType = 'movie', onClose, onSave, homeAdd = false, popupStyle = false }: {
  entry?: Entry; entries: Entry[]; defaultType?: WatchType; homeAdd?: boolean; popupStyle?: boolean; onClose: () => void; onSave: (entry: Entry) => boolean;
}) {
  const old = entry?.watch;
  const formId = useId();
  const [direct, setDirect] = useState(false);
  const [workQuery, setWorkQuery] = useState('');
  const resultsRef = useRef<HTMLDivElement>(null);
  const selectionHeading = useRef<HTMLHeadingElement>(null);
  const [type, setType] = useState<WatchType>(old?.type ?? defaultType);
  const [status, setStatus] = useState<WatchStatus>(old?.status ?? 'planned');
  const [rating, setRating] = useState(old?.rating);
  const [title, setTitle] = useState(entry?.title ?? '');
  const [url, setUrl] = useState(entry?.url ?? '');
  const [author, setAuthor] = useState(old?.author ?? '');
  const [readingPlatform, setReadingPlatform] = useState(old?.readingPlatform ?? '');
  const [publisher, setPublisher] = useState(old?.publisher ?? '');
  const [isbn, setIsbn] = useState(old?.isbn ?? '');
  const [edition, setEdition] = useState(old?.edition ?? '');
  const [bookQuery, setBookQuery] = useState(old?.type === 'book' ? old.isbn ?? entry?.title ?? '' : '');
  const [bookField, setBookField] = useState(old?.isbn ? 'isbn' : 'title');
  const [readingCover, setReadingCover] = useState(old?.readingCoverUrl);
  const [bookCoverSource, setBookCoverSource] = useState(old?.readingCoverSource);
  const [readingCoverHidden, setReadingCoverHidden] = useState(old?.readingCoverHidden ?? false);
  const [catalog, setCatalog] = useState(old?.catalog);
  const [webtoonCatalog, setWebtoonCatalog] = useState(old?.webtoonCatalog);
  const [webtoonCover, setWebtoonCover] = useState(old?.webtoonCover);
  const [items, setItems] = useState<WatchCatalogItem[]>([]);
  const [webtoonItems, setWebtoonItems] = useState<WebtoonCandidate[]>([]);
  const [naverItems, setNaverItems] = useState<WebtoonCoverCandidate[]>([]);
  const [readingItems, setReadingItems] = useState<ReadingCandidate[]>([]);
  const [selectedResult, setSelectedResult] = useState<WatchCatalogItem | WebtoonCandidate | WebtoonCoverCandidate | ReadingCandidate>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState(false);
  const request = useRef<AbortController | null>(null);
  const details = useRef<HTMLDetailsElement>(null);
  const reading = isReadingType(type);
  const novel = type === 'novel';
  const book = type === 'book';
  const coverIdentity = readingCoverIdentity(type, url, isbn);
  const readingCoverPreview = readingCover ? readingCover === old?.readingCoverUrl && !bookCoverSource ? savedReadingCoverUrl(readingCover) : readingCover
    : entry && old?.type === type && coverIdentity && coverIdentity === readingCoverIdentity(type, entry.url, old.isbn)
      ? watchCoverUrl({ ...old, readingCoverHidden: undefined }, entry) : '';
  const searchDisabled = isScreenType(type) && manual;
  const searchLabel = reading ? novel ? '웹소설 검색' : '도서 검색' : type === 'webtoon' ? '만화규장각 검색' : 'TMDB 검색';
  const statusLabels = watchStatusLabels(type);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (homeAdd && selectedResult && window.matchMedia('(min-width: 601px)').matches) {
      selectionHeading.current?.focus({preventScroll:true});
    }
  }, [homeAdd, selectedResult]);

  function clearSearch() {
    request.current?.abort();
    setItems([]);
    setWebtoonItems([]);
    setNaverItems([]);
    setReadingItems([]);
    setSelectedResult(undefined);
    setBusy(false);
    setMessage('');
  }

  async function search() {
    const query = (book ? bookQuery : homeAdd ? workQuery : title).trim();
    if (!query || busy || searchDisabled) return;
    clearSearch();
    if (book && bookField === 'isbn' && !normalizeIsbn(query)) {
      setMessage('ISBN은 10자리 또는 13자리로 입력해주세요.');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const webtoon = type === 'webtoon';
      const params = new URLSearchParams({ q: webtoon || book ? query : query.slice(0, 100) });
      if (book) params.set('field', bookField === 'title' && normalizeIsbn(query) ? 'isbn' : bookField);
      else params.set(webtoon ? 'mode' : 'type', webtoon ? 'register' : type);
      const response = await fetch(`/api/watch/${book ? 'books' : reading ? 'reading' : webtoon ? 'webtoons' : 'search'}?${params}`, { signal: controller.signal });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        const missing = result.error === 'catalog_not_connected';
        if (isScreenType(type)) setManual(missing);
        if (book) {
          setMessage(missing || result.error === 'catalog_key_rejected'
            ? '국립중앙도서관 검색 연결을 확인해주세요. 도서 정보는 직접 저장할 수 있어요.'
            : '도서 검색을 완료하지 못했어요. 다시 시도하거나 도서 정보를 직접 저장해주세요.');
        } else if (webtoon && result.error === 'catalog_key_rejected') {
          setMessage('만화규장각에서 인증키를 거절했어요. 승인된 키가 Sites의 KMAS_API_KEY에 저장됐는지 확인해주세요.');
        } else if (reading && (missing || result.error === 'catalog_key_rejected')) {
          setMessage('카카오 검색 연결을 확인해주세요. 작품 정보를 직접 입력해 저장할 수 있어요.');
        } else if (result.error === 'catalog_limited') setMessage('조회 한도에 도달했어요. 잠시 뒤 다시 시도해주세요.');
        else setMessage(missing
          ? webtoon ? '만화규장각 API 키를 Sites 시크릿에 연결하면 검색할 수 있어요. 제목을 직접 입력해 저장할 수 있어요.'
            : 'TMDB 연결이 필요해요. 제목을 직접 저장하거나 TMDB에서 작품을 찾아볼 수 있어요.'
          : '검색 결과를 불러오지 못했어요. 제목을 직접 저장할 수 있어요.');
      } else {
        if (reading) setReadingItems(result.items);
        else if (webtoon) setWebtoonItems(result.items);
        else setItems(result.items);
        if (!result.items.length) setMessage(book ? '검색 결과가 없어요. 다른 제목, 저자 또는 ISBN으로 찾아보세요.' : '일치하는 작품이 없어요. 다른 제목으로 검색해보세요.');
      }
    } catch { if (!controller.signal.aborted) setMessage('검색 중 연결이 끊어졌어요.'); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }

  const naverQuery = (title.trim() || (homeAdd ? workQuery.trim() : ''));
  async function searchNaverCover() {
    if (type !== 'webtoon' || busy || !naverQuery) return;
    clearSearch();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    const useLink = Boolean(naverWebtoonTitleId(url));
    const params = new URLSearchParams({ q: naverQuery, mode: useLink ? 'official' : 'naver' });
    if (useLink) params.set('url', url.trim());
    else if (webtoonCatalog?.creator) params.set('creator', webtoonCatalog.creator);
    try {
      const response = await fetch(`/api/watch/webtoons?${params}`, { signal: controller.signal });
      const result = await response.json();
      if (controller.signal.aborted) return;
      const matches: WebtoonCoverCandidate[] = response.ok && Array.isArray(result.items)
        ? result.items.filter((item: WebtoonCoverCandidate) => item.cover?.source === 'naver' &&
          webtoonMatchKey(item.title) === webtoonMatchKey(naverQuery)) : [];
      setNaverItems(matches);
      if (!matches.length) setMessage(result.error === 'official_title_mismatch'
        ? '공식 작품 링크와 제목이 달라요. 제목이나 링크를 확인해주세요.'
        : response.ok ? '일치하는 네이버웹툰 공식 표지가 없어요. 기존 표지는 유지돼요.'
          : '네이버웹툰 표지를 불러오지 못했어요. 기존 표지는 유지돼요.');
    } catch {
      if (!controller.signal.aborted) setMessage('네이버웹툰 표지 조회가 끊어졌어요. 기존 표지는 유지돼요.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function select(item: WatchCatalogItem) {
    if (!isScreenType(type)) return;
    setTitle(item.title);
    if (!url.trim() || (catalog && url === tmdbTitle(type, catalog))) setUrl(tmdbTitle(type, item));
    setCatalog(item);
    setSelectedResult(item);
    setError('');
  }

  function selectWebtoon(item: WebtoonCandidate) {
    const sameRecord = webtoonCatalog?.id && item.catalog.id
      ? webtoonCatalog.id === item.catalog.id
      : webtoonMatchKey(item.title) === webtoonMatchKey(title) &&
        (!webtoonCatalog?.platform || webtoonMatchKey(item.catalog.platform) === webtoonMatchKey(webtoonCatalog.platform));
    setTitle(item.title);
    setWebtoonCatalog(item.catalog);
    setWebtoonCover(item.cover ?? (sameRecord ? webtoonCover : undefined));
    setSelectedResult(item);
    setError('');
  }

  function selectReading(item: ReadingCandidate, cover?: BookCover) {
    if (book) {
      const currentIsbn = bookIsbnKey(isbn);
      const resultIsbn = bookIsbnKey(item.isbn);
      setError('');
      if (old?.type === 'book') {
        if (currentIsbn && resultIsbn && currentIsbn !== resultIsbn) {
          setMessage('다른 ISBN의 판본이에요. 같은 판본의 표지를 선택해주세요.');
          return;
        }
        if (!cover) {
          setMessage('이 결과에는 표지가 없어요. 현재 표지를 유지합니다.');
          return;
        }
      } else {
        setTitle(item.title);
        setAuthor(item.author ?? '');
        setPublisher(item.publisher ?? '');
        setIsbn(item.isbn ?? '');
        setEdition(item.edition ?? '');
      }
      setReadingCover(cover?.url);
      setBookCoverSource(cover?.source);
      setReadingCoverHidden(!cover);
      setSelectedResult(item);
      setMessage('');
      return;
    }
    const sameWork = Boolean(url && item.url === url);
    setReadingCover(current => item.thumbnail ?? (sameWork ? current : undefined));
    setReadingCoverHidden(false);
    setTitle(item.title);
    setAuthor(item.author ?? '');
    setReadingPlatform(item.platform ?? '');
    setPublisher(item.publisher ?? '');
    setIsbn(item.isbn ?? '');
    setUrl(item.url ?? '');
    setSelectedResult(item);
    setError('');
  }

  function unlinkWebtoon() {
    setWebtoonCatalog(undefined);
    setWebtoonCover(undefined);
    setSelectedResult(undefined);
    setMessage('');
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = title.trim(), link = safeUrl(url.trim());
    if (!name) { if (homeAdd) setDirect(true); setError('작품 제목을 입력해주세요.'); return; }
    if (url.trim() && !link) {
      if (details.current) details.current.open = true;
      setError('http:// 또는 https:// 주소를 입력해주세요.');
      return;
    }
    if (type === 'webtoon' && webtoonCatalog && JSON.stringify(webtoonCatalog) !== JSON.stringify(old?.webtoonCatalog) &&
      existingWebtoon(entries, { title: name, catalog: webtoonCatalog }, entry?.id)) {
      setError('이미 보관함에 있는 웹툰이에요. 기존 기록을 열어주세요.');
      return;
    }
    const form = new FormData(event.currentTarget);
    const optionalNumber = (key: string) => form.get(key) ? Number(form.get(key)) : undefined;
    const plannedDate = String(form.get('plannedDate') ?? '');
    if (plannedDate && !isCalendarDay(plannedDate)) { setError('유효한 예정일을 선택해주세요.'); return; }
    const progress = optionalNumber('progress');
    const totalPages = type === 'book' ? optionalNumber('totalPages') : undefined;
    const bookIsbn = type === 'book' ? normalizeIsbn(isbn) : undefined;
    if (type === 'book' && isbn.trim() && !bookIsbn) { setError('ISBN은 10자리 또는 13자리로 입력해주세요.'); return; }
    if (totalPages !== undefined && (progress ?? 0) > totalPages) { setError('읽은 쪽수는 전체 쪽수 이하여야 해요.'); return; }
    const selectedEvents = form.getAll('newsEvents');
    const newsEvents = webtoonNewsEventKeys.filter(event => selectedEvents.includes(event));
    const updatedAt = new Date().toISOString();
    const next: Entry = { id: entry?.id ?? crypto.randomUUID(), kind: 'watch', title: name, detail: String(form.get('detail') ?? '').trim(),
      category: '', status: '', url: link, date: '', done: false, createdAt: entry?.createdAt ?? updatedAt,
      watch: { type, status, catalog, updatedAt, progress, season: optionalNumber('season'), rating, weekday: optionalNumber('weekday'),
        ...(type !== 'webtoon' && plannedDate && { plannedDate }),
        ...(reading && { author: author.trim() }),
        ...(reading && readingCover && { readingCoverUrl: readingCover }),
        ...(reading && !readingCover && (readingCoverHidden || (book && old?.type !== 'book')) && { readingCoverHidden: true }),
        ...(novel && { readingPlatform: readingPlatform.trim() }),
        ...(book && { publisher: publisher.trim(), isbn: bookIsbn, edition: edition.trim(), totalPages,
          ...(readingCover && bookCoverSource && { readingCoverSource: bookCoverSource }) }),
        ...(type === 'webtoon' && newsEvents.length > 0 && { newsEvents }),
        ...(type === 'webtoon' && webtoonCover && { webtoonCover }),
        ...(type === 'webtoon' && webtoonCatalog && { webtoonCatalog }) } };
    if (book && hasNewDuplicateBook(entries, [...entries.filter(item => item.id !== next.id), next])) {
      setError('같은 ISBN의 도서가 이미 내 서재에 있어요.');
      return;
    }
    if (!onSave(next)) setError('작품을 저장하지 못했어요. 다시 시도해주세요.');
  }

  const typePicker = (<fieldset className="watch-editor-group">
        <legend>{homeAdd || entry ? '작품 종류' : '어떤 작품을 추가할까요?'}</legend>
        <div className="watch-segments">
          {(homeAdd ? (['movie','tv','webtoon','book','novel'] as const) : types).map(value => <button key={value} type="button" aria-pressed={type === value} onClick={() => {
            if (type === value) return;
            if (isScreenType(type) && catalog && url === tmdbTitle(type, catalog)) setUrl('');
            if (homeAdd) {
              setWebtoonCatalog(undefined);
              setWebtoonCover(undefined);
              setTitle('');
              setAuthor('');
              setPublisher('');
              setIsbn('');
              setEdition('');
              setReadingPlatform('');
              setUrl('');
              setWorkQuery('');
              setBookQuery('');
              setBookField('title');
              setDirect(false);
              setManual(false);
              setError('');
            }
            setCatalog(undefined);
            setReadingCover(undefined);
            setBookCoverSource(undefined);
            setReadingCoverHidden(false);
            clearSearch();
            setType(value);
          }}>{watchTypes[value]}</button>)}
        </div>
      </fieldset>);
  const readingResults = <>      {readingItems.length > 0 && <WatchSearchResults source={novel ? '웹소설' : '국립중앙도서관'} count={readingItems.length} mouseScroll={book && popupStyle && !homeAdd}>
        {readingItems.map((item, index) => <li key={JSON.stringify([index, item.isbn, item.title, item.thumbnail])}>
          {book ? <BookCandidate item={item} compact={homeAdd} selected={item === selectedResult} onSelect={cover => selectReading(item, cover)}/>
            : <WatchCandidate title={item.title} info={[item.author, item.platform].filter(Boolean).join(' · ')}
                selected={item === selectedResult} onSelect={() => selectReading(item)}>
                <Cover type={type} title="" image={item.thumbnail ?? ''}/>
              </WatchCandidate>}
        </li>)}
      </WatchSearchResults>}
</>;
  const mediaResults = <>      {items.length > 0 && <WatchSearchResults source="TMDB" count={items.length}>
        {items.map(item => <li key={item.id}><WatchCandidate title={item.title} info={item.year} selected={item === selectedResult} onSelect={() => select(item)}>
          <Cover type={type} title="" image={watchPosterUrl(item.posterPath)}/>
        </WatchCandidate></li>)}
      </WatchSearchResults>}
      {naverItems.length > 0 && <WatchSearchResults source="네이버웹툰 공식 표지" count={naverItems.length}>
        {naverItems.map(item => {
          const duplicate = !entry && entries.some(existing => isWatchEntry(existing) && existing.watch.type === 'webtoon'
            && webtoonMatchKey(existing.title) === webtoonMatchKey(item.title));
          return <li key={item.cover.imageUrl}><WatchCandidate title={item.title}
            info={[item.platform, item.creator, duplicate ? '이미 등록됨' : '공식 썸네일'].filter(Boolean).join(' · ')}
            selected={item === selectedResult} disabled={duplicate}
            onSelect={() => {
              if (type !== 'webtoon' || webtoonMatchKey(naverQuery) !== webtoonMatchKey(item.title)) return;
              if (!title.trim()) setTitle(item.title);
              setWebtoonCover(item.cover);
              setSelectedResult(item);
              setError('');
            }}>
            <WebtoonCandidateImage cover={item.cover}/>
          </WatchCandidate></li>;
        })}
      </WatchSearchResults>}
      {webtoonItems.length > 0 && <WatchSearchResults source="만화규장각" count={webtoonItems.length}>
        {webtoonItems.map((item, index) => {
          const duplicate = Boolean(existingWebtoon(entries, item, entry?.id));
          const info = [item.catalog.platform || '플랫폼 미등록', item.catalog.creator, duplicate ? '이미 등록됨' : ''].filter(Boolean).join(' · ');
          return <li key={item.catalog.id ?? index}><WatchCandidate title={item.title} info={info} selected={item === selectedResult}
            disabled={duplicate} onSelect={() => selectWebtoon(item)}>
            <WebtoonCandidateImage cover={item.cover}/>
          </WatchCandidate></li>;
        })}
      </WatchSearchResults>}
</>;
  const readingFields = <>      {reading && <div className="watch-editor-field-grid">
        <label>{novel ? '작가' : '저자'}<input name="author" maxLength={120} value={author} onChange={event => setAuthor(event.target.value)}/></label>
        {novel ? <label key="platform">연재 플랫폼<input name="readingPlatform" maxLength={120} value={readingPlatform} onChange={event => setReadingPlatform(event.target.value)}/></label>
          : <label key="publisher">출판사<input name="publisher" maxLength={120} value={publisher} onChange={event => setPublisher(event.target.value)}/></label>}
        <label key={type}>{novel ? '마지막으로 읽은 회차' : '읽은 쪽수'}<input name="progress" type="number" inputMode="numeric" min={0}
          max={maxWatchProgress} defaultValue={old?.type === type ? old.progress : undefined}/></label>
        {type === 'book' && <label>전체 쪽수<input name="totalPages" type="number" inputMode="numeric" min={1}
          max={maxWatchProgress} defaultValue={old?.totalPages}/></label>}
        {book && <label>판본<input maxLength={120} value={edition} onChange={event => setEdition(event.target.value)}/></label>}
        {book && <label>ISBN<input name="isbn" maxLength={24} value={isbn} onChange={event => setIsbn(event.target.value)}/></label>}
      </div>}
</>;
  const statusPicker = (<fieldset className="watch-editor-group">
        <legend>{reading ? '독서 상태' : '감상 상태'}</legend>
        <div className="watch-state-options">{statuses.map(value => <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}>{statusLabels[value]}</button>)}</div>
      </fieldset>);
  const editorDetails = (<details className="watch-editor-details" ref={details} onInvalidCapture={() => { if (details.current) details.current.open = true; }}>
        <summary><span>상세 설정</span><small>{reading ? '읽을 날짜 · 링크 · 메모' : type === 'webtoon' ? '회차 · 연재 요일 · 소식 · 메모' : '감상 예정일 · 링크 · 메모'}</small><ChevronDown size={15} aria-hidden="true"/></summary>
        <div className="watch-editor-fields">
          {homeAdd && readingFields}
          <div className="watch-editor-field-grid" key={type}>
            {type === 'tv' && <label>시즌<input name="season" type="number" min={1} max={999} defaultValue={old?.type === type ? old.season : undefined}/></label>}
            {(type === 'tv' || type === 'webtoon') && <label>마지막으로 본 회차<input name="progress" type="number" min={0} max={maxWatchProgress} defaultValue={old?.type === type ? old.progress : undefined}/></label>}
            {type === 'webtoon' && <label>연재 요일<select name="weekday" defaultValue={old?.type === type ? old.weekday ?? '' : ''}><option value="">미지정</option>{watchDays.map((day, index) => <option key={day} value={index}>{day}요일</option>)}</select></label>}
            {type !== 'webtoon' && <label>{reading ? '읽을 날짜 (선택)' : '감상 예정일 (선택)'}<input type="date" name="plannedDate" max="9999-12-31" defaultValue={old?.plannedDate}/></label>}
          </div>
          {type === 'webtoon' && <fieldset className="watch-news-settings">
            <legend>관심 뉴스에 받을 소식</legend>
            <div>{webtoonNewsEventKeys.map(event => <label key={event}>
              <input type="checkbox" name="newsEvents" value={event} defaultChecked={old?.newsEvents?.includes(event)}/>{webtoonNewsEvents[event]}
            </label>)}</div>
          </fieldset>}
          <label>{type === 'webtoon' ? '공식 작품 링크' : '작품 링크'} <input type="url" maxLength={2000} placeholder="https://" value={url} onChange={event => { if (type === 'webtoon') clearSearch(); setUrl(event.target.value); }}/></label>
          <label>{reading ? '독서 메모' : '감상 메모'}<textarea name="detail" maxLength={10000} rows={3} defaultValue={entry?.detail}/></label>
        </div>
      </details>);
  const credits = <>      {(catalog || items.length > 0) && <TmdbCredit/>}
      {type === 'webtoon' && (webtoonCatalog || webtoonCover?.source === 'kmas' || webtoonItems.length > 0) && <KmasCredit/>}
      {type === 'webtoon' && webtoonCover?.source === 'naver' && <NaverCoverCredit/>}
</>;

  const count = items.length + webtoonItems.length + readingItems.length + naverItems.length;
  const naverCoverAction = type === 'webtoon' && <button type="button" className="button secondary"
    disabled={busy || !naverQuery} onClick={() => void searchNaverCover()}>네이버웹툰 공식 표지 찾기</button>;
  const coverImage = reading ? readingCoverHidden ? '' : readingCoverPreview : watchPosterUrl(catalog?.posterPath);
  const selectedCover = type === 'webtoon'
    ? <WebtoonCandidateImage key={webtoonCover?.imageUrl} cover={webtoonCover} saved={Boolean(webtoonCover && old?.webtoonCover?.imageUrl === webtoonCover.imageUrl)}/>
    : <Cover key={coverImage} type={type} title="" image={coverImage}/>;
  const resultState = !count && <p className="watch-feedback" role="status">{busy ? '검색 중…' : message || '검색하면 여기에 표지가 표시돼요.'}</p>;

  if (homeAdd) {
    const year = edition || catalog?.year;
    const metadata = [author || webtoonCatalog?.creator, publisher || readingPlatform || webtoonCatalog?.platform].filter(Boolean).join(' · ');
    const searchValue = book ? bookQuery : workQuery;
    const showResults = () => {
      const result = resultsRef.current;
      if (!result) return;
      result.scrollIntoView({block:'nearest'});
      const candidates = Array.from(result.querySelectorAll<HTMLButtonElement>('.watch-candidate:not(:disabled)'));
      candidates.find(candidate => candidate.getClientRects().length > 0)?.focus();
    };
    const openDirect = () => {
      if (!direct && !title.trim()) setTitle(book && bookField !== 'title' ? '' : searchValue.trim());
      setDirect(value => !value);
      setError('');
    };
    return <Dialog title="작품 추가" onClose={onClose} className="home-popup home-work-popup work-popup-fixed" backdropClassName="home-popup-backdrop" viewportAware focusField={false}>
      <form id={formId} className="home-work-form" onSubmit={submit}>
        {typePicker}
        <div className="home-work-search">
          {book && <select aria-label="검색 기준" value={bookField} onChange={event => { clearSearch(); setBookField(event.target.value); }}>
            <option value="title">제목</option><option value="author">저자</option><option value="isbn">ISBN</option>
          </select>}
          <input type="search" aria-label={book ? '도서 검색어' : '작품 검색어'} placeholder={book ? '도서 검색' : '작품 제목 검색'} maxLength={book ? 120 : 200}
            value={searchValue} onChange={event => {
              if (book) setBookQuery(event.target.value);
              else setWorkQuery(event.target.value);
              clearSearch();
            }} onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void search(); }
            }}/>
          <button type="button" className="button primary" disabled={busy || !searchValue.trim() || searchDisabled} onClick={() => void search()}>{busy ? '검색 중' : '검색'}</button>
        </div>
        {naverCoverAction}
        {manual && isScreenType(type) && <a className="home-popup-text" target="_blank" rel="noreferrer"
          href={`https://www.themoviedb.org/search?${new URLSearchParams({query:searchValue.trim(),language:'ko-KR'})}`}>TMDB에서 검색 <ArrowUpRight size={13}/></a>}
        <div className="home-work-layout" data-selected={Boolean(title.trim())}>
          <aside className="home-work-poster" aria-label="선택한 표지">
            <strong>선택한 표지</strong>
            {selectedCover}
            {count > 0 && <button type="button" className="home-popup-text" onClick={showResults}>다른 표지 선택 <ChevronRight size={13}/></button>}
          </aside>
          <section className="home-work-results" ref={resultsRef} aria-label="표지 검색 결과" data-alternatives={count > 1 && Boolean(selectedResult)}>
            <div className="home-work-results-heading">
              {count > 0 && <strong>
                <span>검색 결과 {count}건</span>
                {count > 1 && selectedResult && <span>다른 검색 결과 {count - 1}건</span>}
              </strong>}
              <button type="button" className="home-popup-text" aria-expanded={direct} onClick={openDirect}>직접 입력 <ChevronRight size={13}/></button>
            </div>
            <div className="work-popup-result-space">{resultState}{readingResults}{mediaResults}</div>
          </section>
          <div className="home-work-selection">
            {(title.trim() || direct) && <div className="home-work-selection-heading">
              <div><p>{watchTypes[type]}{year && ' / ' + year}</p>{title.trim() && <h3 tabIndex={-1} ref={selectionHeading}>{title}</h3>}{metadata && <p>{metadata}</p>}</div>
              {count > 0 && <button type="button" className="home-popup-text home-work-mobile-cover" onClick={showResults}>표지 변경 <ChevronRight size={13}/></button>}
            </div>}
            {direct && <label className="home-work-manual-title">작품 제목
              <input required maxLength={200} value={title} onChange={event => { clearSearch(); setTitle(event.target.value); setError(''); }}/>
            </label>}
            {reading && (readingCover || readingCoverHidden) && <div className="home-work-cover-controls">
              {bookCoverSource && <BookCoverCredit source={bookCoverSource}/>}
              {readingCover && <button type="button" className="home-popup-text" onClick={() => {
                setReadingCover(undefined); setBookCoverSource(undefined); setReadingCoverHidden(true);
              }}>표지 제거</button>}
            </div>}
            <PopupStarRating rating={rating} onChange={setRating}/>
            {statusPicker}
          </div>
        </div>
        {editorDetails}
        {error && <p role="alert" className="form-error">{error}</p>}
        {credits}
      </form>
      <div className="home-popup-actions home-work-actions">
        <button type="button" className="button secondary" onClick={onClose}>취소</button>
        <button type="submit" form={formId} className="button primary">{book ? '내 서재에 저장' : '보관함에 저장'}</button>
      </div>
    </Dialog>;
  }

  return <Dialog title={entry ? '작품 수정' : book ? '도서 찾기' : reading ? `${watchTypes[type]} 추가` : '작품 추가'} onClose={onClose} className={'watch-editor-dialog' + (popupStyle ? ' home-popup work-popup-fixed watch-popup-local' : '')}
    backdropClassName={popupStyle ? 'home-popup-backdrop' : undefined} viewportAware={popupStyle} focusField={false}>
    <form className={popupStyle ? 'watch-popup-form' : undefined} onSubmit={submit}><div className="entry-form">
      {typePicker}
      {book && <div className="watch-book-lookup">
        <label>검색 기준<select value={bookField} onChange={event => { clearSearch(); setBookField(event.target.value); }}>
          <option value="title">제목</option><option value="author">저자</option><option value="isbn">ISBN</option>
        </select></label>
        <label>도서 검색어<input type="search" maxLength={120} value={bookQuery} onChange={event => { clearSearch(); setBookQuery(event.target.value); }}
          onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void search(); } }}/></label>
        <button type="button" className="button secondary" disabled={busy || !bookQuery.trim()} onClick={() => void search()}>
          <Search size={16} aria-hidden="true"/>{busy ? '검색 중' : '도서 검색'}
        </button>
      </div>}
      {!book && <div className="watch-title-fields"><label>작품 제목 <input required maxLength={200} value={title} onChange={event => { clearSearch(); setTitle(event.target.value); }}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && !searchDisabled) {
            event.preventDefault();
            void search();
          }
        }}/></label>
        <button type="button" className="button secondary" aria-label={busy ? '검색 중' : searchLabel}
          disabled={busy || !title.trim() || searchDisabled} onClick={() => void search()}><Search size={16} aria-hidden="true"/>{busy ? '검색 중' : '검색'}</button>
      </div>}
      {naverCoverAction}
      {popupStyle ? <section className="watch-popup-search-space" aria-label="검색과 표지">
        <aside className="watch-popup-preview" aria-label="선택한 표지"><strong>선택한 표지</strong>{selectedCover}</aside>
        <div className="work-popup-result-space">{resultState}{readingResults}{mediaResults}</div>
      </section> : <>
        {book && message && <p className="watch-feedback" role="status">{message}</p>}
        {readingResults}
      </>}
      {book && <label>도서 제목<input required maxLength={200} value={title} onChange={event => setTitle(event.target.value)}/></label>}
      {((reading && !readingCoverHidden && readingCoverPreview) || (book && selectedResult && readingCoverHidden)) && <div className="watch-reading-cover">
        {!popupStyle && <Cover key={readingCoverPreview} type={type} title="" image={readingCoverPreview}/>}
        <div><span>{readingCoverHidden ? '표지 없음' : '표지 미리보기'}</span>{bookCoverSource && <BookCoverCredit source={bookCoverSource}/>}</div>
        {!readingCoverHidden && <button type="button" className="text-button muted" onClick={() => {
          setReadingCover(undefined); setBookCoverSource(undefined); setReadingCoverHidden(true);
        }}>표지 제거</button>}
      </div>}
      {reading && readingCoverHidden && (book ? old?.type === 'book' && (old.readingCoverUrl || coverIdentity) : coverIdentity) && <button type="button" className="text-button muted" onClick={() => {
        if (entry && old?.type === type && (book ? bookIsbnKey(isbn) === bookIsbnKey(old.isbn) : coverIdentity === readingCoverIdentity(type, entry.url, old.isbn))) {
          setReadingCover(old.readingCoverUrl);
          setBookCoverSource(old.readingCoverSource);
        }
        setReadingCoverHidden(false);
      }}>표지 다시 표시</button>}
      {readingFields}
      {!popupStyle && !book && message && <p className="watch-feedback" role="status">{message}</p>}
      {manual && isScreenType(type) && <a className="text-button blue" target="_blank" rel="noreferrer" href={`https://www.themoviedb.org/search?${new URLSearchParams({ query: title.trim(), language: 'ko-KR' })}`}>TMDB에서 검색<ArrowUpRight size={13}/></a>}
      {!popupStyle && mediaResults}
      {type === 'webtoon' && (popupStyle || !webtoonItems.length) && (webtoonCatalog || webtoonCover) && <div className="webtoon-selected">
        {!popupStyle && <WebtoonCandidateImage key={webtoonCover?.imageUrl} cover={webtoonCover} saved={old?.webtoonCover?.imageUrl === webtoonCover?.imageUrl}/>}
        <span className="webtoon-option-title"><strong>{webtoonCover?.source === 'naver' ? '네이버웹툰 공식 표지' : webtoonCatalog ? '만화규장각 연결됨' : '만화규장각 표지'}</strong>
          <small>{[webtoonCatalog?.platform, webtoonCatalog?.creator].filter(Boolean).join(' · ')}</small></span>
        <button type="button" className="text-button muted" onClick={unlinkWebtoon}>{webtoonCatalog ? '연결 해제' : '표지 제거'}</button>
      </div>}
      {statusPicker}
      {popupStyle ? <PopupStarRating rating={rating} onChange={setRating}/> : <WatchRating rating={rating} onChange={setRating}/>}
      {editorDetails}
      {error && <p role="alert" className="form-error">{error}</p>}
      {credits}
    </div><div className="dialog-footer"><button type="button" className="button secondary" onClick={onClose}>취소</button><button type="submit" className="button primary">{entry ? '변경사항 저장' : book ? '내 서재에 저장' : '보관함에 저장'}</button></div></form>
  </Dialog>;
}

type BookCover = { url: string; source: BookCoverSource };

function BookCoverCredit({ source }: { source: BookCoverSource }) {
  const daum = source === daumBookCoverSource;
  return <p className="watch-feedback">표지 출처 <a href={daum ? daumBookCoverGuide : nationalLibraryIsbnGuide} target="_blank" rel="noreferrer">{daum ? '다음 책' : '국립중앙도서관'}</a></p>;
}

function BookCandidate({ item, selected, onSelect, compact = false }: {
  item: ReadingCandidate; selected: boolean; compact?: boolean; onSelect: (cover?: BookCover) => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [originalFailed, setOriginalFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);
  const [fallback, setFallback] = useState<BookCover | null>();
  const original = !originalFailed && item.thumbnail;
  const lookup = !original && Boolean(item.isbn);

  useEffect(() => {
    const element = card.current;
    if (!element || visible) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setVisible(true);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || !lookup || !item.isbn) return;
    const controller = new AbortController();
    fetch(`/api/watch/book-cover?${new URLSearchParams({isbn:item.isbn})}`, {signal:controller.signal})
      .then(async response => response.ok ? (await response.json()).cover as BookCover | null : null)
      .then(cover => {
        if (controller.signal.aborted) return;
        const url = cover?.source === daumBookCoverSource && bookCoverUrl(cover.url, cover.source);
        setFallback(url ? {url, source:daumBookCoverSource} : null);
      })
      .catch(() => { if (!controller.signal.aborted) setFallback(null); });
    return () => controller.abort();
  }, [item.isbn, lookup, visible]);

  const cover: BookCover | undefined = original ? {url:original,source:nationalLibraryCoverSource}
    : !fallbackFailed ? fallback ?? undefined : undefined;
  const info = [item.author, item.publisher, item.isbn && `ISBN ${item.isbn}`, item.edition, item.format].filter(Boolean).join(' · ');
  return <div ref={card} className="watch-book-candidate">
    <WatchCandidate title={item.title} info={compact ? [item.edition, item.format].filter(Boolean).join(' · ') : info} selected={selected} onSelect={() => onSelect(cover)}>
      {compact && <span className="home-popup-visually-hidden">{info}</span>}
      <Cover key={cover?.url} type="book" title="" image={cover?.url ?? ''}
        onError={cover?.source === daumBookCoverSource ? () => setFallbackFailed(true) : () => setOriginalFailed(true)}/>
      <span className="watch-book-pick">{cover ? cover.source === daumBookCoverSource ? '다음 책 표지 선택' : '표지 선택'
        : lookup && fallback === undefined ? '표지 확인 중' : originalFailed ? '표지를 불러오지 못했어요' : '표지 없음'}</span>
    </WatchCandidate>
  </div>;
}

function WatchSearchResults({ source, count, children, mouseScroll = false }: {
  source: string; count: number; children: ReactNode; mouseScroll?: boolean;
}) {
  const rail = useRef<HTMLUListElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; left: number; active: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [canDrag, setCanDrag] = useState(false);

  useEffect(() => {
    const list = rail.current;
    if (!mouseScroll || !list) return;
    const desktop = window.matchMedia('(min-width: 761px) and (any-pointer: fine)');
    const update = () => setCanDrag(desktop.matches && list.scrollWidth > list.clientWidth + 1);
    const resize = new ResizeObserver(update);
    resize.observe(list);
    desktop.addEventListener('change', update);
    update();
    return () => { resize.disconnect(); desktop.removeEventListener('change', update); };
  }, [mouseScroll, count]);

  function startDrag(event: PointerEvent<HTMLUListElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    if (!canDrag || event.pointerType !== 'mouse') return;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: event.currentTarget.scrollLeft, active: false };
  }

  function moveDrag(event: PointerEvent<HTMLUListElement>) {
    const start = drag.current;
    if (!start || event.pointerId !== start.id) return;
    if (!(event.buttons & 1)) { stopDrag(event); return; }
    const dx = event.clientX - start.x;
    if (!start.active) {
      if (Math.abs(dx) < 6 || Math.abs(dx) <= Math.abs(event.clientY - start.y)) return;
      start.active = true;
      suppressClick.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.dataset.mouseDragging = '';
    }
    event.currentTarget.scrollLeft = start.left - dx;
  }

  function stopDrag(event: PointerEvent<HTMLUListElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    delete event.currentTarget.dataset.mouseDragging;
  }

  return <section className="watch-editor-results" aria-label={`${source} 검색 결과`}>
    <header><h3>{source} 검색 결과</h3><span role="status">{count}개</span></header>
    <ul ref={rail} {...(mouseScroll && {
      'data-mouse-scroll': canDrag || undefined,
      onPointerDown: startDrag,
      onPointerMove: moveDrag,
      onPointerUp: stopDrag,
      onPointerCancel: stopDrag,
      onLostPointerCapture: stopDrag,
      onPointerLeave: (event: PointerEvent<HTMLUListElement>) => { if (!drag.current?.active) stopDrag(event); },
      onDragStart: (event: DragEvent) => { if (canDrag) event.preventDefault(); },
      onClickCapture: (event: MouseEvent) => {
        if (event.detail === 0 || !suppressClick.current) return;
        suppressClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      },
    })}>{children}</ul>
  </section>;
}

function WatchCandidate({ title, info, selected, disabled, children, onSelect }: {
  title: string; info?: string; selected: boolean; disabled?: boolean; children: ReactNode; onSelect: () => void;
}) {
  return <button type="button" className="watch-candidate" aria-pressed={selected} disabled={disabled} onClick={onSelect}>
    {children}
    {selected && <span className="watch-candidate-selected">선택됨</span>}
    <strong>{title}</strong>
    {info && <small>{info}</small>}
  </button>;
}

function WatchRating({ rating, onChange }: { rating?: number; onChange: (value: number | undefined) => void }) {
  return <fieldset className="watch-editor-group watch-rating">
    <legend>내 별점 <small>선택 사항 · 0.5점 단위</small></legend>
    <div className="watch-rating-preview">
      <span className="watch-rating-stars" aria-hidden="true">
        {[1, 2, 3, 4, 5].map(index => <span key={index}>
          <Star size={23} fill={(rating ?? 0) >= index ? 'currentColor' : 'none'}/>
          {rating === index - .5 && <StarHalf size={23} fill="currentColor"/>}
        </span>)}
      </span>
      <output aria-live="polite">{rating === undefined ? '미평가' : `${rating.toFixed(1)} / 5`}</output>
      <button type="button" aria-label="별점 지우기" disabled={rating === undefined} onClick={() => onChange(undefined)}>지우기</button>
    </div>
    <div className="watch-rating-options">
      {watchRatingSteps.map(value => <button key={value} type="button" aria-label={`${value}점`} aria-pressed={value === rating} onClick={() => onChange(value)}>{value.toFixed(1)}</button>)}
    </div>
  </fieldset>;
}

function PopupStarRating({ rating, onChange }: { rating?: number; onChange: (value?: number) => void }) {
  const value = rating ?? 0;
  const text = rating === undefined ? '미평가' : rating + '/5';
  return <fieldset className="popup-star-rating">
    <legend>내 별점 <small>선택</small></legend>
    <div role="slider" tabIndex={0} aria-label="내 별점" aria-valuemin={0} aria-valuemax={5}
      aria-valuenow={value} aria-valuetext={text} className="popup-star-slider"
      onClick={event => {
        const target = event.currentTarget;
        const rect = target.getBoundingClientRect();
        if (!rect.width) return;
        const half = Math.floor((event.clientX - rect.left) * 10 / rect.width) + 1;
        onChange(Math.min(10, Math.max(1, half)) / 2);
        target.focus({preventScroll:true});
      }}
      onKeyDown={event => {
        const key = event.key;
        if (['Delete', 'Backspace'].includes(key)) onChange(undefined);
        else if (key === 'Home') onChange(0);
        else if (key === 'End') onChange(5);
        else if (['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].includes(key)) {
          const step = ['ArrowUp', 'ArrowRight'].includes(key) ? .5 : -.5;
          onChange(Math.max(0, Math.min(5, value + step)));
        } else return;
        event.preventDefault();
      }}>
      {[1,2,3,4,5].map(star => <span key={star} aria-hidden="true">
        <Star size={22} fill={value >= star ? 'currentColor' : 'none'}/>
        {value === star - .5 && <StarHalf size={22} fill="currentColor" className="popup-star-half"/>}
      </span>)}
    </div>
    <output aria-live="polite">{text}</output>
    <button type="button" className="popup-rating-clear" disabled={rating === undefined} onClick={() => onChange(undefined)}>지우기</button>
  </fieldset>;
}
