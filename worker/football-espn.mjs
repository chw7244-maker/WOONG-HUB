/*
 * Match records, squad and player numbers for Manchester City from ESPN's public site API (no key), plus player photos
 * from the Fantasy Premier League catalogue. Every answer is trimmed to the fields the football tab shows and kept as a
 * snapshot, so a slow or failing source only means the last numbers stay on screen.
 */
import { background, cachedSource, fetchText } from './football.mjs';

const site = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const web = 'https://site.web.api.espn.com/apis/common/v3/sports/soccer';
const fpl = 'https://fantasy.premierleague.com/api/bootstrap-static/';
export const cityId = '382';
const fplCity = 15;
/** The competitions City plays in, in the order the tab lists them. */
export const leagues = ['eng.1', 'uefa.champions', 'eng.league_cup', 'eng.fa'];
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
const text = (value, max = 80) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const num = value => { const n = Number(value); return Number.isFinite(n) ? n : 0; };
const digits = value => typeof value === 'string' && /^\d{1,10}$/.test(value);
const hour = 3_600_000;

const statKeys = ['appearances', 'subIns', 'totalGoals', 'goalAssists', 'totalShots', 'shotsOnTarget', 'yellowCards', 'redCards', 'foulsCommitted', 'saves', 'goalsConceded'];
const team = competitor => ({ id: text(competitor?.team?.id ?? competitor?.id, 12), name: text(competitor?.team?.displayName), score: competitor?.score == null ? null : num(competitor.score?.value ?? competitor.score) });

/** Finished City matches from every competition's schedule, newest first. */
export function espnResults(schedules, limit = 8) {
  const seen = new Set();
  return schedules.flatMap(({ league, data }) => (Array.isArray(data?.events) ? data.events : []).flatMap(event => {
    const competition = event?.competitions?.[0];
    const home = competition?.competitors?.find(side => side.homeAway === 'home'), away = competition?.competitors?.find(side => side.homeAway === 'away');
    const kickOff = text(event?.date, 40);
    if (!competition?.status?.type?.completed || !digits(event?.id) || !home || !away || !Number.isFinite(Date.parse(kickOff)) || seen.has(event.id)) return [];
    seen.add(event.id);
    const shootout = [home, away].every(side => side.shootoutScore != null) ? [num(home.shootoutScore), num(away.shootoutScore)] : null;
    return [{ id: event.id, league, kickOff, home: team(home), away: team(away), ...(shootout && { shootout }) }];
  })).filter(match => [match.home.id, match.away.id].includes(cityId) && match.home.score != null && match.away.score != null)
    .sort((a, b) => Date.parse(b.kickOff) - Date.parse(a.kickOff)).slice(0, limit);
}

const normal = name => text(name, 120).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z\s'-]/g, '').replace(/['-]/g, '').split(/\s+/).filter(Boolean);
/** Premier League photo codes for City players, matched by first name and family name. */
export function photoCodes(bootstrap) {
  const players = (Array.isArray(bootstrap?.elements) ? bootstrap.elements : []).filter(player => player?.team === fplCity && Number.isSafeInteger(player.code));
  return players.map(player => ({ code: player.code, first: normal(player.first_name), last: normal(player.second_name), web: normal(player.web_name) }));
}
function photoFor(name, codes) {
  const words = normal(name);
  if (!words.length) return null;
  const first = words[0], last = words.at(-1);
  const match = codes.find(player => player.last.includes(last) && (words.length === 1 || player.first[0] === first || player.web.includes(first)))
    ?? (words.length === 1 ? codes.find(player => player.first.includes(first) || player.web.includes(first)) : null);
  return match?.code ?? null;
}

function athleteStats(athlete) {
  const stats = {};
  for (const category of athlete?.statistics?.splits?.categories ?? []) for (const stat of category?.stats ?? []) {
    if (statKeys.includes(stat?.name)) stats[stat.name] = num(stat.value);
  }
  return stats;
}

/** One entry per player in any of City's competition rosters, with numbers per competition. */
export function espnSquad(rosters, codes = []) {
  const players = new Map();
  for (const { league, data } of rosters) for (const athlete of Array.isArray(data?.athletes) ? data.athletes : []) {
    if (!digits(athlete?.id)) continue;
    const player = players.get(athlete.id) ?? {
      id: athlete.id, name: text(athlete.displayName), jersey: text(athlete.jersey, 4), position: ['G', 'D', 'M', 'F'].includes(athlete.position?.abbreviation) ? athlete.position.abbreviation : 'M',
      age: Number.isSafeInteger(athlete.age) ? athlete.age : null, nationality: text(athlete.citizenship, 40), injured: Array.isArray(athlete.injuries) && athlete.injuries.length > 0,
      photo: photoFor(athlete.displayName, codes), stats: {},
    };
    player.stats[league] = athleteStats(athlete);
    players.set(athlete.id, player);
  }
  return [...players.values()].filter(player => player.name);
}

