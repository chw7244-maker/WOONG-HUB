import assert from 'node:assert/strict';
import test from 'node:test';
import { handleReadingSearch } from '../worker/reading.mjs';
import { hobbyCards } from '../src/lib/hobby-library.ts';
import { savedReadingCoverUrl } from '../src/lib/reading.ts';
import { initial, validateData } from '../src/lib/store.ts';
import { validateWatch, watchCoverUrl } from '../src/lib/watch.ts';

const env = { KAKAO_REST_API_KEY: 'test-key' };
const request = (type, query, authenticated = true) => new Request(`https://hub.example/api/watch/reading?${new URLSearchParams({ type, q: query })}`, {
  headers: authenticated ? { 'oai-authenticated-user-id': 'reader' } : {},
});

test('book lookup prefers ISBN-13 and saves the chosen cover URL with reading progress', async () => {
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
  const record = validateWatch({ ...item, readingCoverUrl: item.thumbnail, type: 'book', status: 'watching', progress: 7, totalPages: 100, updatedAt: '2026-12-02T00:00:00Z' });
  assert.equal(record.isbn, item.isbn);
  assert.equal(record.progress, 7);
  assert.equal(record.totalPages, 100);
  assert.equal(watchCoverUrl(record), savedReadingCoverUrl(item.thumbnail));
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
    if (url.hostname === 'm.series.naver.com') return new Response('<meta property="og:title" content="작품 제목"><meta property="og:description" content="줄거리, 작가: 김 작가"/><meta property="og:image" content="https://comicthumb-phinf.pstatic.net/cover.jpg"/>');
    if (url.href === 'https://page.kakao.com/content/17') return new Response('<title>작품 제목 - 웹소설 | 카카오페이지</title><meta property="og:image" content="https://page.kakaocdn.net/pageweb/shared/ogImage.png"/>');
    if (url.href === 'https://page.kakao.com/content/18') return new Response('<title>작품 제목 - 웹툰 | 카카오페이지</title>');
    assert.fail(`Unexpected request to ${url.hostname}`);
  };
  const response = await handleReadingSearch(request('novel', '작품 제목'), env, fetcher);
  const { items } = await response.json();
  assert.deepEqual(items.map(({ title, author, platform, url }) => [title, author, platform, url]), [
    ['작품 제목', '', '카카오페이지', 'https://page.kakao.com/content/17'],
    ['작품 제목', '김 작가', '네이버 시리즈', 'https://series.naver.com/novel/detail.series?productNo=21'],
  ]);
  assert.equal(items[0].thumbnail, undefined);
  assert.equal(items[1].thumbnail, 'https://comicthumb-phinf.pstatic.net/cover.jpg');
});

test('a reading cover survives the backup round trip and appears across shelves', () => {
  const entry = { id: 'reading-cover', kind: 'watch', title: '작품 제목', detail: '', category: '', status: '', url: '', date: '',
    done: false, createdAt: '2026-12-02T00:00:00Z', watch: { type: 'novel', status: 'watching', progress: 14,
      updatedAt: '2026-12-02T00:00:00Z', readingCoverUrl: 'https://comicthumb-phinf.pstatic.net/cover.jpg?type=m600x314' } };
  const { entries: [restored] } = validateData(JSON.parse(JSON.stringify({ ...initial, entries: [entry] })));
  assert.equal(restored.watch.progress, 14);
  assert.equal(watchCoverUrl(restored.watch), savedReadingCoverUrl(entry.watch.readingCoverUrl));
  assert.equal(hobbyCards([restored], 'all', new Set())[0].poster, savedReadingCoverUrl(entry.watch.readingCoverUrl));
  assert.equal(watchCoverUrl(validateWatch({ ...restored.watch, readingCoverUrl: undefined })), '');
  const old = { ...restored, url: 'https://series.naver.com/novel/detail.series?productNo=21',
    watch: validateWatch({ ...restored.watch, readingCoverUrl: undefined }) };
  const poster = new URL(hobbyCards([old], 'all', new Set())[0].poster, 'https://hub.example');
  assert.equal(poster.pathname, '/api/watch/reading-cover');
  assert.equal(poster.searchParams.get('id'), old.id);
  assert.equal(poster.searchParams.get('work'), old.url);
  assert.equal(watchCoverUrl(validateWatch({ ...old.watch, readingCoverHidden: true }), old), '');
  assert.throws(() => validateWatch({ ...restored.watch, type: 'tv' }), /표지 주소/);
  assert.throws(() => validateWatch({ ...restored.watch, readingCoverUrl: 'https://pstatic.net.example.org/cover.jpg' }), /표지 주소/);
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
