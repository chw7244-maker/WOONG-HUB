'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, Check, ChevronDown, ChevronLeft, ChevronRight, Image, Plus, Search, Star, Trash2, X } from 'lucide-react';
import { koreanDate, safeUrl } from '@/lib/store';
import { matchesSearch, searchTerms } from '@/lib/search';
import { isReadingType, maxWatchProgress, watchRatingSteps, watchStatusLabels, watchStatuses, watchTypes, type WatchEntry, type WatchStatus, type WatchType } from '@/lib/watch';
import { webtoonEntryPlatform } from '@/lib/webtoon';
import Dialog from './dialog';
import WebtoonCovers from './webtoon-covers';
import WorkCovers from './work-covers';

const orderLabel = '별점 높은 순';
const ratingLabel = (rating: number | undefined) => rating === undefined ? '미평가' : `★ ${rating.toFixed(1)}`;
const statusFilters = ['all', 'planned', 'watching', 'completed'] as const;
type StatusFilter = typeof statusFilters[number];
type CoverRenderer = (entry: WatchEntry) => ReactNode;
type RecordProgress = (entry: WatchEntry, page?: number) => void;
const subject = { webtoon: '웹툰이', book: '도서가', novel: '웹소설이', movie: '영화가', tv: '드라마가' } as const;
const searchPlaceholder = { webtoon: '내 웹툰 제목 검색', book: '내 서재 검색 (제목·저자·ISBN)', novel: '내 웹소설 검색 (제목·작가·플랫폼)', movie: '내 영화 제목 검색', tv: '내 드라마 제목 검색' } as const;
const addLabel = { webtoon: '작품 추가', book: '도서 찾기', novel: '웹소설 추가', movie: '작품 추가', tv: '작품 추가' } as const;

function statusLabelsFor(type: WatchType): Record<StatusFilter, string> {
  if (isReadingType(type)) return { all: '전체', ...watchStatusLabels(type) };
  return { all: '전체', ...watchStatuses, completed: '감상 완료' };
}

/** The webtoon layout keeps its original look; every other type adds counts, progress and a titled placeholder. */
const unifiedType = (type: WatchType) => type !== 'webtoon';

function tileSummary(entry: WatchEntry, labels: Record<StatusFilter, string>) {
  const { watch } = entry;
  if (!unifiedType(watch.type)) return `${ratingLabel(watch.rating)} · ${labels[watch.status]}`;
  const planned = watch.status === 'planned';
  const rating = watch.rating === undefined ? planned ? '' : '미평가' : ratingLabel(watch.rating);
  const status = planned && watch.plannedDate ? `${koreanDate(watch.plannedDate)} 예정` : labels[watch.status];
  const progress = !watch.progress || watch.status === 'completed' ? ''
    : watch.type === 'novel' ? `${watch.progress}화`
    : watch.type === 'tv' ? `${watch.season ? `S${watch.season} · ` : ''}${watch.progress}화` : '';
  return [rating, status, progress].filter(Boolean).join(' · ');
}

function pagePercent(entry: WatchEntry) {
  const { watch } = entry;
  if (watch.type !== 'book' || !watch.totalPages || watch.progress === undefined) return;
  return Math.max(0, Math.min(100, Math.round(watch.progress / watch.totalPages * 100)));
}

