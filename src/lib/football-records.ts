/* Match records, squad and player numbers (ESPN) as the football tab shows them. */

export type RecordLeague = 'eng.1' | 'uefa.champions' | 'eng.league_cup' | 'eng.fa';
export type RecordTeam = { id: string; name: string; score: number | null };
export type RecordResult = { id: string; league: RecordLeague; kickOff: string; home: RecordTeam; away: RecordTeam; shootout?: [number, number] };
export type PlayerStats = Partial<Record<'appearances' | 'subIns' | 'totalGoals' | 'goalAssists' | 'totalShots' | 'shotsOnTarget' | 'yellowCards' | 'redCards' | 'foulsCommitted' | 'saves' | 'goalsConceded', number>>;
export type SquadPlayer = { id: string; name: string; jersey: string; position: 'G' | 'D' | 'M' | 'F'; age: number | null; nationality: string; injured: boolean; photo: number | null; stats: Partial<Record<RecordLeague, PlayerStats>> };
export type LineupPlayer = { id: string; name: string; jersey: string; position: string; place: number; starter: boolean; subbedIn: boolean; subbedOut: boolean };
export type MatchSide = RecordTeam & { formation: string; stats: Record<string, number>; lineup: LineupPlayer[] };
export type MatchEvent = { kind: 'goal' | 'own-goal' | 'yellow' | 'red' | 'sub'; side: 'home' | 'away'; minute: string; players: { id: string; name: string }[]; header?: true; penalty?: true };
export type MatchRecord = { id: string; league: RecordLeague; kickOff: string; venue: string; status: string; completed: boolean; home: MatchSide; away: MatchSide; events: MatchEvent[]; checkedAt?: string; stale?: boolean };
export type GameLogEntry = { id: string; kickOff: string; home: boolean; opponent: { id: string; name: string }; score: string; result: 'W' | 'D' | 'L' | null; stats: { goals: number; assists: number; shots: number; onTarget: number; yellow: number; red: number } };
export type Snapshot<T> = { items: T[]; checkedAt: string; stale: boolean };

export const cityEspnId = '382';
export const recordLeagues: RecordLeague[] = ['eng.1', 'uefa.champions', 'eng.league_cup', 'eng.fa'];
export const leagueName: Record<RecordLeague, string> = { 'eng.1': '프리미어리그', 'uefa.champions': '챔피언스리그', 'eng.league_cup': '리그컵', 'eng.fa': 'FA컵' };
export const leagueShort: Record<RecordLeague, string> = { 'eng.1': '프리미어리그', 'uefa.champions': '챔스', 'eng.league_cup': '리그컵', 'eng.fa': 'FA컵' };
export const positionName = { G: '골키퍼', D: '수비수', M: '미드필더', F: '공격수' } as const;

// City's squad in Korean, as Korean broadcasters write them. A new signing shows its ESPN name until it is added here.
const koreanPlayers: Record<string, string> = {
  'Gerónimo Rulli': '헤로니모 룰리', 'Marcus Bettinelli': '마커스 베티넬리', 'Gianluigi Donnarumma': '잔루이지 돈나룸마', 'Max-Edgar Chabot': '막스에드가 샤보',
  'Rúben Dias': '후벵 디아스', 'Marc Guéhi': '마크 게히', 'Rayan Aït-Nouri': '라얀 아이트누리', 'Josko Gvardiol': '요슈코 그바르디올', 'Joško Gvardiol': '요슈코 그바르디올',
  'Rico Lewis': '리코 루이스', "Nico O'Reilly": '니코 오라일리', 'Vitor Reis': '비토르 헤이스', 'Abdukodir Khusanov': '압두코디르 후사노프', 'Kaden Braithwaite': '케이든 브레이스웨이트',
  'Mateo Kovacic': '마테오 코바치치', 'Mateo Kovačić': '마테오 코바치치', 'Elliot Anderson': '엘리엇 앤더슨', 'Phil Foden': '필 포든', 'Enzo Fernández': '엔소 페르난데스',
  'Rayan Cherki': '라얀 셰르키', 'Matheus Nunes': '마테우스 누네스', 'Ayyoub Bouaddi': '아유브 부아디', 'Floyd Samba': '플로이드 삼바', 'Dexter Oliver': '덱스터 올리버',
  'Erling Haaland': '엘링 홀란', 'Iliman Ndiaye': '일리만 은디아예', 'Antoine Semenyo': '앙투안 세메뇨', 'Jérémy Doku': '제레미 도쿠', 'Allan Elias': '앨런 엘리아스',
  'Ryan McAidoo': '라이언 맥아이두', 'Tijjani Reijnders': '테이아니 레인더르스', 'Rodri': '로드리', 'Bernardo Silva': '베르나르두 실바', 'Omar Marmoush': '오마르 마르무시',
  'Oscar Bobb': '오스카르 보브',
  // Recent opponents.
  'Joan García': '주안 가르시아', 'Eric García': '에리크 가르시아', 'Pau Cubarsí': '파우 쿠바르시', 'Gerard Martín': '제라르드 마르틴', 'Jules Koundé': '쥘 쿤데',
  'Dani Olmo': '다니 올모', 'Fermín López': '페르민 로페스', 'Raphinha': '하피냐', 'Anthony Gordon': '앤서니 고든', 'Karim Adeyemi': '카림 아데예미', 'Marc Bernal': '마르크 베르날',
  'Gabriel Jesus': '가브리에우 제주스', 'Alejandro Balde': '알레한드로 발데', 'Gavi': '가비', 'Lamine Yamal': '라민 야말', 'Pedri': '페드리', 'Frenkie de Jong': '프렌키 더용', 'Nathan Aké': '나탄 아케', 'John Stones': '존 스톤스', 'James Trafford': '제임스 트래퍼드', 'Savinho': '사비뉴', 'Claudio Echeverri': '클라우디오 에체베리',
};
const koreanNations: Record<string, string> = {
  England: '잉글랜드', Scotland: '스코틀랜드', Wales: '웨일스', 'Northern Ireland': '북아일랜드', Ireland: '아일랜드', 'Republic of Ireland': '아일랜드',
  Norway: '노르웨이', Sweden: '스웨덴', Denmark: '덴마크', Netherlands: '네덜란드', Belgium: '벨기에', France: '프랑스', Germany: '독일', Spain: '스페인', Portugal: '포르투갈',
  Italy: '이탈리아', Croatia: '크로아티아', Serbia: '세르비아', Switzerland: '스위스', Austria: '오스트리아', Poland: '폴란드', Ukraine: '우크라이나', Turkey: '튀르키예', Türkiye: '튀르키예',
  Argentina: '아르헨티나', Brazil: '브라질', Uruguay: '우루과이', Colombia: '콜롬비아', Ecuador: '에콰도르', Mexico: '멕시코', 'United States': '미국', USA: '미국', Canada: '캐나다',
  Algeria: '알제리', Morocco: '모로코', Egypt: '이집트', Senegal: '세네갈', Ghana: '가나', Nigeria: '나이지리아', 'Ivory Coast': '코트디부아르', "Côte d'Ivoire": '코트디부아르', Cameroon: '카메룬', Mali: '말리',
  Uzbekistan: '우즈베키스탄', Japan: '일본', 'South Korea': '대한민국', 'Korea Republic': '대한민국', Jamaica: '자메이카',
};
export const playerName = (name: string) => koreanPlayers[name] ?? name;
/** The family name alone, for tight spots such as the pitch and the timeline. */
export const playerShort = (name: string) => {
  const full = playerName(name);
  if (full !== name) return full.includes(' ') ? full.split(' ').at(-1)! : full;
  return name.split(' ').at(-1) ?? name;
};
export const nationName = (name: string) => koreanNations[name] ?? name;

