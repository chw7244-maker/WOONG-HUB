'use client';

import LoadingRows from './loading-rows';
import Link from 'next/link';
import { ChevronDown, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { calendarPeriod, eventStartDay, isCalendarDay, type CalendarEvent } from '@/lib/calendar';
import { addCalendarDays, dashboardDay, dashboardTasks, dashboardWeekStart, upcomingDashboardEvents } from '@/lib/home-dashboard';
import { footballSourceId, footballSourceName } from '@/lib/football';
import type { Entry } from '@/lib/store';
import type { useCalendarSnapshot } from './calendar-snapshot';
import { useHomeDesktop } from './home-stories';

const weekday = new Intl.DateTimeFormat('ko-KR', { timeZone: 'UTC', weekday: 'short' });
const dayLabel = new Intl.DateTimeFormat('ko-KR', { timeZone: 'UTC', month: 'long', day: 'numeric', weekday: 'long' });
const shortDay = new Intl.DateTimeFormat('ko-KR', { timeZone: 'UTC', month: 'numeric', day: 'numeric', weekday: 'short' });
const clock = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const utcDay = (day: string) => new Date(day + 'T00:00:00Z');
const label = (day: string) => dayLabel.format(utcDay(day));

export function HomeHero({ today }: { today: string }) {
  return <div className="today-date">
    {today && <time dateTime={today}>{label(today)}</time>}
    <h1>오늘</h1>
  </div>;
}

export function HomeUpcoming({ today, events, loading }: { today: string; events: CalendarEvent[]; loading: boolean }) {
  const desktop = useHomeDesktop();
  if (!desktop || !today) return null;
  const upcoming = upcomingDashboardEvents(events, today);
  return <section className="today-upcoming" aria-labelledby="today-upcoming-title">
    <div className="today-heading"><h2 id="today-upcoming-title">다가오는 일정</h2></div>
    {upcoming.length ? <ul>{upcoming.map(event => {
      const day = eventStartDay(event);
      return <li key={event.sourceId + ':' + event.id}>
        <Link href={'/calendar/?date=' + day}>
          <time dateTime={event.start}>{shortDay.format(utcDay(day))} · {event.allDay ? '종일' : clock.format(new Date(event.start))}</time>
          <strong>{event.title}</strong><ChevronRight size={14} aria-hidden="true"/>
        </Link>
      </li>;
    })}</ul> : loading ? <LoadingRows label="일정을 불러오는 중이에요." rows={2} /> : <p className="home-empty" role="status">앞으로 7일 동안 예정된 일정이 없어요.</p>}
  </section>;
}

type WeekProps = {
  today: string; events: CalendarEvent[]; entries: Entry[]; hidden: string[];
  calendar: ReturnType<typeof useCalendarSnapshot>; userId: string | null;
  onEdit: (entry: Entry) => void; onAdd: (day: string) => void; onSelectionChange: (day: string) => void;
};

export default function WeekBoard({ today, events, entries, hidden, calendar, userId, onEdit, onAdd, onSelectionChange }: WeekProps) {
  const cacheKey = userId ? 'woong-hub:home-day:v1:' + userId : '';
  const [chosen, setChosen] = useState('');
  const [expanded, setExpanded] = useState(false);
  const desktop = useHomeDesktop();

  useEffect(() => {
    let saved = '';
    try { if (cacheKey) saved = sessionStorage.getItem(cacheKey) ?? ''; } catch { /* use today's week */ }
    setChosen(isCalendarDay(saved) ? saved : '');
    setExpanded(false);
  }, [cacheKey]);

  function choose(date: string) {
    setChosen(date);
    try {
      if (cacheKey) {
        if (date) sessionStorage.setItem(cacheKey, date);
        else sessionStorage.removeItem(cacheKey);
      }
    } catch { /* the current selection remains usable */ }
  }

  const selected = ((desktop || expanded) && chosen) || today;
  useEffect(() => { onSelectionChange(selected); }, [selected, onSelectionChange]);
  if (!today) return <p className="home-empty" role="status">일정 날짜를 확인하고 있어요.</p>;
  const first = dashboardWeekStart(selected);
  const days = Array.from({ length: 7 }, (_, index) => addCalendarDays(first, index));
  const agenda = dashboardDay(events, selected);
  const snapshot = calendar.data?.snapshot;
  const outside = snapshot && snapshot.sources.some(source => !hidden.includes(source.id)) &&
    (selected < snapshot.rangeStart || selected >= snapshot.rangeEnd);
  const shortDate = (day: string) => Number(day.slice(5, 7)) + '.' + Number(day.slice(-2));
  const range = shortDate(first) + ' – ' + shortDate(days[6]);

  return <section className="today-schedule" aria-labelledby="home-week-title">
    <div className="today-heading">
      <h2 id="home-week-title">일정</h2>
      <span className="today-week-range">{range}</span>
      <button type="button" className="today-link today-week-toggle" aria-expanded={expanded} aria-controls="today-week"
        onClick={() => { if (expanded) choose(''); setExpanded(!expanded); }}>
        이번 주 <ChevronDown size={14} aria-hidden="true"/>
      </button>
    </div>
    <div id="today-week" className="today-week" data-expanded={expanded}>
      <ol className="today-week-grid" aria-label={range + ' 날짜별 일정'}>
        {days.map(day => {
          const count = dashboardDay(events, day).length;
          return <li key={day}>
            <button type="button" aria-pressed={day === selected} aria-current={day === today ? 'date' : undefined}
              aria-label={label(day) + ', 일정 ' + count + '개'} onClick={() => choose(day)}>
              <span>{weekday.format(utcDay(day))}</span><strong>{Number(day.slice(-2))}</strong>
              <span className="today-event-dot" data-event={count > 0} aria-hidden="true"/>
            </button>
          </li>;
        })}
      </ol>
      <div className="today-week-actions">
        <button type="button" aria-label="이전 주" onClick={() => choose(addCalendarDays(first, -7))}><ChevronLeft size={15}/></button>
        <button type="button" className="today-link" onClick={() => choose('')}>오늘</button>
        <button type="button" aria-label="다음 주" onClick={() => choose(addCalendarDays(first, 7))}><ChevronRight size={15}/></button>
      </div>
    </div>
    <div className="today-agenda">
      <div className="today-agenda-heading">
        <h3>{selected === today ? '오늘 일정' : label(selected)}</h3><span>{agenda.length}건</span>
      </div>
      {agenda.length ? <ul className="today-agenda-list">{agenda.map(event => {
        const entry = event.sourceId === 'hub-local' ? entries.find(item => item.id === event.id) : undefined;
        const source = entry ? '개인 일정' : event.sourceId === footballSourceId ? footballSourceName :
          snapshot?.sources.find(item => item.id === event.sourceId)?.name;
        return <li key={event.sourceId + ':' + event.id} data-source={event.sourceId === 'hub-local' ? 'local' : 'external'}>
          <span className="today-event-time" title={calendarPeriod(event)}>{event.allDay ? '종일' : clock.format(new Date(event.start))}</span>
          <div className="today-event-copy">
            {entry ? <button type="button" onClick={() => onEdit(entry)}>{event.title}</button>
              : event.url ? <a href={event.url} target="_blank" rel="noreferrer">{event.title}</a> : <strong>{event.title}</strong>}
            {source && <small>{source}</small>}
          </div>
        </li>;
      })}</ul> : calendar.loading ? <LoadingRows label="일정을 불러오는 중이에요." rows={2} />
        : <p className="home-empty" role="status">{calendar.error ? '표시할 일정이 없어요.' : selected === today ? '오늘은 일정이 없어요.' : '이날은 일정이 없어요.'}</p>}
      {outside && <p className="home-empty">외부 캘린더의 수동 반영 기간 밖이에요.</p>}
      {calendar.error && <p className="form-error" role="alert">{calendar.error}</p>}
      <div className="today-agenda-actions">
        <Link className="today-link" href={'/calendar/?date=' + selected}>캘린더 열기</Link>
        <button type="button" className="today-link" onClick={event => { event.currentTarget.focus({preventScroll:true}); onAdd(selected); }}><Plus size={14} aria-hidden="true"/>일정 추가</button>
      </div>
    </div>
  </section>;
}

const PREVIEW_TASKS = 5;

export function HomeTasks({ entries, today, onToggle, onEdit, onAdd }: {
  entries: Entry[]; today: string; onToggle: (entry: Entry) => void; onEdit: (entry: Entry) => void; onAdd: (title: string) => boolean;
}) {
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const { dueToday, overdue, undated } = dashboardTasks(entries, today);
  const tasks = [...overdue, ...dueToday];
  const hiddenCount = Math.max(0, tasks.length - PREVIEW_TASKS);

  function submit(event: FormEvent) {
    event.preventDefault();
    const title = draft.trim();
    if (title && onAdd(title)) setDraft('');
  }

  return <section className="today-tasks" aria-labelledby="home-tasks-title">
    <div className="today-heading">
      <h2 id="home-tasks-title">할 일</h2>
      <span className="today-task-count" aria-live="polite">{tasks.length}개 남음</span>
      <button className="today-link today-task-trigger" type="button" disabled={!today} aria-expanded={adding}
        aria-controls="today-task-form" onClick={() => setAdding(!adding)}><Plus size={14} aria-hidden="true"/>추가</button>
    </div>
    <form id="today-task-form" className="today-task-form" onSubmit={submit} hidden={!adding}>
      {adding && <><input autoFocus value={draft} onChange={event => setDraft(event.target.value)} placeholder="오늘 할 일"
        aria-label="오늘 할 일 추가" maxLength={200}/><button className="today-button" type="submit">저장</button></>}
    </form>
    {tasks.length ? <ul className="today-task-list">
      {tasks.slice(0, PREVIEW_TASKS).map(entry => <li key={entry.id}>
        <button type="button" className="today-check" role="checkbox" aria-checked={false}
          aria-label={entry.title + ' 완료'} onClick={() => onToggle(entry)}/>
        <button type="button" className="today-task-title" onClick={() => onEdit(entry)}>{entry.title}</button>
        {entry.date.slice(0, 10) < today && <small>{entry.date.slice(5, 10).replace('-', '.')} 지남</small>}
      </li>)}
    </ul> : <p className="home-empty">{today ? '오늘 마감인 할 일이 없어요.' : '할 일을 확인하고 있어요.'}</p>}
    <Link href="/library/?tab=todo" className="today-link today-tasks-more">
      {hiddenCount > 0 && hiddenCount + '개 더 · '}{undated.length > 0 && '기한 없는 할 일 ' + undated.length + '개 · '}전체 할 일
    </Link>
  </section>;
}
