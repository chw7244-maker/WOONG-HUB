'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDownUp, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { clubName } from '@/lib/football';
import {
  cityEspnId, cityHome, cityScore, leagueName, leagueShort, nationName, pitchRows, playerName, playerShort, positionName, recordLeagues, totals,
  type GameLogEntry, type MatchEvent, type MatchRecord, type MatchSide, type RecordLeague, type RecordResult, type Snapshot, type SquadPlayer,
} from '@/lib/football-records';
import { useRail } from './football-rail';

const storageKey = (name: string) => `woong-hub.football-records.v1.${name}`;
const refreshEvery = 15 * 60 * 1000;
const day = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric' });
const full = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const checked = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dotDay = (iso: string) => day.format(new Date(iso)).replace(/\.\s?/g, '.').replace(/\.$/, '');

function readStored<T>(name: string): T | undefined {
  try { return JSON.parse(localStorage.getItem(storageKey(name)) ?? 'null') ?? undefined; } catch { return undefined; }
}
function store(name: string, value: unknown) {
  try { localStorage.setItem(storageKey(name), JSON.stringify(value)); } catch { /* A full storage only means the next visit asks again. */ }
}

/**
 * Shows the last saved answer at once and asks the server again in the background. The server keeps its own
 * snapshot, so a source that is down still answers with the last numbers; this copy covers the time the page waits.
 */
export function useStoredRecord<T>(name: string | null, url: string | null) {
  const [state, setState] = useState<{ name: string | null; data?: T }>(() => ({ name, data: name ? readStored<T>(name) : undefined }));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!name || !url) return;
    setState(current => current.name === name ? current : { name, data: readStored<T>(name) });
    const controller = new AbortController();
    const load = async () => {
      if (document.visibilityState === 'hidden') return;
      setBusy(true);
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error('records_unavailable');
        const value: T = await response.json();
        if (controller.signal.aborted) return;
        store(name, value);
        setState({ name, data: value });
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    };
    void load();
    const timer = setInterval(load, refreshEvery);
    return () => { controller.abort(); clearInterval(timer); };
  }, [name, url]);
  return { data: state.name === name ? state.data : undefined, busy, failed };
}

export const useRecentResults = () => useStoredRecord<Snapshot<RecordResult>>('results', '/api/football/records?view=results');
export const useSquad = () => useStoredRecord<Snapshot<SquadPlayer>>('squad', '/api/football/records?view=squad');

/** Opening a result page warms the saved copies of the other recent matches, so each opens without waiting. */
export function useWarmMatches(results: RecordResult[] | undefined) {
  useEffect(() => {
    if (!results?.length) return;
    const timer = setTimeout(() => {
      for (const match of results.slice(0, 6)) {
        const name = `match-${match.id}`;
        if (readStored<MatchRecord>(name)?.completed) continue;
        fetch(`/api/football/records?view=match&league=${match.league}&id=${match.id}`).then(response => response.ok ? response.json() : null)
          .then(value => { if (value?.id) store(name, value); }).catch(() => {});
      }
    }, 1500);
    return () => clearTimeout(timer);
  }, [results]);
}

export function TeamLogo({ id, name, size }: { id: string; name: string; size?: 'xl' }) {
  const [failed, setFailed] = useState(false);
  return <span className={`fb-logo${size ? ` ${size}` : ''}`} aria-hidden="true">
    {failed ? <b>{clubName(name).slice(0, 2)}</b> : <img src={`/api/football/image?logo=${id}`} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)}/>}
  </span>;
}

function Face({ player, size, number = false }: { player: Pick<SquadPlayer, 'photo' | 'jersey'>; size?: 'big' | 'small'; number?: boolean }) {
  const [failed, setFailed] = useState(false);
  return <span className={`fb-face${size ? ` ${size}` : ''}`} aria-hidden="true">
    {player.photo && !failed ? <img src={`/api/football/image?photo=${player.photo}`} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)}/>
      : <span className="fb-noface">{player.jersey}</span>}
    {number && <b>{player.jersey}</b>}
  </span>;
}

