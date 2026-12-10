import { summaryByteLimit, validateSummary } from '../src/lib/listening-history.ts';
import { fetchImage, imageType } from './cover-storage.mjs';
import { accessToken } from './spotify-auth.mjs';

// /api/music/history: the owner's Spotify listening summary (GET, PUT, DELETE).
// /api/music/history/cover?track=<id>: the track's Spotify cover, found through Spotify's public oEmbed.
// The picture itself is fetched once, kept in the site's image storage (R2) and served from this site,
// so the page never has to load an image from Spotify's own servers.
// Spotify serves covers from i.scdn.co and several image-cdn-*.spotifycdn.com hosts.
const coverHost = (host) => host === 'i.scdn.co' || host === 'mosaic.scdn.co' || /^[a-z0-9-]+\.spotifycdn\.com$/.test(host);

function json(body, status = 200) {
  return Response.json(body, {status, headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}

async function textBody(request, max) {
  if (Number(request.headers.get('content-length')) > max) throw new Error('too_large');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('invalid_request');
  const decoder = new TextDecoder();
  let size = 0, text = '';
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); throw new Error('too_large'); }
    text += decoder.decode(value, {stream:true});
  }
  return text + decoder.decode();
}

const coverCache = 'private, max-age=2592000, stale-while-revalidate=2592000';
// A redirect is only the fallback when this server could not fetch the picture, so the browser must not keep it:
// the next visit should get the picture from this site instead.
const redirect = (href) => new Response(null, {status:302, headers:{Location:href, 'Cache-Control':'private, no-store'}});
const picture = (body, type) => new Response(body, {headers:{'Content-Type':type, 'Cache-Control':coverCache, 'X-Content-Type-Options':'nosniff'}});
const pictureKey = (track) => `listening-covers/v1/${track}`;
const pictureTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const pictureMaxBytes = 400 * 1024;
const coverUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && coverHost(url.hostname) ? url.href : '';
  } catch { return ''; }
};
const sameOrigin = (request) => request.headers.get('Origin') === new URL(request.url).origin && request.headers.get('Sec-Fetch-Site') !== 'cross-site';
const rememberUrl = (env, track, url) => env.DB?.prepare('INSERT INTO listening_covers (track_id, url, updated_at) VALUES (?, ?, ?) ON CONFLICT(track_id) DO UPDATE SET url=excluded.url, updated_at=excluded.updated_at')
  .bind(track, url, new Date().toISOString()).run();

// Spotify's oEmbed answers 429 or a slow 5xx when many covers are asked for at once, so a failed try waits and tries again.
async function oembedCover(track) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 400 * attempt));
    try {
      const response = await fetch('https://open.spotify.com/oembed?url=' + encodeURIComponent('https://open.spotify.com/track/' + track), {
        headers:{Accept:'application/json'}, redirect:'manual', signal:AbortSignal.timeout(6000)
      });
      if (response.status === 404 || response.status === 400) return {missing:true};
      if (!response.ok) { await response.body?.cancel(); continue; }
      return {url:coverUrl((await response.json())?.thumbnail_url)};
    } catch { /* timeout or network: try again */ }
  }
  return {};
}

// oEmbed is shared by everyone on the same servers and often answers 429. The owner's own Spotify connection
// (Get Track, still open to development-mode apps) has its own quota, so it is the second place to ask.
async function webApiCover(env, user, track) {
  try {
    const {token} = await accessToken(env, user);
    const response = await fetch('https://api.spotify.com/v1/tracks/' + track, {
      headers:{Authorization:'Bearer ' + token, Accept:'application/json'}, redirect:'manual', signal:AbortSignal.timeout(8000)
    });
    if (response.status === 404 || response.status === 400) { await response.body?.cancel(); return {missing:true}; }
    if (!response.ok) { await response.body?.cancel(); return {}; }
    const images = (await response.json())?.album?.images;
    if (!Array.isArray(images) || !images.length) return {missing:true};
    const best = images.find(image => image?.width >= 250 && image?.width <= 400) ?? images[0];
    return {url:coverUrl(best?.url)};
  } catch { return {}; }
}

