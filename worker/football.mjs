import { footballFreshness, premierLeagueSeason } from '../src/lib/football.ts';

export { premierLeagueSeason };
const clubFeed = 'https://api-prod.mancity.com/fixturecalendars/v1/DownloadCalendar?calendar=mens&lang=en';
const leagueApi = 'https://api.openligadb.de';
const pending = new Map();
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
const clean = value => typeof value === 'string' ? value.trim().slice(0, 135) : '';
const city = name => /^(?:manchester city|man city)(?: fc)?$/i.test(name);

export function clubFixtures(text) {
  if (!text.trimStart().startsWith('BEGIN:VCALENDAR')) throw new Error('invalid_calendar');
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const fixtures = new Map();
  let event;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { event = {}; continue; }
    if (!event) continue;
    if (line !== 'END:VEVENT') {
      const position = line.indexOf(':');
      if (position > 0) event[line.slice(0, position).split(';')[0]] = line.slice(position + 1);
      continue;
    }
    const { UID, DTSTART, SUMMARY = '', STATUS, LOCATION, SEQUENCE } = event;
    event = undefined;
    const start = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(DTSTART ?? '');
    const summary = /^(.+?)\s+v(?:s\.?){0,1}\s+(.+?)\s+-\s+(.+)$/.exec(SUMMARY.replace(/\\([,;\\])/g, '$1'));
    if (!UID || !start || !summary) continue;
    const [, year, month, day, hour, minute, second] = start;
    const kickOff = `${year}-${month}-${day}T${hour}:${minute}:${second}Z`;
    if (!Number.isFinite(Date.parse(kickOff))) continue;
    const [, home, away, competition] = summary;
    if (!city(home) && !city(away)) continue;
    const sequence = Number(SEQUENCE) || 0;
    if ((fixtures.get(UID)?.sequence ?? -1) > sequence) continue;
    fixtures.set(UID, { id: UID.slice(0, 100), home: clean(home), away: clean(away), competition: clean(competition),
      kickOff, venue: clean(LOCATION?.replace(/\\([,;\\])/g, '$1')), postponed: STATUS === 'TENTATIVE' ? 'tentative' : STATUS === 'CANCELLED' ? 'cancelled' : null, sequence });
  }
  if (!fixtures.size) throw new Error('empty_calendar');
  return [...fixtures.values()].sort((a, b) => a.kickOff.localeCompare(b.kickOff));
}

export function leagueTable(data) {
  if (!Array.isArray(data) || data.length !== 20) throw new Error('incomplete_table');
  const teams = new Set();
  const rows = data.map((row, index) => {
    const { teamId, teamName, matches, won, draw, lost, goalDiff, points } = row;
    const name = clean(teamName);
    if (!name || teams.has(teamId) || ![teamId, matches, won, draw, lost, goalDiff, points].every(Number.isSafeInteger)) throw new Error('invalid_table');
    teams.add(teamId);
    return { rank: index + 1, teamId, name, matches, won, draw, lost, goalDiff, points, city: city(name) };
  });
  if (!rows.some(row => row.city)) throw new Error('invalid_table');
  return rows;
}

/*
 * Club crests. OpenLigaDB's community-edited table carries an icon address per team, but those mix Wikimedia files,
 * inline data images, plain http hosts and an unreachable UEFA image server. The worker resolves a crest by team name,
 * fetches it once and serves it from this site, so pages never contact those hosts and a dead address only means a badge.
 */
