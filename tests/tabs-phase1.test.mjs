import assert from 'node:assert/strict';
import test from 'node:test';
import { crestIndex, crestKey, crestSource, handleCrest } from '../worker/football.mjs';
import { crestTransform } from '../src/lib/football-crest.ts';
import { effectivePlayTime, ownPlayTimeShown, playTimeLabel } from '../src/lib/games.ts';
import { audioCategories, audioCategoryOrder, guessAccessory, legacyAccessoryCategory } from '../src/lib/audio.ts';

const request = path => new Request(`https://hub.example${path}`, { headers: { 'oai-authenticated-user-id': 'owner' } });
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('crest names match across the club calendar and OpenLigaDB spellings', () => {
  assert.equal(crestKey('FC Arsenal'), crestKey('Arsenal'));
  assert.equal(crestKey('Brentford F.C.'), crestKey('Brentford'));
  assert.equal(crestKey('Chelsea FC'), crestKey('Chelsea'));
  assert.equal(crestKey('Brighton & Hove Albion'), crestKey('Brighton and Hove Albion'));
  assert.equal(crestKey('AFC Bournemouth'), 'bournemouth');
  assert.equal(crestKey('Manchester City'), 'manchestercity');
  const index = crestIndex([{ teamName: 'FC Arsenal', shortName: 'Arsenal', teamIconUrl: 'https://upload.wikimedia.org/a.svg' }]);
  assert.equal(index.get('arsenal'), 'https://upload.wikimedia.org/a.svg');
});

test('crest sources allow only known image hosts over https and inline raster images', () => {
  assert.deepEqual(crestSource('http://mediadb.kicker.de/x.png'), { url: 'https://mediadb.kicker.de/x.png' });
  assert.deepEqual(crestSource('https://upload.wikimedia.org/wikipedia/en/x.svg'), { url: 'https://upload.wikimedia.org/wikipedia/en/x.svg' });
  assert.deepEqual(crestSource('https://upload.wikimedia.org/wikipedia/en/thumb/2/2a/Brentford_FC_crest.svg/1920px-Brentford_FC_crest.svg.png'), { url: 'https://upload.wikimedia.org/wikipedia/en/thumb/2/2a/Brentford_FC_crest.svg/250px-Brentford_FC_crest.svg.png' });
  assert.equal(crestSource('https://preview.redd.it/logo.png'), null);
  assert.equal(crestSource('http://img.uefa.com/logo.png'), null);
  assert.equal(crestSource('javascript:alert(1)'), null);
  assert.equal(crestSource('data:image/svg+xml;base64,PHN2Zz4='), null);
  assert.deepEqual(crestSource(`data:image/png;base64,${png}`), { inline: 'image/png', data: png });
});

test('the crest endpoint serves a sandboxed image, uses overrides for broken icons and 404s for unknown clubs', async () => {
  const calls = [];
  const fetcher = async url => {
    calls.push(url);
    if (url.includes('getbltable')) return Response.json(Array.from({ length: 20 }, (_, i) => ({ teamName: i === 0 ? 'FC Arsenal' : `Team ${i}`, shortName: '', teamIconUrl: i === 0 ? `data:image/png;base64,${png}` : 'https://preview.redd.it/x.png' })));
    if (url.startsWith('https://upload.wikimedia.org/')) return new Response('<svg xmlns="http://www.w3.org/2000/svg"/>', { headers: { 'Content-Type': 'image/svg+xml' } });
    return new Response('no', { status: 404 });
  };
  const city = await handleCrest(request('/api/football/crest?name=Manchester%20City'), null, { fetcher, cache: null });
  assert.equal(city.status, 200);
  assert.equal(city.headers.get('Content-Type'), 'image/svg+xml');
  assert.match(city.headers.get('Content-Security-Policy'), /sandbox/);
  assert.ok(calls[0].startsWith('https://upload.wikimedia.org/'), 'City uses the override, not the league table');
  const arsenal = await handleCrest(request('/api/football/crest?name=Arsenal'), null, { fetcher, cache: null });
  assert.equal(arsenal.headers.get('Content-Type'), 'image/png');
  assert.equal((await arsenal.arrayBuffer()).byteLength > 0, true);
  assert.equal((await handleCrest(request('/api/football/crest?name=Napoli'), null, { fetcher, cache: null })).status, 404);
  assert.equal((await handleCrest(request('/api/football/crest?name=Team%203'), null, { fetcher, cache: null })).status, 404);
  assert.equal((await handleCrest(new Request('https://hub.example/api/football/crest?name=Arsenal'), null, { fetcher, cache: null })).status, 401);
  const busy = await handleCrest(request('/api/football/crest?name=Chelsea'), null, { fetcher: async () => new Response('slow down', { status: 429 }), cache: null });
  assert.equal(busy.status, 503);
  assert.equal(busy.headers.get('Cache-Control'), 'no-store');
});

