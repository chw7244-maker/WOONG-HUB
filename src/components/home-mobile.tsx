'use client';

import LoadingRows from './loading-rows';
import Link from 'next/link';
import { BookOpen, ChevronRight, Plus } from 'lucide-react';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { eventStartDay, type CalendarEvent } from '@/lib/calendar';
import { dashboardDay, dashboardTasks } from '@/lib/home-dashboard';
import { clubName, type Fixture } from '@/lib/football';
import type { Entry } from '@/lib/store';
import { isWatchEntry, watchCoverUrl, watchStatusLabels, watchTypes } from '@/lib/watch';
import { Crest, type useFootball } from './football-core';
import { WatchDetails } from './watch-core';

// Mobile home v4 (2026-12-07): one card per topic, half-width tasks and next match.
const weekday = new Intl.DateTimeFormat('ko-KR', { timeZone: 'UTC', weekday: 'short' });
const monthDay = new Intl.DateTimeFormat('ko-KR', { timeZone: 'UTC', month: 'long', day: 'numeric' });
const clock = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const matchParts = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const utcDay = (day: string) => new Date(day + 'T00:00:00Z');
const dayGap = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

function matchTime(kickOff: string) {
  const parts = Object.fromEntries(matchParts.formatToParts(new Date(kickOff)).map(part => [part.type, part.value]));
  return `${parts.month}.${parts.day} (${parts.weekday}) ${parts.hour}:${parts.minute}`;
}

export function MobileUpcoming({ today, events, loading, holidays, onAdd }: { onAdd: () => void; today: string; events: CalendarEvent[]; loading: boolean; holidays: ReadonlySet<string> }) {
  if (!today) return null;
  const todays = dashboardDay(events, today).filter(event => !event.cancelled);
  const upcoming = events.filter(event => !event.cancelled && eventStartDay(event) > today)
    .sort((a, b) => eventStartDay(a).localeCompare(eventStartDay(b)) || Number(b.allDay) - Number(a.allDay) || Date.parse(a.start) - Date.parse(b.start))
    .slice(0, 3);
  const first = todays[0];
  return <section className="home-card mobile-upcoming" aria-labelledby="mobile-upcoming-title">
    <div className="home-card-heading">
      <h2 id="mobile-upcoming-title">다가오는 일정</h2>
      <Link href="/calendar/" className="home-card-link">캘린더<ChevronRight size={14} aria-hidden="true"/></Link>
    </div>
    {loading && !first && !upcoming.length ? <LoadingRows label="일정을 불러오는 중이에요." rows={2} />
      : !loading && !first ? <button type="button" className="today-create" aria-label="오늘 일정 추가" onClick={onAdd} aria-haspopup="dialog">
      <span>오늘은 일정이 없어요</span><strong><Plus size={15} aria-hidden="true"/>오늘 일정 추가</strong>
    </button> : <Link href={'/calendar/?date=' + today} className="mobile-upcoming-today">
      {first ? <>오늘 · {first.allDay ? '종일' : clock.format(new Date(first.start))} {first.title}{todays.length > 1 && ` 외 ${todays.length - 1}개`}</>
        : '일정을 불러오는 중이에요'}
    </Link>}
    {upcoming.length ? <ul>{upcoming.map(event => {
      const day = eventStartDay(event), holiday = holidays.has(event.sourceId);
      return <li key={event.sourceId + ':' + event.id}>
        <Link href={'/calendar/?date=' + day}>
          <span className={`mobile-date-badge${holiday ? ' holiday' : ''}`}><small>{weekday.format(utcDay(day))}</small><b>{Number(day.slice(8))}</b></span>
          <span className="mobile-upcoming-text"><strong>{event.title}</strong><small>{monthDay.format(utcDay(day))} · {event.allDay ? '종일' : clock.format(new Date(event.start))}</small></span>
          <em>{dayGap(today, day)}일 뒤</em>
        </Link>
      </li>;
    })}</ul> : !loading && first && <p className="home-empty">앞으로 예정된 일정이 없어요.</p>}
  </section>;
}

export function MobileTasks({ entries, today, onAdd }: { entries: Entry[]; today: string; onAdd: () => void }) {
  const { dueToday, overdue } = dashboardTasks(entries, today);
  const count = dueToday.length + overdue.length;
  return <section className="home-card mobile-half mobile-tasks" aria-labelledby="mobile-tasks-title">
    <div className="home-card-heading">
      <h2 id="mobile-tasks-title">할 일</h2>
      <button type="button" className="mobile-round-add" aria-label="할 일 추가" aria-haspopup="dialog" onClick={onAdd}><Plus size={18} aria-hidden="true"/></button>
    </div>
    <Link href="/library/?tab=todo" className="mobile-tasks-body" aria-label={`할 일 ${count}개, 전체 할 일 보기`}>
      <b>{count}</b>
      <small>{overdue.length > 0 && <span className="due-late">기한 지남 {overdue.length}개<br/></span>}오늘 마감 {dueToday.length || '없음'}{dueToday.length ? '개' : ''}</small>
    </Link>
  </section>;
}