// The browser can ask Spotify itself when this server cannot reach it. It hands back what it found:
// JSON {track, url} keeps the cover's address in D1; the picture's bytes (PUT ?track=<id>, image/*) go to R2.
async function saveCover(request, env, track) {
  if (!sameOrigin(request)) return json({error:'origin_not_allowed'}, 403);
  const declared = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() ?? '';
  if (pictureTypes.has(declared)) {
    if (!/^[A-Za-z0-9]{22}$/.test(track)) return json({error:'invalid_track'}, 400);
    const bucket = env.WEBTOON_COVERS;
    if (!bucket) return json({error:'storage_unavailable'}, 503);
    if (Number(request.headers.get('content-length')) > pictureMaxBytes) return json({error:'too_large'}, 413);
    const bytes = new Uint8Array(await request.arrayBuffer().catch(() => new ArrayBuffer(0)));
    if (!bytes.length || bytes.length > pictureMaxBytes) return json({error:'too_large'}, 413);
    if (imageType(bytes) !== declared) return json({error:'not_an_image'}, 415);
    await bucket.put(pictureKey(track), bytes, {onlyIf:{etagDoesNotMatch:'*'}, httpMetadata:{contentType:declared}}).catch(() => {});
    return json({saved:true});
  }
  if (declared !== 'application/json') return json({error:'json_required'}, 415);
  let body;
  try { body = JSON.parse(await textBody(request, 4096)); } catch { return json({error:'invalid_request'}, 400); }
  const id = typeof body?.track === 'string' ? body.track : '', url = typeof body?.url === 'string' && body.url.length <= 500 ? coverUrl(body.url) : '';
  if (!/^[A-Za-z0-9]{22}$/.test(id) || !url) return json({error:'invalid_request'}, 400);
  if (!env.DB) return json({error:'database_unavailable'}, 503);
  await rememberUrl(env, id, url);
  return json({saved:true});
}

async function handleCover(request, env, user) {
  const track = new URL(request.url).searchParams.get('track') ?? '';
  if (request.method === 'PUT') return saveCover(request, env, track);
  if (request.method !== 'GET') return json({error:'method_not_allowed'}, 405);
  if (!/^[A-Za-z0-9]{22}$/.test(track)) return json({error:'invalid_track'}, 400);
  const bucket = env.WEBTOON_COVERS;
  // 1. The picture kept from an earlier visit.
  const stored = await bucket?.get(pictureKey(track)).catch(() => null);
  const storedType = stored?.httpMetadata?.contentType;
  if (stored && pictureTypes.has(storedType)) { const response = picture(stored.body, storedType); response.headers.set('X-Cover-Source', 'stored'); return response; }
  // 2. Its address: kept in D1, or asked of Spotify's oEmbed (and then kept).
  const saved = await env.DB?.prepare('SELECT url FROM listening_covers WHERE track_id=?').bind(track).first().catch(() => null);
  let url = saved?.url ? coverUrl(saved.url) : '';
  let source = url ? 'saved' : 'oembed';
  if (!url) {
    const oembed = await oembedCover(track);
    // oEmbed also says 404 for some tracks Spotify has moved or region-locked; Get Track still knows their album.
    const api = oembed.url ? {} : await webApiCover(env, user, track);
    if (api.url) source = 'spotify-api';
    url = oembed.url || api.url || '';
    if (!url && (oembed.missing || api.missing)) return json({error:'cover_not_found'}, 404);
    if (!url) return json({error:'cover_unavailable'}, 502);
    await rememberUrl(env, track, url)?.catch(() => {});
  }
  // 3. The picture itself, fetched once and kept. If Spotify's image server does not answer, the browser is sent there instead.
  const image = await fetchImage(url, fetch).catch(() => null);
  if (!image || !pictureTypes.has(image.type) || image.bytes.length > pictureMaxBytes) return redirect(url);
  await bucket?.put(pictureKey(track), image.bytes, {onlyIf:{etagDoesNotMatch:'*'}, httpMetadata:{contentType:image.type}}).catch(() => {});
  const response = picture(image.bytes, image.type);
  response.headers.set('X-Cover-Source', source);
  return response;
}

export async function handleListeningHistory(request, env) {
  const userId = request.headers.get('oai-authenticated-user-id');
  if (!userId || userId.length > 200) return json({error:'authentication_required'}, 401);
  const path = new URL(request.url).pathname;
  if (path === '/api/music/history/cover') return handleCover(request, env, userId);
  if (!env.DB) return json({error:'database_unavailable'}, 503);
  if (request.method === 'GET') {
    const row = await env.DB.prepare('SELECT summary, updated_at FROM listening_summaries WHERE user_id = ?').bind(userId).first();
    if (!row) return json({summary:null});
    try { return json({summary:validateSummary(JSON.parse(row.summary)), updatedAt:row.updated_at}); }
    catch { return json({summary:null}); }
  }
  if (!['PUT', 'DELETE'].includes(request.method)) return json({error:'method_not_allowed'}, 405);
  if (request.headers.get('Origin') !== new URL(request.url).origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') return json({error:'origin_not_allowed'}, 403);
  if (request.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM listening_summaries WHERE user_id = ?').bind(userId).run();
    return json({summary:null});
  }
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) return json({error:'json_required'}, 415);
  let summary;
  try {
    summary = validateSummary(JSON.parse(await textBody(request, summaryByteLimit)));
  } catch (e) {
    return json({error:e.message === 'too_large' ? 'too_large' : 'invalid_summary'}, e.message === 'too_large' ? 413 : 400);
  }
  const serialized = JSON.stringify(summary);
  const updatedAt = new Date().toISOString();
  await env.DB.prepare('INSERT INTO listening_summaries (user_id, summary, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET summary = excluded.summary, updated_at = excluded.updated_at')
    .bind(userId, serialized, updatedAt).run();
  return json({summary, updatedAt});
}
