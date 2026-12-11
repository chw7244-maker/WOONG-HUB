'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, Check, ChevronDown, ChevronLeft, ChevronRight, Image, LayoutGrid, List, MoreHorizontal, Plus, Search, Share2, Star, Trash2, X } from 'lucide-react';
import { koreanDate, safeUrl } from '@/lib/store';
import { matchesSearch, searchTerms } from '@/lib/search';
import { isReadingType, isWatchSortOrder, sortWatchEntries, splitTitleTags, watchCountUnit, watchRatingSteps, watchSortOrders, watchStatusLabels, watchStatuses, watchSummary, watchTypes, watchSeasonLabel, type WatchEntry, type WatchSortOrder, type WatchStatus, type WatchType } from '@/lib/watch';
import { webtoonEntryPlatform } from '@/lib/webtoon';
import Dialog from './dialog';
import WebtoonCovers from './webtoon-covers';
import WorkCovers from './work-covers';
import WorkShareCard from './work-share-card';

const ratingLabel = (rating: number | undefined) => rating === undefined ? '미평가' : `★ ${rating.toFixed(1)}`;
const statusFilters = ['all', 'planned', 'watching', 'completed'] as const;
type StatusFilter = typeof statusFilters[number];
type View = 'grid' | 'list';
type CoverRenderer = (entry: WatchEntry) => ReactNode;
const subject = { webtoon: '웹툰이', book: '도서가', novel: '웹소설이', movie: '영화가', tv: '드라마가', anime: '애니가' } as const;
const searchPlaceholder = { webtoon: '내 웹툰 검색 (제목·작가)', book: '내 도서 검색 (제목·저자·ISBN)', novel: '내 웹소설 검색 (제목·작가)', movie: '내 영화 검색 (제목·연도)', tv: '내 드라마 검색 (제목·연도)', anime: '내 애니 검색 (제목·연도)' } as const;
const sortKey = 'woong-hub:watch-sort';
const viewKey = 'woong-hub:watch-view';

function statusLabelsFor(type: WatchType): Record<StatusFilter, string> {
  if (isReadingType(type)) return { all: '전체', ...watchStatusLabels(type) };
  return { all: '전체', ...watchStatuses, completed: '감상 완료' };
}

function tileSummary(entry: WatchEntry, labels: Record<StatusFilter, string>) {
  const { watch } = entry;
  const status = watch.status === 'planned' && watch.plannedDate ? `${koreanDate(watch.plannedDate)} 예정` : labels[watch.status];
  return `${ratingLabel(watch.rating)} · ${status}`;
}

function creditLine(entry: WatchEntry) {
  const { watch } = entry;
  if (watch.type === 'webtoon') return [watch.webtoonCatalog?.creator, watch.webtoonCatalog?.platform || webtoonEntryPlatform(entry)].filter(Boolean).join(' · ');
  if (isReadingType(watch.type)) return [watch.author, watch.readingPlatform || watch.publisher].filter(Boolean).join(' · ');
  if (watch.type === 'anime') return [(watch.seasonYear ?? watch.catalog?.year) && `${watch.seasonYear ?? watch.catalog?.year}년`, watch.catalog?.media && (watch.catalog.media === 'movie' ? '극장판' : 'TV')].filter(Boolean).join(' · ');
  return watch.catalog?.year ? `${watch.catalog.year}년` : '';
}

/** Bracketed labels from the title, then an anime's 기수 (1기, 무한열차편) as one more tag. */
function titleTags(entry: WatchEntry) {
  const split = splitTitleTags(entry.title);
  const season = watchSeasonLabel(entry.watch);
  return season && !split.tags.includes(season) ? { ...split, tags: [season, ...split.tags] } : split;
}

function TitleTags({ tags }: { tags: string[] }) {
  return tags.length ? <span className="work-title-tags">{tags.map(tag => <i key={tag}>{tag}</i>)}</span> : null;
}

/** Remembers a choice on this device only, so the sort order and view stay as they were left. */
function useDeviceChoice<T extends string>(key: string, fallback: T, valid: (value: unknown) => value is T) {
  const [value, setValue] = useState<T>(fallback);
  useEffect(() => {
    const saved = window.localStorage.getItem(key);
    if (valid(saved)) setValue(saved);
  }, [key, valid]);
  return [value, (next: T) => { setValue(next); try { window.localStorage.setItem(key, next); } catch { /* private mode */ } }] as const;
}
const isView = (value: unknown): value is View => value === 'grid' || value === 'list';