export const cityHome = (match: { home: { id: string } }) => match.home.id === cityEspnId;
/** City's score first: [ours, theirs, '승' | '무' | '패']. A shoot-out decides a drawn cup tie. */
export function cityScore(match: { home: RecordTeam; away: RecordTeam; shootout?: [number, number] }) {
  const home = cityHome(match);
  const ours = (home ? match.home.score : match.away.score) ?? 0, theirs = (home ? match.away.score : match.home.score) ?? 0;
  const pens = match.shootout && (home ? match.shootout[0] - match.shootout[1] : match.shootout[1] - match.shootout[0]);
  return { ours, theirs, result: ours > theirs || (ours === theirs && pens && pens > 0) ? '승' : ours < theirs || (ours === theirs && pens && pens < 0) ? '패' : '무' } as const;
}

export function totals(player: SquadPlayer, league: RecordLeague | 'all' = 'all'): Required<PlayerStats> {
  const keys = ['appearances', 'subIns', 'totalGoals', 'goalAssists', 'totalShots', 'shotsOnTarget', 'yellowCards', 'redCards', 'foulsCommitted', 'saves', 'goalsConceded'] as const;
  const sum = Object.fromEntries(keys.map(key => [key, 0])) as Required<PlayerStats>;
  for (const [name, stats] of Object.entries(player.stats)) if (league === 'all' || name === league) for (const key of keys) sum[key] += stats?.[key] ?? 0;
  return sum;
}

const lineRank = (position: string) => /^(?:G|GK)$/.test(position) ? 0 : /^(?:[LR]?WB|[LR]B|CD|CB|SW)/.test(position) ? 1 : /^DM/.test(position) ? 2
  : /^(?:CM|[LR]M)/.test(position) ? 3 : /^AM/.test(position) ? 4 : 5;
// Wide left, left-centre, centre, right-centre, wide right: LB, CD-L, CD, CD-R, RB.
const sideRank = (position: string) => /-L$/.test(position) ? 1 : /-R$/.test(position) ? 3 : /^L/.test(position) ? 0 : /^R/.test(position) ? 4 : 2;

/**
 * The starters in rows from the attack down to the goalkeeper, each row left to right, following the formation
 * ("4-2-3-1"). Players are put in lines by their listed position; a formation that does not add up falls back to those lines.
 */
export function pitchRows(lineup: LineupPlayer[], formation: string) {
  const starters = lineup.filter(player => player.starter);
  const keeper = starters.filter(player => lineRank(player.position) === 0);
  const outfield = starters.filter(player => lineRank(player.position) !== 0)
    .sort((a, b) => lineRank(a.position) - lineRank(b.position) || a.place - b.place);
  const counts = formation.split('-').map(Number);
  let rows: LineupPlayer[][];
  if (counts.length > 1 && counts.every(count => Number.isSafeInteger(count) && count > 0) && counts.reduce((a, b) => a + b, 0) === outfield.length) {
    let start = 0;
    rows = counts.map(count => outfield.slice(start, start += count));
  } else {
    const lines = new Map<number, LineupPlayer[]>();
    for (const player of outfield) lines.set(lineRank(player.position), [...lines.get(lineRank(player.position)) ?? [], player]);
    rows = [...lines.values()];
  }
  rows = rows.map(row => [...row].sort((a, b) => sideRank(a.position) - sideRank(b.position) || a.place - b.place));
  return [...rows.reverse(), ...keeper.length ? [keeper] : []];
}
