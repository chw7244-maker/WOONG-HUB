import assert from 'node:assert/strict';
import test from 'node:test';
import { hobbyCards } from '../src/lib/hobby-library.ts';
import { initial, validateData } from '../src/lib/store.ts';
import { advanceWatch } from '../src/lib/watch.ts';
import { existingWebtoon, savedWebtoonCoverUrl, usableWebtoonCovers, validateWebtoonCover, webtoonCoverLoads, webtoonEntryPlatform, webtoonPlatform } from '../src/lib/webtoon.ts';
import { handleWebtoonSearch } from '../worker/webtoon.mjs';
import { archiveNewWebtoonCovers, handleWebtoonCover } from '../worker/webtoon-cover.mjs';

const secret = { KMAS_API_KEY: 'test-key' };
const lookup = (platform = '네이버웹툰') => new Request(
  `https://hub.test/api/watch/webtoons?${new URLSearchParams({ q: '예시 작품', platform })}`,
  { headers: { 'oai-authenticated-user-id': 'owner' } },
);
const row = (overrides = {}) => ({
  title: '예시작품', listSeCd: '1', pltfomCdNm: '네이버웹툰', sntncWritrNm: '예시 작가',
  imageDownloadUrl: '/common/file/atchmnflDownload.ajax?fileImageId=sample', ...overrides,
});
const payload = (rows, totalCount = rows.length) => Response.json({ result: { resultState: 'success', totalCount }, itemlist: rows });
const naverImage = 'https://shared-comic.pstatic.net/thumb/webtoon/742105/thumbnail/sample.gif';
const official = (url = 'https://m.comic.naver.com/webtoon/list?titleId=742105', q = '미래의 골동품 가게') =>
  new Request(`https://hub.test/api/watch/webtoons?${new URLSearchParams({ mode: 'official', q, url })}`, lookup());

test('a saved cover is available only when the browser loads a real image', async () => {
  const signal = new AbortController().signal;
  const probe = (naturalWidth, event) => () => ({ naturalWidth, removeAttribute() {}, set src(_) { this[event](); } });
  assert.equal(await webtoonCoverLoads(naverImage, signal, probe(480, 'onload')), true);
  assert.equal(await webtoonCoverLoads(naverImage, signal, probe(0, 'onerror')), false);
  assert.equal(await webtoonCoverLoads(naverImage, signal, probe(0, 'onload')), false);
  const aborted = new AbortController();
  const pending = webtoonCoverLoads(naverImage, aborted.signal, () => ({ removeAttribute() {} }));
  aborted.abort();
  assert.equal(await pending, false);
});

test('replacement lookup skips the saved URL and excludes broken candidates before applying a recommendation', async () => {
  const signal = new AbortController().signal;
  const previous = { cover: { imageUrl: 'https://www.kmas.or.kr/old.jpg' } };
  const broken = { cover: { imageUrl: 'https://www.kmas.or.kr/broken.jpg' } };
  const official = { cover: { imageUrl: naverImage } };
  const candidates = [previous, broken, official];
  const loads = async url => {
    assert.notEqual(url, previous.cover.imageUrl);
    return url === official.cover.imageUrl;
  };
  assert.deepEqual(await usableWebtoonCovers(candidates, 2, previous.cover.imageUrl, signal, loads), { items: [official], selected: 0 });
  assert.deepEqual(await usableWebtoonCovers(candidates, 1, previous.cover.imageUrl, signal, loads), { items: [official], selected: null });
  assert.deepEqual(await usableWebtoonCovers([previous, broken], 0, previous.cover.imageUrl, signal, loads), { items: [], selected: null });
});

