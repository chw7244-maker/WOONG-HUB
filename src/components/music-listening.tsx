'use client';
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Clock3, ListPlus, Music2, Play, RefreshCw, Trash2, Upload } from 'lucide-react';
import { listeningMixes, peakHours, summaryFromFiles, validateSummary, type ListeningMix, type ListeningSummary, type SummaryTrack, type YearSummary } from '@/lib/listening-history';
import MusicMixPlaylist from './music-mix-playlist';
import { useRail } from './football-rail';
import { RailArrows } from './football-records';

const days = ['월', '화', '수', '목', '금', '토', '일'];
const number = new Intl.NumberFormat('ko-KR');
const kstToday = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const cleanTitle = (title: string) => title.replace(/\s*\((?:feat|prod)[^)]*\)/gi, '').trim() || title;
const trackUrl = (t: SummaryTrack) => t[2] ? `https://open.spotify.com/track/${t[2]}` : `https://open.spotify.com/search/${encodeURIComponent(`${t[0]} ${t[1]}`)}`;

/** Track cover through the worker. A failed load (Spotify busy) tries twice more, a little later, before showing the note icon. */
function coverSrc(id: string, attempt = 0) { return `/api/music/history/cover?track=${id}${attempt ? `&retry=${attempt}` : ''}`; }
function Cover({ track, round }: { track?: SummaryTrack; round?: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const id = track?.[2];
  return <span className={`lx-cover${round ? ' round' : ''}`}>
    <Music2 size={16} aria-hidden="true"/>
    {id && !failed && !waiting && <img key={attempt} src={coverSrc(id, attempt)} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false}
      onError={() => { if (attempt >= 2) setFailed(true); else { setWaiting(true); timer.current = setTimeout(() => { setWaiting(false); setAttempt(attempt + 1); }, 1200 * (attempt + 1)); } }}/>}
  </span>;
}

/** Weekday × hour minutes as a single-hue heat grid. Phones get two-hour columns so each cell stays tappable. */
function Heat({ heat, label }: { heat: number[][]; label: string }) {
  const pairs = heat.map(row => Array.from({ length: 12 }, (_, i) => row[2 * i] + row[2 * i + 1]));
  const grid = (rows: number[][], step: number, className: string) => {
    const max = Math.max(1, ...rows.flat());
    const shade = (v: number) => v / max < .04 ? undefined : { background: `color-mix(in oklab, var(--accent) ${Math.round(12 + v / max * 88)}%, var(--panel-soft))` };
    return <div className={`lx-heat ${className}`} style={{ gridTemplateColumns: `22px repeat(${rows[0].length}, minmax(0, 1fr))` }} aria-hidden="true">
      <span/>{rows[0].map((_, i) => <span key={i}>{(i * step) % 6 === 0 ? i * step : ''}</span>)}
      {rows.map((row, d) => [<span key={`d${d}`} className="lx-heat-day">{days[d]}</span>,
        ...row.map((v, i) => <i key={`${d}-${i}`} style={shade(v)} title={`${days[d]} ${i * step}시${step > 1 ? `~${i * step + step}시` : ''} · ${v >= 60 ? `${Math.round(v / 6) / 10}시간` : `${v}분`}`}/>)])}
    </div>;
  };
  return <figure className="lx-heat-figure" aria-label={label}>
    {grid(heat, 1, 'lx-heat-24')}{grid(pairs, 2, 'lx-heat-12')}
    <figcaption className="lx-legend">적게{[.05, .3, .55, .8, 1].map(p => <i key={p} style={{ background: `color-mix(in oklab, var(--accent) ${Math.round(12 + p * 88)}%, var(--panel-soft))` }}/>)}많이</figcaption>
  </figure>;
}