const sides = ['home', 'away'];
const eventKind = type => /own goal/i.test(type) ? 'own-goal' : /goal|penalty - scored/i.test(type) ? 'goal' : /red card/i.test(type) ? 'red' : /yellow card/i.test(type) ? 'yellow' : /substitution/i.test(type) ? 'sub' : null;
const matchStats = ['possessionPct', 'totalShots', 'shotsOnTarget', 'accuratePasses', 'totalPasses', 'wonCorners', 'saves', 'foulsCommitted', 'yellowCards', 'redCards', 'offsides'];

/** The timeline, line-ups and team numbers of one match. */
export function espnMatch(summary, league) {
  const competition = summary?.header?.competitions?.[0];
  const id = text(summary?.header?.id ?? competition?.id, 12);
  if (!digits(id) || !competition) throw new Error('invalid_match');
  const teams = {};
  for (const side of sides) {
    const competitor = competition.competitors?.find(item => item.homeAway === side);
    if (!competitor) throw new Error('invalid_match');
    const roster = summary.rosters?.find(item => item.homeAway === side);
    const box = summary.boxscore?.teams?.find(item => String(item.team?.id) === String(competitor.id));
    const stats = Object.fromEntries((box?.statistics ?? []).filter(stat => matchStats.includes(stat.name)).map(stat => [stat.name, num(stat.displayValue)]));
    teams[side] = { ...team(competitor), formation: text(roster?.formation, 12), stats,
      lineup: (roster?.roster ?? []).filter(player => digits(player?.athlete?.id)).map(player => ({
        id: player.athlete.id, name: text(player.athlete.displayName), jersey: text(player.jersey, 4), position: text(player.position?.abbreviation, 8),
        place: num(player.formationPlace), starter: !!player.starter, subbedIn: !!player.subbedIn, subbedOut: !!player.subbedOut,
      })) };
  }
  const events = (summary.keyEvents ?? []).flatMap(event => {
    const kind = eventKind(event?.type?.text ?? '');
    const side = sides.find(name => String(teams[name].id) === String(event?.team?.id));
    if (!kind || !side || event.shootout) return [];
    const people = (event.participants ?? []).map(item => ({ id: text(item?.athlete?.id, 12), name: text(item?.athlete?.displayName) })).filter(item => item.name);
    return [{ kind, side, minute: text(event.clock?.displayValue, 10), players: people.slice(0, 2), ...(/header/i.test(event.type.text) && { header: true }), ...(/penalty/i.test(event.type.text) && { penalty: true }) }];
  });
  return {
    id, league, kickOff: text(competition.date, 40), venue: text(summary.gameInfo?.venue?.fullName), status: text(competition.status?.type?.shortDetail, 20),
    completed: !!competition.status?.type?.completed, home: teams.home, away: teams.away, events,
  };
}

/** A player's latest matches in one competition, newest first. */
export function espnGamelog(data, limit = 5) {
  const names = Array.isArray(data?.names) ? data.names : [];
  const rows = new Map();
  for (const season of data?.seasonTypes ?? []) for (const category of season?.categories ?? []) for (const row of category?.events ?? []) {
    if (digits(row?.eventId)) rows.set(row.eventId, Object.fromEntries(names.map((name, index) => [name, num(row.stats?.[index])])));
  }
  return [...rows].flatMap(([id, stats]) => {
    const event = data.events?.[id];
    if (!event || !Number.isFinite(Date.parse(event.gameDate))) return [];
    return [{ id, kickOff: text(event.gameDate, 40), home: event.atVs !== '@', opponent: { id: text(event.opponent?.id, 12), name: text(event.opponent?.displayName) },
      score: text(event.score, 12), result: ['W', 'D', 'L'].includes(event.gameResult) ? event.gameResult : null,
      stats: { goals: stats.totalGoals ?? 0, assists: stats.goalAssists ?? 0, shots: stats.totalShots ?? 0, onTarget: stats.shotsOnTarget ?? 0, yellow: stats.yellowCards ?? 0, red: stats.redCards ?? 0 } }];
  }).sort((a, b) => Date.parse(b.kickOff) - Date.parse(a.kickOff)).slice(0, limit);
}

const load = async (fetcher, url, limit) => JSON.parse(await fetchText(fetcher, url, limit, { Accept: 'application/json' }));
// A failing competition (no cup tie yet, a hiccup) should not hide the others.
const settled = async tasks => (await Promise.allSettled(tasks)).flatMap(result => result.status === 'fulfilled' ? [result.value] : []);

