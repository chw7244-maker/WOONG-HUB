import assert from 'node:assert/strict';
import test from 'node:test';
import { savedReadingCoverUrl } from '../src/lib/reading.ts';
import { archiveNewReadingCovers, handleReadingCover } from '../worker/reading-cover.mjs';

const gif = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), char => char.charCodeAt(0));
const image = () => new Response(gif, { headers: { 'Content-Type': 'image/gif' } });
const bookCover = 'https://search1.kakaocdn.net/thumb/original.gif';
const novelCover = 'https://comicthumb-phinf.pstatic.net/expired.gif';
const book = { kind: 'watch', title: '아몬드', url: 'https://search.daum.net/search?w=bookpage&bookId=532619',
  watch: { type: 'book', isbn: '9788936434267', readingCoverUrl: bookCover } };
const novel = { kind: 'watch', title: '어두운 바다의 등불이 되어', url: 'https://series.naver.com/novel/detail.series?productNo=8063866',
  watch: { type: 'novel', readingCoverUrl: novelCover } };
const request = (source, user = 'owner') => new Request('https://hub.test' + savedReadingCoverUrl(source), {
  headers: user ? { 'oai-authenticated-user-id': user } : {},
});

function makeBucket() {
  const files = new Map();
  return { files, head: async key => files.get(key), get: async key => files.get(key),
    put: async (key, body, { httpMetadata, onlyIf }) => {
      assert.equal(onlyIf.etagDoesNotMatch, '*');
      if (files.has(key)) return null;
      files.set(key, { body, httpMetadata });
    } };
}

test('new reading covers are stored on save and served without contacting their source', async () => {
  const bucket = makeBucket();
  const fetched = [];
  const fetcher = (url, options) => {
    assert.equal(options.redirect, 'manual');
    fetched.push(url);
    return image();
  };
  await archiveNewReadingCovers(bucket, 'owner', [], [book, novel, book], fetcher);
  await archiveNewReadingCovers(bucket, 'owner', [book, novel], [book, novel], fetcher);
  assert.deepEqual(new Set(fetched), new Set([bookCover, novelCover]));
  assert.equal(fetched.length, 2);
  const env = { WEBTOON_COVERS: bucket };
  const never = () => assert.fail('serving a saved cover must not need the upstream source or the document');
  for (const source of [bookCover, novelCover]) {
    const response = await handleReadingCover(request(source), env, never, never);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'private, max-age=604800, stale-while-revalidate=2592000');
    assert.equal(response.headers.get('Content-Type'), 'image/gif');
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), gif);
  }
  assert.equal((await handleReadingCover(request(bookCover, ''), env, never, never)).status, 401);
  assert.equal((await handleReadingCover(request(bookCover, 'visitor'), env, async () => [], never)).status, 404);
  assert.equal((await handleReadingCover(request('https://example.org/cover.gif'), env, never, never)).status, 400);
});

test('expired existing covers can be recovered by official novel ID or exact book ISBN', async () => {
  const bucket = makeBucket();
  const env = { WEBTOON_COVERS: bucket, KAKAO_REST_API_KEY: 'test-key' };
  const recoveredNovel = 'https://comicthumb-phinf.pstatic.net/recovered.gif';
  const recoveredBook = 'https://search1.kakaocdn.net/thumb/recovered.gif';
  const fetcher = (value, options) => {
    const url = new URL(value);
    if ([bookCover, novelCover].includes(url.href)) return new Response(null, { status: 404 });
    if (url.href === recoveredBook || url.href === recoveredNovel) return image();
    if (url.href === 'https://m.series.naver.com/novel/detail.series?productNo=8063866') {
      return new Response(`<meta property="og:title" content="${novel.title}"><meta property="og:image" content="${recoveredNovel}">`);
    }
    assert.equal(url.hostname, 'dapi.kakao.com');
    assert.equal(url.searchParams.get('query'), book.watch.isbn);
    assert.equal(url.searchParams.get('target'), 'isbn');
    assert.equal(options.headers.Authorization, 'KakaoAK test-key');
    return Response.json({ documents: [
      { isbn: '9788936438753', thumbnail: 'https://search1.kakaocdn.net/wrong-edition.gif' },
      { isbn: '8936434268 9788936434267', thumbnail: recoveredBook },
    ] });
  };
  for (const source of [bookCover, novelCover]) {
    const response = await handleReadingCover(request(source), env, async () => [book, novel], fetcher);
    assert.equal(response.status, 200);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), gif);
    const never = () => assert.fail('the recovered image should be stored under the original reference');
    assert.equal((await handleReadingCover(request(source), env, never, never)).status, 200);
  }
  assert.equal(bucket.files.size, 2);
});

test('loading a cover with no archive creates a copy and discards non-image responses', async () => {
  const bucket = makeBucket();
  const env = { WEBTOON_COVERS: bucket };
  const old = { ...book, url: '', watch: { type: 'book', readingCoverUrl: bookCover } };
  const readEntries = async () => [old];
  const wrong = () => new Response('<html>expired</html>', { headers: { 'Content-Type': 'image/gif' } });
  assert.equal((await handleReadingCover(request(bookCover), env, readEntries, wrong)).status, 502);
  assert.equal(bucket.files.size, 0);
  assert.equal((await handleReadingCover(request(bookCover), env, readEntries, image)).status, 200);
  assert.equal(bucket.files.size, 1);
});

test('older records without a cover URL recover by work ID and respect a hidden cover', async () => {
  const bucket = makeBucket();
  const env = { WEBTOON_COVERS: bucket };
  const stored = { ...novel, id: 'saved-novel', watch: { type: 'novel' } };
  const readEntries = async user => user === 'owner' ? [stored] : [];
  const byId = (user = 'owner') => new Request('https://hub.test/api/watch/reading-cover?id=saved-novel', {
    headers: { 'oai-authenticated-user-id': user },
  });
  const fetched = [];
  const fetcher = value => {
    fetched.push(value);
    return value === novelCover ? image() : new Response(`<meta property="og:title" content="${novel.title}"><meta property="og:image" content="${novelCover}">`);
  };
  assert.equal((await handleReadingCover(byId(), env, readEntries, fetcher)).status, 200);
  assert.deepEqual(fetched, ['https://m.series.naver.com/novel/detail.series?productNo=8063866', novelCover]);
  assert.equal(bucket.files.size, 1);
  const never = () => assert.fail('the recovered copy should be served from storage');
  assert.equal((await handleReadingCover(byId(), env, readEntries, never)).status, 200);
  assert.equal((await handleReadingCover(byId('visitor'), env, readEntries, never)).status, 404);
  stored.watch.readingCoverHidden = true;
  assert.equal((await handleReadingCover(byId(), env, readEntries, never)).status, 404);
});