export const crestKey = name => clean(name).toLowerCase().replace(/&/g, ' ').replace(/\b(?:a?f\.?c\.?|and)\b/g, ' ').replace(/[^a-z0-9]+/g, '');
// Teams whose OpenLigaDB icon does not load (UEFA's image host does not answer), is not a crest file, or is missing.
const crestOverrides = {
  manchestercity: 'https://upload.wikimedia.org/wikipedia/en/e/eb/Manchester_City_FC_badge.svg',
  chelsea: 'https://upload.wikimedia.org/wikipedia/en/c/cc/Chelsea_FC.svg',
  tottenhamhotspur: 'https://upload.wikimedia.org/wikipedia/en/b/b4/Tottenham_Hotspur.svg',
  newcastleunited: 'https://upload.wikimedia.org/wikipedia/en/8/87/Newcastle_United_FC_2026_crest.svg',
  liverpool: 'https://upload.wikimedia.org/wikipedia/en/0/0c/Liverpool_FC.svg',
  // Cup and European opponents are not in the Premier League table, so they have no OpenLigaDB icon.
  barcelona: 'https://upload.wikimedia.org/wikipedia/en/4/47/FC_Barcelona_(crest).svg',
  rclens: 'https://upload.wikimedia.org/wikipedia/en/c/cc/RC_Lens_logo.svg',
  bradfordcity: 'https://upload.wikimedia.org/wikipedia/en/3/32/Bradford_City_AFC.png',
  sportingcp: 'https://upload.wikimedia.org/wikipedia/en/9/95/Sporting_CP_crest.svg',
};
const crestHosts = new Set(['upload.wikimedia.org', 'mediadb.kicker.de']);
const crestAliases = new Map([
  ['mancity', 'manchestercity'], ['manutd', 'manchesterunited'], ['brighton', 'brightonhovealbion'], ['ipswich', 'ipswichtown'],
  ['tottenham', 'tottenhamhotspur'], ['spurs', 'tottenhamhotspur'], ['newcastle', 'newcastleunited'],
  ['psg', 'parissaintgermain'], ['lens', 'rclens'], ['leipzig', 'rbleipzig'], ['internazionale', 'inter'], ['sportinglisbon', 'sportingcp'],
]);
const crestTypes = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml']);
const crestHeaders = type => ({
  'Content-Type': type, 'Cache-Control': 'private, max-age=604800', 'X-Content-Type-Options': 'nosniff',
  // An SVG opened directly from this origin must not run anything.
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
});

export const background = (ctx, task) => {
  const safe = task.catch(() => {});
  if (ctx?.waitUntil) ctx.waitUntil(safe);
  return safe;
};

/** The address to fetch a crest from: an allowed https host (http is upgraded) or an inline raster image. */
export function crestSource(icon) {
  if (typeof icon !== 'string') return null;
  const inline = /^data:(image\/(?:png|jpeg|gif|webp));base64,([a-z0-9+/=]+)$/i.exec(icon.trim());
  if (inline) return inline[2].length <= 200_000 ? { inline: inline[1].toLowerCase(), data: inline[2] } : null;
  try {
    const url = new URL(icon.trim());
    if (!['http:', 'https:'].includes(url.protocol) || !crestHosts.has(url.hostname)) return null;
    url.protocol = 'https:';
    // Wikimedia thumbnails can be 1920px wide; a crest never shows above 84px, so ask for a standard small size.
    if (url.hostname === 'upload.wikimedia.org' && url.pathname.includes('/thumb/')) url.pathname = url.pathname.replace(/\/\d+px-([^/]+)$/, '/250px-$1');
    return { url: url.href };
  } catch { return null; }
}

/** Every team in the league table, by name key, with the address its crest comes from. */
export function crestIndex(data) {
  const index = new Map();
  if (!Array.isArray(data)) return index;
  for (const row of data) {
    for (const name of [row?.teamName, row?.shortName]) {
      const key = crestKey(name ?? '');
      if (key && !index.has(key)) index.set(key, row?.teamIconUrl);
    }
  }
  return index;
}

async function crestBytes(source, fetcher) {
  if (source.inline) {
    const bytes = Uint8Array.from(atob(source.data), char => char.charCodeAt(0));
    return { bytes, type: source.inline };
  }
  const response = await fetcher(source.url, { redirect: 'follow', signal: AbortSignal.timeout(9000), headers: { 'User-Agent': 'WOONG-HUB/1.0 (personal dashboard; crest cache)' } });
  const type = (response.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
  if (!response.ok || !crestTypes.has(type) || Number(response.headers.get('Content-Length')) > 400_000) { await response.body?.cancel(); throw new Error('crest_unavailable'); }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > 400_000) throw new Error('crest_too_large');
  return { bytes, type };
}