export default function WebtoonLibrary({ type = 'webtoon', entries, cover, onBack, onAdd, onEdit, onDelete, onSaveCovers, onStatus, onRate, others, children }: {
  type?: WatchType;
  entries: WatchEntry[];
  cover: CoverRenderer;
  onBack: () => void;
  onAdd: () => void;
  onEdit: (entry: WatchEntry) => void;
  onDelete?: (entry: WatchEntry) => void;
  onSaveCovers: (entries: WatchEntry[], message: string) => boolean;
  onStatus?: (entry: WatchEntry, status: WatchStatus) => void;
  onRate?: (entry: WatchEntry, rating: number) => void;
  others?: ReactNode;
  children: ReactNode;
}) {
  const label = watchTypes[type];
  const unit = watchCountUnit(type);
  const statusLabels = statusLabelsFor(type);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [rating, setRating] = useState('all');
  const [order, setOrder] = useDeviceChoice<WatchSortOrder>(sortKey, 'rating', isWatchSortOrder);
  const [view, setView] = useDeviceChoice<View>(viewKey, 'grid', isView);
  const [covers, setCovers] = useState<{ id?: string } | null>(null);
  const [sharing, setSharing] = useState<WatchEntry | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const more = useRef<HTMLDetailsElement>(null);
  const terms = searchTerms(query);
  const searched = entries.filter(entry => {
    const { watch } = entry;
    const fields = [entry.title, watch.author ?? '', watch.readingPlatform ?? '', watch.publisher ?? '', watch.isbn ?? '', watch.edition ?? '',
      watch.catalog?.year ?? '', watch.webtoonCatalog?.creator ?? '', watch.webtoonCatalog?.platform ?? ''];
    return matchesSearch(fields, terms) && (rating === 'all' || (rating === 'unrated' ? watch.rating === undefined : watch.rating === Number(rating)));
  });
  const visible = sortWatchEntries(searched.filter(entry => status === 'all' || entry.watch.status === status), order);
  const selectedIndex = visible.findIndex(entry => entry.id === selectedId);
  const unfiltered = status === 'all' && rating === 'all' && !terms.length;
  const summary = watchSummary(entries);

  useEffect(() => {
    if (selectedId === null || selectedIndex >= 0) return;
    const frame = requestAnimationFrame(() => {
      setSelectedId(null);
      (opener.current?.isConnected ? opener.current : search.current)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId, selectedIndex]);

  function open(entry: WatchEntry, button: HTMLButtonElement) {
    opener.current = button;
    button.focus({ preventScroll: true });
    if (!visible.some(item => item.id === entry.id)) {
      setStatus('all');
      setRating('all');
    }
    setSelectedId(entry.id);
  }

  function openCovers(id?: string) {
    if (more.current) more.current.open = false;
    setCovers({ id });
  }

  function changeStatus(entry: WatchEntry, next: WatchStatus) {
    // Keep the open work in the list, so the slide stays on it after its state changes.
    if (status !== 'all' && status !== next) setStatus('all');
    onStatus?.(entry, next);
  }

  const sortMenu = <div className="work-sort-options" role="group" aria-label="정렬">
    {(Object.keys(watchSortOrders) as WatchSortOrder[]).map(value => <button key={value} type="button" aria-pressed={order === value}
      onClick={event => { setOrder(value); event.currentTarget.closest('details')?.removeAttribute('open'); }}>
      {watchSortOrders[value]}{order === value && <Check size={14} aria-hidden="true"/>}</button>)}
  </div>;
  const viewToggle = <div className="work-view-toggle" role="group" aria-label="보기 방식">
    <button type="button" aria-pressed={view === 'grid'} aria-label="표지로 보기" onClick={() => setView('grid')}><LayoutGrid size={16} aria-hidden="true"/></button>
    <button type="button" aria-pressed={view === 'list'} aria-label="목록으로 보기" onClick={() => setView('list')}><List size={16} aria-hidden="true"/></button>
  </div>;

  return <section className={`webtoon-library work-library-${type}`} aria-labelledby="webtoon-library-title">
    <header className="webtoon-library-heading">
      <button type="button" className="webtoon-library-back" onClick={onBack}>
        <ChevronLeft size={15} aria-hidden="true"/>작품 전체
      </button>
      <h1 id="webtoon-library-title">{label}</h1>
      <label className="watch-library-search">
        <Search size={17} aria-hidden="true"/>
        <input ref={search} type="search" aria-label={searchPlaceholder[type]} placeholder={searchPlaceholder[type]}
          value={query} onChange={event => setQuery(event.target.value)}/>
      </label>
      <div className="webtoon-library-actions">
        <button type="button" className="webtoon-library-find-cover" aria-haspopup="dialog" onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          openCovers();
        }}><Image size={16} aria-hidden="true"/><span>표지 찾기</span></button>
        <details ref={more} className="work-more">
          <summary aria-label="더 보기"><MoreHorizontal size={20} aria-hidden="true"/></summary>
          <div className="work-more-menu">
            <button type="button" aria-haspopup="dialog" onClick={() => openCovers()}><Image size={16} aria-hidden="true"/>표지 찾기</button>
            <p>정렬</p>
            {sortMenu}
            <p>보기</p>
            {viewToggle}
          </div>
        </details>
        <button type="button" className="webtoon-library-add" aria-haspopup="dialog" onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          onAdd();
        }}><Plus size={16} aria-hidden="true"/><span className="webtoon-library-add-label">작품 추가</span></button>
      </div>
    </header>

    {entries.length > 0 && <div className="work-stats" aria-label={`${label} 요약`}>
      <div><span>올해 기록한 {label}</span><strong>{summary.thisYear}<small>{unit}</small></strong></div>
      <div><span>평균 별점</span><strong>{summary.average === undefined ? '—' : `★ ${summary.average.toFixed(1)}`}</strong></div>
      <div><span>{statusLabels.watching} · {statusLabels.planned} · 완료</span><strong>{summary.watching} · {summary.planned} · {summary.completed}</strong>
        <span className="work-stats-bar" aria-hidden="true">
          <i style={{ flexGrow: summary.watching }}/><i style={{ flexGrow: summary.planned }}/><i style={{ flexGrow: summary.completed }}/>
        </span></div>
      <button type="button" aria-haspopup="dialog" onClick={() => openCovers()}><span>표지 없는 {label}</span>
        <strong>{summary.coverless}<small>{unit}</small></strong>{summary.coverless > 0 && <em>표지 찾기 <ChevronRight size={12} aria-hidden="true"/></em>}</button>
    </div>}

    <div className="webtoon-library-controls">
      <div className="webtoon-status-filter" role="group" aria-label={isReadingType(type) ? '독서 상태' : '감상 상태'}>
        {statusFilters.map(value => <button key={value} type="button" aria-pressed={status === value}
          onClick={() => setStatus(value)}>{statusLabels[value]}<span className="work-status-count">
            {value === 'all' ? searched.length : searched.filter(entry => entry.watch.status === value).length}</span></button>)}
      </div>
      <p className="webtoon-library-count">{watchSortOrders[order]}<span role="status">{visible.length}{unit}</span></p>
      <div className="library-tools">
        <details className="work-sort">
          <summary><span aria-hidden="true">⇅</span>{watchSortOrders[order]}<ChevronDown size={14} aria-hidden="true"/></summary>
          {sortMenu}
        </details>
        {viewToggle}
      </div>
      <WebtoonRatingFilter value={rating} onChange={setRating}/>
    </div>

    {visible.length ? view === 'grid' ? <ul className="webtoon-library-grid">
      {visible.map(entry => {
        const { name, tags } = titleTags(entry);
        return <li key={entry.id}>
          <button type="button" className="webtoon-library-tile" aria-haspopup="dialog" aria-label={entry.title}
            onClick={event => open(entry, event.currentTarget)}>
            {cover(entry)}
            <strong>{name}</strong>
            <span>{tileSummary(entry, statusLabels)}</span>
            <TitleTags tags={tags}/>
          </button>
        </li>;
      })}
      {unfiltered && <li><button type="button" className="work-add-tile" aria-haspopup="dialog" onClick={onAdd}>
        <span aria-hidden="true"><Plus size={20}/></span>{label} 추가</button></li>}
    </ul> : <ul className="work-list">
      {visible.map(entry => {
        const { name, tags } = titleTags(entry);
        const credit = creditLine(entry);
        return <li key={entry.id}>
          <button type="button" aria-haspopup="dialog" aria-label={entry.title} onClick={event => open(entry, event.currentTarget)}>
            {cover(entry)}
            <span className="work-list-title"><strong>{name}</strong>{credit && <small>{credit}</small>}<TitleTags tags={tags}/></span>
            <span className="work-list-status">{statusLabels[entry.watch.status]}</span>
            <span className="work-list-rating">{ratingLabel(entry.watch.rating)}</span>
            <span className="work-list-date">{koreanDate(entry.createdAt.slice(0, 10))} 추가</span>
          </button>
        </li>;
      })}
    </ul> : <p className="webtoon-library-empty" role="status">{entries.length ? `조건에 맞는 ${subject[type]} 없어요.` : `보관함에 저장한 ${subject[type]} 없어요.`}</p>}
    <div className="work-sources">{children}</div>
    {others}
    {covers && (type === 'webtoon'
      ? <WebtoonCovers entries={entries} initialId={covers.id} onClose={() => setCovers(null)} onSave={onSaveCovers}/>
      : <WorkCovers type={type} entries={entries} initialId={covers.id} onClose={() => setCovers(null)} onSave={onSaveCovers}/>)}
    {selectedIndex >= 0 && <WebtoonSlide type={type} items={visible} index={selectedIndex} cover={cover} statusLabels={statusLabels} order={order}
      onSelect={index => setSelectedId(visible[index].id)} onClose={() => setSelectedId(null)} onEdit={onEdit}
      onDelete={onDelete} onStatus={onStatus && changeStatus} onRate={onRate} onCover={entry => openCovers(entry.id)} onShare={setSharing}/>}
    {sharing && <WorkShareCard entry={entries.find(entry => entry.id === sharing.id) ?? sharing} cover={cover(sharing)} onClose={() => setSharing(null)}/>}
  </section>;
}

