'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowUpRight, CalendarCheck, CalendarPlus, Goal } from 'lucide-react';
import { clubName, competitionName, fixtureCalendarHref, footballFreshness, matchup, matchStatusLabel, type Fixture, type FixtureSource, type FootballData, type FootballSource, type FootballView } from '@/lib/football';
import { footballView, mergeFootballData, readFootballCache, writeFootballCache } from '@/lib/football-cache';
import { crestTransform } from '@/lib/football-crest';

export const tableUrl = 'https://www.premierleague.com/en/tables/premier-league';
export const leagueSource = 'https://www.openligadb.de/';
export const crestSourceUrl = 'https://football-logos.cc/';
export const kst = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const kickOffTime = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const kickOffDay = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', weekday: 'short' });

/** A short badge label: MCI for City, initials or the first three letters for other clubs. */
export function crest(name: string) {
  const club = clubName(name);
  if (club === '맨시티') return 'MCI';
  const words = club.replace(/\b(?:FC|AFC|CF|SC|AC)\b/gi, '').trim().split(/\s+/).filter(Boolean);
  if (!/^[a-z]/i.test(words[0] ?? '')) return club.slice(0, 2);
  return (words.length > 1 ? words.map(word => word[0]).join('') : words[0].slice(0, 3)).slice(0, 3).toUpperCase();
}

export const crestFits = new Map<string, { transform?: string; opaqueCorners?: boolean }>();

export function fitCrest(image: HTMLImageElement) {
  if (crestFits.has(image.src)) return crestFits.get(image.src);
  const side = 64;
  let transform, opaqueCorners;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = side;
    const context = canvas.getContext('2d');
    if (context && image.naturalWidth && image.naturalHeight) {
      const ratio = side / Math.max(image.naturalWidth, image.naturalHeight);
      const width = image.naturalWidth * ratio, height = image.naturalHeight * ratio;
      const left = (side - width) / 2, top = (side - height) / 2;
      context.drawImage(image, left, top, width, height);
      const pixels = context.getImageData(0, 0, side, side).data;
      transform = crestTransform(pixels, side);
      if (width >= 4 && height >= 4) {
        const x = [Math.ceil(left) + 1, Math.floor(left + width) - 2];
        const y = [Math.ceil(top) + 1, Math.floor(top + height) - 2];
        const corners = x.flatMap(a => y.map(b => (b * side + a) * 4));
        opaqueCorners = corners.every(index => pixels[index + 3] >= 250 &&
          [0, 1, 2].every(channel => Math.abs(pixels[index + channel] - pixels[corners[0] + channel]) <= 8));
      }
    }
  } catch { /* A logo whose pixels cannot be read still fits inside the shared badge. */ }
  const fit = { transform, opaqueCorners };
  crestFits.set(image.src, fit);
  return fit;
}

export function CrestImage({ name, unframed }: { name: string; unframed: boolean }) {
  const [failed, setFailed] = useState(false);
  const [transform, setTransform] = useState<string>();
  const [official, setOfficial] = useState(false);
  const [loaded, setLoaded] = useState(false);
  if (failed) return <>{crest(name)}</>;
  return <img className="football-crest-image" src={`/api/football/crest?name=${encodeURIComponent(name)}&v=2${official ? '&official=1' : ''}`} alt=""
    loading="lazy" decoding="async" style={{ transform, visibility: unframed && !loaded ? 'hidden' : undefined }}
    onLoad={event => {
      const fit = fitCrest(event.currentTarget);
      if (unframed && fit?.opaqueCorners) {
        if (official) setFailed(true);
        else setOfficial(true);
        return;
      }
      setTransform(fit?.transform);
      setLoaded(true);
    }} onError={() => setFailed(true)}/>;
}

export function Crest({ name, featured = false, unframed = false }: { name: string; featured?: boolean; unframed?: boolean }) {
  return <span className={featured ? 'football-crest football-crest-featured' : 'football-crest'} aria-hidden="true"><CrestImage key={name} name={name} unframed={unframed}/></span>;
}

export const kstDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Days until kick-off on the KST calendar: 오늘, D-1, D-2 … */
export function dDay(kickOff: string, now: number) {
  const days = Math.round((Date.parse(kstDay.format(new Date(kickOff))) - Date.parse(kstDay.format(new Date(now)))) / 86_400_000);
  return days <= 0 ? '오늘' : `D-${days}`;
}

export type FixtureActions = { saved: ReadonlySet<string>; onSave: (match: Fixture) => void };