function Wrapped({ id, year, summary, previous, latest }: { id: string; year: YearSummary; summary: ListeningSummary; previous?: YearSummary; latest: boolean }) {
  const top = summary.tracks[year.topTracks[0]?.[0]];
  const artist = year.topArtists[0];
  const diff = previous ? Math.round(year.hours - previous.hours) : null;
  const kicker = id === 'all' ? `${summary.first.slice(0, 4)}년 ${Number(summary.first.slice(5, 7))}월부터` : latest ? `${id}년 · ${Number(year.lastDay.slice(5, 7))}월 ${Number(year.lastDay.slice(8))}일까지` : `${id}년`;
  return <section className="lx-wrap lx-c4" aria-label={`${id === 'all' ? '전체' : id + '년'} 결산`}>
    <div className="lx-wrap-bg" aria-hidden="true" style={top?.[2] ? { backgroundImage: `url("/api/music/history/cover?track=${top[2]}")` } : undefined}/>
    <div className="lx-wrap-top">
      <div><div className="lx-kicker">{kicker}</div><div className="lx-big">{number.format(Math.round(year.hours))}<small>시간</small></div>
        <div className="lx-sub">하루 평균 {Math.round(year.hours * 60 / year.days)}분{diff !== null && diff !== 0 ? ` · 작년보다 ${Math.abs(diff)}시간 ${diff > 0 ? '더' : '덜'} 들었어요` : ''}</div></div>
      <span className="lx-badge"><i/>Spotify 기록</span>
    </div>
    <div className="lx-stats">
      <div><span>재생한 곡</span><strong>{number.format(year.plays)}<small>회</small></strong></div>
      <div><span>들은 곡</span><strong>{number.format(year.uniqueTracks)}<small>곡</small></strong></div>
      <div><span>처음 만난 곡</span><strong>{number.format(year.newTracks)}<small>곡</small></strong></div>
    </div>
    {artist && <div className="lx-top1"><Cover track={summary.tracks[artist[2]]} round/><div><span>{id === 'all' ? '가장 오래 들은 아티스트' : '올해의 아티스트'}</span><strong>{artist[0]}</strong></div><em>{artist[1]}시간</em></div>}
    {top && <a className="lx-top1" href={trackUrl(top)} target="_blank" rel="noreferrer"><Cover track={top}/><div><span>{id === 'all' ? '가장 많이 들은 노래' : '올해의 노래'}</span><strong>{top[0]} · {top[1]}</strong></div><em>{year.topTracks[0][1]}회</em></a>}
  </section>;
}

type Forgotten = { track: SummaryTrack; plays: number; peak: number; last: string };
/** 잊고 지낸 노래: a sideways rail you can drag with the mouse or step with the arrows (same rail as the football tab). */
function ForgottenRail({ forgotten, action }: { forgotten: Forgotten[]; action: ReactNode }) {
  const { edges, move, railProps } = useRail<HTMLDivElement>(forgotten.length);
  return <section className="lx-glass lx-c7"><div className="lx-h"><h3>잊고 지낸 노래</h3><div className="mx-hr"><small>자주 들었지만 1년 넘게 안 들은 곡</small>
    {forgotten.length > 0 && <RailArrows edges={edges} move={move} labels={['이전 노래', '다음 노래']}/>}{action}</div></div>
    {forgotten.length ? <>
      <div className="lx-rail" {...railProps}>{forgotten.map(({ track, plays, peak }) => <a key={track[0] + track[1]} href={trackUrl(track)} target="_blank" rel="noreferrer" draggable={false}>
        <Cover track={track}/><strong>{cleanTitle(track[0])}</strong><small>{track[1]}<br/>{peak}년 · {plays}회 재생</small></a>)}</div>
      <div className="lx-railfoot"><small>마지막으로 들은 지 1년이 넘은 {forgotten.length}곡</small></div>
    </> : <p className="lx-quiet">아직 잊힌 노래가 없어요.</p>}
  </section>;
}