export default function WebtoonLibrary({ type = 'webtoon', entries, cover, onBack, onAdd, onEdit, onDelete, onSaveCovers, onProgress, actions, children }: {
  type?: WatchType;
  entries: WatchEntry[];
  cover: CoverRenderer;
  onBack: () => void;
  onAdd: () => void;
  onEdit: (entry: WatchEntry) => void;
  onDelete?: (entry: WatchEntry) => void;
  onSaveCovers: (entries: WatchEntry[], message: string) => boolean;
  onProgress?: RecordProgress;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const label = watchTypes[type];
  const unified = unifiedType(type);
  const statusLabels = statusLabelsFor(type);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [rating, setRating] = useState('all');
  const [coversOpen, setCoversOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const terms = searchTerms(query);
  const searched = entries.filter(entry => {
    const { watch } = entry;
    const fields = unified ? [entry.title, watch.author ?? '', watch.readingPlatform ?? '', watch.publisher ?? '', watch.isbn ?? '', watch.edition ?? '', watch.catalog?.year ?? '']
      : [entry.title];
    return matchesSearch(fields, terms) && (rating === 'all' || (rating === 'unrated' ? watch.rating === undefined : watch.rating === Number(rating)));
  });
  const visible = searched.filter(entry => status === 'all' || entry.watch.status === status)
    .sort((a, b) => (b.watch.rating ?? -1) - (a.watch.rating ?? -1));
  const selectedIndex = visible.findIndex(entry => entry.id === selectedId);
  const continuing = isReadingType(type) && !terms.length ? entries.find(entry => entry.watch.status === 'watching') : undefined;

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

  return <section className={`webtoon-library work-library-${type}`} aria-labelledby="webtoon-library-title">
    <header className="webtoon-library-heading">
      <button type="button" className="webtoon-library-back" onClick={onBack}>
        <ChevronLeft size={15} aria-hidden="true"/>작품 보관함
      </button>
      <h1 id="webtoon-library-title">{label}</h1>
      <label className="watch-library-search">
        <Search size={17} aria-hidden="true"/>
        <input ref={search} type="search" aria-label={searchPlaceholder[type]} placeholder={searchPlaceholder[type]}
          value={query} onChange={event => setQuery(event.target.value)}/>
      </label>
      <div className="webtoon-library-actions">
        {actions}
        <button type="button" className="webtoon-library-find-cover" aria-haspopup="dialog" aria-label={unified ? '표지 찾기' : undefined} onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          setCoversOpen(true);
        }}><Image size={16} aria-hidden="true"/><span>표지 찾기</span></button>
        <button type="button" className="webtoon-library-add" aria-haspopup="dialog" onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          onAdd();
        }}><Plus size={16} aria-hidden="true"/>{addLabel[type]}</button>
      </div>
    </header>

    {continuing && <ContinueReading entry={continuing} cover={cover} onOpen={button => open(continuing, button)} onProgress={onProgress}/>}

    <div className="webtoon-library-controls">
      <div className="webtoon-status-filter" role="group" aria-label={isReadingType(type) ? '독서 상태' : '감상 상태'}>
        {statusFilters.map(value => <button key={value} type="button" aria-pressed={status === value}
          onClick={() => setStatus(value)}>{statusLabels[value]}{unified && <span className="work-status-count">
            {value === 'all' ? searched.length : searched.filter(entry => entry.watch.status === value).length}</span>}</button>)}
      </div>
      <p className="webtoon-library-count">{orderLabel}<span role="status">{visible.length}편</span></p>
      <WebtoonRatingFilter value={rating} onChange={setRating}/>
    </div>

    {visible.length ? <ul className="webtoon-library-grid">
      {visible.map(entry => {
        const percent = entry.watch.status === 'watching' ? pagePercent(entry) : undefined;
        return <li key={entry.id}>
          <button type="button" className="webtoon-library-tile" aria-haspopup="dialog"
            onClick={event => open(entry, event.currentTarget)}>
            {percent === undefined ? cover(entry) : <span className="work-cover-frame">{cover(entry)}
              <span className="work-cover-progress" aria-hidden="true"><i style={{ width: `${percent}%` }}/></span></span>}
            <strong>{entry.title}</strong>
            <span>{tileSummary(entry, statusLabels)}</span>
          </button>
        </li>;
      })}
    </ul> : <p className="webtoon-library-empty" role="status">{entries.length ? `조건에 맞는 ${subject[type]} 없어요.` : `보관함에 저장한 ${subject[type]} 없어요.`}</p>}
    {children}
    {coversOpen && (type === 'webtoon'
      ? <WebtoonCovers entries={entries} onClose={() => setCoversOpen(false)} onSave={onSaveCovers}/>
      : <WorkCovers type={type} entries={entries} onClose={() => setCoversOpen(false)} onSave={onSaveCovers}/>)}
    {selectedIndex >= 0 && <WebtoonSlide type={type} items={visible} index={selectedIndex} cover={cover} statusLabels={statusLabels}
      onSelect={index => setSelectedId(visible[index].id)} onClose={() => setSelectedId(null)} onEdit={onEdit}
      onDelete={onDelete} onProgress={onProgress}/>}
  </section>;
}