test('a home crest retry uses the known official SVG and ignores raster cache entries', async () => {
  const calls = [];
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>';
  const bucket = {get: async key => {
    calls.push(key);
    assert.match(key, /^football-crests\/football-logos\/v1\//);
    return null;
  }};
  const fetcher = async url => {
    calls.push(String(url));
    return new Response(svg, {headers:{'Content-Type':'image/svg+xml'}});
  };
  const city = await handleCrest(request('/api/football/crest?name=Manchester%20City&official=1'), null, {bucket, fetcher, cache:null});
  assert.equal(await city.text(), svg);
  assert.match(calls[1], /Manchester_City_FC_badge\.svg$/);
  const missing = await handleCrest(request('/api/football/crest?name=Missing%20Club&official=1'), null, {bucket, fetcher, cache:null});
  assert.equal(missing.status,404);
  assert.equal(calls.length,3);
});

test('a saved club crest is returned when the original host and edge cache are unavailable', async () => {
  const stored = new Map();
  const bucket = { get: async key => stored.get(key), put: async (key, body, { httpMetadata }) => stored.set(key, { body, httpMetadata }) };
  const route = '/api/football/crest?name=Manchester%20City';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  const first = await handleCrest(request(route), null, { bucket, cache: null, fetcher: async () =>
    new Response(svg, { headers: { 'Content-Type': 'image/svg+xml' } }) });
  assert.equal(first.status, 200);
  assert.equal(stored.size, 1);
  const saved = await handleCrest(request(route), null, { bucket, cache: null, fetcher: () => assert.fail('saved image must not fetch the source') });
  assert.equal(await saved.text(), svg);
  assert.match(saved.headers.get('Content-Security-Policy'), /sandbox/);
});

test('a downloaded club SVG takes precedence and remains available in a later build', async () => {
  const saved = new Map();
  const bucket = { get: async key => saved.get(key), put: async (key, body, { httpMetadata }) => saved.set(key, { body, httpMetadata }) };
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><title>Club crest</title></svg>';
  const footballCrests = { tottenhamhotspur: Buffer.from(svg).toString('base64') };
  const fetcher = () => assert.fail('imported crests do not depend on an external host');
  const first = await handleCrest(request('/api/football/crest?name=Spurs&v=2'), null, { bucket, cache: null, footballCrests, fetcher });
  assert.equal(first.headers.get('Content-Type'), 'image/svg+xml');
  assert.equal(await first.text(), svg);
  const later = await handleCrest(request('/api/football/crest?name=Tottenham+Hotspur+FC'), null, { bucket, cache: null, fetcher });
  assert.equal(await later.text(), svg);
  assert.match(later.headers.get('Content-Security-Policy'), /sandbox/);
  const visitor = await handleCrest(new Request('https://hub.example/api/football/crest?name=Spurs'), null, { bucket, cache: null, fetcher });
  assert.equal(visitor.status, 401);
});

test('club crests with transparent padding are centered and resized without stretching', () => {
  const side = 8;
  const pixels = new Uint8ClampedArray(side * side * 4);
  assert.equal(crestTransform(pixels, side), undefined);
  for (let y = 2; y <= 5; y++) {
    for (let x = 1; x <= 3; x++) pixels[(y * side + x) * 4 + 3] = 255;
  }
  assert.equal(crestTransform(pixels, side), 'translate(25.31%, 0.00%) scale(1.350)');
  assert.equal(crestTransform(pixels.fill(255), side), undefined);
});

test('Steam minutes win; the hand-recorded time shows only when Steam has none', () => {
  assert.deepEqual(effectivePlayTime(300, 120, true), { minutes: 120, source: 'steam' });
  assert.deepEqual(effectivePlayTime(300, 0, true), { minutes: 300, source: 'own' });
  assert.deepEqual(effectivePlayTime(null, 0, true), { minutes: 0, source: 'steam' });
  assert.deepEqual(effectivePlayTime(90, null, false), { minutes: 90, source: 'own' });
  assert.deepEqual(effectivePlayTime(90, undefined, true), { minutes: null, source: 'loading' });
  assert.equal(playTimeLabel(effectivePlayTime(90, null, false)), '직접 1시간 30분');
  assert.equal(playTimeLabel(effectivePlayTime(null, 0, true)), 'Steam 0분');
  assert.equal(playTimeLabel(effectivePlayTime(null, null, false)), '시간 미기록');
  assert.equal(ownPlayTimeShown(15), false);
  assert.equal(ownPlayTimeShown(0), true);
  assert.equal(ownPlayTimeShown(null), true);
});

test('Xbox time appears after Steam and before manual time, without adding across platforms', () => {
  assert.deepEqual(effectivePlayTime(300, 0, true, 90), { minutes: 90, source: 'xbox' });
  assert.deepEqual(effectivePlayTime(300, 120, true, 90), { minutes: 120, source: 'steam' });
  assert.deepEqual(effectivePlayTime(300, null, false, 0), { minutes: 300, source: 'own' });
  assert.equal(playTimeLabel(effectivePlayTime(null, null, false, 0)), 'Xbox 0분');
  assert.equal(playTimeLabel(effectivePlayTime(null, null, false, 90)), 'Xbox 1시간 30분');
});

test('accessories split into ear tips and cables by name, and categories keep a stable order', () => {
  for (const name of ['JVC Spiral Dot Original (EP-FX9)', 'final Type E', 'Divinus Velvet Wide Bore', 'AZLA SednaEarfit MAX', 'SpinFit CP145']) assert.equal(guessAccessory(name), '이어팁', name);
  for (const name of ['Eletech Baroque Stage', 'iFi Audio 4.4mm ↔ 4.4mm 케이블', 'Effect Audio Cadmus 8W', 'NICEHCK SnowAg']) assert.equal(guessAccessory(name), '케이블', name);
  assert.equal(guessAccessory('AZLA Mithril'), null);
  assert.ok(audioCategories.includes('이어팁') && audioCategories.includes('케이블') && !audioCategories.includes(legacyAccessoryCategory));
  assert.deepEqual(audioCategoryOrder(['기타', '케이블', legacyAccessoryCategory, '이어폰', '스피커']), ['이어폰', '케이블', legacyAccessoryCategory, '스피커', '기타']);
});