test('a Naver share cover is selectable without a KMAS key when the saved title matches', async () => {
  const response = await handleWebtoonSearch(official(), {}, async (url, init) => {
    assert.equal(url.href, 'https://comic.naver.com/webtoon/list?titleId=742105');
    assert.equal(init.redirect, 'manual');
    return new Response(`<head><meta content="미래의 골동품 가게" property="og:title">
      <meta property='og:image' content='${naverImage}'></head>`);
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { recommended: 0, items: [{
    title: '미래의 골동품 가게', platform: '네이버웹툰', creator: '', cover: { source: 'naver', imageUrl: naverImage },
  }] });
});

test('official cover lookup rejects unrelated titles and limits fetches to the official work and thumbnail', async () => {
  const never = () => assert.fail('unexpected upstream request');
  assert.equal((await handleWebtoonSearch(new Request(official().url), {}, never)).status, 401);
  assert.equal((await handleWebtoonSearch(official('https://comic.naver.com.example/webtoon/list?titleId=742105'), {}, never)).status, 400);
  const metadata = image => async () => new Response(`<meta property="og:title" content="미래의 골동품 가게"><meta property="og:image" content="${image}">`);
  assert.equal((await handleWebtoonSearch(official(undefined, '다른 작품'), {}, metadata(naverImage))).status, 422);
  for (const url of [naverImage.replace('742105', '123'), naverImage.replace('shared-comic.pstatic.net', 'untrusted.test')]) {
    assert.equal((await handleWebtoonSearch(official(), {}, metadata(url))).status, 502);
  }
  assert.throws(() => validateWebtoonCover({ source: 'kmas', imageUrl: naverImage }));
});

test('Naver title search chooses a unique official release without a link and ignores previews and partial title matches', async () => {
  const query = '위닝샷!';
  const req = new Request('https://hub.test/api/watch/webtoons?' + new URLSearchParams({ mode: 'naver', q: query, creator: '강견 · 시바견' }), lookup());
  const thumbnail = naverImage.replace('742105', '778578');
  const requests = [];
  const response = await handleWebtoonSearch(req, {}, async (url, options) => {
    requests.push(url.pathname);
    assert.equal(url.origin, 'https://comic.naver.com');
    assert.equal(options.redirect, 'manual');
    if (url.pathname === '/api/search/all') {
      assert.equal(url.searchParams.get('keyword'), query);
      return Response.json({
        searchBestChallengeResult: { totalCount: 1, searchViewList: [{ titleId: 757220, titleName: query, webtoonLevelCode: 'BEST_CHALLENGE' }] },
        searchWebtoonResult: { totalCount: 3, searchViewList: [
          { titleId: 778578, titleName: query, webtoonLevelCode: 'WEBTOON', displayAuthor: '강견 / 시바견' },
          { titleId: 42, titleName: '위닝샷! 외전', webtoonLevelCode: 'WEBTOON' },
          { titleId: 757220, titleName: query, webtoonLevelCode: 'BEST_CHALLENGE' },
        ] },
      });
    }
    assert.equal(url.searchParams.get('titleId'), '778578');
    return new Response(`<head><meta property="og:title" content="${query}"><meta property="og:image" content="${thumbnail}"></head>`);
  });
  assert.equal(response.status, 200);
  assert.deepEqual(requests, ['/api/search/all', '/webtoon/list']);
  assert.deepEqual(await response.json(), { items: [{ title: query, platform: '네이버웹툰', creator: '강견 / 시바견',
    cover: { source: 'naver', imageUrl: thumbnail } }], recommended: 0 });
});

test('Naver title search leaves ambiguous results and author mismatches for review', async () => {
  const query = '동명 작품';
  function lookupNaver(creator) {
    const req = new Request('https://hub.test/api/watch/webtoons?' + new URLSearchParams({ mode: 'naver', q: query, creator }), lookup());
    return handleWebtoonSearch(req, {}, async url => {
      if (url.pathname === '/api/search/all') return Response.json({ searchWebtoonResult: { totalCount: 2, searchViewList: [
        { titleId: 123, titleName: query, webtoonLevelCode: 'WEBTOON', displayAuthor: '가람' },
        { titleId: 456, titleName: query, webtoonLevelCode: 'WEBTOON', displayAuthor: '누리' },
      ] } });
      const image = naverImage.replace('742105', url.searchParams.get('titleId'));
      return new Response(`<meta property="og:title" content="${query}"><meta property="og:image" content="${image}">`);
    }).then(response => response.json());
  }
  const matching = await lookupNaver('누리');
  assert.equal(matching.recommended, 0);
  assert.deepEqual(matching.items.map(item => item.creator), ['누리']);
  for (const creator of ['', '다른 작가']) {
    const uncertain = await lookupNaver(creator);
    assert.equal(uncertain.recommended, null);
    assert.equal(uncertain.items.length, 2);
  }
});

test('search is owner-scoped and requires a configured KMAS secret', async () => {
  const never = () => assert.fail('unexpected upstream call');
  assert.equal((await handleWebtoonSearch(new Request(lookup().url), secret, never)).status, 401);
  const missing = await handleWebtoonSearch(lookup(), {}, never);
  assert.equal(missing.status, 503);
  assert.deepEqual(await missing.json(), { error: 'catalog_not_connected' });
  assert.equal((await handleWebtoonSearch(lookup('unknown'), secret, never)).status, 400);
});

test('distinguishes the provider’s HTTP 200 key rejection from an empty catalog', async () => {
  const rejected = await handleWebtoonSearch(lookup(), secret, async () => Response.json({
    result: { resultState: 'error', resultMessage: '잘못된 키 값 입니다. ' },
  }));
  assert.equal(rejected.status, 503);
  assert.deepEqual(await rejected.json(), { error: 'catalog_key_rejected' });
  const empty = await handleWebtoonSearch(lookup(), secret, async () => Response.json({
    result: { resultState: 'success', totalCount: 0 },
  }));
  assert.deepEqual(await empty.json(), { items: [], recommended: null });
});

test('reads case variants and identifies a single list of catalog records', async () => {
  const result = { resultState: 'success', totalCount: '1' };
  for (const body of [
    { result, itemList: [row()] },
    { result: { ...result, itemList: [row()] } },
    { result, rows: [row()], unrelated: ['ignored'] },
  ]) {
    const response = await handleWebtoonSearch(lookup(), secret, async () => Response.json(body));
    const { items, recommended } = await response.json();
    assert.equal(recommended, 0);
    assert.equal(items[0].title, '예시작품');
  }
  const unexpected = await handleWebtoonSearch(lookup(), secret, async () => Response.json({ result, unrelated: ['ignored'] }));
  assert.equal(unexpected.status, 502);
});

test('search excludes print editions and preselects a unique exact title and platform', async () => {
  const response = await handleWebtoonSearch(lookup(), secret, async (url, init) => {
    assert.equal(url.origin + url.pathname, 'https://www.kmas.or.kr/openapi/search/bookAndWebtoonList');
    assert.equal(url.searchParams.get('prvKey'), secret.KMAS_API_KEY);
    assert.equal(url.searchParams.get('title'), '예시 작품');
    assert.equal(init.redirect, 'manual');
    return payload([
      row({ listSeCd: '2', isbn: '9780000000000' }),
      row({ pltfomCdNm: '카카오웹툰', imageDownloadUrl: '/cover/other.jpg' }),
      row({ subtitl: '시즌 2', imageDownloadUrl: '/cover/season2.jpg' }),
      row({ title: '다른 작품', imageDownloadUrl: '/cover/different.jpg' }),
      row(),
    ]);
  });
  const { items, recommended } = await response.json();
  assert.equal(recommended, 0);
  assert.deepEqual(items[0], { title: '예시작품', platform: '네이버웹툰', creator: '예시 작가',
    cover: { source: 'kmas', imageUrl: 'https://www.kmas.or.kr/common/file/atchmnflDownload.ajax?fileImageId=sample' } });
  assert.deepEqual(items.map(item => item.title), ['예시작품', '예시작품', '예시작품 · 시즌 2', '다른 작품']);
});

test('ambiguous, incomplete and platform-less matches require review', async () => {
  for (const [request, rows, total] of [
    [lookup(), [row(), row({ imageDownloadUrl: '' })], 2],
    [lookup(), [row()], 50],
    [lookup(''), [row()], 1],
    [lookup(), [row(), row({ imageDownloadUrl: 'https://kmas.or.kr.evil.test/cover.jpg' })], 2],
  ]) {
    const result = await handleWebtoonSearch(request, secret, async () => payload(rows, total));
    const { items, recommended } = await result.json();
    assert.equal(recommended, null);
    assert.equal(items.length, 1);
  }
  const limited = await handleWebtoonSearch(lookup(), secret, async () => new Response(null, { status: 429 }));
  assert.deepEqual(await limited.json(), { error: 'catalog_limited' });
});

test('registration finds catalog webtoons with or without covers and ranks exact titles first', async () => {
  const url = new URL(lookup().url);
  url.searchParams.set('mode', 'register');
  const response = await handleWebtoonSearch(new Request(url, lookup()), secret, async () => payload([
    row({ title: '예시작품 특별편', mastrId: 'special', imageDownloadUrl: '' }),
    row({ mastrId: 123, imageDownloadUrl: '' }),
    row({ mastrId: 123, title: '중복 자료', imageDownloadUrl: '' }),
    row({ mastrId: 'other', pltfomCdNm: '카카오웹툰' }),
    row({ listSeCd: '2', isbn: '9780000000000' }),
  ]));
  const { items } = await response.json();
  assert.deepEqual(items.map(item => item.catalog.id), ['123', 'other', 'special']);
  assert.deepEqual(items[0], { title: '예시작품', catalog: { source: 'kmas', id: '123', platform: '네이버웹툰', creator: '예시 작가' } });
  assert.equal(items[1].cover.source, 'kmas');
});

test('catalog metadata preserves linked webtoons and distinguishes same-name works on different platforms', () => {
  const now = '2026-12-01T01:00:00.000Z';
  const catalog = { source: 'kmas', id: '123', platform: '네이버 웹툰', creator: '예시 작가' };
  const entry = { id: 'linked', kind: 'watch', title: '예시 작품', detail: '', category: '', status: '', url: '',
    date: '', done: false, createdAt: now, watch: { type: 'webtoon', status: 'watching', updatedAt: now, webtoonCatalog: catalog } };
  const saved = validateData(JSON.parse(JSON.stringify({ ...initial, entries: [entry] }))).entries[0];
  assert.deepEqual(advanceWatch(saved).watch.webtoonCatalog, catalog);
  assert.equal(webtoonEntryPlatform(saved), '네이버웹툰');
  assert.equal(existingWebtoon([saved], { title: '다른 표시명', catalog })?.id, 'linked');
  assert.equal(existingWebtoon([saved], { title: '예시작품', catalog: { ...catalog, id: '456', platform: '카카오웹툰' } }), undefined);
  const legacy = { ...entry, url: 'https://comic.naver.com/webtoon/list?titleId=100', watch: { ...entry.watch, webtoonCatalog: undefined } };
  assert.equal(existingWebtoon([legacy], { title: '예시작품', catalog })?.id, 'linked');
  assert.equal(existingWebtoon([legacy], { title: '예시작품', catalog: { ...catalog, platform: '카카오웹툰' } }), undefined);
  assert.equal(existingWebtoon([saved], { title: '예시작품', catalog }, 'linked'), undefined);
});

test('official links identify only known platforms and cover data survives backup and progress', () => {
  assert.equal(webtoonPlatform('https://comic.naver.com/webtoon/list?titleId=100'), '네이버웹툰');
  assert.equal(webtoonPlatform('https://page.kakao.com/content/100'), '카카오페이지');
  assert.equal(webtoonPlatform('https://webtoon.kakao.com/content/예시/100'), '카카오웹툰');
  assert.equal(webtoonPlatform('https://comic.naver.com.example/webtoon/list?titleId=100'), '');
  assert.equal(webtoonPlatform('https://comic.naver.com/webtoon'), '');
  const imageUrl = 'https://www.kmas.or.kr/cover.jpg';
  const webtoonCover = { source: 'kmas', imageUrl };
  assert.throws(() => validateWebtoonCover({ ...webtoonCover, imageUrl: imageUrl + '?prvKey=secret' }));
  const now = '2026-11-26T01:00:00.000Z';
  const entry = { id: 'sample', kind: 'watch', title: '예시 작품', detail: '메모', category: '', status: '', url: '',
    date: '', done: false, createdAt: now, watch: { type: 'webtoon', status: 'watching', progress: 12, weekday: 2,
      rating: 5, updatedAt: now, newsEvents: ['resume'], webtoonCover } };
  const data = validateData(JSON.parse(JSON.stringify({ ...initial, entries: [entry] })));
  assert.deepEqual(data.entries, [entry]);
  assert.deepEqual(advanceWatch(data.entries[0]).watch.webtoonCover, webtoonCover);
  assert.equal(hobbyCards(data.entries, 'all', new Set())[0].poster, savedWebtoonCoverUrl(webtoonCover));
  assert.throws(() => validateData({ ...data, entries: [{ ...entry, watch: { type: 'movie', status: 'planned', updatedAt: now, webtoonCover } }] }));
});

function storedImages() {
  const files = new Map();
  return {
    files,
    head: async key => files.get(key),
    get: async key => files.get(key),
    put: async (key, body, { httpMetadata }) => files.set(key, { body, httpMetadata }),
  };
}

const coverUrl = 'https://www.kmas.or.kr/common/file/atchmnflDownload.ajax?fileImageId=cover-one';
const storedEntry = { kind: 'watch', watch: { type: 'webtoon', webtoonCover: { source: 'kmas', imageUrl: coverUrl } } };
const gif = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), char => char.charCodeAt(0));
const coverRequest = (user, source = coverUrl) => new Request('https://hub.test' + savedWebtoonCoverUrl({ source: 'kmas', imageUrl: source }), {
  headers: user ? { 'oai-authenticated-user-id': user } : {},
});