function ContinueReading({ entry, cover, onOpen, onProgress }: {
  entry: WatchEntry; cover: CoverRenderer; onOpen: (button: HTMLButtonElement) => void; onProgress?: RecordProgress;
}) {
  const { watch } = entry;
  const percent = pagePercent(entry);
  const novel = watch.type === 'novel';
  const meta = novel ? [watch.progress ? `${watch.progress}화까지` : '', watch.readingPlatform].filter(Boolean).join(' · ')
    : watch.progress === undefined ? watch.author ?? '' : watch.totalPages ? `${watch.progress} / ${watch.totalPages}쪽 · ${percent}%` : `${watch.progress}쪽까지 읽음`;
  return <section className="work-continue" aria-labelledby="work-continue-title">
    <button type="button" className="work-continue-cover" aria-haspopup="dialog" aria-label={`${entry.title} 상세 보기`}
      onClick={event => onOpen(event.currentTarget)}>{cover(entry)}</button>
    <div className="work-continue-copy">
      <small id="work-continue-title">이어서 읽기</small>
      <strong>{entry.title}</strong>
      {meta && <span>{meta}</span>}
      {percent !== undefined && <span className="work-continue-bar" aria-hidden="true"><i style={{ width: `${percent}%` }}/></span>}
    </div>
    {novel && onProgress && (watch.progress ?? 0) < maxWatchProgress
      ? <button type="button" className="work-continue-action" onClick={() => onProgress(entry)} aria-label={`${entry.title} +1화 기록`}>+1화 기록</button>
      : <button type="button" className="work-continue-action" aria-haspopup="dialog" onClick={event => onOpen(event.currentTarget)}>
        {novel ? '상세 보기' : '쪽수 기록'}</button>}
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
    : type === 'novel' ? [['작가', watch.author], ['플랫폼', watch.readingPlatform || watch.publisher], ['읽은 회차', watch.progress ? `${watch.progress}화` : undefined]]
    : type === 'tv' ? [['시즌', watch.season ? `시즌 ${watch.season}` : undefined], ['본 회차', watch.progress ? `${watch.progress}화` : undefined]]
    : [['공개 연도', watch.catalog?.year]];
  if (watch.plannedDate && watch.status === 'planned') rows.push([isReadingType(type) ? '읽을 날짜' : '예정일', koreanDate(watch.plannedDate)]);
  return rows.filter((row): row is [string, string] => Boolean(row[1]));
}