const filterRatingLabel = (value: string) => value === 'all' ? '별점 전체' : value === 'unrated' ? '미평가' : `${Number(value).toFixed(1)}점`;
const filterRatings = [...watchRatingSteps.map(String).reverse(), 'unrated'];

function WebtoonRatingFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  function placePanel() {
    const button = trigger.current?.getBoundingClientRect();
    const element = dialog.current;
    if (!button || !element) return;
    element.style.setProperty('--rating-anchor-top', `${button.bottom + 8}px`);
    element.style.setProperty('--rating-anchor-right', `${document.documentElement.clientWidth - button.right}px`);
  }

  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', placePanel);
    window.addEventListener('scroll', placePanel, { passive: true });
    return () => {
      window.removeEventListener('resize', placePanel);
      window.removeEventListener('scroll', placePanel);
    };
  }, [open]);

  function show() {
    const element = dialog.current;
    if (!element || element.open) return;
    trigger.current?.focus({ preventScroll: true });
    placePanel();
    element.showModal();
    setOpen(true);
    selected.current?.focus({ preventScroll: true });
  }

  function close() {
    dialog.current?.close();
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function option(optionValue: string) {
    const active = value === optionValue;
    return <button key={optionValue} ref={active ? selected : undefined} type="button" aria-pressed={active}
      onClick={() => {
        onChange(optionValue);
        close();
      }}>
      {filterRatingLabel(optionValue)}{active && <Check size={15} aria-hidden="true"/>}
    </button>;
  }

  return <>
    <button ref={trigger} className="webtoon-rating-filter" type="button" aria-haspopup="dialog" aria-expanded={open}
      aria-controls={id} onClick={show}>
      <Star size={16} aria-hidden="true"/>{filterRatingLabel(value)}<ChevronDown size={14} aria-hidden="true"/>
    </button>
    <dialog ref={dialog} id={id} className="webtoon-rating-dialog" aria-labelledby={`${id}-title`}
      onClick={event => { if (event.target === event.currentTarget) close(); }}
      onCancel={event => { event.preventDefault(); close(); }}>
      <div className="webtoon-rating-panel">
        <header>
          <h2 id={`${id}-title`}>별점 필터</h2>
          <p>원하는 점수의 작품만 모아봐</p>
          <button type="button" className="webtoon-rating-close-icon" aria-label="닫기" onClick={close}><X size={16} aria-hidden="true"/></button>
        </header>
        <div className="webtoon-rating-all">{option('all')}</div>
        <div className="webtoon-rating-options">{filterRatings.map(option)}</div>
        <footer className="webtoon-rating-footer">
          <span>선택하면 바로 필터링</span>
          <button type="button" onClick={close}>닫기</button>
        </footer>
      </div>
    </dialog>
  </>;
}