test('an imported cover stays available without the provider and is isolated by account', async () => {
  const bucket = storedImages();
  let calls = 0;
  const fetcher = async (url, options) => {
    calls++;
    assert.equal(url, coverUrl);
    assert.equal(options.redirect, 'manual');
    return new Response(gif, { headers: { 'Content-Type': 'application/octet-stream' } });
  };
  await archiveNewWebtoonCovers(bucket, 'owner', [], [storedEntry], fetcher);
  await archiveNewWebtoonCovers(bucket, 'owner', [storedEntry], [storedEntry], fetcher);
  assert.equal(calls, 1);
  assert.equal(bucket.files.size, 1);
  const unavailable = () => assert.fail('must not depend on the provider or document for a stored image');
  const saved = await handleWebtoonCover(coverRequest('owner'), bucket, unavailable, unavailable);
  assert.equal(saved.headers.get('Content-Type'), 'image/gif');
  assert.equal(saved.headers.get('Cache-Control'), 'private, max-age=604800, stale-while-revalidate=2592000');
  assert.deepEqual(new Uint8Array(await saved.arrayBuffer()), gif);
  assert.equal((await handleWebtoonCover(coverRequest('visitor'), bucket, async () => [], unavailable)).status, 404);
  assert.equal((await handleWebtoonCover(coverRequest(), bucket, unavailable, unavailable)).status, 401);
  assert.equal((await handleWebtoonCover(coverRequest('owner', 'https://other.test/cover.gif'), bucket, unavailable, unavailable)).status, 400);
});

