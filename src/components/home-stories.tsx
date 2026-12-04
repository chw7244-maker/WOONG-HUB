'use client';

import Link from 'next/link';
import { BookOpen, ChevronRight, Plus } from 'lucide-react';
import { useState, useSyncExternalStore, type ComponentProps } from 'react';
import { clubName, matchStatusLabel, type Fixture } from '@/lib/football';
import { safeUrl, type Entry } from '@/lib/store';
import { isWatchEntry, watchCoverUrl, watchStatusLabels, watchTypes, type WatchType } from '@/lib/watch';
import { Crest, FixtureAction, type useFootball } from './football-hub';
import { useNews } from './use-news';
import { WatchDetails } from './watch-hub';

const desktopQuery = '(min-width: 901px)';
function subscribeDesktop(listener: () => void) {
  const query = window.matchMedia(desktopQuery);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
export function useHomeDesktop() {
  return useSyncExternalStore(subscribeDesktop, () => window.matchMedia(desktopQuery).matches, () => false);
}

const homeWorkTypes: readonly WatchType[] = ['webtoon', 'book', 'movie', 'tv', 'novel'];

function WorkCover({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  return <div className="today-work-cover">
    {src && !failed ? <img src={src} alt="" decoding="async" onError={() => setFailed(true)}/>
      : <span role="img" aria-label="표지 없음"><BookOpen size={24} aria-hidden="true"/></span>}
  </div>;
}

type WorkDetailsActions = Pick<ComponentProps<typeof WatchDetails>, 'onEdit' | 'onDelete' | 'onSave' | 'onProgress'>;

export function HomeWorks({ entries, onAdd, onEdit, onDelete, onSave, onProgress }: WorkDetailsActions & {
  entries: Entry[]; onAdd: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const works = entries.filter(isWatchEntry);
  const selected = works.find(entry => entry.id === selectedId);
  const work = works.filter(entry => entry.watch.status === 'planned')
    .sort((a, b) => Date.parse(b.watch.updatedAt) - Date.parse(a.watch.updatedAt))[0];
  const cover = work ? watchCoverUrl(work.watch, work) : '';

  return <section className="today-works" aria-labelledby="today-works-title">
    <div className="today-heading">
      <h2 id="today-works-title">작품</h2>
      <div className="today-heading-actions">
        <Link href="/watch/" className="today-link">목록 보기 <ChevronRight size={13} aria-hidden="true"/></Link>
        <button className="today-button" type="button" onClick={event => { event.currentTarget.focus({preventScroll:true}); onAdd(); }} aria-haspopup="dialog">
          <Plus size={14} aria-hidden="true"/>추가
        </button>
      </div>
    </div>
    <div className="today-work-layout">
      <div className="today-work-feature">
        <WorkCover key={cover} src={cover}/>
        <div className="today-work-copy">
          {work ? <>
            <p>{watchTypes[work.watch.type]} · {watchStatusLabels(work.watch.type).planned}</p>
            <h3>{work.title}</h3>
            <button type="button" className="today-button" aria-haspopup="dialog" onClick={() => setSelectedId(work.id)}>
              작품 보기 <ChevronRight size={13} aria-hidden="true"/>
            </button>
          </> : <p className="home-empty">예정된 작품이 없어요.</p>}
        </div>
      </div>
      <nav className="today-work-types" aria-label="종류별 둘러보기">
        <h3>종류별 둘러보기</h3>
        <p className="today-type-reading">읽기</p>
        <p className="today-type-viewing">보기</p>
        {homeWorkTypes.map(type => <Link key={type} href={'/watch/?type=' + type} className={'today-type-' + type}>
          {watchTypes[type]}<ChevronRight size={12} aria-hidden="true"/>
        </Link>)}
      </nav>
    </div>
    {selected && <WatchDetails entry={selected} onClose={() => setSelectedId(null)} onProgress={onProgress} onSave={onSave}
      onEdit={entry => { setSelectedId(null); onEdit(entry); }} onDelete={entry => { setSelectedId(null); onDelete(entry); }}/>}
  </section>;
}

const kickoff = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function MatchTime({ match }: { match: Fixture }) {
  const status = matchStatusLabel(match.postponed);
  return <p className="today-match-time"><time dateTime={match.kickOff}>{kickoff.format(new Date(match.kickOff))}</time>{status && ' · ' + status}</p>;
}

export function HomeFootball({ football, now, saved, onSave }: {
  football: ReturnType<typeof useFootball>; now: Date | null; saved: ReadonlySet<string>; onSave: (match: Fixture) => void;
}) {
  const { data, busy, error, refresh } = football;
  const standings = data?.standings?.items.slice(0, 5) ?? [];
  const fixtures = (data?.fixtures?.items ?? [])
    .filter(match => match.postponed !== 'cancelled' && Date.parse(match.kickOff) >= (now?.getTime() ?? Date.now()))
    .slice(0, 3);
  const [next, ...later] = fixtures;

  return <section className="today-football" aria-labelledby="today-football-title">
    <p className="today-football-label">FOOTBALL</p>
    <div className="today-heading">
      <h2 id="today-football-title">프리미어리그</h2>
      {(error || data?.standings?.stale || data?.fixtures?.stale) &&
        <button className="today-link" type="button" disabled={busy} onClick={refresh}>{busy ? '조회 중' : '새로고침'}</button>}
    </div>
    {(data?.standings?.stale || data?.fixtures?.stale || (error && (standings.length > 0 || next))) &&
      <p className="home-empty" role="status">마지막 조회 정보를 표시해요.</p>}
    <div className="today-football-panel">
      <h3>EPL 순위표</h3>
      {standings.length ? <table className="today-standings" aria-label="EPL 상위 5팀">
        <thead><tr><th scope="col">순위</th><th scope="col">팀</th><th scope="col">경기</th><th scope="col">승점</th></tr></thead>
        <tbody>{standings.map(team => <tr key={team.teamId} data-city={team.city || clubName(team.name) === '맨시티' || undefined}>
          <td>{team.rank}</td>
          <th scope="row"><span><Crest name={team.name} unframed/>{team.city ? '맨시티' : clubName(team.name)}</span></th>
          <td>{team.matches}</td><td><strong>{team.points}</strong></td>
        </tr>)}</tbody>
      </table> : <p className="home-empty" role="status">{busy ? '순위를 불러오는 중이에요.'
        : data?.standings ? '표시할 순위가 없어요.' : '순위를 불러오지 못했어요.'}</p>}
      <Link href="/football/#standings" className="today-link today-standings-link">순위 더 보기 <ChevronRight size={13} aria-hidden="true"/></Link>
    </div>
    <div className="today-football-panel">
      <div className="today-heading"><h3>맨시티 경기 일정</h3><span>KST</span></div>
      {next ? <>
        <Link href="/football/#fixtures" className="today-next-match">
          <p>다음 경기 · {clubName(next.home) === '맨시티' ? '홈' : '원정'}</p>
          <div className="today-match-teams">
            <span><Crest name={next.home} featured unframed/>{clubName(next.home)}</span>
            <span>vs</span>
            <span><Crest name={next.away} featured unframed/>{clubName(next.away)}</span>
          </div>
          <MatchTime match={next}/>
        </Link>
        {later.length > 0 && <ul className="today-later-matches">{later.map(match => <li key={match.id}>
          <Crest name={match.home} unframed/>
          <div><strong>{clubName(match.home)} vs {clubName(match.away)}</strong><MatchTime match={match}/></div>
          <Crest name={match.away} unframed/>
        </li>)}</ul>}
        <FixtureAction match={next} saved={saved} onSave={onSave}/>
      </> : <p className="home-empty" role="status">{busy ? '경기 일정을 불러오는 중이에요.'
        : data?.fixtures ? '예정된 경기가 없어요.' : '경기 일정을 불러오지 못했어요.'}</p>}
    </div>
  </section>;
}

function AudioMusicNews() {
  const audio = useNews({ view: 'all', category: 'audio-music', limit: 1 });
  const localAudio = useNews({ view: 'all', category: 'korean-audio', limit: 1 });
  const music = useNews({ view: 'all', category: 'music', limit: 1 });
  const latestAudio = [audio.response?.articles[0], localAudio.response?.articles[0]]
    .filter(article => article !== undefined)
    .filter(article => safeUrl(article.url))
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))[0];
  const articles = [{ label: '오디오', article: latestAudio }, { label: '음악', article: music.response?.articles[0] }]
    .flatMap(({ label, article }) => {
      const href = article && safeUrl(article.url);
      return article && href ? [{ label, article, href }] : [];
    });
  if (!articles.length) return null;

  return <section className="today-news" aria-labelledby="today-news-title">
    <div className="today-heading">
      <h2 id="today-news-title">오늘의 오디오·음악 소식</h2>
      <Link href="/news/?view=all" className="today-link">뉴스 탭 <ChevronRight size={13} aria-hidden="true"/></Link>
    </div>
    <ul>{articles.map(({ label, article, href }) => <li key={label} data-music={label === '음악' || undefined}>
      <a href={href} target="_blank" rel="noreferrer">
        <span>{label}</span><strong>{article.title}</strong><ChevronRight size={14} aria-hidden="true"/>
      </a>
    </li>)}</ul>
  </section>;
}

export function HomeNews() {
  const desktop = useHomeDesktop();
  return desktop ? <AudioMusicNews/> : null;
}