function slideMetadata(type: WatchType, entry: WatchEntry): [string, string][] {
  const { watch } = entry;
  if (type === 'webtoon') return [['작가', watch.webtoonCatalog?.creator || '미등록'],
    ['플랫폼', watch.webtoonCatalog?.platform || webtoonEntryPlatform(entry) || '미등록']];
  const rows: [string, string | undefined][] = type === 'book' ? [['저자', watch.author], ['출판사', watch.publisher], ['ISBN', watch.isbn], ['판본', watch.edition]]
    : type === 'novel' ? [['작가', watch.author], ['플랫폼', watch.readingPlatform || watch.publisher]]
    : type === 'anime' ? [['공개 연도', watch.seasonYear ?? watch.catalog?.year], ['형식', watch.catalog?.media && (watch.catalog.media === 'movie' ? '극장판' : 'TV 시리즈')], ['기수', watchSeasonLabel(watch) || undefined]]
    : type === 'tv' ? [['공개 연도', watch.catalog?.year], ['시즌', watch.season ? `시즌 ${watch.season}` : undefined]]
    : [['공개 연도', watch.catalog?.year]];
  if (watch.plannedDate && watch.status === 'planned') rows.push([isReadingType(type) ? '읽을 날짜' : '예정일', koreanDate(watch.plannedDate)]);
  return rows.filter((row): row is [string, string] => Boolean(row[1]));
}

