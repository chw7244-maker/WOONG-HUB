'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Image, Plus, Search, Star, X } from 'lucide-react';
import { matchesSearch, searchTerms } from '@/lib/search';
import { watchRatingSteps, watchStatuses, type WatchEntry, type WatchStatus } from '@/lib/watch';
import { webtoonEntryPlatform } from '@/lib/webtoon';
import Dialog from './dialog';
import WebtoonCovers from './webtoon-covers';

const statusLabels = { all: '전체', ...watchStatuses, completed: '감상 완료' } as const;
const statuses = Object.keys(statusLabels) as (WatchStatus | 'all')[];
const orderLabel = '별점 높은 순';
const ratingLabel = (rating: number | undefined) => rating === undefined ? '미평가' : `★ ${rating.toFixed(1)}`;
type CoverRenderer = (entry: WatchEntry) => ReactNode;

export default function WebtoonLibrary({ entries, cover, onBack, onAdd, onEdit, onSaveCovers, children }: {
  entries: WatchEntry[];
  cover: CoverRenderer;
  onBack: () => void;
  onAdd: () => void;
  onEdit: (entry: WatchEntry) => void;
  onSaveCovers: (entries: WatchEntry[], message: string) => boolean;
  children: ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<WatchStatus | 'all'>('all');
  const [rating, setRating] = useState('all');
  const [coversOpen, setCoversOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const terms = searchTerms(query);
  const visible = entries.filter(entry => {
    const { watch } = entry;
    return matchesSearch([entry.title], terms) && (status === 'all' || watch.status === status)
      && (rating === 'all' || (rating === 'unrated' ? watch.rating === undefined : watch.rating === Number(rating)));
  }).sort((a, b) => (b.watch.rating ?? -1) - (a.watch.rating ?? -1));
  const selectedIndex = visible.findIndex(entry => entry.id === selectedId);

  useEffect(() => {
    if (selectedId === null || selectedIndex >= 0) return;
    const frame = requestAnimationFrame(() => {
      setSelectedId(null);
      (opener.current?.isConnected ? opener.current : search.current)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId, selectedIndex]);

  return <section className="webtoon-library" aria-labelledby="webtoon-library-title">
    <header className="webtoon-library-heading">
      <button type="button" className="webtoon-library-back" onClick={onBack}>
        <ChevronLeft size={15} aria-hidden="true"/>작품 보관함
      </button>
      <h1 id="webtoon-library-title">웹툰</h1>
      <label className="watch-library-search">
        <Search size={17} aria-hidden="true"/>
        <input ref={search} type="search" aria-label="내 웹툰 제목 검색" placeholder="내 웹툰 제목 검색"
          value={query} onChange={event => setQuery(event.target.value)}/>
      </label>
      <div className="webtoon-library-actions">
        <button type="button" className="webtoon-library-find-cover" aria-haspopup="dialog" onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          setCoversOpen(true);
        }}><Image size={16} aria-hidden="true"/>표지 찾기</button>
        <button type="button" className="webtoon-library-add" aria-haspopup="dialog" onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          onAdd();
        }}><Plus size={16} aria-hidden="true"/>작품 추가</button>
      </div>
    </header>

    <div className="webtoon-library-controls">
      <div className="webtoon-status-filter" role="group" aria-label="감상 상태">
        {statuses.map(value => <button key={value} type="button" aria-pressed={status === value}
          onClick={() => setStatus(value)}>{statusLabels[value]}</button>)}
      </div>
      <p className="webtoon-library-count">{orderLabel}<span role="status">{visible.length}편</span></p>
      <WebtoonRatingFilter value={rating} onChange={setRating}/>
    </div>

    {visible.length ? <ul className="webtoon-library-grid">
      {visible.map(entry => <li key={entry.id}>
        <button type="button" className="webtoon-library-tile" aria-haspopup="dialog"
          onClick={event => {
            opener.current = event.currentTarget;
            opener.current.focus({ preventScroll: true });
            setSelectedId(entry.id);
          }}>
          {cover(entry)}
          <strong>{entry.title}</strong>
          <span>{ratingLabel(entry.watch.rating)} · {statusLabels[entry.watch.status]}</span>
        </button>
      </li>)}
    </ul> : <p className="webtoon-library-empty" role="status">{entries.length ? '조건에 맞는 웹툰이 없어요.' : '보관함에 저장한 웹툰이 없어요.'}</p>}
    {children}
    {coversOpen && <WebtoonCovers entries={entries} onClose={() => setCoversOpen(false)} onSave={onSaveCovers}/>}
    {selectedIndex >= 0 && <WebtoonSlide items={visible} index={selectedIndex} cover={cover}
      onSelect={index => setSelectedId(visible[index].id)} onClose={() => setSelectedId(null)} onEdit={onEdit}/>}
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

function WebtoonSlide({ items, index, cover, onSelect, onClose, onEdit }: {
  items: WatchEntry[];
  index: number;
  cover: CoverRenderer;
  onSelect: (index: number) => void;
  onClose: () => void;
  onEdit: (entry: WatchEntry) => void;
}) {
  const touch = useRef<{ id: number; x: number; y: number } | null>(null);
  const entry = items[index];
  const { watch } = entry;
  const creator = watch.webtoonCatalog?.creator;
  const platform = watch.webtoonCatalog?.platform || webtoonEntryPlatform(entry);
  const first = Math.max(0, index - 2);
  const nearby = items.slice(first, index + 3);

  function move(direction: -1 | 1) {
    const next = index + direction;
    if (next >= 0 && next < items.length) onSelect(next);
  }

  return <Dialog title="웹툰 표지 슬라이드" onClose={onClose} focusField={false} header={null}
    className="webtoon-slideshow" backdropClassName="webtoon-slide-backdrop"
    onKeyDown={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      move(event.key === 'ArrowLeft' ? -1 : 1);
    }}>
    <header className="webtoon-slide-heading">
      <button type="button" onClick={onClose}><ChevronLeft size={17} aria-hidden="true"/>웹툰 목록</button>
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
        <span className="webtoon-slide-kind">웹툰</span>
        <div className="webtoon-slide-title-row">
          <h2 id="webtoon-slide-title">{entry.title}</h2>
          <button type="button" aria-haspopup="dialog" onClick={event => {
            event.currentTarget.focus({ preventScroll: true });
            onEdit(entry);
          }}>수정</button>
        </div>
        <p className="webtoon-slide-rating">{ratingLabel(watch.rating)} · {statusLabels[watch.status]}</p>
        <dl className="webtoon-slide-metadata">
          <div><dt>작가</dt><dd>{creator || '미등록'}</dd></div>
          <div><dt>플랫폼</dt><dd>{platform || '미등록'}</dd></div>
        </dl>
        <div className="webtoon-slide-note"><h3>내 메모</h3><p>{entry.detail || '아직 남긴 메모가 없어요.'}</p></div>
        <p className="webtoon-slide-swipe-hint">좌우로 밀어서 표지 넘기기</p>
      </section>
    </div>
  </Dialog>;
}