export async function handleFootballRecords(request, ctx, { fetcher = fetch, cache = globalThis.caches?.default, now = Date.now(), db } = {}) {
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user || user.length > 200) return json({ error: 'authentication_required' }, 401);
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const params = new URL(request.url).searchParams;
  const view = params.get('view');
  const options = { cache, ctx, now, db };
  if (view === 'results') {
    const source = await cachedSource(request, 'espn-results', async () => {
      const schedules = await settled(leagues.map(async league => ({ league, data: await load(fetcher, `${site}/${league}/teams/${cityId}/schedule`, 3_000_000) })));
      if (!schedules.length) throw new Error('source_unavailable');
      return espnResults(schedules);
    }, options);
    return source ? json(source) : json({ error: 'unavailable' }, 502);
  }
  if (view === 'squad') {
    const source = await cachedSource(request, 'espn-squad', async () => {
      const [rosters, codes] = await Promise.all([
        settled(leagues.map(async league => ({ league, data: await load(fetcher, `${site}/${league}/teams/${cityId}/roster`, 4_000_000) }))),
        load(fetcher, fpl, 6_000_000).then(photoCodes).catch(() => []),
      ]);
      const squad = espnSquad(rosters, codes);
      if (!squad.length) throw new Error('source_unavailable');
      return squad;
    }, { ...options, freshness: 6 * hour });
    return source ? json(source) : json({ error: 'unavailable' }, 502);
  }
  if (view === 'match') {
    const id = params.get('id') ?? '', league = params.get('league') ?? '';
    if (!digits(id) || !leagues.includes(league)) return json({ error: 'invalid_match' }, 400);
    const previous = await cachedSource(request, `espn-match-${id}`, async () => [espnMatch(await load(fetcher, `${site}/${league}/summary?event=${id}`, 8_000_000), league)],
      // A finished match does not change; one in progress is asked again after a few minutes.
      { ...options, freshness: 7 * 24 * hour });
    let source = previous;
    if (previous && !previous.items[0]?.completed && now - Date.parse(previous.checkedAt) > 5 * 60_000) {
      source = await cachedSource(request, `espn-match-${id}`, async () => [espnMatch(await load(fetcher, `${site}/${league}/summary?event=${id}`, 8_000_000), league)], { ...options, freshness: 5 * 60_000 });
    }
    return source?.items[0] ? json({ ...source.items[0], checkedAt: source.checkedAt, stale: source.stale }) : json({ error: 'unavailable' }, 502);
  }
  if (view === 'player') {
    const id = params.get('id') ?? '', league = params.get('league') ?? 'eng.1';
    if (!digits(id) || !leagues.includes(league)) return json({ error: 'invalid_player' }, 400);
    const source = await cachedSource(request, `espn-player-${league}-${id}`, async () => espnGamelog(await load(fetcher, `${web}/${league}/athletes/${id}/gamelog`, 3_000_000)), { ...options, freshness: 3 * hour });
    return source ? json(source) : json({ error: 'unavailable' }, 502);
  }
  return json({ error: 'invalid_view' }, 400);
}

const imageHeaders = type => ({ 'Content-Type': type, 'Cache-Control': 'private, max-age=604800', 'X-Content-Type-Options': 'nosniff' });
/** Team logos (ESPN) and player photos (Premier League), fetched once and served from this site. */
export async function handleFootballImage(request, ctx, { fetcher = fetch, bucket } = {}) {
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user || user.length > 200) return json({ error: 'authentication_required' }, 401);
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const params = new URL(request.url).searchParams;
  const logo = params.get('logo'), photo = params.get('photo');
  const source = digits(logo) ? { key: `football-images/v1/logo-${logo}`, url: `https://a.espncdn.com/combiner/i?img=/i/teamlogos/soccer/500/${logo}.png&w=128&h=128` }
    : digits(photo) ? { key: `football-images/v1/photo-${photo}`, url: `https://resources.premierleague.com/premierleague25/photos/players/110x140/${photo}.png` } : null;
  if (!source) return json({ error: 'invalid_image' }, 400);
  const stored = await bucket?.get(source.key).catch(() => null);
  if (stored && /^image\/(?:png|jpeg|webp)$/.test(stored.httpMetadata?.contentType ?? '')) return new Response(stored.body, { headers: imageHeaders(stored.httpMetadata.contentType) });
  try {
    const response = await fetcher(source.url, { signal: AbortSignal.timeout(9000), headers: { 'User-Agent': 'WOONG-HUB/1.0 (personal dashboard; image cache)' } });
    const type = (response.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
    if (!response.ok || !/^image\/(?:png|jpeg|webp)$/.test(type)) {
      await response.body?.cancel();
      return new Response(null, { status: 404, headers: { 'Cache-Control': 'private, max-age=86400' } });
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > 600_000) return new Response(null, { status: 404, headers: { 'Cache-Control': 'private, max-age=86400' } });
    if (bucket) {
      const write = background(ctx, bucket.put(source.key, bytes, { httpMetadata: { contentType: type } }));
      if (!ctx?.waitUntil) await write;
    }
    return new Response(bytes, { headers: imageHeaders(type) });
  } catch {
    return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