const Ball = () => <svg className="fb-ev ball" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m12 7 4 3-1.5 5h-5L8 10z"/></svg>;

export function RecentResults({ results, onOpen, note }: { results: RecordResult[]; onOpen: (match: RecordResult) => void; note?: string }) {
  return <section className="hub-summary-card football-results" id="results" aria-labelledby="football-results-title">
    <div className="football-head"><h2 id="football-results-title">최근 결과</h2><small>{note ?? '모든 대회'}</small></div>
    {results.length ? <ul className="fb-results">{results.slice(0, 6).map(match => {
      const { ours, theirs, result } = cityScore(match);
      const other = cityHome(match) ? match.away : match.home;
      return <li key={match.id}><button type="button" onClick={() => onOpen(match)} aria-label={`${clubName(other.name)}전 경기 기록, 맨시티 ${ours} 대 ${theirs}`}>
        <span className="football-result-badge" data-result={result}>{result}</span>
        <TeamLogo id={other.id} name={other.name}/>
        <span className="football-result-opponent"><strong>{clubName(other.name)}</strong><small><time dateTime={match.kickOff}>{dotDay(match.kickOff)}</time> · {leagueName[match.league]} · {cityHome(match) ? '홈' : '원정'}</small></span>
        <b className="football-result-score">{ours} : {theirs}{match.shootout && <small> (PK)</small>}</b>
        <ChevronRight className="fb-go" size={16} aria-hidden="true"/>
      </button></li>;
    })}</ul> : <p className="football-empty">표시할 결과가 없어요.</p>}
  </section>;
}

function RailArrows({ edges, move, labels }: { edges: { start: boolean; end: boolean }; move: (direction: number) => void; labels: [string, string] }) {
  if (edges.start && edges.end) return null;
  return <span className="football-rail-arrows">
    <button type="button" aria-label={labels[0]} disabled={edges.start} onClick={() => move(-1)}><ChevronLeft size={17} aria-hidden="true"/></button>
    <button type="button" aria-label={labels[1]} disabled={edges.end} onClick={() => move(1)}><ChevronRight size={17} aria-hidden="true"/></button>
  </span>;
}
export { RailArrows };

export function SquadRail({ squad, onAll, onPlayer }: { squad: SquadPlayer[]; onAll: () => void; onPlayer: (player: SquadPlayer) => void }) {
  const ranked = useMemo(() => [...squad].sort((a, b) => {
    const ta = totals(a), tb = totals(b);
    return tb.totalGoals + tb.goalAssists - ta.totalGoals - ta.goalAssists || tb.appearances - ta.appearances;
  }).slice(0, 12), [squad]);
  const { edges, move, railProps } = useRail<HTMLUListElement>(ranked.length);
  if (!squad.length) return null;
  return <section className="football-rail-section fb-squad-rail" aria-labelledby="football-squad-title">
    <div className="football-head">
      <h2 id="football-squad-title">선수단 <span className="football-count">{squad.length}</span></h2>
      <div className="football-rail-tools">
        <RailArrows edges={edges} move={move} labels={['이전 선수', '다음 선수']}/>
        <button type="button" className="football-more" onClick={onAll}>선수단 전체<ChevronRight size={15} aria-hidden="true"/></button>
      </div>
    </div>
    <ul className="football-rail fb-people" {...railProps}>{ranked.map(player => {
      const sum = totals(player);
      return <li key={player.id}><button type="button" className="fb-person" onClick={() => onPlayer(player)}>
        <Face player={player} number/>
        <strong>{playerName(player.name)}</strong><small>{positionName[player.position]}</small>
        <span className="fb-mini-stats"><span><b>{sum.totalGoals}</b>골</span><span><b>{sum.goalAssists}</b>도움</span><span><b>{sum.appearances}</b>경기</span></span>
      </button></li>;
    })}</ul>
  </section>;
}

function BackButton({ onBack }: { onBack: () => void }) {
  return <button type="button" className="fb-back" onClick={onBack} aria-label="축구로 돌아가기" title="축구"><ChevronLeft size={17} aria-hidden="true"/></button>;
}

