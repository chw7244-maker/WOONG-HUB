'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CalendarCheck, CalendarPlus, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { clubFixturesUrl, clubName, competitionName, isLeagueMatch, withParticle, fixtureCalendarHref, matchup, type Fixture, type FootballData, type FootballResult, type Standing } from '@/lib/football';
import type { RecordLeague, RecordResult } from '@/lib/football-records';
import { recordLeagues } from '@/lib/football-records';
import { useRail } from './football-rail';
import { MatchView, RailArrows, RecentResults, SquadRail, SquadView, useRecentResults, useSquad, useWarmMatches } from './football-records';
import { tableUrl, leagueSource, crestSourceUrl, kst, kickOffTime, kickOffDay, Crest, dDay, type FixtureActions, useFootball, kickOffLabel } from './football-core';

type Tab = 'overview' | 'schedule' | 'match' | 'squad';
type ScheduleFilter = 'all' | 'league' | 'cups';
const shortDay = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric' });
const weekday = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', weekday: 'short' });
const dayOfMonth = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', day: 'numeric' });
const monthName = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long' });
const checkedAt = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** "12.13" for a kick-off on the KST calendar. */
const dotDay = (iso: string) => shortDay.format(new Date(iso)).replace(/\.\s?/g, '.').replace(/\.$/, '');
const isCity = (name: string) => clubName(name) === '맨시티';
const opponent = (match: Pick<Fixture, 'home' | 'away'>) => isCity(match.home) ? match.away : match.home;
const venueSide = (match: Pick<Fixture, 'home'>) => isCity(match.home) ? '홈' : '원정';
/** Days until kick-off, as the hero badge shows it: 오늘, 내일, D-2 … */
const heroDay = (kickOff: string, now: number) => { const label = dDay(kickOff, now); return label === 'D-1' ? '내일' : label; };

/** A round calendar button: adds the match to the hub calendar, or opens the calendar once it is saved. */
function CalendarButton({ match, saved, onSave, wide = false }: FixtureActions & { match: Fixture; wide?: boolean }) {
  const title = matchup(match);
  const className = `football-calendar-button${wide ? ' wide' : ''}`;
  if (saved.has(match.id)) return <Link href={fixtureCalendarHref(match.kickOff)} className={`${className} saved`} aria-label={`${title} 캘린더에서 보기`} title="캘린더에서 보기">
    <CalendarCheck size={17} aria-hidden="true"/>{wide && <span>캘린더에 있음</span>}
  </Link>;
  if (match.postponed === 'cancelled') return null;
  return <button type="button" className={className} aria-label={`${title} 내 일정에 담기`} title="내 일정에 담기" onClick={() => onSave(match)}>
    <CalendarPlus size={17} aria-hidden="true"/>{wide && <span>일정에 담기</span>}
  </button>;
}

function NextMatch({ match, busy, loaded, actions }: { match?: Fixture; busy: boolean; loaded: boolean; actions: FixtureActions }) {
  if (!match) return <section className="hub-summary-card football-hero" aria-label="맨시티 다음 경기">
    <p className="hub-summary-empty" role="status">{busy && !loaded ? '경기 일정을 불러오는 중' : loaded ? '예정된 경기가 없어요.' : '일정을 불러오지 못했어요.'}</p>
  </section>;
  const status = kickOffLabel(match);
  return <section className="hub-summary-card football-hero" aria-labelledby="football-next-title">
    <div className="football-hero-top">
      <span className="football-tag">{competitionName(match.competition)}</span>
      <span className="football-tag soft">{venueSide(match)}</span>
      {status && <span className="football-tag warn">{status}</span>}
      <h2 id="football-next-title">다음 경기</h2>
    </div>
    <div className="football-hero-board" aria-label={`${matchup(match)}, ${kst.format(new Date(match.kickOff))} KST`}>
      {[match.home, match.away].map((team, index) => <div key={team} className="football-hero-team" style={{ order: index ? 3 : 1 }}>
        <Crest name={team} featured/><strong>{clubName(team)}</strong>
      </div>)}
      <div className="football-hero-kickoff">
        <span className="football-dday">{heroDay(match.kickOff, Date.now())}</span>
        <time dateTime={match.kickOff}>{kickOffTime.format(new Date(match.kickOff))}</time>
        <small>{kickOffDay.format(new Date(match.kickOff))}{match.venue && <span className="football-venue"> · {match.venue}</span>}</small>
      </div>
    </div>
    <div className="football-hero-actions"><CalendarButton match={match} {...actions} wide/></div>
  </section>;
}