function SlideProgress({ entry, onProgress }: { entry: WatchEntry; onProgress: RecordProgress }) {
  const { watch } = entry;
  if (watch.status === 'completed') return null;
  if (watch.type === 'book') {
    const percent = pagePercent(entry);
    return <form className="work-slide-progress" onSubmit={event => {
      event.preventDefault();
      onProgress(entry, Number(new FormData(event.currentTarget).get('page')));
    }}>
      <div><span>읽은 쪽수</span><strong>{watch.progress === undefined ? '아직 기록 없음'
        : watch.totalPages ? `${watch.progress} / ${watch.totalPages}쪽` : `${watch.progress}쪽`}</strong></div>
      {percent !== undefined && <span className="work-slide-bar" aria-hidden="true"><i style={{ width: `${percent}%` }}/></span>}
      <div className="work-slide-progress-row">
        <input key={`${entry.id}:${watch.progress}`} name="page" type="number" inputMode="numeric" min={0} aria-label="읽은 쪽수"
          max={watch.totalPages ?? maxWatchProgress} defaultValue={watch.progress} required/>
        <button type="submit">쪽수 기록</button>
      </div>
    </form>;
  }
  if (watch.type === 'movie') return <div className="work-slide-progress">
    <div><span>감상 기록</span><strong>{watch.plannedDate ? `${koreanDate(watch.plannedDate)}에 볼 예정` : watchStatuses[watch.status]}</strong></div>
    <div className="work-slide-progress-row"><button type="button" onClick={() => onProgress(entry)} aria-label={`${entry.title} 감상 완료`}>
      <Check size={15} aria-hidden="true"/>감상 완료</button></div>
  </div>;
  const current = watch.progress ?? 0;
  if (current >= maxWatchProgress || watch.type === 'webtoon') return null;
  const next = current + 1;
  return <div className="work-slide-progress">
    <div><span>{watch.type === 'novel' ? '이어서 읽기' : '다음 회차'}</span>
      <strong>{watch.type === 'novel' ? current ? `${current}화까지 읽음` : '아직 기록 없음' : `${watch.season ? `시즌 ${watch.season} · ` : ''}${next}화`}</strong></div>
    <div className="work-slide-progress-row">
      <button type="button" onClick={() => onProgress(entry)} aria-label={`${entry.title} ${watch.type === 'novel' ? '+1화 기록' : `${next}화 기록`}`}>
        {watch.type === 'novel' ? '+1화 기록' : `${next}화 봤어요`}</button>
    </div>
  </div>;
}

function WebtoonSlide({ type, items, index, cover, statusLabels, onSelect, onClose, onEdit, onDelete, onProgress }: {
  type: WatchType;
  items: WatchEntry[];
  index: number;
  cover: CoverRenderer;
  statusLabels: Record<StatusFilter, string>;
  onSelect: (index: number) => void;
  onClose: () => void;
  onEdit: (entry: WatchEntry) => void;
  onDelete?: (entry: WatchEntry) => void;
  onProgress?: RecordProgress;
}) {
  const touch = useRef<{ id: number; x: number; y: number } | null>(null);
  const entry = items[index];
  const { watch } = entry;
  const label = watchTypes[type];
  const unified = unifiedType(type);
  const href = unified ? safeUrl(entry.url) : '';
  const first = Math.max(0, index - 2);
  const nearby = items.slice(first, index + 3);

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
      <span>{orderLabel}</span>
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
          <h2 id="webtoon-slide-title">{entry.title}</h2>
          <button type="button" aria-haspopup="dialog" onClick={event => {
            event.currentTarget.focus({ preventScroll: true });
            onEdit(entry);
          }}>수정</button>
        </div>
        <p className="webtoon-slide-rating">{ratingLabel(watch.rating)} · {statusLabels[watch.status]}</p>
        <dl className="webtoon-slide-metadata">
          {slideMetadata(type, entry).map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}
        </dl>
        {unified && onProgress && <SlideProgress entry={entry} onProgress={onProgress}/>}
        {unified && <div className="work-slide-links">
          {type === 'book' && <button type="button" aria-haspopup="dialog" onClick={() => onEdit(entry)}>표지 찾기·교체</button>}
          {href && <a href={href} target="_blank" rel="noreferrer">작품 열기<ArrowUpRight size={13} aria-hidden="true"/></a>}
          {onDelete && <button type="button" aria-haspopup="dialog" onClick={() => onDelete(entry)}><Trash2 size={13} aria-hidden="true"/>삭제</button>}
        </div>}
        <div className="webtoon-slide-note"><h3>내 메모</h3><p>{entry.detail || '아직 남긴 메모가 없어요.'}</p></div>
        <p className="webtoon-slide-swipe-hint">좌우로 밀어서 표지 넘기기</p>
      </section>
    </div>
  </Dialog>;
}