export default function MusicListening() {
  const [summary, setSummary] = useState<ListeningSummary | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'reading' | 'saving' | 'error'>('loading');
  const [message, setMessage] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [mix, setMix] = useState<ListeningMix | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/music/history', { signal: controller.signal, cache: 'no-store' })
      .then(r => r.ok ? r.json() : Promise.reject(new Error()))
      .then(body => { setSummary(body.summary ? validateSummary(body.summary) : null); setState('ready'); })
      .catch(() => { if (!controller.signal.aborted) { setState('error'); setMessage('청취 기록을 불러오지 못했어요.'); } });
    return () => controller.abort();
  }, []);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    if (!files.length) return;
    setMessage(''); setState('reading');
    try {
      const next = await summaryFromFiles(files);
      setState('saving');
      const response = await fetch('/api/music/history', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
      if (!response.ok) throw new Error(response.status === 413 ? '요약이 너무 커서 저장하지 못했어요.' : '요약을 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
      setSummary(next); setPicked(null); setState('ready');
    } catch (e) {
      setState('ready'); setMessage(e instanceof Error ? e.message : '파일을 읽지 못했어요.');
    }
  }

  async function remove() {
    if (!window.confirm('저장한 청취 결산을 지울까요? 같은 zip을 다시 올리면 언제든 되살릴 수 있어요.')) return;
    const response = await fetch('/api/music/history', { method: 'DELETE' });
    if (response.ok) { setSummary(null); setPicked(null); } else setMessage('지우지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }

  const busy = state === 'reading' || state === 'saving';
  const fileInput = <input ref={input} type="file" accept=".zip,.json,application/zip,application/json" multiple hidden onChange={upload}/>;
  const uploadButton = (label: string, Icon = Upload) => <button type="button" className="lx-pill" disabled={busy} onClick={() => input.current?.click()}>
    <Icon size={15} aria-hidden="true" className={busy ? 'spinning' : ''}/>{state === 'reading' ? '기록 읽는 중' : state === 'saving' ? '저장하는 중' : label}</button>;

  if (state === 'loading') return <div className="lx-empty lx-glass" role="status">청취 기록을 불러오는 중이에요.</div>;
  if (!summary) return <section className="lx-empty lx-glass">
    {fileInput}
    <span className="lx-empty-icon"><Clock3 size={24} aria-hidden="true"/></span>
    <h2>스포티파이 재생 기록으로 결산 만들기</h2>
    <p>스포티파이 계정 설정의 <b>개인정보 보호 → 데이터 다운로드</b>에서 <b>확장 재생 기록</b>을 요청해 받은 zip을 올려 주세요.
      파일은 이 브라우저 안에서만 읽고, 곡·아티스트별 횟수와 시간대 표 같은 요약만 저장해요.</p>
    {uploadButton('zip 파일 올리기')}
    {message && <p className="lx-error" role="alert">{message}</p>}
  </section>;

  const years = Object.keys(summary.years);
  const latestYear = years[years.length - 1];
  const id = picked && (picked === 'all' || summary.years[picked]) ? picked : latestYear;
  const year = id === 'all' ? summary.all : summary.years[id];
  const previous = id === 'all' ? undefined : summary.years[String(Number(id) - 1)];
  const peaks = peakHours(year.heat);
  const maxArtist = Math.max(...year.topArtists.map(a => a[1]), 1);
  const yearTops = years.map(y => [y, summary.years[y].topArtists[0]] as const);
  const maxHours = Math.max(...years.map(y => summary.years[y].hours), 1);
  const today = kstToday(), thisYear = Number(today.slice(0, 4));
  const memories = (summary.days[today.slice(5)] ?? []).filter(([y]) => y < thisYear).sort((a, b) => b[0] - a[0]).slice(0, 4);
  const mixes = listeningMixes(summary, today, id);
  const mixButton = (key: string) => { const m = mixes.find(x => x.key === key); return m && <button type="button" className="mx-ib" aria-label={`${m.title} 플레이리스트로 만들기`} title="플레이리스트로 만들기" onClick={() => setMix(m)}><ListPlus size={16} aria-hidden="true"/></button>; };
  const forgotten = summary.forgotten.map(([i, plays, peak, last]) => ({ track: summary.tracks[i], plays, peak, last }));

  return <div className="lx">
    {fileInput}
    <div className="lx-years" role="group" aria-label="결산 연도">
      {[...years, 'all'].map(y => <button key={y} type="button" className={y === id ? 'on' : ''} aria-pressed={y === id} onClick={() => setPicked(y)}>{y === 'all' ? '전체' : y}</button>)}
    </div>

    <h2 className="lx-sec"><b>1</b>{id === 'all' ? '전체 결산' : `${id}년 결산`}</h2>
    <Wrapped id={id} year={year} summary={summary} previous={previous} latest={id === latestYear}/>
    <section className="lx-glass lx-c4"><div className="lx-h"><h3>많이 들은 아티스트</h3><small>재생 시간</small></div>
      <ol className="lx-list art">{year.topArtists.slice(0, 5).map(([name, hours, track], i) => <li key={name}>
        <span className="lx-rank">{i + 1}</span><Cover track={summary.tracks[track]} round/>
        <div className="t"><strong>{name}</strong><span className="lx-bar"><i style={{ width: `${hours / maxArtist * 100}%` }}/></span></div>
        <span className="n">{hours}<small>시간</small></span></li>)}</ol>
    </section>
    <section className="lx-glass lx-c4"><div className="lx-h"><h3>많이 들은 노래</h3><div className="mx-hr"><small>30초 넘게 들은 횟수</small>{mixButton(id === 'all' ? 'all' : 'year')}</div></div>
      <ol className="lx-list">{year.topTracks.slice(0, 5).map(([i, plays], rank) => { const t = summary.tracks[i]; return <li key={i}>
        <span className="lx-rank">{rank + 1}</span><Cover track={t}/>
        <a className="t" href={trackUrl(t)} target="_blank" rel="noreferrer"><strong>{t[0]}</strong><small>{t[1]}</small></a>
        <span className="n">{plays}<small>회</small></span></li>; })}</ol>
    </section>

    <h2 className="lx-sec"><b>2</b>청취 패턴</h2>
    <section className="lx-glass lx-c7"><div className="lx-h"><h3>언제 들었을까</h3><small>요일 × 시간대 · {id === 'all' ? '전체' : `${id}년`}</small></div>
      <p className="lx-insight"><Clock3 size={18} aria-hidden="true"/><span>
        {peaks.weekday !== null && <>평일엔 <b>{peaks.weekday}시</b></>}{peaks.weekday !== null && peaks.weekend !== null && ', '}
        {peaks.weekend !== null && <>주말엔 <b>{peaks.weekend}시</b></>}에 가장 많이 들었어요. {peaks.quiet}~{(peaks.quiet + 3) % 24}시가 가장 조용해요.</span></p>
      <Heat heat={year.heat} label={`요일과 시간대별 청취 시간. 평일 ${peaks.weekday}시, 주말 ${peaks.weekend}시에 가장 많이 들음`}/>
    </section>
    <section className="lx-glass lx-c5"><div className="lx-h"><h3>해마다 바뀐 취향</h3><small>그해 가장 오래 들은 아티스트</small></div>
      <div className="lx-taste">{yearTops.map(([y, a]) => <button type="button" key={y} className={y === id ? 'on' : ''} onClick={() => setPicked(y)}>
        <b>{y}</b>{a && <Cover track={summary.tracks[a[2]]} round/>}<strong>{a?.[0] ?? '기록 없음'}</strong>{a && <small>{a[1]}시간</small>}</button>)}</div>
      <div className="lx-h lx-h-sub"><h3>연도별 청취 시간</h3><small>시간</small></div>
      <div className="lx-hours">{years.map(y => <div key={y} className={y === id ? 'on' : ''}><em>{Math.round(summary.years[y].hours)}</em><i style={{ height: `${summary.years[y].hours / maxHours * 72}px` }}/></div>)}</div>
      <div className="lx-hyears">{years.map(y => <span key={y}>{y}</span>)}</div>
    </section>

    <h2 className="lx-sec"><b>3</b>추억 소환</h2>
    <section className="lx-glass lx-c5"><div className="lx-h"><h3>N년 전 오늘</h3><div className="mx-hr"><small>{Number(today.slice(5, 7))}월 {Number(today.slice(8))}일</small>{mixButton('around')}</div></div>
      {memories.length ? <div className="lx-otd">{memories.map(([y, i]) => { const t = summary.tracks[i]; return <a key={y} href={trackUrl(t)} target="_blank" rel="noreferrer">
        <Cover track={t}/><div className="t"><b>{thisYear - y}년 전 · {y}</b><strong>{t[0]}</strong><small>{t[1]}</small></div><span className="lx-play"><Play size={14} fill="currentColor" aria-hidden="true"/></span></a>; })}</div>
        : <p className="lx-quiet">예전 오늘은 들은 노래가 없어요. 내일 다시 와 보세요.</p>}
    </section>
    <ForgottenRail forgotten={forgotten} action={mixButton('forgotten')}/>

    {mixes.length > 0 && <>
      <h2 className="lx-sec"><b>4</b>플레이리스트로 만들기</h2>
      <section className="lx-glass"><div className="lx-h"><h3>결산으로 바로 만드는 플레이리스트</h3><small>기록에 곡 정보가 있어 검색 없이 바로 담겨요</small></div>
        <div className="mx-grid">{mixes.map(m => <article key={m.key} className="mx-card">
          <div className="mx-stack" aria-hidden="true">{[m.tracks[1], m.tracks[2], m.tracks[0]].map((t, n) => t && <img key={n} src={`/api/music/history/cover?track=${summary.tracks[t.index][2]}`} alt="" loading="lazy" referrerPolicy="no-referrer"/>)}</div>
          <div className="mx-meta"><b>{m.kicker}</b><strong>{m.title}</strong><small>{m.sub}</small></div>
          <button type="button" className="mx-go" onClick={() => setMix(m)}><i/>Spotify에 만들기</button>
        </article>)}</div>
        <p className="mx-note"><i/>Spotify 계정의 내 라이브러리에 비공개 플레이리스트로 만들어요. 한 번에 25곡까지 담을 수 있어요.</p>
      </section>
    </>}

    <footer className="lx-foot">
      <p>{summary.first.slice(0, 4)}년 {Number(summary.first.slice(5, 7))}월부터 {summary.last.slice(0, 4)}년 {Number(summary.last.slice(5, 7))}월 {Number(summary.last.slice(8))}일까지 스포티파이 재생 기록 기준 · 총 {number.format(Math.round(summary.all.hours))}시간, {number.format(summary.all.uniqueTracks)}곡. 30초 미만 재생은 횟수에서 뺐어요.</p>
      <div>{uploadButton('새 기록 올리기', RefreshCw)}<button type="button" className="lx-pill quiet" onClick={() => void remove()}><Trash2 size={15} aria-hidden="true"/>지우기</button></div>
      {message && <p className="lx-error" role="alert">{message}</p>}
    </footer>
    {mix && <MusicMixPlaylist key={mix.key} mix={mix} summary={summary} onClose={() => setMix(null)}/>}
  </div>;
}