function SeasonCard({ table, results, stale }: { table: Standing[]; results: FootballResult[]; stale: boolean }) {
  const city = table.find(team => team.city);
  if (!city) return null;
  const leader = city.rank === 1 ? table[1] : table[0];
  const edge = city.rank <= 4 ? table[4] : table[3];
  const gap = (other: Standing) => city.points - other.points;
  const signed = (value: number) => value > 0 ? `+${value}` : value < 0 ? `−${-value}` : '0';
  const race = (other: Standing | undefined, rank: number) => {
    if (!other) return null;
    const diff = gap(other), name = clubName(other.name);
    const label = city.rank === rank ? '' : city.rank < rank ? `${rank}위 ${name}보다` : `${rank}위 ${withParticle(name, ['과', '와'])}`;
    return <li><Crest name={other.name}/><span>{label || `${rank}위 ${name}`}</span><b>{diff === 0 ? '승점 같음' : diff > 0 ? `${diff}점 앞` : `${-diff}점 차`}</b></li>;
  };
  // Oldest first, so the newest result sits at the right end.
  const form = [...results].slice(0, 5).reverse().map(match => {
    const home = isCity(match.home), ours = home ? match.homeGoals : match.awayGoals, theirs = home ? match.awayGoals : match.homeGoals;
    return { id: match.id, result: ours > theirs ? '승' : ours < theirs ? '패' : '무', label: `${clubName(match.home)} ${match.homeGoals} : ${match.awayGoals} ${clubName(match.away)}` };
  });
  return <section className="hub-summary-card football-season" aria-labelledby="football-season-title">
    <div className="football-head"><h2 id="football-season-title">이번 시즌</h2><small>프리미어리그 {city.matches}경기{stale && ' · 마지막 조회'}</small></div>
    <div className="football-rank">
      <p className="football-rank-big" aria-label={`${city.rank}위`}><b>{city.rank}</b><span>위</span></p>
      <dl className="football-rank-side">
        <div><dt>승점</dt><dd>{city.points}</dd></div>
        <div><dt>득실</dt><dd>{signed(city.goalDiff)}</dd></div>
      </dl>
    </div>
    <div className="football-wdl">
      <div className="football-wdl-bar" aria-hidden="true">
        {city.won > 0 && <i data-result="승" style={{ flexGrow: city.won }}/>}{city.draw > 0 && <i data-result="무" style={{ flexGrow: city.draw }}/>}{city.lost > 0 && <i data-result="패" style={{ flexGrow: city.lost }}/>}
      </div>
      <p className="football-wdl-legend"><span data-result="승">{city.won}승</span><span data-result="무">{city.draw}무</span><span data-result="패">{city.lost}패</span></p>
    </div>
    <ul className="football-race">{race(leader, city.rank === 1 ? 2 : 1)}{race(edge, city.rank <= 4 ? 5 : 4)}</ul>
    {!!form.length && <div className="football-form"><span>최근 {form.length}경기</span><ol>{form.map(match => <li key={match.id} data-result={match.result} title={match.label}><span className="sr-only">{match.label} </span>{match.result}</li>)}</ol></div>}
  </section>;
}