function EventLine({ event }: { event: MatchEvent }) {
  const [first, second] = event.players;
  let icon = <Ball/>, main = first ? playerName(first.name) : '', sub = '';
  if (event.kind === 'yellow' || event.kind === 'red') icon = <i className={`fb-ev card ${event.kind === 'red' ? 'r' : 'y'}`}/>;
  else if (event.kind === 'sub') { icon = <ArrowDownUp className="fb-ev sub" size={15} aria-hidden="true"/>; main = first ? playerShort(first.name) : ''; sub = second ? `${playerShort(second.name)} OUT` : ''; }
  else sub = event.kind === 'own-goal' ? '자책골' : second ? `도움 ${playerShort(second.name)}` : event.penalty ? '페널티킥' : event.header ? '헤더' : '';
  return <li className={`${event.side === 'home' ? 'h' : 'a'}${event.kind === 'goal' || event.kind === 'own-goal' ? ' goal' : ''}`}>
    <span className="fb-side">{icon}<span><strong>{main}{event.kind === 'sub' && <span className="in"> IN</span>}</strong>{sub && <small>{sub}</small>}</span></span>
    <time>{event.minute}</time>
  </li>;
}

function Pitch({ side, events }: { side: MatchSide; events: MatchEvent[] }) {
  const rows = pitchRows(side.lineup, side.formation);
  const scored = new Set(events.filter(event => event.kind === 'goal').map(event => event.players[0]?.id));
  const booked = new Set(events.filter(event => event.kind === 'yellow').map(event => event.players[0]?.id));
  const sentOff = new Set(events.filter(event => event.kind === 'red').map(event => event.players[0]?.id));
  const off = new Map(events.filter(event => event.kind === 'sub' && event.players[1]).map(event => [event.players[1].id, event.minute]));
  if (!rows.length) return <p className="football-empty">라인업이 아직 없어요.</p>;
  return <div className="fb-pitch" role="img" aria-label={`${clubName(side.name)} 선발 ${side.formation}`}>
    <i className="fb-line half"/><i className="fb-line circle"/><i className="fb-line box top"/><i className="fb-line box bottom"/>
    {rows.map((row, index) => <div key={index} className="fb-prow">{row.map(player => <span key={player.id} className="fb-pl">
      <span className="fb-dot" data-city={side.id === cityEspnId || undefined}>{player.jersey}
        {scored.has(player.id) && <em className="g"><Ball/></em>}{booked.has(player.id) && <em className="y"/>}{sentOff.has(player.id) && <em className="r"/>}
        {off.has(player.id) && <em className="s">{off.get(player.id)}</em>}
      </span><small>{playerShort(player.name)}</small>
    </span>)}</div>)}
  </div>;
}

const statRows: [string, (side: MatchSide) => number, (value: number) => string][] = [
  ['점유율', side => side.stats.possessionPct ?? 0, value => `${Math.round(value)}%`],
  ['슈팅', side => side.stats.totalShots ?? 0, String],
  ['유효 슈팅', side => side.stats.shotsOnTarget ?? 0, String],
  ['패스 성공률', side => side.stats.totalPasses ? Math.round((side.stats.accuratePasses ?? 0) / side.stats.totalPasses * 100) : 0, value => `${value}%`],
  ['코너킥', side => side.stats.wonCorners ?? 0, String],
  ['선방', side => side.stats.saves ?? 0, String],
  ['파울', side => side.stats.foulsCommitted ?? 0, String],
  ['경고', side => side.stats.yellowCards ?? 0, String],
];