export function useFootball(view: FootballView, enabled = true) {
  const [snapshot, setSnapshot] = useState(() => ({ view, data: enabled ? readFootballCache(view) : undefined }));
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(true);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let inFlight = false;
    setSnapshot(current => current.view === view && current.data ? current : { view, data: readFootballCache(view) });
    async function request(wait = false) {
      const response = await fetch(`/api/football?view=${view}${wait ? '' : '&refresh=background'}`, { signal: controller.signal });
      if (!response.ok) throw new Error('football_unavailable');
      const value: FootballData = await response.json();
      if (!controller.signal.aborted && (value.fixtures || value.standings || value.results || !value.refreshing)) {
        writeFootballCache(view, value);
        setSnapshot(current => ({ view, data: footballView(mergeFootballData(current.view === view ? current.data : undefined, value), view) }));
      }
      return value;
    }
    async function load() {
      if (inFlight || document.visibilityState === 'hidden') return;
      inFlight = true;
      setBusy(true);
      try {
        const value = await request();
        if (!controller.signal.aborted && value.refreshing) await request(true);
        if (!controller.signal.aborted) setError(false);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        inFlight = false;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    void load();
    const timer = setInterval(load, footballFreshness);
    document.addEventListener('visibilitychange', load);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, [view, enabled, reload]);
  return { data: snapshot.view === view ? snapshot.data : undefined, busy, error, refresh: () => setReload(value => value + 1) };
}

export const kickOffLabel = (match: Fixture) => matchStatusLabel(match.postponed);
export const nextMatch = (fixtures: FixtureSource | null | undefined, now: Date | null) =>
  fixtures?.items.find(item => item.postponed !== 'cancelled' && Date.parse(item.kickOff) >= (now?.getTime() ?? Date.now()));

export function FixtureAction({ match, saved, onSave }: FixtureActions & { match: Fixture }) {
  const title = matchup(match);
  if (saved.has(match.id)) return <Link href={fixtureCalendarHref(match.kickOff)} className="text-button match-calendar-action" aria-label={`${title} 캘린더에서 보기`}>
    <CalendarCheck size={16} aria-hidden="true"/>캘린더에서 보기
  </Link>;
  if (match.postponed === 'cancelled') return null;
  return <button type="button" className="text-button match-calendar-action" aria-label={`${title} 내 일정에 담기`} onClick={() => onSave(match)}>
    <CalendarPlus size={16} aria-hidden="true"/>내 일정에 담기
  </button>;
}

export function SourceNote<T>({ source, url, name }: { source?: FootballSource<T> | null; url: string; name: string }) {
  return <p className="football-source"><a href={url} target="_blank" rel="noreferrer">{name}<ArrowUpRight size={12}/></a>
    {source && <span>{source.stale ? ' · 마지막 조회 ' : ' · 조회 '}{kst.format(new Date(source.checkedAt))} KST</span>}
  </p>;
}

export function MatchTeam({ name, city }: { name: string; city: boolean }) {
  return <span className="home-match-team" data-city={city || undefined}>
    <Crest name={name} featured/><strong>{clubName(name)}</strong>
  </span>;
}

export function HomeMatch({ now, football, saved, onSave }: FixtureActions & { now: Date | null; football: ReturnType<typeof useFootball> }) {
  const { data, busy, error } = football;
  const match = nextMatch(data?.fixtures, now);
  const city = (team: string) => clubName(team) === '맨시티';
  return <section className="hub-summary-card hub-summary-stack home-match" aria-labelledby="home-match-title">
    <div className="hub-summary-heading"><h2 id="home-match-title"><Goal size={18} aria-hidden="true"/>맨시티 다음 경기</h2>{match && <small>{competitionName(match.competition)}</small>}</div>
    {match ? <>
      <Link href="/football/#fixtures" className="home-match-board" aria-label={`${matchup(match)}, ${kst.format(new Date(match.kickOff))} KST, ${competitionName(match.competition)}`}>
        <MatchTeam name={match.home} city={city(match.home)}/>
        <span className="home-match-kickoff"><time dateTime={match.kickOff}>{kickOffTime.format(new Date(match.kickOff))}</time><small>{kickOffDay.format(new Date(match.kickOff))}</small></span>
        <MatchTeam name={match.away} city={city(match.away)}/>
      </Link>
      {(data?.fixtures?.stale || error || kickOffLabel(match)) && <small className="home-match-note">{[data?.fixtures?.stale || error ? '마지막 조회 정보' : '', kickOffLabel(match)].filter(Boolean).join(' · ')}</small>}
    </> : <p className="hub-summary-empty" role="status">{busy && !data ? '경기 일정을 불러오는 중' : data?.fixtures ? '예정된 경기가 없어요.' : '일정을 불러오지 못했어요.'}</p>}
    <div className="home-match-actions">
      {match && <FixtureAction match={match} saved={saved} onSave={onSave}/>}
      <Link href="/football/" className="hub-summary-action">경기 일정 · EPL 순위표</Link>
    </div>
    {match && <SourceNote url={crestSourceUrl} name="팀 로고 · football-logos.cc"/>}
  </section>;
}

export function HobbyMatch({ now, football }: { now: Date | null; football: ReturnType<typeof useFootball> }) {
  const { data, busy, error } = football;
  const match = nextMatch(data?.fixtures, now);
  return <Link href="/football/#fixtures" className="hobby-library-note">
    <span>다음 경기</span>
    <strong>{match ? matchup(match) : '맨시티 경기 일정'}</strong>
    {match ? <small><time dateTime={match.kickOff}>{kst.format(new Date(match.kickOff))}</time> · {competitionName(match.competition)}</small>
      : <small>{busy && !data ? '일정 확인 중' : data?.fixtures ? '예정된 경기가 없어요.' : '경기 일정 열기'}</small>}
    {match && (data?.fixtures?.stale || error || kickOffLabel(match)) && <small>{[data?.fixtures?.stale || error ? '마지막 조회 정보' : '', kickOffLabel(match)].filter(Boolean).join(' · ')}</small>}
  </Link>;
}