function UpcomingRail({ matches, total, actions, onAll }: { matches: Fixture[]; total: number; actions: FixtureActions; onAll: () => void }) {
  // Arrows move by about one screen of cards; a mouse can also drag the rail, and touch and trackpads scroll it directly.
  const { edges, move, railProps } = useRail<HTMLUListElement>(matches.length);
  return <section className="football-rail-section" aria-labelledby="football-rail-title">
    <div className="football-head">
      <h2 id="football-rail-title">다가오는 경기 <span className="football-count">{total}</span></h2>
      <div className="football-rail-tools">
        <RailArrows edges={edges} move={move} labels={['이전 경기', '다음 경기']}/>
        <button type="button" className="football-more" onClick={onAll}>전체 일정<ChevronRight size={15} aria-hidden="true"/></button>
      </div>
    </div>
    {matches.length ? <ul className="football-rail" {...railProps}>
      {matches.map(match => <li key={match.id} className="football-rail-card" data-cancelled={match.postponed === 'cancelled' || undefined}>
        <div className="football-rail-top"><span><b>{dotDay(match.kickOff)}</b> {weekday.format(new Date(match.kickOff))}</span><CalendarButton match={match} {...actions}/></div>
        <div className="football-rail-crests"><Crest name={match.home}/><span className="football-versus">vs</span><Crest name={match.away}/></div>
        <strong>{clubName(opponent(match))}</strong>
        <div className="football-rail-meta">
          {actions.saved.has(match.id) && <span className="football-mini">일정에 담음</span>}
          <small><time dateTime={match.kickOff}>{kickOffTime.format(new Date(match.kickOff))}</time> · {venueSide(match)}</small>
          {!isLeagueMatch(match) && <span className="football-mini">{competitionName(match.competition)}</span>}
          {kickOffLabel(match) && <span className="football-mini warn">{kickOffLabel(match)}</span>}
        </div>
      </li>)}
    </ul> : <p className="football-empty">더 예정된 경기가 없어요.</p>}
  </section>;
}

function StandingsCard({ table, season, expanded, onToggle }: { table: Standing[]; season: number; expanded: boolean; onToggle: () => void }) {
  const cityRank = table.find(team => team.city)?.rank ?? 0;
  // Collapsed: the top seven, plus City and its neighbours when City is lower down.
  const shown = expanded ? table : table.filter(team => team.rank <= 7 || Math.abs(team.rank - cityRank) <= 1);
  return <section className="hub-summary-card football-standings" id="standings" aria-labelledby="football-standings-title">
    <div className="football-head">
      <h2 id="football-standings-title">프리미어리그 순위</h2>
      {table.length > 7 && <button type="button" className="football-more" aria-expanded={expanded} onClick={onToggle}>{expanded ? '접기' : `${table.length}팀 전체`}<ChevronRight size={15} aria-hidden="true"/></button>}
    </div>
    <table className="football-table"><caption className="sr-only">{season}/{String(season + 1).slice(-2)} 프리미어리그 순위</caption>
      <thead><tr><th scope="col">#</th><th scope="col">팀</th><th scope="col">경기</th><th scope="col" className="football-table-detail">승</th><th scope="col" className="football-table-detail">무</th><th scope="col" className="football-table-detail">패</th><th scope="col">득실</th><th scope="col">승점</th></tr></thead>
      <tbody>{shown.map((team, index) => <tr key={team.teamId} className={team.city ? 'football-city-row' : undefined} data-gap={index > 0 && shown[index - 1].rank !== team.rank - 1 || undefined}>
        <td>{team.rank}</td><th scope="row"><span className="football-team-cell"><Crest name={team.name}/>{clubName(team.name)}</span></th><td>{team.matches}</td><td className="football-table-detail">{team.won}</td><td className="football-table-detail">{team.draw}</td><td className="football-table-detail">{team.lost}</td><td>{team.goalDiff > 0 ? `+${team.goalDiff}` : team.goalDiff}</td><td><strong>{team.points}</strong></td>
      </tr>)}</tbody>
    </table>
  </section>;
}

function ResultsCard({ results }: { results: FootballResult[] }) {
  return <section className="hub-summary-card football-results" id="results" aria-labelledby="football-results-title">
    <div className="football-head"><h2 id="football-results-title">최근 결과</h2><small>프리미어리그</small></div>
    {results.length ? <ul>{results.map(match => {
      const home = isCity(match.home), ours = home ? match.homeGoals : match.awayGoals, theirs = home ? match.awayGoals : match.homeGoals;
      const result = ours > theirs ? '승' : ours < theirs ? '패' : '무';
      return <li key={match.id}>
        <span className="football-result-badge" data-result={result}>{result}</span>
        <Crest name={opponent(match)}/>
        <span className="football-result-opponent"><strong>{clubName(opponent(match))}</strong><small><time dateTime={match.kickOff}>{dotDay(match.kickOff)}</time> · {home ? '홈' : '원정'}</small></span>
        <b className="football-result-score" aria-label={`맨시티 ${ours}, ${clubName(opponent(match))} ${theirs}`}>{ours} : {theirs}</b>
      </li>;
    })}</ul> : <p className="football-empty">표시할 결과가 없어요.</p>}
  </section>;
}

