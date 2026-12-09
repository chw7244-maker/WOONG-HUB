import { eventStartDay, type CalendarEvent } from './calendar.ts';

type MatchStatus = 'tentative' | 'cancelled' | null;
export type Fixture = { id: string; home: string; away: string; competition: string; kickOff: string; venue: string; postponed: MatchStatus };
export type FootballSource<T> = { items: T[]; stale: boolean; checkedAt: string };
export type FixtureSource = FootballSource<Fixture>;
export type Standing = { rank: number; teamId: number; name: string; matches: number; won: number; draw: number; lost: number; goalDiff: number; points: number; city: boolean };
export type FootballResult = { id: string; home: string; away: string; kickOff: string; homeGoals: number; awayGoals: number };
export type FootballData = { season: number; fixtures: FixtureSource | null; standings: FootballSource<Standing> | null; results: FootballSource<FootballResult> | null; refreshing?: true };
export type FootballView = 'home' | 'calendar' | 'full';
export type SavedFixture = { id: string; title: string; kickOff: string; tentative: boolean };

export const footballFreshness = 15 * 60 * 1000;
export const premierLeagueSeason = (now: Date) => now.getUTCFullYear() - (now.getUTCMonth() < 7 ? 1 : 0);

export const footballSourceId = 'hub-football';
export const footballSourceName = '담은 맨시티 경기';
export const clubFixturesUrl = 'https://www.mancity.com/fixtures/mens';
// Feed names arrive in several spellings ("FC Arsenal", "Arsenal", "Brighton and Hove Albion"); show one Korean name each.
const koreanClubs: Record<string, string> = {
  'manchester city': '맨시티', 'man city': '맨시티', 'manchester united': '맨유', 'man united': '맨유',
  arsenal: '아스널', liverpool: '리버풀', chelsea: '첼시', 'tottenham hotspur': '토트넘', tottenham: '토트넘',
  'newcastle united': '뉴캐슬', newcastle: '뉴캐슬', 'aston villa': '애스턴 빌라', bournemouth: '본머스',
  'brighton & hove albion': '브라이턴', brighton: '브라이턴', brentford: '브렌트퍼드', 'leeds united': '리즈', leeds: '리즈',
  everton: '에버턴', fulham: '풀럼', 'crystal palace': '크리스털 팰리스', 'nottingham forest': '노팅엄 포리스트',
  'west ham united': '웨스트햄', 'west ham': '웨스트햄', 'wolverhampton wanderers': '울버햄프턴', wolves: '울버햄프턴',
  sunderland: '선덜랜드', burnley: '번리', 'leicester city': '레스터', southampton: '사우샘프턴',
  'ipswich town': '입스위치', 'hull city': '헐 시티', 'coventry city': '코번트리', 'bradford city': '브래드퍼드',
  'sheffield united': '셰필드 유나이티드', middlesbrough: '미들즈브러', 'norwich city': '노리치', watford: '왓퍼드',
  barcelona: '바르셀로나', 'real madrid': '레알 마드리드', 'atletico madrid': '아틀레티코 마드리드', 'atlético madrid': '아틀레티코 마드리드',
  'bayern munich': '바이에른 뮌헨', 'bayern münchen': '바이에른 뮌헨', 'borussia dortmund': '도르트문트', 'bayer leverkusen': '레버쿠젠',
  'paris saint-germain': '파리 생제르맹', psg: '파리 생제르맹', inter: '인테르', 'inter milan': '인테르', internazionale: '인테르',
  'ac milan': 'AC 밀란', milan: 'AC 밀란', juventus: '유벤투스', napoli: '나폴리', 'as roma': 'AS 로마', roma: 'AS 로마',
  benfica: '벤피카', porto: '포르투', 'sporting cp': '스포르팅', sporting: '스포르팅', lens: '랑스', 'rc lens': '랑스',
  monaco: '모나코', marseille: '마르세유', ajax: '아약스', psv: 'PSV', 'psv eindhoven': 'PSV', celtic: '셀틱', galatasaray: '갈라타사라이',
};
const clubKey = (name: string) => name.toLowerCase().replace(/\band\b/g, '&').replace(/\bf\.c\.|\b(?:a?fc|cf|sc)\b/g, '').replace(/\s+/g, ' ').trim();
export const clubName = (name: string) => koreanClubs[clubKey(name)] ?? name;
/** "아스널와" → "아스널과": picks the particle by whether the name ends in a final consonant. */
export const withParticle = (name: string, pair: [string, string]) => {
  const code = name.charCodeAt(name.length - 1) - 0xac00;
  return name + (code >= 0 && code <= 11171 && code % 28 ? pair[0] : pair[1]);
};
const koreanCompetitions: Record<string, string> = {
  'premier league': '프리미어리그', 'champions league': '챔피언스리그', 'uefa champions league': '챔피언스리그',
  'efl cup': '리그컵', 'carabao cup': '리그컵', 'league cup': '리그컵', 'fa cup': 'FA컵', 'emirates fa cup': 'FA컵',
  'community shield': '커뮤니티 실드', 'fa community shield': '커뮤니티 실드', 'uefa super cup': 'UEFA 슈퍼컵',
  'club world cup': '클럽 월드컵', 'fifa club world cup': '클럽 월드컵', 'europa league': '유로파리그', 'uefa europa league': '유로파리그',
};
/** "Champions League" → "챔피언스리그"; an unknown competition keeps its feed name. */
export const competitionName = (name: string) => koreanCompetitions[name.trim().toLowerCase()] ?? name;
export const isLeagueMatch = (match: Pick<Fixture, 'competition'>) => competitionName(match.competition) === '프리미어리그';
export const matchup = (match: Pick<Fixture, 'home' | 'away'>) => `${clubName(match.home)} vs ${clubName(match.away)}`;
export const matchStatusLabel = (status: MatchStatus) => status === 'cancelled' ? '경기 취소' : status === 'tentative' ? '시간 변경 가능' : '';