type Pane = 'flow' | 'lineup' | 'stats';
export function MatchView({ league, id, fallback, onBack }: { league: RecordLeague; id: string; fallback?: RecordResult; onBack: () => void }) {
  const { data, busy, failed } = useStoredRecord<MatchRecord>(`match-${id}`, `/api/football/records?view=match&league=${league}&id=${id}`);
  const [pane, setPane] = useState<Pane>('flow');
  const [shown, setShown] = useState<'home' | 'away'>();
  const head = data ?? fallback;
  if (!head) return <section className="hub-summary-card fb-match-hero"><div className="football-hero-top"><BackButton onBack={onBack}/></div>
    <p className="football-empty" role="status">{busy || !failed ? '경기 기록을 불러오는 중이에요.' : '경기 기록을 불러오지 못했어요.'}</p></section>;
  const { ours, theirs, result } = cityScore(head);
  const cityIsHome = cityHome(head);
  const lineupSide = shown ?? (cityIsHome ? 'home' : 'away');
  const goals = (side: 'home' | 'away') => data?.events.filter(event => event.side === side && (event.kind === 'goal' || event.kind === 'own-goal'))
    .map(event => `${playerShort(event.players[0]?.name ?? '')} ${event.minute}${event.kind === 'own-goal' ? '(자책)' : ''}`).join(' · ') ?? '';
  const homeName = clubName(head.home.name), awayName = clubName(head.away.name);
  return <div className="fb-match" data-pane={pane}>
    <section className="hub-summary-card fb-match-hero" aria-labelledby="fb-match-title">
      <div className="football-hero-top">
        <BackButton onBack={onBack}/>
        <span className="football-tag">{leagueName[head.league]}</span>
        <span className="football-tag soft">{cityIsHome ? '홈' : '원정'}</span>
        <h2 id="fb-match-title">{data && !data.completed ? data.status : '경기 종료'} · {full.format(new Date(head.kickOff))}{data?.venue && ` · ${data.venue}`}</h2>
      </div>
      <div className="fb-score" aria-label={`${homeName} ${head.home.score} 대 ${head.away.score} ${awayName}, 맨시티 ${result}`}>
        <div className="football-hero-team"><TeamLogo id={head.home.id} name={head.home.name} size="xl"/><strong>{homeName}</strong></div>
        <div className="fb-score-mid"><small className="fb-res" data-result={result}>{result}</small>
          <b className={cityIsHome ? 'me' : undefined}>{head.home.score}</b><span>:</span><b className={cityIsHome ? undefined : 'me'}>{head.away.score}</b></div>
        <div className="football-hero-team"><TeamLogo id={head.away.id} name={head.away.name} size="xl"/><strong>{awayName}</strong></div>
      </div>
      {data && <p className="fb-scorers"><span>{goals('home')}</span>{(ours || theirs) ? <Ball/> : <i/>}<span>{goals('away')}</span></p>}
    </section>
    <div className="football-segment fb-mseg" role="group" aria-label="경기 기록 보기">
      {([['flow', '경기 흐름'], ['lineup', '라인업'], ['stats', '통계']] as const).map(([value, label]) => <button type="button" key={value} aria-pressed={pane === value} onClick={() => setPane(value)}>{label}</button>)}
    </div>
    {data ? <div className="fb-match-grid">
      <section className="hub-summary-card fb-pane" data-pane="flow" aria-labelledby="fb-flow-title">
        <div className="football-head"><h2 id="fb-flow-title">경기 흐름</h2><small>골 · 카드 · 교체</small></div>
        {data.events.length ? <ol className="fb-timeline">{data.events.map((event, index) => <EventLine key={index} event={event}/>)}</ol> : <p className="football-empty">기록된 장면이 없어요.</p>}
      </section>
      <section className="hub-summary-card fb-pane" data-pane="lineup" aria-labelledby="fb-lineup-title">
        <div className="football-head"><h2 id="fb-lineup-title">{clubName(data[lineupSide].name)} 선발</h2>
          <span className="football-segment" role="group" aria-label="팀">{(cityIsHome ? ['home', 'away'] as const : ['away', 'home'] as const).map(side =>
            <button type="button" key={side} aria-pressed={lineupSide === side} onClick={() => setShown(side)}>{clubName(data[side].name)}</button>)}</span>
        </div>
        {data[lineupSide].formation && <p className="fb-formation">{data[lineupSide].formation}</p>}
        <Pitch side={data[lineupSide]} events={data.events.filter(event => event.side === lineupSide)}/>
        {data[lineupSide].lineup.some(player => player.subbedIn) && <div className="fb-bench"><small>교체 투입</small><ul>
          {data[lineupSide].lineup.filter(player => player.subbedIn).map(player => <li key={player.id}><b data-city={data[lineupSide].id === cityEspnId || undefined}>{player.jersey}</b>{playerName(player.name)}</li>)}
        </ul></div>}
      </section>
      <section className="hub-summary-card fb-pane" data-pane="stats" aria-labelledby="fb-stats-title">
        <div className="football-head"><h2 id="fb-stats-title">경기 통계</h2><span className="fb-legend"><i data-city={cityIsHome || undefined}/>{homeName}<i data-city={!cityIsHome || undefined}/>{awayName}</span></div>
        <ul className="fb-stats">{statRows.map(([label, read, format]) => {
          const a = read(data.home), b = read(data.away), sum = a + b || 1;
          return <li key={label}>
            <span className={a > b ? 'lead' : undefined}>{format(a)}</span>
            <div><small>{label}</small><span className="fb-bars"><i data-city={cityIsHome || undefined} style={{ width: `${a / sum * 100}%` }}/><i data-city={!cityIsHome || undefined} style={{ width: `${b / sum * 100}%` }}/></span></div>
            <span className={b > a ? 'lead' : undefined}>{format(b)}</span>
          </li>;
        })}</ul>
      </section>
    </div> : <p className="football-empty" role="status">{failed ? '경기 기록을 불러오지 못했어요.' : '경기 기록을 불러오는 중이에요.'}</p>}
    <div className="football-sources"><p><a href={`https://www.espn.com/soccer/match/_/gameId/${id}`} target="_blank" rel="noreferrer">경기 기록 ESPN</a>
      {data?.checkedAt && <span> · {data.stale ? '마지막 조회' : '조회'} {checked.format(new Date(data.checkedAt))}</span>}</p></div>
  </div>;
}

