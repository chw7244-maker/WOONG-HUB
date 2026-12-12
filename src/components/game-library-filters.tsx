'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Star, X } from 'lucide-react';
import { gameGroupModes, type GameGroupBy } from '@/lib/games';

const platforms = ['전체', 'Steam', 'Xbox', '기타'] as const;
export const gameSortOptions = [
  ['rating', '별점 높은 순'], ['played', '최근 플레이 순'], ['name', '제목순'],
  ['recent', '최근 등록순'], ['time', '플레이 시간순'],
] as const;
const ratings = Array.from({ length: 11 }, (_, i) => String((10 - i) / 2));
export type GamePlatformFilter = typeof platforms[number];
export type GameSort = typeof gameSortOptions[number][0];
export type GameLibraryFilters = { platform: GamePlatformFilter; sort: GameSort; rating: string };
export const defaultGameLibraryFilters: GameLibraryFilters = { platform: '전체', sort: 'rating', rating: 'all' };
const ratingText = (value: string) => value === 'all' ? '전체' : value === 'unrated' ? '미평가' : `${Number(value).toFixed(1)}점`;

export default function GameLibraryFilter({ values, count, onChange, active, groupBy, onGroupChange }: {
  values: GameLibraryFilters; count: number; onChange: (next: GameLibraryFilters) => void; active: boolean;
  groupBy: GameGroupBy; onGroupChange: (next: GameGroupBy) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [ratingsOpen, setRatingsOpen] = useState(false);
  const changed = Number(values.platform !== '전체') + Number(values.sort !== defaultGameLibraryFilters.sort) + Number(values.rating !== 'all');

  function place() {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect || !dialog.current) return;
    const top = Math.min(Math.max(12, rect.bottom + 8), Math.max(12, window.innerHeight - 200));
    dialog.current.style.setProperty('--game-filter-top', `${top}px`);
    dialog.current.style.setProperty('--game-filter-right', `${document.documentElement.clientWidth - rect.right}px`);
  }

  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, { passive: true });
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place);
    };
  }, [open]);

  useEffect(() => {
    if (!active) dialog.current?.close();
  }, [active]);

  function show() {
    const element = dialog.current;
    if (!element || element.open) return;
    trigger.current?.focus({ preventScroll: true });
    place();
    element.showModal();
    setOpen(true);
    closeButton.current?.focus({ preventScroll: true });
  }

  return <>
    <button ref={trigger} type="button" className="my-games-filter-trigger" aria-haspopup="dialog"
      aria-label={changed ? '게임 필터 및 정렬, 적용 ' + changed + '개' : '게임 필터 및 정렬'}
      aria-expanded={open} aria-controls={id} onClick={show}>
      <span>필터<span className="my-games-filter-long"> · 정렬</span></span>{changed > 0 && <span className="my-games-filter-badge">{changed}</span>}
    </button>
    <dialog ref={dialog} id={id} className="my-games-filter-dialog" aria-labelledby={`${id}-title`}
      onClose={() => {
        setOpen(false);
        setRatingsOpen(false);
        if (active) trigger.current?.focus({ preventScroll: true });
      }}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="my-games-filter-panel">
        <div className="my-games-filter-heading">
          <h2 id={`${id}-title`}>필터 · 정렬</h2>
          <button ref={closeButton} className="icon-button" aria-label="필터 닫기" type="button" onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true"/></button>
        </div>
        <fieldset className="my-games-filter-platform">
          <legend>플랫폼</legend>
          <div>{platforms.map(value => <button key={value} type="button" aria-pressed={values.platform === value}
            onClick={() => onChange({ ...values, platform: value })}>{value}</button>)}</div>
        </fieldset>
        <fieldset className="my-games-filter-sort">
          <legend>정렬</legend>
          {gameSortOptions.map(([value, label]) => <button key={value} type="button" aria-pressed={values.sort === value}
            onClick={() => onChange({ ...values, sort: value })}>{label}{values.sort === value && <Check size={16} aria-hidden="true"/>}</button>)}
        </fieldset>
        <fieldset className="my-games-filter-platform my-games-filter-group">
          <legend>묶어 보기</legend>
          <div>{gameGroupModes.map(({ id, label }) => <button key={id} type="button" aria-pressed={groupBy === id}
            onClick={() => onGroupChange(id)}>{label}</button>)}</div>
        </fieldset>
        <div className="my-games-filter-ratings">
          <button className="my-games-rating-toggle" type="button" aria-expanded={ratingsOpen} aria-controls={`${id}-ratings`}
            onClick={() => setRatingsOpen(value => !value)}>
            <Star size={15} aria-hidden="true"/>별점<span>{ratingText(values.rating)}</span><ChevronDown size={15} aria-hidden="true"/>
          </button>
          <div id={`${id}-ratings`} hidden={!ratingsOpen}>
            <div className="my-games-rating-options" role="group" aria-label="별점">
              {['all', ...ratings, 'unrated'].map(value => <button key={value} type="button"
                aria-pressed={values.rating === value} onClick={() => onChange({ ...values, rating: value })}>
                {ratingText(value)}{values.rating === value && <Check size={13} aria-hidden="true"/>}
              </button>)}
            </div>
          </div>
        </div>
        <footer className="my-games-filter-footer">
          <button type="button" onClick={() => onChange(defaultGameLibraryFilters)}>초기화</button>
          <button type="button" onClick={() => dialog.current?.close()}>
            <span aria-live="polite">게임 {count.toLocaleString('ko-KR')}개 보기</span><ChevronRight size={15} aria-hidden="true"/>
          </button>
        </footer>
      </div>
    </dialog>
  </>;
}
