'use client';

import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { addCalendarDays, isCalendarDay } from '@/lib/calendar';
import { dashboardWeekStart } from '@/lib/home-dashboard';

const monthName = new Intl.DateTimeFormat('ko-KR', { timeZone: 'UTC', year: 'numeric', month: 'long' });
const fullDate = new Intl.DateTimeFormat('ko-KR', { timeZone: 'UTC', dateStyle: 'full' });
const dayDate = (day: string) => new Date(day + 'T00:00:00Z');
const pad = (value: number | string) => String(value).padStart(2, '0');

function adjacentMonth(day: string, direction: number) {
  const date = dayDate(day.slice(0, 7) + '-01');
  date.setUTCMonth(date.getUTCMonth() + direction);
  const next = date.toISOString().slice(0, 10);
  return isCalendarDay(next) && next >= '0001-01-01' ? next : day;
}

export function HomeMonthPicker({ value, onApply, onCancel }: {
  value: string; onApply: (day: string) => void; onCancel: () => void;
}) {
  const [selected, setSelected] = useState(value);
  const [cursor, setCursor] = useState(value);
  const calendar = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef(true);
  const month = cursor.slice(0, 7) + '-01';
  const gridStart = dashboardWeekStart(month);
  const days = Array.from({ length: 42 }, (_, index) => addCalendarDays(gridStart, index));
  const previous = adjacentMonth(month, -1), next = adjacentMonth(month, 1);

  useEffect(() => { calendar.current?.closest('section')?.scrollIntoView({block:'nearest'}); }, []);
  useEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    calendar.current?.querySelector<HTMLButtonElement>('[data-date="' + cursor + '"]')?.focus({preventScroll:true});
  }, [cursor]);

  function move(event: KeyboardEvent<HTMLButtonElement>) {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const step = steps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const day = addCalendarDays(cursor, step);
    if (!isCalendarDay(day) || day < '0001-01-01') return;
    pendingFocus.current = true;
    setCursor(day);
  }

  return <section className="home-event-picker" aria-label="월간 달력">
    <div className="home-event-picker-heading">
      <button type="button" className="button secondary" disabled={previous === month} onClick={() => setCursor(previous)} aria-label="이전 달"><ChevronLeft size={17}/></button>
      <strong aria-live="polite">{monthName.format(dayDate(month))}</strong>
      <button type="button" className="button secondary" disabled={next === month} onClick={() => setCursor(next)} aria-label="다음 달"><ChevronRight size={17}/></button>
    </div>
    <div className="home-month-grid" ref={calendar}>
      {['월','화','수','목','금','토','일'].map(day => <small key={day} aria-hidden="true">{day}</small>)}
      {days.map((day, index) => day.slice(0, 7) !== month.slice(0, 7) ? <span key={index}/> :
        <button type="button" key={day} data-date={day} tabIndex={day === cursor ? 0 : -1}
          aria-label={fullDate.format(dayDate(day))} aria-pressed={selected === day}
          onKeyDown={move} onClick={() => { setSelected(day); setCursor(day); }}>
          {Number(day.slice(-2))}
        </button>)}
    </div>
    <div className="home-event-picker-actions">
      <button type="button" className="button secondary" onClick={onCancel}>날짜 취소</button>
      <button type="button" className="button primary" onClick={() => onApply(selected)}>날짜 적용</button>
    </div>
  </section>;
}

export function HomeTimePicker({ value, onApply, onCancel }: {
  value: string; onApply: (time: string) => void; onCancel: () => void;
}) {
  const [hour, setHour] = useState(value.slice(0, 2));
  const [minute, setMinute] = useState(value.slice(3, 5));
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.closest('section')?.scrollIntoView({block:'nearest'});
    first.current?.focus({preventScroll:true});
  }, []);
  const valid = (text: string, max: number) => /^\d{1,2}$/.test(text) && Number(text) <= max;
  const ready = valid(hour, 23) && valid(minute, 59);
  const apply = () => { if (ready) onApply(pad(hour) + ':' + pad(minute)); };

  return <section className="home-event-picker" aria-label="시간 선택" onKeyDown={event => {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) { event.preventDefault(); apply(); }
  }}>
    <div className="home-event-picker-heading"><strong>시간 선택</strong><span>KST</span></div>
    <div className="home-time-fields">
      {([['시',hour,setHour,23],['분',minute,setMinute,59]] as const).map(([label, text, change, max]) => {
        const step = (direction: number) => change(pad(((valid(text, max) ? Number(text) : 0) + direction + max + 1) % (max + 1)));
        return <div key={label}>
          <label>{label}<input ref={label === '시' ? first : undefined} type="text" inputMode="numeric" maxLength={2} value={text}
            aria-invalid={!valid(text,max)} onChange={event => change(event.target.value.replace(/\D/g, '').slice(0,2))}
            onKeyDown={event => {
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
              event.preventDefault(); step(event.key === 'ArrowUp' ? 1 : -1);
            }}/></label>
          <div className="home-time-adjust">
            <button type="button" className="button secondary" aria-label={label + ' 줄이기'} onClick={() => step(-1)}><Minus size={16}/></button>
            <button type="button" className="button secondary" aria-label={label + ' 늘리기'} onClick={() => step(1)}><Plus size={16}/></button>
          </div>
        </div>;
      })}
    </div>
    <div className="home-event-picker-actions">
      <button type="button" className="button secondary" onClick={onCancel}>시간 취소</button>
      <button type="button" className="button primary" disabled={!ready} onClick={apply}>시간 적용</button>
    </div>
  </section>;
}
