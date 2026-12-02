import { naverWebtoonTitleId, validateWebtoonCover, webtoonMatchKey, webtoonPlatforms } from '../src/lib/webtoon.ts';
import { boundedJson, boundedText } from './compress.mjs';

const origin = 'https://www.kmas.or.kr';
const naverOrigin = 'https://comic.naver.com';
const text = (value, max = 200) => typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
const json = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'X-Content-Type-Options': 'nosniff' },
});

function openGraph(html) {
  const fields = new Map();
  const head = html.split(/<\/head\s*>/i, 1)[0];
  for (const [tag] of head.matchAll(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const attrs = new Map([...tag.matchAll(/([a-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)]
      .map(([, name, quoted, single]) => [name.toLowerCase(), quoted ?? single]));
    const property = attrs.get('property');
    const content = attrs.get('content');
    if ((property === 'og:title' || property === 'og:image') && content && !fields.has(property)) {
      fields.set(property, content.replace(/&(amp|quot|apos|lt|gt|#39);/g, (_, entity) =>
        ({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', '#39': "'" })[entity]));
    }
  }
  return fields;
}

async function naverCover(request, query, id, fetcher, creator = '') {
  const url = new URL('/webtoon/list', naverOrigin);
  url.searchParams.set('titleId', id);
  try {
    const response = await fetcher(url, {
      headers: { Accept: 'text/html' }, redirect: 'manual',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(6000)]),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return response.status === 404 ? {} : { error: 'official_cover_unavailable', status: 502 };
    }
    const fields = openGraph(await boundedText(response, 1_000_000));
    const title = text(fields.get('og:title'));
    if (!title || !fields.has('og:image')) return {};
    if (webtoonMatchKey(title) !== webtoonMatchKey(query)) return { error: 'official_title_mismatch', status: 422 };
    const cover = validateWebtoonCover({ source: 'naver', imageUrl: fields.get('og:image') });
    if (!new URL(cover.imageUrl).pathname.startsWith(`/thumb/webtoon/${id}/thumbnail/`)) return { error: 'official_cover_unavailable', status: 502 };
    return { item: { title, platform: '네이버웹툰', creator, cover } };
  } catch { return { error: 'official_cover_unavailable', status: 502 }; }
}

async function officialCover(request, query, link, fetcher) {
  const id = naverWebtoonTitleId(link);
  if (!id) return json({ error: 'invalid_official_link' }, 400);
  const { item, error, status } = await naverCover(request, query, id, fetcher);
  return error ? json({ error }, status) : json({ items: item ? [item] : [], recommended: item ? 0 : null });
}

const authorKeys = value => value.split(/[,/·&;|]/).map(webtoonMatchKey).filter(Boolean);

async function naverSearch(request, query, creator, fetcher) {
  const url = new URL('/api/search/all', naverOrigin);
  url.searchParams.set('keyword', query);
  const unavailable = () => json({ error: 'official_cover_unavailable' }, 502);
  try {
    const response = await fetcher(url, {
      headers: { Accept: 'application/json' }, redirect: 'manual',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(6000)]),
    });
    if (!response.ok) { await response.body?.cancel(); return unavailable(); }
    const group = (await boundedJson(response, 800_000))?.searchWebtoonResult;
    if (!Array.isArray(group?.searchViewList)) return unavailable();
    const titles = new Map();
    for (const row of group.searchViewList) {
      if (row?.webtoonLevelCode !== 'WEBTOON' || !Number.isSafeInteger(row.titleId) || row.titleId < 1 ||
        String(row.titleId).length > 12 || webtoonMatchKey(text(row.titleName)) !== webtoonMatchKey(query)) continue;
      titles.set(row.titleId, { title: text(row.titleName), creator: text(row.displayAuthor, 243) });
    }
    const matches = [...titles];
    const wantedAuthors = authorKeys(creator);
    const authorMatches = wantedAuthors.length ? matches.filter(([, row]) => authorKeys(row.creator).some(name => wantedAuthors.includes(name))) : [];
    const selected = authorMatches.length ? authorMatches : matches;
    const results = await Promise.all(selected.slice(0, 4).map(([id, row]) => naverCover(request, row.title, id, fetcher, row.creator)));
    const items = results.flatMap(result => result.item ? [result.item] : []);
    if (!items.length && results.some(result => result.status === 502)) return unavailable();
    const complete = Number(group.totalCount) === group.searchViewList.length;
    const recommend = complete && selected.length === 1 && items.length === 1 && (!wantedAuthors.length || authorMatches.length === 1);
    return json({ items, recommended: recommend ? 0 : null });
  } catch { return unavailable(); }
}

function failure(stage, details = {}, error = 'catalog_unavailable', status = 502) {
  console.warn('kmas_catalog_failure', { stage, ...details });
  return json({ error }, status);
}

function candidate(row) {
  const platform = text(row?.pltfomCdNm, 100);
  const kind = text(row?.listSeCdNm, 60);
  const code = String(row?.listSeCd ?? '');
  const name = text(row?.title) || text(row?.prdctNm);
  const subtitle = text(row?.subtitl);
  const edition = text(row?.edtn, 100);
  if (!name || (!platform && code !== '1' && kind !== '웹툰') || (code && code !== '1') ||
    (kind && kind !== '웹툰') || text(row?.isbn) || text(row?.setIsbn) || edition) return null;

  const title = subtitle && !webtoonMatchKey(name).includes(webtoonMatchKey(subtitle)) ? `${name} · ${subtitle}`.slice(0, 200).trimEnd() : name;
  const creator = [...new Set([text(row?.sntncWritrNm, 120), text(row?.pictrWritrNm, 120)].filter(Boolean))].join(' · ');
  const id = typeof row?.mastrId === 'string' || Number.isSafeInteger(row?.mastrId) ? String(row.mastrId) : '';
  let cover;
  try {
    const path = text(row?.imageDownloadUrl, 500);
    if (path) {
      const url = new URL(path, origin);
      if (url.protocol === 'http:') url.protocol = 'https:';
      cover = validateWebtoonCover({ source: 'kmas', imageUrl: url.href });
    }
  } catch {}
  return { title, platform, creator, cover, id: /^[\w-]{1,80}$/.test(id) ? id : undefined };
}

function catalogResults(rows, totalCount, query, platform, mode) {
  const options = rows.map(candidate).filter(Boolean);
  if (mode === 'register') {
    const queryKey = webtoonMatchKey(query);
    const candidates = options.sort((a, b) => Number(webtoonMatchKey(b.title) === queryKey) - Number(webtoonMatchKey(a.title) === queryKey));
    const items = new Map();
    for (const { id, title, platform, creator, cover } of candidates) {
      const key = id || JSON.stringify([title, platform, creator, cover]);
      if (!items.has(key)) items.set(key, { title, catalog: { source: 'kmas', ...(id && { id }), platform, creator }, ...(cover && { cover }) });
    }
    return { items: [...items.values()].slice(0, 8) };
  }
  const matches = platform ? options.filter(option => webtoonMatchKey(option.title) === webtoonMatchKey(query) &&
    webtoonMatchKey(option.platform) === webtoonMatchKey(platform)) : [];
  const recommended = Number(totalCount) === rows.length && matches.length === 1 && matches[0].cover ? matches[0] : null;
  const available = options.filter(option => option.cover);
  if (recommended) available.splice(available.indexOf(recommended), 1);
  const covers = available.map(({ title, platform, creator, cover }) => ({ title, platform, creator, cover }));
  const unique = [...new Map(covers.map(option => [JSON.stringify(option), option])).values()];
  const ordered = recommended
    ? [{ title: recommended.title, platform: recommended.platform, creator: recommended.creator, cover: recommended.cover }, ...unique]
    : unique;
  return { items: ordered.slice(0, 8), recommended: recommended ? 0 : null };
}

function catalogRows(payload, result) {
  const containers = [payload, result];
  const fields = containers.flatMap(container => Object.entries(container ?? {}));
  const named = fields.find(([key, value]) => key.toLowerCase() === 'itemlist' && Array.isArray(value));
  if (named) return named[1];

  const arrays = fields.filter(([, value]) => Array.isArray(value));
  const lists = arrays.filter(([, rows]) => rows.length > 0 && rows.every(row =>
    row && typeof row === 'object' && (typeof row.prdctNm === 'string' || typeof row.title === 'string')));
  if (lists.length === 1) return lists[0][1];
  if (result?.totalCount === 0 || result?.totalCount === '0') return [];
}

export async function handleWebtoonSearch(request, env, fetcher = fetch) {
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user || user.length > 200) return json({ error: 'authentication_required' }, 401);
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const params = new URL(request.url).searchParams;
  const query = text(params.get('q'), 200), platform = params.get('platform') ?? '', mode = params.get('mode') ?? 'cover';
  if (!query || !['cover', 'register', 'official', 'naver'].includes(mode) || (platform && !webtoonPlatforms.includes(platform))) return json({ error: 'invalid_query' }, 400);
  if (mode === 'official') return officialCover(request, query, text(params.get('url'), 2000), fetcher);
  if (mode === 'naver') return naverSearch(request, query, text(params.get('creator'), 243), fetcher);

  const key = env.KMAS_API_KEY?.trim();
  if (!key) return json({ error: 'catalog_not_connected' }, 503);
  const url = new URL('/openapi/search/bookAndWebtoonList', origin);
  url.search = new URLSearchParams({ prvKey: key, title: query, pageNo: '0', viewItemCnt: '25' });
  let response;
  try {
    response = await fetcher(url, {
      headers: { Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
    });
  } catch (error) {
    if (request.signal.aborted) return json({ error: 'catalog_unavailable' }, 502);
    return failure('fetch', { reason: error?.name === 'TimeoutError' ? 'timeout' : 'network' });
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 429) return json({ error: 'catalog_limited' }, 503);
    return failure('http', { status: response.status });
  }

  let payload;
  try { payload = await boundedJson(response, 500_000); }
  catch (error) { return failure('body', { reason: error?.message === 'too_large' ? 'too_large' : 'invalid_json' }); }
  const result = payload?.result;
  const state = text(result?.resultState, 20).toLowerCase();
  const message = text(result?.resultMessage, 300).replace(/\s+/g, '');
  if (state === 'error' && message.includes('잘못된키값입니다')) {
    return failure('authentication', {}, 'catalog_key_rejected', 503);
  }
  const total = result?.totalCount;
  const rows = catalogRows(payload, result);
  if (state !== 'success' || !Array.isArray(rows) || rows.length > 25) {
    return failure('result', { state: state === 'success' || state === 'error' ? state : 'unknown',
      rowKind: Array.isArray(rows) ? 'array' : 'missing',
      ...(Number.isSafeInteger(Number(total)) && total !== '' && total != null && { totalCount: Number(total) }),
      arrayLengths: [...Object.values(payload ?? {}), ...Object.values(result ?? {})]
        .filter(Array.isArray).slice(0, 8).map(list => list.length),
      ...(Array.isArray(rows) && { rows: rows.length }) });
  }
  return json(catalogResults(rows, total, query, platform, mode));
}