function Schedule({ matches, actions, onBack }: { matches: Fixture[]; actions: FixtureActions; onBack: () => void }) {
  const [filter, setFilter] = useState<ScheduleFilter>('all');
  const shown = matches.filter(match => filter === 'all' || (filter === 'league') === isLeagueMatch(match));
  const months = new Map<string, Fixture[]>();
  for (const match of shown) {
    const month = monthName.format(new Date(match.kickOff));
    months.set(month, [...months.get(month) ?? [], match]);
  }
  const thisYear = new Date().getFullYear();
  return <section className="football-schedule" id="fixtures" aria-labelledby="football-schedule-title">
    <div className="football-schedule-head">
      <button type="button" className="football-back" onClick={onBack}><ChevronLeft size={15} aria-hidden="true"/>축구</button>
      <h2 id="football-schedule-title">전체 일정 <span className="football-count">{shown.length}</span></h2>
      <div className="football-segment" role="group" aria-label="대회">
        {([['all', '전체'], ['league', '프리미어리그'], ['cups', '컵·유럽']] as const).map(([value, label]) => <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
      </div>
    </div>
    {!shown.length && <p className="football-empty">표시할 경기가 없어요.</p>}
    {[...months].map(([month, list]) => <div key={month} className="football-month">
      <h3>{month.startsWith(String(thisYear)) ? month.replace(/^\d+년\s*/, '') : month}</h3>
      <ul>{list.map(match => <li key={match.id} data-cancelled={match.postponed === 'cancelled' || undefined}>
        <span className="football-day"><b>{dayOfMonth.format(new Date(match.kickOff)).replace(/일$/, '')}</b><small>{weekday.format(new Date(match.kickOff))}</small></span>
        <Crest name={opponent(match)}/>
        <span className="football-schedule-match"><strong>{clubName(opponent(match))}</strong>
          <small><time dateTime={match.kickOff}>{kickOffTime.format(new Date(match.kickOff))}</time> · {competitionName(match.competition)} · {venueSide(match)}{kickOffLabel(match) && ` · ${kickOffLabel(match)}`}</small></span>
        <CalendarButton match={match} {...actions}/>
      </li>)}</ul>
    </div>)}
  </section>;
}

function Sources({ data, busy, onRefresh }: { data?: FootballData; busy: boolean; onRefresh: () => void }) {
  const times = [data?.fixtures, data?.standings, data?.results].flatMap(source => source ? [{ stale: source.stale, checkedAt: source.checkedAt }] : []);
  const latest = times.length ? times.reduce((a, b) => Date.parse(a.checkedAt) > Date.parse(b.checkedAt) ? a : b) : undefined;
  return <div className="football-sources">
    <p>
      <a href={clubFixturesUrl} target="_blank" rel="noreferrer">맨시티 공식 일정</a> · <a href={leagueSource} target="_blank" rel="noreferrer">OpenLigaDB</a> · <a href={tableUrl} target="_blank" rel="noreferrer">공식 순위표</a> · <a href={crestSourceUrl} target="_blank" rel="noreferrer">로고 football-logos.cc</a> · <a href="https://www.espn.com/soccer/team/_/id/382" target="_blank" rel="noreferrer">경기 기록 ESPN</a>
      {latest && <span> · {times.some(source => source.stale) ? '마지막 조회' : '조회'} {checkedAt.format(new Date(latest.checkedAt))}</span>}
    </p>
    <button type="button" onClick={onRefresh} disabled={busy}><RefreshCw size={13} aria-hidden="true"/>{busy ? '조회 중' : '새로고침'}</button>
  </div>;
}

const hashFor = (tab: Tab, match?: { league: RecordLeague; id: string }, player?: string) =>
  tab === 'schedule' ? '#fixtures' : tab === 'match' && match ? `#match-${match.league}-${match.id}` : tab === 'squad' ? `#squad${player ? `-${player}` : ''}` : '';

export default function FootballHub({ saved, onSave }: FixtureActions) {
  const { data, busy, error, refresh } = useFootball('full');
  const records = useRecentResults();
  const squad = useSquad();
  const [tab, setTab] = useState<Tab>('overview');
  const [match, setMatch] = useState<{ league: RecordLeague; id: string }>();
  const [player, setPlayer] = useState<string>();
  const [tableOpen, setTableOpen] = useState(false);
  const [jump, setJump] = useState<string>();
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    const opened = /^match-([a-z._0-9]+)-(\d+)$/.exec(hash), squadHash = /^squad(?:-(\d+))?$/.exec(hash);
    if (hash === 'fixtures') setTab('schedule');
    if (opened && recordLeagues.includes(opened[1] as RecordLeague)) { setMatch({ league: opened[1] as RecordLeague, id: opened[2] }); setTab('match'); }
    if (squadHash) { setTab('squad'); setPlayer(squadHash[1]); }
    if (hash === 'standings') setTableOpen(true);
    if (hash === 'standings' || hash === 'results') setJump(hash);
  }, []);
  const ready = !!data?.standings?.items.length;
  // A link to #standings or #results scrolls there once the cards have data to show.
  useEffect(() => {
    if (!jump || !ready) return;
    requestAnimationFrame(() => document.getElementById(jump)?.scrollIntoView({ block: 'start' }));
    setJump(undefined);
  }, [jump, ready]);
  const go = (next: Tab, target?: { league: RecordLeague; id: string }, person?: string) => {
    setTab(next);
    setMatch(target);
    setPlayer(person);
    history.replaceState(null, '', hashFor(next, target, person) || window.location.pathname + window.location.search);
    window.scrollTo({ top: 0 });
  };
  const choosePlayer = (id?: string) => {
    setPlayer(id);
    history.replaceState(null, '', hashFor('squad', undefined, id));
  };
  const actions = { saved, onSave };
  const fixtures = (data?.fixtures?.items ?? []).filter(item => Date.parse(item.kickOff) >= Date.now() - 3 * 3_600_000);
  const next = fixtures.find(item => item.postponed !== 'cancelled');
  const later = fixtures.filter(item => item !== next);
  const table = data?.standings?.items ?? [];
  const results = data?.results?.items ?? [];
  const recent: RecordResult[] = records.data?.items ?? [];
  const players = squad.data?.items ?? [];
  useWarmMatches(tab === 'overview' ? recent : undefined);
  if (tab === 'match' && match) return <div className="football-hub">
    <MatchView key={match.id} league={match.league} id={match.id} fallback={recent.find(item => item.id === match.id)} onBack={() => go('overview')}/>
  </div>;
  if (tab === 'squad') return <div className="football-hub">
    <SquadView squad={players} selected={player} onSelect={choosePlayer} onBack={() => go('overview')} checkedAt={squad.data?.checkedAt}/>
  </div>;
  return <div className="football-hub">
    {error && <p role="status" className="football-empty">최신 데이터를 불러오지 못했어요.{data && ' 마지막 조회 내용을 표시해요.'}</p>}
    {tab === 'schedule' ? <Schedule matches={fixtures} actions={actions} onBack={() => go('overview')}/> : <>
      <div className="football-top">
        <NextMatch match={next} busy={busy} loaded={!!data?.fixtures} actions={actions}/>
        <SeasonCard table={table} results={results} stale={!!data?.standings?.stale || error}/>
      </div>
      <UpcomingRail matches={later.slice(0, 10)} total={later.length} actions={actions} onAll={() => go('schedule')}/>
      <div className="football-bottom">
        {table.length ? <StandingsCard table={table} season={data?.season ?? new Date().getFullYear()} expanded={tableOpen} onToggle={() => setTableOpen(open => !open)}/>
          : <section className="hub-summary-card football-standings" id="standings"><p className="football-empty">{busy ? '순위를 불러오는 중이에요.' : '순위를 불러오지 못했어요.'}</p></section>}
        {recent.length ? <RecentResults results={recent} onOpen={item => go('match', { league: item.league, id: item.id })}/> : <ResultsCard results={results}/>}
      </div>
      <SquadRail squad={players} onAll={() => go('squad')} onPlayer={item => go('squad', undefined, item.id)}/>
    </>}
    <Sources data={data} busy={busy} onRefresh={refresh}/>
  </div>;
}
