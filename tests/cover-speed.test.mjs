import assert from 'node:assert/strict';
import test from 'node:test';
import { savedWebtoonCoverUrl } from '../src/lib/webtoon.ts';
import { musicCoverUrl, emptyMusic } from '../src/lib/music.ts';
import { smallCoverKey } from '../worker/cover-storage.mjs';
import { archiveNewWebtoonCovers, handleWebtoonCover } from '../worker/webtoon-cover.mjs';
import { handleMusicCover } from '../worker/music-cover.mjs';

function bucket() {
  const files = new Map();
  return {
    files,
    head: async key => files.get(key),
    get: async key => files.get(key),
    put: async (key, body, { httpMetadata, onlyIf }) => { if (onlyIf?.etagDoesNotMatch === '*' && files.has(key)) return null; files.set(key, { body, httpMetadata }); },
  };
}
const gif = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), c => c.charCodeAt(0));
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const source = 'https://www.kmas.or.kr/common/file/atchmnflDownload.ajax?fileImageId=big';
const entry = { kind: 'watch', watch: { type: 'webtoon', webtoonCover: { source: 'kmas', imageUrl: source } } };
const url = 'https://hub.test' + savedWebtoonCoverUrl({ source: 'kmas', imageUrl: source });
const put = (body, headers = {}) => new Request(url, { method: 'PUT', body, headers: {
  'oai-authenticated-user-id': 'owner', Origin: 'https://hub.test', 'Content-Type': 'image/jpeg', ...headers } });
const get = (suffix = '') => new Request(url + suffix, { headers: { 'oai-authenticated-user-id': 'owner' } });
const never = () => assert.fail('stored covers must not reach the document or provider');

test('a small copy of a saved cover is accepted once and served instead of the original, except for ?full=1', async () => {
  const store = bucket();
  assert.equal((await handleWebtoonCover(put(jpeg), store, never, never)).status, 404, 'needs the original first');
  await archiveNewWebtoonCovers(store, 'owner', [], [entry], async () => new Response(gif, { headers: { 'Content-Type': 'image/gif' } }));
  assert.equal((await handleWebtoonCover(put(jpeg, { Origin: 'https://evil.test' }), store, never, never)).status, 403);
  assert.equal((await handleWebtoonCover(put(gif, { 'Content-Type': 'image/gif' }), store, never, never)).status, 415);
  assert.equal((await handleWebtoonCover(put(gif), store, never, never)).status, 415, 'bytes must match the declared type');
  assert.equal((await handleWebtoonCover(put(new Uint8Array(400 * 1024).fill(0xff)), store, never, never)).status, 413);
  assert.equal((await handleWebtoonCover(put(jpeg), store, never, never)).status, 204);
  assert.equal((await handleWebtoonCover(put(Uint8Array.from([0xff, 0xd8, 0xff, 9])), store, never, never)).status, 204);
  assert.equal(store.files.size, 2);
  const small = await handleWebtoonCover(get(), store, never, never);
  assert.equal(small.headers.get('Content-Type'), 'image/jpeg');
  assert.deepEqual(new Uint8Array(await small.arrayBuffer()), jpeg, 'never overwritten');
  assert.match(small.headers.get('Cache-Control'), /max-age=604800/);
  const full = await handleWebtoonCover(get('&full=1'), store, never, never);
  assert.deepEqual(new Uint8Array(await full.arrayBuffer()), gif);
  assert.ok([...store.files.keys()].some(key => key === smallCoverKey([...store.files.keys()][0])));
});

test('Cover Art Archive pictures are fetched through the allowed redirect chain once, then served from storage', async () => {
  const id = '0b1f2e3d-1111-4222-8333-444455556666';
  assert.equal(musicCoverUrl({ ...emptyMusic(), catalog: { id, coverUrl: `https://coverartarchive.org/release-group/${id}/front-250` } }), `/api/music/cover?id=${id}`);
  const store = bucket();
  const request = (user = 'owner', value = id) => new Request(`https://hub.test/api/music/cover?id=${value}`, { headers: user ? { 'oai-authenticated-user-id': user } : {} });
  const read = async () => [{ kind: 'music', music: { catalog: { id } } }];
  const seen = [];
  const fetcher = async (target, options) => {
    seen.push(target);
    assert.equal(options.redirect, 'manual');
    if (target.startsWith('https://coverartarchive.org/')) return new Response(null, { status: 307, headers: { Location: 'https://archive.org/download/x/y.jpg' } });
    if (target.startsWith('https://archive.org/')) return new Response(null, { status: 302, headers: { Location: 'https://ia800.us.archive.org/1/y.jpg' } });
    return new Response(gif, { headers: { 'Content-Type': 'image/gif' } });
  };
  const first = await handleMusicCover(request(), store, read, fetcher);
  assert.equal(first.status, 200);
  assert.equal(seen.length, 3);
  const again = await handleMusicCover(request(), store, never, never);
  assert.deepEqual(new Uint8Array(await again.arrayBuffer()), gif);
  assert.equal((await handleMusicCover(request('visitor'), store, async () => [], never)).status, 404);
  assert.equal((await handleMusicCover(request(null), store, never, never)).status, 401);
  assert.equal((await handleMusicCover(request('owner', 'nope'), store, never, never)).status, 400);
  const elsewhere = await handleMusicCover(request('other'), bucket(), read, async () =>
    new Response(null, { status: 302, headers: { Location: 'https://evil.test/y.jpg' } }));
  assert.equal(elsewhere.status, 502, 'redirects outside archive.org are not followed');
});