test('a legacy saved cover can retry after an upstream failure and persists only raster data', async () => {
  const bucket = storedImages();
  const read = async () => [storedEntry];
  const error = await handleWebtoonCover(coverRequest('owner'), bucket, read,
    async () => new Response('<html>provider error</html>', { headers: { 'Content-Type': 'application/octet-stream' } }));
  assert.equal(error.status, 502);
  assert.equal(bucket.files.size, 0);
  const valid = await handleWebtoonCover(coverRequest('owner'), bucket, read,
    async () => new Response(gif, { headers: { 'Content-Type': 'image/gif' } }));
  assert.equal(valid.status, 200);
  assert.equal(bucket.files.size, 1);
});

test('an official thumbnail survives backup and is served from the same private storage path', async () => {
  const webtoonCover = { source: 'naver', imageUrl: naverImage };
  const now = '2026-12-01T01:00:00.000Z';
  const entry = { id: 'naver', kind: 'watch', title: '미래의 골동품 가게', detail: '', category: '', status: '', url: '',
    date: '', done: false, createdAt: now, watch: { type: 'webtoon', status: 'watching', updatedAt: now, webtoonCover } };
  const { entries } = validateData(JSON.parse(JSON.stringify({ ...initial, entries: [entry] })));
  assert.deepEqual(entries[0].watch.webtoonCover, webtoonCover);
  const bucket = storedImages();
  await archiveNewWebtoonCovers(bucket, 'owner', [], entries, async url => {
    assert.equal(url, naverImage);
    return new Response(gif, { headers: { 'Content-Type': 'image/gif' } });
  });
  const never = () => assert.fail('must read the saved image');
  const response = await handleWebtoonCover(coverRequest('owner', naverImage), bucket, never, never);
  assert.equal(response.status, 200);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), gif);
});
