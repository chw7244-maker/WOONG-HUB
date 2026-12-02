import assert from 'node:assert/strict';
import test from 'node:test';
import { handleReadingSearch } from '../worker/reading.mjs';
import { validateWatch } from '../src/lib/watch.ts';

const env = { KAKAO_REST_API_KEY: 'test-key' };
const request = (type, query, authenticated = true) => new Request(`https://hub.example/api/watch/reading?${new URLSearchParams({ type, q: query })}`, {
  headers: authenticated ? { 'oai-authenticated-user-id': 'reader' } : {},
});

test('book lookup prefers ISBN-13 and keeps search thumbnails separate from reading records', async () => {
  const response = await handleReadingSearch(request('book', '978-89-546-6330-5'), env, async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin + url.pathname, 'https://dapi.kakao.com/v3/search/book');
    assert.equal(url.searchParams.get('target'), 'isbn');
    assert.equal(url.searchParams.get('query'), '9788954663305');
    assert.equal(options.headers.Authorization, 'KakaoAK test-key');
    assert.equal(options.redirect, 'manual');
    return Response.json({ documents: [{ title: '작품 &amp; 기록', authors: ['김 작가'], publisher: '출판사',
      isbn: '8954663303 9788954663305', url: 'https://search.daum.net/example', thumbnail: 'https://search1.kakaocdn.net/example' }] });
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  const { items: [item] } = await response.json();
  assert.deepEqual(item, { title: '작품 & 기록', author: '김 작가', publisher: '출판사', isbn: '9788954663305',
    url: 'https://search.daum.net/example', thumbnail: 'https://search1.kakaocdn.net/example' });
  const record = validateWatch({ ...item, type: 'book', status: 'watching', progress: 7, totalPages: 100, updatedAt: '2026-12-02T00:00:00Z' });
  assert.equal(record.isbn, item.isbn);
  assert.equal(record.progress, 7);
  assert.equal(record.totalPages, 100);
  assert.equal(record.thumbnail, undefined);
});

test('novel lookup keeps only verified titles and never forwards the key to official platforms', async () => {
  const fetcher = async (input, options) => {
    const url = new URL(input);
    if (url.hostname === 'dapi.kakao.com') return Response.json({ documents: [
      { url: 'https://page.kakao.com/content/17', title: '<b>작품 제목</b> - 웹소설 | 카카오페이지' },
      { url: 'https://page.kakao.com/content/18', title: '작품 제목 - 웹툰 | 카카오페이지' },
      { url: 'https://page.kakao.com.evil.example/content/19', title: '작품 제목 - 웹소설 | 카카오페이지' },
      { url: 'https://series.naver.com/comic/detail.series?productNo=20', title: '작품 제목' },
    ] });
    assert.equal(options.headers.Authorization, undefined);
    if (url.hostname === 'series.naver.com' && url.pathname.startsWith('/search/')) {
      return new Response(`<a href="/novel/detail.series?productNo=21" class="N=a:nov.title">작품 제목</a>`);
    }
    if (url.hostname === 'm.series.naver.com') return new Response('<meta property="og:title" content="작품 제목"><meta property="og:description" content="줄거리, 작가: 김 작가"/>');
    if (url.href === 'https://page.kakao.com/content/17') return new Response('<title>작품 제목 - 웹소설 | 카카오페이지</title>');
    if (url.href === 'https://page.kakao.com/content/18') return new Response('<title>작품 제목 - 웹툰 | 카카오페이지</title>');
    assert.fail(`Unexpected request to ${url.hostname}`);
  };
  const response = await handleReadingSearch(request('novel', '작품 제목'), env, fetcher);
  const { items } = await response.json();
  assert.deepEqual(items.map(({ title, author, platform, url }) => [title, author, platform, url]), [
    ['작품 제목', '', '카카오페이지', 'https://page.kakao.com/content/17'],
    ['작품 제목', '김 작가', '네이버 시리즈', 'https://series.naver.com/novel/detail.series?productNo=21'],
  ]);
});

test('reading search requires authentication and reports provider rejection without leaking details', async () => {
  const denied = await handleReadingSearch(request('book', '아몬드', false), env, () => assert.fail('unauthenticated lookup'));
  assert.equal(denied.status, 401);
  const missing = await handleReadingSearch(request('book', '아몬드'), {}, () => assert.fail('missing key lookup'));
  assert.deepEqual(await missing.json(), { error: 'catalog_not_connected' });
  const rejected = await handleReadingSearch(request('book', '아몬드'), env, () => new Response('private provider error', { status: 401 }));
  assert.equal(rejected.status, 503);
  assert.deepEqual(await rejected.json(), { error: 'catalog_key_rejected' });
});
