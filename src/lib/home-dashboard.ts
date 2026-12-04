import { addCalendarDays, eventOnDay, isCalendarDay, localCalendarEvent, type CalendarEvent, type CalendarSnapshot } from './calendar.ts';
import { isSetup } from './audio.ts';
import { lastListenedAt } from './music.ts';
import type { Entry } from './store.ts';

export { addCalendarDays } from './calendar.ts';

export function dashboardEvents(entries: Entry[], snapshot: CalendarSnapshot | null | undefined, hidden: string[], fixtures: CalendarEvent[] = []) {
  const local = entries.map(localCalendarEvent).filter((event): event is CalendarEvent => event !== null);
  return [...local, ...(snapshot?.events ?? []), ...fixtures].filter(event => !hidden.includes(event.sourceId));
}

export function dashboardDay(events: CalendarEvent[], day: string) {
  return events.filter(event => eventOnDay(event, day)).sort((a, b) =>
    Number(b.allDay) - Number(a.allDay) || Date.parse(a.start) - Date.parse(b.start) || a.title.localeCompare(b.title, 'ko')
  );
}

export function dashboardWeekStart(day: string) {
  const weekday = new Date(day+'T00:00:00Z').getUTCDay();
  return addCalendarDays(day, -((weekday + 6) % 7));
}

export function upcomingDashboardEvents(events: CalendarEvent[], today: string) {
  if (!isCalendarDay(today)) return [];
  const first = Date.parse(addCalendarDays(today, 1) + 'T00:00:00+09:00');
  const end = Date.parse(addCalendarDays(today, 8) + 'T00:00:00+09:00');
  return events.flatMap(event => {
    const start = Date.parse(event.allDay ? event.start + 'T00:00:00+09:00' : event.start);
    return !event.cancelled && start >= first && start < end ? [{ event, start }] : [];
  }).sort((a, b) => a.start - b.start || Number(b.event.allDay) - Number(a.event.allDay) ||
    a.event.title.localeCompare(b.event.title, 'ko')).slice(0, 3).map(({ event }) => event);
}

export function nextDashboardEvent(events: CalendarEvent[], now: number, today: string) {
  const tomorrow = Date.parse(addCalendarDays(today, 1) + 'T00:00:00+09:00');
  const startsAt = (event: CalendarEvent) => Date.parse(event.allDay ? event.start + 'T00:00:00+09:00' : event.start);
  const timed = events.filter(event => !event.cancelled && !event.allDay && (Date.parse(event.end) > now || startsAt(event) >= now))
    .sort((a, b) => startsAt(a) - startsAt(b) || a.title.localeCompare(b.title, 'ko'));
  const timedToday = timed.find(event => startsAt(event) < tomorrow);
  if (timedToday) return { event: timedToday, live: startsAt(timedToday) <= now && Date.parse(timedToday.end) > now };

  const allDay = events.filter(event => event.allDay && event.end > today)
    .sort((a,b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title, 'ko'));
  if (allDay[0] && allDay[0].start <= today) return { event: allDay[0], live: false };
  const next = !timed[0] || (allDay[0] && startsAt(allDay[0]) <= startsAt(timed[0])) ? allDay[0] : timed[0];
  return next ? { event: next, live: false } : null;
}

export function dashboardTasks(entries: Entry[], day: string) {
  const groups = { dueToday: [] as Entry[], overdue: [] as Entry[], undated: [] as Entry[] };
  if (!day) return groups;

  const pending = entries.filter(entry => entry.kind === 'todo' && !entry.done)
    .sort((a, b) => a.date.localeCompare(b.date) || b.createdAt.localeCompare(a.createdAt));
  for (const entry of pending) {
    const due = entry.date.slice(0, 10);
    if (!due) groups.undated.push(entry);
    else if (due === day) groups.dueToday.push(entry);
    else if (due < day) groups.overdue.push(entry);
  }
  return groups;
}

export function recentListening(entries: Entry[]) {
  return entries.map(entry => ({ entry, date: lastListenedAt(entry.music) })).filter(({ date }) => date)
    .sort((a, b) => b.date.localeCompare(a.date) || b.entry.createdAt.localeCompare(a.entry.createdAt))
    .map(({ entry }) => entry);
}

export function recentListeningGear(audio: Entry[], music: Entry[]) {
  const normalize = (name: string) => name.normalize('NFKC').trim().toLowerCase();
  const matches = new Map<string, Entry | null>();
  for (const entry of audio) {
    const key = normalize(entry.title);
    matches.set(key, matches.has(key) ? null : entry);
  }
  const latest = new Map<string, { entry: Entry; date: string }>();
  for (const collection of music) {
    for (const listen of collection.music?.listens ?? []) {
      const entry = matches.get(normalize(listen.equipment));
      if (!entry) continue;
      if ((latest.get(entry.id)?.date ?? '') < listen.date) latest.set(entry.id, { entry, date: listen.date });
    }
  }
  return [...latest.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export function pinnedSetup(audio: Entry[], id: string | undefined) {
  return audio.find(entry => entry.id === id && isSetup(entry));
}