export function validateSavedFixtures(input: unknown): SavedFixture[] {
  const invalid = () => new Error('담은 맨시티 경기의 형식을 확인해주세요.');
  if (!Array.isArray(input) || input.length > 10000) throw invalid();
  const ids = new Set<string>();
  return input.map((fixture: SavedFixture) => {
    if (!fixture || typeof fixture.id !== 'string' || !fixture.id.trim() || fixture.id.length > 100 || ids.has(fixture.id) ||
        typeof fixture.title !== 'string' || !fixture.title.trim() || fixture.title.length > 274 ||
        typeof fixture.kickOff !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(fixture.kickOff) ||
        !Number.isFinite(Date.parse(fixture.kickOff)) || new Date(fixture.kickOff).toISOString().replace('.000Z', 'Z') !== fixture.kickOff ||
        typeof fixture.tentative !== 'boolean') throw invalid();
    ids.add(fixture.id);
    const { id, title, kickOff, tentative } = fixture;
    return { id, title, kickOff, tentative };
  });
}

export function saveFixture(match: Fixture): SavedFixture {
  return { id: match.id, title: matchup(match), kickOff: match.kickOff, tentative: match.postponed === 'tentative' };
}

export function fixtureCalendarHref(kickOff: string) {
  return `/calendar/?date=${eventStartDay({ allDay: false, start: kickOff })}`;
}

export function savedFixtureEvents(saved: SavedFixture[], source: FixtureSource | null | undefined, now: number, failed: boolean): CalendarEvent[] {
  const official = new Map(source?.items.map(match => [match.id, match]));
  return saved.map(fixture => {
    const current = official.get(fixture.id);
    const start = current?.kickOff ?? fixture.kickOff;
    const status = current ? current.postponed : fixture.tentative ? 'tentative' : null;
    const changed = !!current && start !== fixture.kickOff;
    const notice = [
      matchStatusLabel(status),
      changed ? '킥오프 변경' : '',
      current ? source?.stale || failed ? '마지막 조회 정보' : '' :
        source && !source.stale && !failed && Date.parse(start) >= now ? '공식 일정에서 확인되지 않음 · 저장 당시 시간' : '저장 당시 시간',
    ].filter(Boolean).join(' · ');
    return {
      id: fixture.id, sourceId: footballSourceId, title: current ? matchup(current) : fixture.title, url: clubFixturesUrl,
      allDay: false, start, end: start, note: notice, cancelled: status === 'cancelled',
    };
  });
}
