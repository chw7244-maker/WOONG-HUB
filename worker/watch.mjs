import { validateWatchCatalog } from '../src/lib/watch.ts';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'X-Content-Type-Options': 'nosniff' } });
const animationGenre = 16;
const itemLimit = 8;

/** One TMDB search; returns its raw results, or throws when TMDB does not answer as expected. */
async function tmdbSearch(media, query, token, fetcher) {
  const search = new URLSearchParams({ query, language: 'ko-KR', include_adult: 'false' });
  const response = await fetcher(`https://api.themoviedb.org/3/search/${media}?${search}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(8000),
  });
  if (!response.ok || Number(response.headers.get('Content-Length')) > 500_000) {
    await response.body?.cancel();
    throw new Error('catalog_unavailable');
  }
  const { results } = await response.json();
  if (!Array.isArray(results)) throw new Error('catalog_unavailable');
  return results;
}

function tmdbItem(media, item, tagMedia) {
  if (!item || item.adult) return [];
  const title = media === 'movie' ? item.title : item.name;
  const year = (media === 'movie' ? item.release_date : item.first_air_date)?.slice(0, 4) || undefined;
  try { return [validateWatchCatalog({ id: item.id, title, year, posterPath: item.poster_path || undefined, ...(tagMedia && { media }) })]; }
  catch { return []; }
}

const anilistQuery = 'query($q:String){Page(perPage:8){media(search:$q,type:ANIME,isAdult:false){id format seasonYear startDate{year} title{romaji english native} coverImage{large}}}}';

/** AniList fills in when TMDB has no animation for the title. It has no Korean titles, so it only backs TMDB up. */
async function anilistSearch(query, fetcher) {
  const response = await fetcher('https://graphql.anilist.co', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: anilistQuery, variables: { q: query } }), redirect: 'manual', signal: AbortSignal.timeout(8000),
  });
  if (!response.ok || Number(response.headers.get('Content-Length')) > 500_000) { await response.body?.cancel(); return []; }
  const media = (await response.json())?.data?.Page?.media;
  if (!Array.isArray(media)) return [];
  return media.flatMap(item => {
    const year = item?.seasonYear ?? item?.startDate?.year;
    try {
      return [validateWatchCatalog({ id: item.id, title: item.title?.english || item.title?.romaji || item.title?.native,
        ...(year && { year: String(year) }), media: item.format === 'MOVIE' ? 'movie' : 'tv', source: 'anilist',
        ...(item.coverImage?.large && { coverUrl: item.coverImage.large }) })];
    } catch { return []; }
  });
}

/** Anime: TMDB TV series and films at once, animation only, most popular first. */
async function animeSearch(query, token, fetcher) {
  const [series, films] = await Promise.all(['tv', 'movie'].map(media => tmdbSearch(media, query, token, fetcher)));
  const ranked = [...series.map(item => ['tv', item]), ...films.map(item => ['movie', item])]
    .filter(([, item]) => Array.isArray(item?.genre_ids) && item.genre_ids.includes(animationGenre))
    .sort(([, a], [, b]) => (Number(b.popularity) || 0) - (Number(a.popularity) || 0));
  const items = ranked.flatMap(([media, item]) => tmdbItem(media, item, true)).slice(0, itemLimit);
  if (items.some(item => item.posterPath)) return items;
  try { return [...items, ...await anilistSearch(query, fetcher)].slice(0, itemLimit); }
  catch { return items; }
}

export async function handleWatchSearch(request, env, fetcher = fetch) {
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user || user.length > 200) return json({ error: 'authentication_required' }, 401);
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const params = new URL(request.url).searchParams;
  const type = params.get('type'), query = params.get('q')?.trim();
  if (!['movie', 'tv', 'anime'].includes(type) || !query || query.length > 100) return json({ error: 'invalid_query' }, 400);
  const token = env.TMDB_READ_TOKEN?.trim();
  if (!token) return json({ error: 'catalog_not_connected' }, 503);
  try {
    if (type === 'anime') return json({ items: await animeSearch(query, token, fetcher) });
    const results = await tmdbSearch(type, query, token, fetcher);
    return json({ items: results.slice(0, itemLimit).flatMap(item => tmdbItem(type, item, false)) });
  } catch { return json({ error: 'catalog_unavailable' }, 502); }
}

const seasonNameLimit = 60;

/** The seasons TMDB lists for an anime series, without specials (season 0), for picking 1기·2기. */
export async function handleWatchSeasons(request, env, fetcher = fetch) {
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user || user.length > 200) return json({ error: 'authentication_required' }, 401);
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!Number.isSafeInteger(id) || id < 1) return json({ error: 'invalid_query' }, 400);
  const token = env.TMDB_READ_TOKEN?.trim();
  if (!token) return json({ error: 'catalog_not_connected' }, 503);
  try {
    const response = await fetcher(`https://api.themoviedb.org/3/tv/${id}?language=ko-KR`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(8000),
    });
    if (!response.ok || Number(response.headers.get('Content-Length')) > 1_000_000) {
      await response.body?.cancel();
      return json({ error: 'catalog_unavailable' }, 502);
    }
    const { seasons } = await response.json();
    if (!Array.isArray(seasons)) return json({ error: 'catalog_unavailable' }, 502);
    return json({ items: seasons.flatMap(season => {
      const number = season?.season_number;
      if (!Number.isInteger(number) || number < 1 || number > 999) return [];
      const name = typeof season.name === 'string' ? season.name.trim().slice(0, seasonNameLimit) : '';
      const posterPath = typeof season.poster_path === 'string' && /^\/[a-zA-Z0-9_-]{1,100}\.(jpg|png|webp)$/.test(season.poster_path) ? season.poster_path : undefined;
      const year = typeof season.air_date === 'string' && /^\d{4}/.test(season.air_date) ? season.air_date.slice(0, 4) : undefined;
      const episodes = Number.isInteger(season.episode_count) && season.episode_count > 0 ? season.episode_count : undefined;
      return [{ number, ...(name && { name }), ...(posterPath && { posterPath }), ...(year && { year }), ...(episodes && { episodes }) }];
    }).slice(0, 40) });
  } catch { return json({ error: 'catalog_unavailable' }, 502); }
}
