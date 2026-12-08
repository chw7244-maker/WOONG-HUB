import { summaryByteLimit, validateSummary } from '../src/lib/listening-history.ts';

// /api/music/history: the owner's Spotify listening summary (GET, PUT, DELETE).
// /api/music/history/cover?track=<id>: redirects to the track's Spotify cover, found through Spotify's public oEmbed.
const coverHosts = new Set(['i.scdn.co', 'image-cdn-ak.spotifycdn.com', 'image-cdn-fa.spotifycdn.com']);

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

async function handleCover(request) {
  if (request.method !== 'GET') return json({error:'method_not_allowed'}, 405);
  const track = new URL(request.url).searchParams.get('track') ?? '';
  if (!/^[A-Za-z0-9]{22}$/.test(track)) return json({error:'invalid_track'}, 400);
  let thumbnail;
  try {
    const response = await fetch('https://open.spotify.com/oembed?url=' + encodeURIComponent('https://open.spotify.com/track/' + track), {
      headers:{Accept:'application/json'}, redirect:'manual', signal:AbortSignal.timeout(6000)
    });
    if (!response.ok) return json({error:'cover_not_found'}, 404);
    thumbnail = (await response.json())?.thumbnail_url;
  } catch {
    return json({error:'cover_unavailable'}, 502);
  }
  let url;
  try { url = new URL(thumbnail); } catch { return json({error:'cover_not_found'}, 404); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !coverHosts.has(url.hostname)) return json({error:'cover_not_found'}, 404);
  // A track's cover does not change, so the browser keeps the answer for a month.
  return new Response(null, {status:302, headers:{Location:url.href, 'Cache-Control':'private, max-age=2592000, stale-while-revalidate=2592000'}});
}

export async function handleListeningHistory(request, env) {
  const userId = request.headers.get('oai-authenticated-user-id');
  if (!userId || userId.length > 200) return json({error:'authentication_required'}, 401);
  const path = new URL(request.url).pathname;
  if (path === '/api/music/history/cover') return handleCover(request);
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