type PositionFilter = 'all' | SquadPlayer['position'];
function PlayerPanel({ player, onClose }: { player: SquadPlayer; onClose: () => void }) {
  const played = recordLeagues.filter(league => player.stats[league]?.appearances);
  const [league, setLeague] = useState<RecordLeague | 'all'>('all');
  const logLeague = league === 'all' ? (played.includes('eng.1') ? 'eng.1' : played[0] ?? 'eng.1') : league;
  const { data: log, busy } = useStoredRecord<Snapshot<GameLogEntry>>(`player-${logLeague}-${player.id}`, `/api/football/records?view=player&league=${logLeague}&id=${player.id}`);
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);
  const sum = totals(player, league);
  const keeper = player.position === 'G';
  const tiles: [string, ReactNode][] = keeper
    ? [['출전', sum.appearances], ['선방', sum.saves], ['실점', sum.goalsConceded], ['골', sum.totalGoals], ['도움', sum.goalAssists], ['경고', sum.yellowCards]]
    : [['출전', sum.appearances], ['골', sum.totalGoals], ['도움', sum.goalAssists], ['슈팅', <>{sum.totalShots}<small>/{sum.shotsOnTarget} 유효</small></>], ['경고', sum.yellowCards], ['파울', sum.foulsCommitted]];
  return <>
    <div className="fb-sheet-backdrop" onClick={onClose} aria-hidden="true"/>
    <aside className="hub-summary-card fb-player" aria-labelledby="fb-player-title">
      <button type="button" className="fb-close" aria-label="선수 기록 닫기" onClick={onClose}><X size={16} aria-hidden="true"/></button>
      <div className="fb-player-top"><Face player={player} size="big"/><div>
        <span className="fb-num big">{player.jersey}</span><h2 id="fb-player-title">{playerName(player.name)}</h2>
        <small>{[positionName[player.position], player.nationality && nationName(player.nationality), player.age && `${player.age}세`, player.injured && '부상'].filter(Boolean).join(' · ')}</small>
      </div></div>
      {played.length > 1 && <span className="football-segment fb-comp" role="group" aria-label="대회">
        {(['all', ...played] as const).map(value => <button type="button" key={value} aria-pressed={league === value} onClick={() => setLeague(value)}>{value === 'all' ? '전체' : leagueShort[value]}</button>)}
      </span>}
      <dl className="fb-tiles">{tiles.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <div className="football-head fb-recent"><h2>최근 경기</h2><small>{leagueName[logLeague]}</small></div>
      {log?.items.length ? <ul className="fb-games">{log.items.map(game => {
        const result = game.result === 'W' ? '승' : game.result === 'L' ? '패' : '무';
        return <li key={game.id}>
          <span className="football-result-badge" data-result={result}>{result}</span>
          <TeamLogo id={game.opponent.id} name={game.opponent.name}/>
          <span className="football-result-opponent"><strong>{clubName(game.opponent.name)}</strong><small>{dotDay(game.kickOff)} · {game.home ? '홈' : '원정'} · {game.score.replace('-', ' : ')}</small></span>
          <span className="fb-gstat">{game.stats.goals > 0 && <b>{game.stats.goals}골</b>}{game.stats.assists > 0 && <b>{game.stats.assists}도움</b>}{!keeper && <small>슈팅 {game.stats.shots}</small>}</span>
        </li>;
      })}</ul> : <p className="football-empty">{busy && !log ? '경기 기록을 불러오는 중이에요.' : '이 대회에서 뛴 경기가 없어요.'}</p>}
    </aside>
  </>;
}