export async function handleCrest(request, ctx, { fetcher = fetch, cache = globalThis.caches?.default, now = Date.now(), db, bucket, footballCrests } = {}) {
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user || user.length > 200) return json({ error: 'authentication_required' }, 401);
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const params = new URL(request.url).searchParams;
  const name = params.get('name') ?? '';
  const key = crestKey(name);
  if (!key || name.length > 80) return json({ error: 'invalid_team' }, 400);
  const team = crestAliases.get(key) ?? key;
  const svgKey = `football-crests/football-logos/v1/${team}`;
  const svgType = 'image/svg+xml';
  const archivedSvg = await bucket?.get(svgKey).catch(() => null);
  if (archivedSvg?.httpMetadata?.contentType === svgType) return new Response(archivedSvg.body, { headers: crestHeaders(svgType) });
  if (footballCrests && Object.hasOwn(footballCrests, team)) {
    const bytes = Uint8Array.from(atob(footballCrests[team]), character => character.charCodeAt(0));
    if (bucket) {
      const write = background(ctx, bucket.put(svgKey, bytes, { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: svgType } }));
      if (!ctx?.waitUntil) await write;
    }
    return new Response(bytes, { headers: crestHeaders(svgType) });
  }
  if (params.get('official') === '1') {
    const source = crestSource(crestOverrides[team]);
    if (source) {
      try {
        const { bytes, type } = await crestBytes(source, fetcher);
        if (type === svgType) return new Response(bytes, { headers: crestHeaders(type) });
      } catch { /* No verified official crest is available for this request. */ }
    }
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'private, max-age=300' } });
  }
  const cacheKey = new Request(new URL(`/__metadata/football-crest-v1/${key}`, request.url));
  const imageKey = `football-crests/v1/${key}`;
  const store = (bytes, type) => bucket?.put(imageKey, bytes, { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: type } });
  const stored = await bucket?.get(imageKey).catch(() => null);
  if (stored && crestTypes.has(stored.httpMetadata?.contentType)) {
    return new Response(stored.body, { headers: crestHeaders(stored.httpMetadata.contentType) });
  }
  try {
    const hit = await cache?.match(cacheKey);
    const type = hit?.headers.get('Content-Type');
    if (hit && crestTypes.has(type)) {
      if (bucket) background(ctx, hit.clone().arrayBuffer().then(bytes => {
        if (bytes.byteLength <= 400_000) return store(bytes, type);
      }));
      return new Response(hit.body, { headers: crestHeaders(type) });
    }
  } catch { /* resolve it again */ }
  let icon = crestOverrides[key];
  if (!icon) {
    const season = premierLeagueSeason(new Date(now));
    // The table is cached for crests separately because the standings cache keeps only the fields pages show.
    const table = await cachedSource(request, `crest-table-${season}`, async () => {
      const rows = JSON.parse(await fetchText(fetcher, `${leagueApi}/getbltable/pl/${season}`, 1_000_000));
      return [...crestIndex(rows)].map(([team, address]) => ({ team, address: typeof address === 'string' ? address.slice(0, 200_100) : null }));
    }, { cache, db, ctx, now });
    icon = table?.items.find(item => item.team === key)?.address;
  }
  const source = crestSource(icon);
  const missing = () => new Response(null, { status: 404, headers: { 'Cache-Control': 'private, max-age=86400' } });
  if (!source) return missing();
  try {
    const { bytes, type } = await crestBytes(source, fetcher);
    const write = background(ctx, Promise.allSettled([
      store(bytes, type),
      cache?.put(cacheKey, new Response(bytes, { headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=2592000' } })),
    ]));
    if (!ctx?.waitUntil) await write;
    return new Response(bytes, { headers: crestHeaders(type) });
  } catch {
    // A busy or failing image host: the page shows the badge now and asks again on the next visit.
    return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}

export function cityLeagueResults(matches) {
  if (!Array.isArray(matches) || !matches.length) throw new Error('invalid_matches');
  return matches.flatMap(match => {
    const home = clean(match.team1?.teamName), away = clean(match.team2?.teamName), kickOff = match.matchDateTimeUTC;
    if (!match.matchIsFinished || !home || !away || (!city(home) && !city(away)) || !Number.isFinite(Date.parse(kickOff))) return [];
    const result = match.matchResults?.find(row => row.resultTypeKind === 'After90Minutes' || row.resultTypeID === 2);
    if (!result || ![result.pointsTeam1, result.pointsTeam2].every(Number.isSafeInteger)) return [];
    return [{ id: String(match.matchID), home, away, kickOff, homeGoals: result.pointsTeam1, awayGoals: result.pointsTeam2 }];
  }).sort((a, b) => Date.parse(b.kickOff) - Date.parse(a.kickOff)).slice(0, 5);
}

export async function fetchText(fetcher, url, limit, headers) {
  const response = await fetcher(url, { redirect: 'manual', signal: AbortSignal.timeout(9000), headers });
  if (!response.ok || Number(response.headers.get('Content-Length')) > limit || !response.body) {
    await response.body?.cancel();
    throw new Error('source_unavailable');
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let bytes = 0, text = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > limit) { await reader.cancel(); throw new Error('source_too_large'); }
    text += decoder.decode(value, { stream: true });
  }
}

function validSnapshot(value) {
  return Array.isArray(value?.items) && Number.isFinite(Date.parse(value.checkedAt)) ? value : null;
}

async function readSnapshot(db, key) {
  if (!db) return null;
  try {
    const row = await db.prepare('SELECT checked_at, items FROM football_snapshots WHERE source = ?').bind(key).first();
    return row ? validSnapshot({ checkedAt: row.checked_at, items: JSON.parse(row.items) }) : null;
  } catch { return null; }
}

async function saveSnapshot(db, key, snapshot) {
  if (!db) return;
  await db.prepare(`INSERT INTO football_snapshots (source, checked_at, items) VALUES (?, ?, ?)
    ON CONFLICT(source) DO UPDATE SET checked_at = excluded.checked_at, items = excluded.items
    WHERE excluded.checked_at > football_snapshots.checked_at`).bind(key, snapshot.checkedAt, JSON.stringify(snapshot.items)).run();
}

export async function cachedSource(request, key, fetchData, { cache, ctx, now, db, onRefresh, freshness = footballFreshness }) {
  const cacheKey = new Request(new URL(`/__metadata/football-v1/${key}`, request.url));
  const [durable, edge] = await Promise.all([
    readSnapshot(db, key),
    Promise.resolve().then(async () => validSnapshot(await (await cache?.match(cacheKey))?.json())).catch(() => null),
  ]);
  const useEdge = edge && (!durable || Date.parse(edge.checkedAt) > Date.parse(durable.checkedAt));
  const previous = useEdge ? edge : durable;
  if (useEdge && db) {
    const write = background(ctx, saveSnapshot(db, key, edge));
    if (!ctx?.waitUntil) await write;
  }
  if (previous && now - Date.parse(previous.checkedAt) < freshness) return { ...previous, stale: false };
  const pendingKey = cacheKey.url;
  if (!pending.has(pendingKey)) {
    pending.set(pendingKey, (async () => {
      try {
        const items = await fetchData();
        if (!items.length && previous?.items.length) throw new Error('incomplete_football_snapshot');
        const response = { items, checkedAt: new Date(now).toISOString() };
        await Promise.allSettled([
          saveSnapshot(db, key, response),
          Promise.resolve().then(() => cache?.put(cacheKey, Response.json(response, { headers: { 'Cache-Control': 'public, max-age=172800' } }))),
        ]);
        return { ...response, stale: false };
      } finally { pending.delete(pendingKey); }
    })());
  }
  const refresh = pending.get(pendingKey);
  if (onRefresh && ctx?.waitUntil) {
    background(ctx, refresh);
    onRefresh();
    return previous ? { ...previous, stale: true } : null;
  }
  try { return await refresh; }
  catch { return previous ? { ...previous, stale: true } : null; }
}

export async function footballSnapshot(request, ctx, view, { fetcher = fetch, cache = globalThis.caches?.default, now = Date.now(), db, staleFirst = false } = {}) {
  const season = premierLeagueSeason(new Date(now));
  let refreshing = false;
  const options = { cache, ctx, now, db, onRefresh: staleFirst ? () => { refreshing = true; } : undefined };
  const [fixtures, standings, results] = await Promise.all([
    cachedSource(request, 'club', async () => clubFixtures(await fetchText(fetcher, clubFeed, 500_000)), options),
    view === 'full' ? cachedSource(request, `table-${season}`, async () => leagueTable(JSON.parse(await fetchText(fetcher, `${leagueApi}/getbltable/pl/${season}`, 1_000_000))), options) : null,
    view === 'full' ? cachedSource(request, `results-${season}`, async () => cityLeagueResults(JSON.parse(await fetchText(fetcher, `${leagueApi}/getmatchdata/pl/${season}`, 12_000_000))), options) : null,
  ]);
  const visibleFixtures = fixtures && view !== 'calendar'
    ? { ...fixtures, items: fixtures.items.filter(match => Date.parse(match.kickOff) >= now).slice(0, view === 'home' ? 5 : 24) }
    : fixtures;
  return { season, fixtures: visibleFixtures, standings, results, ...(refreshing && { refreshing }) };
}

export async function handleFootball(request, ctx, options) {
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user || user.length > 200) return json({ error: 'authentication_required' }, 401);
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const params = new URL(request.url).searchParams;
  const view = params.get('view');
  const staleFirst = params.get('refresh') === 'background';
  return json(await footballSnapshot(request, ctx, view === 'home' || view === 'calendar' ? view : 'full', { ...options, staleFirst }));
}