export function MobileNextMatch({ football, now }: { football: ReturnType<typeof useFootball>; now: Date | null }) {
  const { data, busy } = football;
  const next = (data?.fixtures?.items ?? []).find((match: Fixture) => match.postponed !== 'cancelled' && Date.parse(match.kickOff) >= (now?.getTime() ?? Date.now()));
  const cityHome = next && clubName(next.home) === '맨시티';
  return <section className="home-card mobile-half mobile-match" aria-labelledby="mobile-match-title">
    <h2 id="mobile-match-title">다음 경기</h2>
    {next ? <Link href="/football/#fixtures" className="mobile-match-body">
      <span className="mobile-match-crests"><Crest name={next.home} featured unframed/><i>vs</i><Crest name={next.away} featured unframed/></span>
      <strong><time dateTime={next.kickOff}>{matchTime(next.kickOff)}</time></strong>
      <small>{clubName(cityHome ? next.away : next.home)} {cityHome ? '홈' : '원정'}</small>
    </Link> : busy ? <LoadingRows label="경기 일정을 불러오는 중이에요." rows={1} /> : <p className="home-empty">예정된 경기가 없어요</p>}
  </section>;
}

function Cover({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  return <span className="mobile-work-cover">
    {src && !failed ? <img src={src} alt="" decoding="async" onError={() => setFailed(true)}/> : <BookOpen size={22} aria-hidden="true"/>}
  </span>;
}

type WorkActions = Pick<ComponentProps<typeof WatchDetails>, 'onEdit' | 'onDelete' | 'onSave' | 'onStatus'>;

export function MobileWork({ entries, onEdit, onDelete, onSave, onStatus }: WorkActions & { entries: Entry[] }) {
  const [open, setOpen] = useState(false);
  const work = entries.filter(isWatchEntry).filter(entry => entry.watch.status === 'planned')
    .sort((a, b) => Date.parse(b.watch.updatedAt) - Date.parse(a.watch.updatedAt))[0];
  if (!work) return <section className="home-card mobile-work" aria-label="작품">
    <span className="mobile-work-copy"><small>작품</small><strong>예정된 작품이 없어요</strong><Link href="/watch/" className="home-card-link">전체 보기<ChevronRight size={14} aria-hidden="true"/></Link></span>
  </section>;
  return <section className="home-card mobile-work" aria-label="작품">
    <button type="button" className="mobile-work-open" aria-haspopup="dialog" onClick={() => setOpen(true)} aria-label={`${work.title} 자세히 보기`}>
      <Cover key={watchCoverUrl(work.watch, work)} src={watchCoverUrl(work.watch, work)}/>
    </button>
    <span className="mobile-work-copy">
      <small>{watchStatusLabels(work.watch.type).planned} · {watchTypes[work.watch.type]}</small>
      <button type="button" className="mobile-work-title" aria-haspopup="dialog" onClick={() => setOpen(true)}>{work.title}</button>
      <Link href="/watch/" className="home-card-link">전체 보기<ChevronRight size={14} aria-hidden="true"/></Link>
    </span>
    {open && <WatchDetails entry={work} onClose={() => setOpen(false)} onStatus={onStatus} onSave={onSave}
      onEdit={entry => { setOpen(false); onEdit(entry); }} onDelete={entry => { setOpen(false); onDelete(entry); }}/>}
  </section>;
}

export function MobileStandings({ football }: { football: ReturnType<typeof useFootball> }) {
  const { data, busy, error, refresh } = football;
  const standings = data?.standings?.items.slice(0, 5) ?? [];
  return <section className="home-card mobile-standings" aria-labelledby="mobile-standings-title">
    <div className="home-card-heading">
      <h2 id="mobile-standings-title">프리미어리그</h2>
      {error && !standings.length ? <button type="button" className="home-card-link" disabled={busy} onClick={refresh}>{busy ? '조회 중' : '새로고침'}</button>
        : <Link href="/football/#standings" className="home-card-link">전체 순위<ChevronRight size={14} aria-hidden="true"/></Link>}
    </div>
    {standings.length ? <table aria-label="EPL 상위 5팀">
      <thead><tr><th scope="col">순위</th><th scope="col">팀</th><th scope="col">경기</th><th scope="col">승점</th></tr></thead>
      <tbody>{standings.map(team => <tr key={team.teamId} data-city={team.city || clubName(team.name) === '맨시티' || undefined}>
        <td>{team.rank}</td>
        <th scope="row"><span><Crest name={team.name} unframed/>{team.city ? '맨시티' : clubName(team.name)}</span></th>
        <td>{team.matches}</td><td><strong>{team.points}</strong></td>
      </tr>)}</tbody>
    </table> : busy ? <LoadingRows label="순위를 불러오는 중이에요." /> : <p className="home-empty" role="status">순위를 불러오지 못했어요.</p>}
  </section>;
}

export function MobileHalfRow({ children }: { children: ReactNode }) {
  return <div className="mobile-half-row">{children}</div>;
}