function RatePrompt({ title, onRate, onLater }: { title: string; onRate: (rating: number) => void; onLater: () => void }) {
  const [hover, setHover] = useState(0);
  return <div className="work-rate-prompt" role="group" aria-label={`${title} 별점 남기기`}>
    <span>별점 남기기</span>
    <span className="work-rate-stars" onPointerLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map(value => <button key={value} type="button" aria-label={`${value}점`} data-on={value <= hover || undefined}
        onPointerEnter={() => setHover(value)} onFocus={() => setHover(value)} onBlur={() => setHover(0)}
        onClick={() => onRate(value)}><Star size={22} aria-hidden="true"/></button>)}
    </span>
    <button type="button" className="work-rate-later" onClick={onLater}>나중에</button>
  </div>;
}

function WebtoonSlide({ type, items, index, cover, statusLabels, order, onSelect, onClose, onEdit, onDelete, onStatus, onRate, onCover, onShare }: {
  type: WatchType;
  items: WatchEntry[];
  index: number;
  cover: CoverRenderer;
  statusLabels: Record<StatusFilter, string>;
  order: WatchSortOrder;
  onSelect: (index: number) => void;
  onClose: () => void;
  onEdit: (entry: WatchEntry) => void;
  onDelete?: (entry: WatchEntry) => void;
  onStatus?: (entry: WatchEntry, status: WatchStatus) => void;
  onRate?: (entry: WatchEntry, rating: number) => void;
  onCover: (entry: WatchEntry) => void;
  onShare: (entry: WatchEntry) => void;
}) {
  const touch = useRef<{ id: number; x: number; y: number } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const entry = items[index];
  const { watch } = entry;
  const label = watchTypes[type];
  const href = safeUrl(entry.url);
  const first = Math.max(0, index - 2);
  const nearby = items.slice(first, index + 3);
  const { name, tags } = titleTags(entry);

  function move(direction: -1 | 1) {
    const next = index + direction;
    if (next >= 0 && next < items.length) onSelect(next);
  }

  return <Dialog title={`${label} 표지 슬라이드`} onClose={onClose} focusField={false} header={null}
    className={`webtoon-slideshow work-slideshow-${type}`} backdropClassName="webtoon-slide-backdrop"
    onKeyDown={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      if ((event.target as Element).closest('input')) return;
      event.preventDefault();
      move(event.key === 'ArrowLeft' ? -1 : 1);
    }}>
    <header className="webtoon-slide-heading">
      <button type="button" onClick={onClose}><ChevronLeft size={17} aria-hidden="true"/>{label} 목록</button>
      <span>{watchSortOrders[order]}</span>
    </header>
    <div className="webtoon-slide-panel">
      <section className="webtoon-slide-gallery" aria-label="표지 넘기기">
        <div className="webtoon-slide-stage"
          onPointerDown={event => {
            if (event.pointerType !== 'touch' || !event.isPrimary || (event.target as Element).closest('button')) return;
            touch.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerCancel={() => { touch.current = null; }}
          onPointerUp={event => {
            const start = touch.current;
            if (!start || start.id !== event.pointerId) return;
            touch.current = null;
            const dx = event.clientX - start.x;
            if (Math.abs(dx) > 32 && Math.abs(dx) > Math.abs(event.clientY - start.y) * 1.25) move(dx < 0 ? 1 : -1);
          }}>
          {nearby.map((item, offset) => <div key={item.id} className="webtoon-slide-cover"
            data-offset={first + offset - index} aria-hidden="true">{cover(item)}</div>)}
          <button type="button" className="webtoon-slide-prev" aria-label="이전 작품" aria-disabled={index === 0}
            onClick={() => move(-1)}><ChevronLeft size={22} aria-hidden="true"/></button>
          <button type="button" className="webtoon-slide-next" aria-label="다음 작품" aria-disabled={index === items.length - 1}
            onClick={() => move(1)}><ChevronRight size={22} aria-hidden="true"/></button>
        </div>
        <p className="webtoon-slide-count" aria-live="polite" aria-atomic="true">
          <span className="webtoon-visually-hidden">{entry.title}, </span>{index + 1} / {items.length}
        </p>
        <p className="webtoon-slide-key-hint">← → 방향키로 넘기기</p>
      </section>
      <section className="webtoon-slide-info" aria-labelledby="webtoon-slide-title">
        <span className="webtoon-slide-kind">{label}</span>
        <div className="webtoon-slide-title-row">
          <h2 id="webtoon-slide-title" aria-label={entry.title}>{name}</h2>
          <button type="button" aria-haspopup="dialog" onClick={event => {
            event.currentTarget.focus({ preventScroll: true });
            onEdit(entry);
          }}>수정</button>
        </div>
        <TitleTags tags={tags}/>
        <p className="webtoon-slide-rating">{ratingLabel(watch.rating)} · {statusLabels[watch.status]}</p>
        <dl className="webtoon-slide-metadata">
          {slideMetadata(type, entry).map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}
        </dl>
        {onStatus && <div className="work-slide-status">
          <p>{isReadingType(type) ? '읽기 상태' : '감상 상태'}</p>
          <div role="group" aria-label={isReadingType(type) ? '읽기 상태' : '감상 상태'}>
            {(['planned', 'watching', 'completed'] as const).map(value => <button key={value} type="button" aria-pressed={watch.status === value}
              onClick={() => {
                if (watch.status === value) return;
                onStatus(entry, value);
                setAsking(value === 'completed' && watch.rating === undefined && onRate ? entry.id : null);
              }}>{statusLabels[value]}</button>)}
          </div>
        </div>}
        {asking === entry.id && onRate && watch.rating === undefined && <RatePrompt title={entry.title}
          onRate={value => { onRate(entry, value); setAsking(null); }} onLater={() => setAsking(null)}/>}
        <div className="work-slide-links">
          {href && <a href={href} target="_blank" rel="noreferrer">작품 열기<ArrowUpRight size={13} aria-hidden="true"/></a>}
          <button type="button" aria-haspopup="dialog" onClick={() => onCover(entry)}><Image size={13} aria-hidden="true"/>표지 찾기·교체</button>
          {watch.status === 'completed' && <button type="button" aria-haspopup="dialog" onClick={() => onShare(entry)}><Share2 size={13} aria-hidden="true"/>감상 카드</button>}
          {onDelete && <button type="button" aria-haspopup="dialog" onClick={() => onDelete(entry)}><Trash2 size={13} aria-hidden="true"/>삭제</button>}
        </div>
        <div className="webtoon-slide-note"><h3>내 메모</h3><p>{entry.detail || '아직 남긴 메모가 없어요.'}</p></div>
        <p className="webtoon-slide-swipe-hint">좌우로 밀어서 표지 넘기기</p>
      </section>
    </div>
  </Dialog>;
}