export function SquadView({ squad, selected, onSelect, onBack, checkedAt }: { squad: SquadPlayer[]; selected?: string; onSelect: (id?: string) => void; onBack: () => void; checkedAt?: string }) {
  const [filter, setFilter] = useState<PositionFilter>('all');
  const player = squad.find(item => item.id === selected);
  const groups = (['G', 'D', 'M', 'F'] as const).filter(position => filter === 'all' || filter === position)
    .map(position => ({ position, players: squad.filter(item => item.position === position).sort((a, b) => totals(b).appearances - totals(a).appearances) }));
  return <div className="fb-squad" data-open={player ? true : undefined}>
    <div className="fb-squad-main">
      <div className="football-schedule-head">
        <BackButton onBack={onBack}/>
        <h2>선수단 <span className="football-count">{squad.length}</span></h2>
        <div className="football-segment" role="group" aria-label="포지션">
          {([['all', '전체'], ['G', '골키퍼'], ['D', '수비수'], ['M', '미드필더'], ['F', '공격수']] as const).map(([value, label]) => <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
        </div>
      </div>
      {!squad.length && <p className="football-empty" role="status">선수단을 불러오는 중이에요.</p>}
      {groups.map(({ position, players }) => <div key={position} className="fb-group">
        <h3>{positionName[position]} <span>{players.length}</span></h3>
        <ul className="fb-pgrid">{players.map(item => {
          const sum = totals(item);
          return <li key={item.id}><button type="button" className="fb-pcard" aria-pressed={item.id === selected} data-quiet={!sum.appearances || undefined} onClick={() => onSelect(item.id === selected ? undefined : item.id)}>
            <Face player={item}/>
            <span className="fb-pinfo"><span className="fb-num">{item.jersey}</span><strong>{playerName(item.name)}</strong>
              <small>{sum.appearances}경기{item.position === 'G' ? ` · 선방 ${sum.saves}` : ` · ${sum.totalGoals}골 ${sum.goalAssists}도움`}</small></span>
          </button></li>;
        })}</ul>
      </div>)}
      <div className="football-sources"><p><a href="https://www.espn.com/soccer/team/squad/_/id/382" target="_blank" rel="noreferrer">선수 기록 ESPN</a> · <a href="https://fantasy.premierleague.com/" target="_blank" rel="noreferrer">사진 Premier League</a>
        {checkedAt && <span> · 조회 {checked.format(new Date(checkedAt))}</span>}</p></div>
    </div>
    {player && <PlayerPanel key={player.id} player={player} onClose={() => onSelect(undefined)}/>}
  </div>;
}
