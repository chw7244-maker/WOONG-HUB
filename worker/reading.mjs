import { bookCoverUrl, bookIsbnKey, daumBookCoverSource, daumBookId, naverSeriesOrigin, normalizeIsbn, normalizeReadingCoverUrl, readingHttpsUrl, readingNovelLink } from '../src/lib/reading.ts';
import { boundedJson, boundedText } from './compress.mjs';
import { decodeHtml, openGraph } from './open-graph.mjs';

const maxResults = 8;
const json = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'X-Content-Type-Options': 'nosniff' },
});
const text = (value, max = 200) => typeof value === 'string'
  ? decodeHtml(value.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim().slice(0, max) : '';
const titleKey = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const bookIsbns = value => typeof value === 'string' ? value.trim().split(/\s+/).map(normalizeIsbn).filter(Boolean) : [];

function bookCandidate(item) {
  const title = text(item?.title);
  if (!title) return [];
  const author = Array.isArray(item.authors) ? item.authors.map(name => text(name, 120)).filter(Boolean).join(', ').slice(0, 120) : '';
  const url = readingHttpsUrl(item.url);
  const isbn = bookIsbns(item.isbn).sort((a, b) => b.length - a.length)[0];
  return [{ title, author, publisher: text(item.publisher, 120), isbn,
    url: url?.href, thumbnail: normalizeReadingCoverUrl(item.thumbnail) }];
}

async function kakaoSearch(path, params, key, fetcher, signal) {
  const response = await fetcher(`https://dapi.kakao.com/${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `KakaoAK ${key}`, Accept: 'application/json' }, redirect: 'manual', signal,
  });
  if (!response.ok) {
    await response.body?.cancel();
    const error = response.status === 429 ? 'catalog_limited' : [401, 403].includes(response.status) ? 'catalog_key_rejected' : 'catalog_unavailable';
    return { error };
  }
  const { documents } = await boundedJson(response, 500_000);
  return Array.isArray(documents) ? { documents } : { error: 'catalog_unavailable' };
}

async function pageHtml(url, fetcher, signal) {
  const response = await fetcher(url, { headers: { Accept: 'text/html' }, redirect: 'manual', signal });
  if (response.ok) return boundedText(response, 750_000);
  await response.body?.cancel();
  throw new Error('official_page_unavailable');
}

async function naverResults(query, fetcher, signal) {
  const params = new URLSearchParams({ t: 'novel', q: query });
  const html = await pageHtml(`${naverSeriesOrigin}/search/search.series?${params}`, fetcher, signal);
  return [...new Set([...html.matchAll(/href="(\/novel\/detail\.series\?productNo=\d+)"[^>]*class="[^"]*nov\.title/gi)]
    .map(match => match[1]))].slice(0, maxResults).map(url => readingNovelLink(url, naverSeriesOrigin)).filter(Boolean);
}

async function novelDetails(link, document, fetcher, signal) {
  const naver = link.platform === '네이버 시리즈';
  const detailUrl = naver ? `https://m.series.naver.com/novel/detail.series?productNo=${link.id}` : link.url;
  const html = await pageHtml(detailUrl, fetcher, signal).catch(() => '');
  const fields = openGraph(html);
  const pageTitle = text(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]);
  const webTitle = text(document?.title);
  const novelLabel = /\s*[-–]\s*웹소설\s*\|\s*카카오페이지$/;
  let title = text(fields.get('og:title'));
  let author = '';
  if (naver && title) {
    author = text(fields.get('og:description')).match(/,\s*작가:\s*(.+)$/)?.[1]?.slice(0, 120) ?? '';
  } else if (naver) {
    title = webTitle.replace(/\s*[-:|]\s*네이버\s*시리즈$/, '');
  } else if (novelLabel.test(pageTitle) || novelLabel.test(webTitle)) {
    title = (novelLabel.test(pageTitle) ? pageTitle : webTitle).replace(novelLabel, '');
    const head = html.split(/<\/head\s*>/i, 1)[0];
    for (const [, data] of head.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([^<]*)<\/script>/gi)) {
      try {
        const schema = JSON.parse(data);
        const series = (schema?.['@graph'] ?? [schema]).find(entry => entry?.['@type'] === 'CreativeWorkSeries' && entry.genre === '웹소설');
        if (series) author = text(series.author?.name, 120);
      } catch { continue; }
    }
  } else { return; }
  if (!title || title === '네이버 시리즈' || /[[(［(]\s*(?:단행본|eBook)\s*[\])］)]/i.test(title)) return;
  return { title, author, platform: link.platform, url: link.url, thumbnail: normalizeReadingCoverUrl(fields.get('og:image')) };
}

export async function findReadingCover(entry, env, fetcher, requestSignal) {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(6000)]);
  if (entry.watch.type === 'novel') {
    const link = readingNovelLink(entry.url);
    if (!link) return;
    const item = await novelDetails(link, undefined, fetcher, signal);
    return item?.thumbnail;
  }
  const key = env.KAKAO_REST_API_KEY?.trim();
  const isbn = normalizeIsbn(entry.watch.isbn);
  const bookId = daumBookId(entry.url);
  if (!key || (!isbn && !bookId)) return;
  const result = await kakaoSearch('v3/search/book', { query: isbn ?? entry.title.slice(0, 100), target: isbn ? 'isbn' : 'title', size: '20' }, key, fetcher, signal);
  const item = result.documents?.find(item => isbn ? bookIsbns(item?.isbn).includes(isbn) : daumBookId(item?.url) === bookId);
  return normalizeReadingCoverUrl(item?.thumbnail);
}

export async function handleBookCoverLookup(request, env, fetcher = fetch) {
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user || user.length > 200) return json({error:'authentication_required'},401);
  if (request.method !== 'GET') return json({error:'method_not_allowed'},405);
  const isbn = bookIsbnKey(new URL(request.url).searchParams.get('isbn'));
  if (!isbn) return json({error:'invalid_query'},400);
  const key = env.KAKAO_REST_API_KEY?.trim();
  if (!key) return json({cover:null});
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(6000)]);
    const result = await kakaoSearch('v3/search/book', {query:isbn,target:'isbn',size:String(maxResults)}, key, fetcher, signal);
    if (result.error) return json({error:result.error},502);
    for (const item of result.documents) {
      if (!bookIsbns(item?.isbn).some(candidate => bookIsbnKey(candidate) === isbn)) continue;
      const url = bookCoverUrl(item.thumbnail, daumBookCoverSource);
      if (url) return json({cover:{url,source:daumBookCoverSource}});
    }
    return json({cover:null});
  } catch { return json({error:'catalog_unavailable'},502); }
}

async function novelSearch(query, key, fetcher, signal) {
  const [daum, naver] = await Promise.all([
    kakaoSearch('v2/search/web', { query: `${query} 카카오페이지`, size: '20' }, key, fetcher, signal)
      .catch(() => ({ error: 'catalog_unavailable' })),
    naverResults(query, fetcher, signal).catch(() => null),
  ]);
  const links = new Map();
  for (const document of daum.documents ?? []) {
    const link = readingNovelLink(document?.url);
    if (link && !links.has(link.url)) links.set(link.url, { link, document });
  }
  for (const link of naver ?? []) if (!links.has(link.url)) links.set(link.url, { link });
  const matches = await Promise.all([...links.values()].slice(0, 12)
    .map(({ link, document }) => novelDetails(link, document, fetcher, signal)));
  const queryKey = titleKey(query);
  const items = matches.filter(item => item && titleKey(item.title).includes(queryKey))
    .sort((a, b) => Number(titleKey(b.title) === queryKey) - Number(titleKey(a.title) === queryKey)).slice(0, maxResults);
  return items.length || !daum.error ? { items } : { error: daum.error };
}

export async function handleReadingSearch(request, env, fetcher = fetch) {
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user || user.length > 200) return json({ error: 'authentication_required' }, 401);
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const params = new URL(request.url).searchParams;
  const type = params.get('type'), query = params.get('q')?.trim();
  if (!['book', 'novel'].includes(type) || !query || query.length > 100 || !titleKey(query)) return json({ error: 'invalid_query' }, 400);
  const key = env.KAKAO_REST_API_KEY?.trim();
  if (!key) return json({ error: 'catalog_not_connected' }, 503);
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8000)]);
  try {
    const isbn = normalizeIsbn(query);
    const result = type === 'book'
      ? await kakaoSearch('v3/search/book', { query: isbn ?? query, target: isbn ? 'isbn' : 'title', size: String(maxResults) }, key, fetcher, signal)
      : await novelSearch(query, key, fetcher, signal);
    if (result.error) return json({ error: result.error }, result.error === 'catalog_unavailable' ? 502 : 503);
    return json({ items: result.items ?? result.documents.slice(0, maxResults).flatMap(bookCandidate) });
  } catch { return json({ error: 'catalog_unavailable' }, 502); }
}
