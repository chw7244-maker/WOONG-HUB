import { kstDay, readProductPage, safeShopUrl, shopName, validateWishInput } from '../src/lib/wishlist.ts';
import { coverKey, fetchImage, imageType } from './cover-storage.mjs';

/*
 * /api/wishlist           GET: the owner's items and when prices were last checked. Opening the page once a day
 *                         starts the daily price check in the background (no cron on Sites, same idea as news).
 * /api/wishlist/item      PUT {item}: add or edit. A new or hand-changed price goes into the record. DELETE ?id=.
 * /api/wishlist/preview   POST {url}: name, picture, price and shop read from the shop page.
 * /api/wishlist/history   GET ?id=: one price per day.
 * /api/wishlist/check     POST ?id=: check one item's price now.
 * /api/wishlist/image     GET ?id=: the kept picture. PUT ?id= (image bytes): a picture chosen on the device.
 * /api/wishlist/photos    GET ?q=: product photos found by name (Daum image search, KAKAO_REST_API_KEY).
 *
 * Prices come from the shop page itself (JSON-LD, meta tags). Many shops refuse server requests, so a price the
 * owner types is kept in the record too. (Naver's shopping search API closed on 2026-07-31 with no replacement.)
 */
const DAY = 24 * 60 * 60 * 1000;
const maxItems = 500;
const pageMaxBytes = 3 * 1024 * 1024;
const pictureMaxBytes = 1024 * 1024;
const pictureTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const browserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Cookie' } });
}
const sameOrigin = request => request.headers.get('Origin') === new URL(request.url).origin && request.headers.get('Sec-Fetch-Site') !== 'cross-site';
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(id);
const defer = (ctx, promise) => ctx?.waitUntil ? ctx.waitUntil(promise.catch(() => {})) : promise;

async function jsonBody(request, max) {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) throw new Error('json_required');
  if (Number(request.headers.get('content-length')) > max) throw new Error('too_large');
  const text = await request.text();
  if (text.length > max) throw new Error('too_large');
  try { return JSON.parse(text); } catch { throw new Error('invalid_json'); }
}

/** Only public web addresses: no local names or bare IP addresses, so the server cannot be pointed at itself. */
export function fetchableUrl(value) {
  const href = safeShopUrl(value);
  if (!href) return '';
  const host = new URL(href).hostname;
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':') || /(^|\.)(localhost|local|internal|lan)$/.test(host)) return '';
  return href;
}

async function readPage(url, fetcher) {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    const response = await fetcher(current, { redirect: 'manual', signal: AbortSignal.timeout(8000),
      headers: { 'User-Agent': browserAgent, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'ko-KR,ko;q=0.9' } });
    const location = [301, 302, 303, 307, 308].includes(response.status) && response.headers.get('Location');
    if (location) {
      await response.body?.cancel();
      const next = fetchableUrl(new URL(location, current).href);
      if (!next) return { error: 'blocked' };
      current = next;
      continue;
    }
    if (!response.ok) { await response.body?.cancel(); return { error: response.status === 403 || response.status === 429 ? 'blocked' : 'unavailable' }; }
    if (!(response.headers.get('Content-Type') ?? '').includes('html')) { await response.body?.cancel(); return { error: 'not_a_page' }; }
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let html = '', size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      html += decoder.decode(value, { stream: true });
      if (size > pageMaxBytes) { await reader.cancel(); break; }
    }
    return { html, url: current };
  }
  return { error: 'unavailable' };
}

export async function lookupPage(url, fetcher = fetch) {
  const href = fetchableUrl(url);
  if (!href) return { error: 'invalid_url' };
  try {
    const page = await readPage(href, fetcher);
    if (page.error) return { error: page.error, shop: shopName(href) };
    const found = readProductPage(page.html, page.url);
    return { ...found, shop: found.shop || shopName(href) };
  } catch { return { error: 'unavailable', shop: shopName(href) }; }
}

const imageKey = (user, id) => coverKey('wishlist-images', user, id);

async function keepImage(env, user, id, source, fetcher) {
  if (!env.WEBTOON_COVERS || !source?.startsWith('https://') || !fetchableUrl(source)) return false;
  const image = await fetchImage(source, fetcher).catch(() => null);
  if (!image || !pictureTypes.has(image.type) || image.bytes.length > pictureMaxBytes) return false;
  await env.WEBTOON_COVERS.put(await imageKey(user, id), image.bytes, { httpMetadata: { contentType: image.type } }).catch(() => {});
  return true;
}

async function recordPrice(db, user, id, price, source, now = new Date()) {
  const day = kstDay(now), at = now.toISOString();
  await db.batch([
    db.prepare('INSERT INTO wish_prices (user_id, item_id, day, price, source, recorded_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, item_id, day) DO UPDATE SET price=excluded.price, source=excluded.source, recorded_at=excluded.recorded_at')
      .bind(user, id, day, price, source, at),
    db.prepare("UPDATE wish_items SET price=?, price_source=?, checked_at=?, check_error='' WHERE user_id=? AND id=?").bind(price, source, at, user, id),
  ]);
}

/** One item's price now, read from the shop page. Writes the record when a price is found. */
export async function checkItem(env, user, row, fetcher = fetch, now = new Date()) {
  let found = null, error = '';
  if (row.url) {
    const page = await lookupPage(row.url, fetcher);
    if (page.price) found = { price: page.price, source: 'page' };
    else error = page.error ?? 'no_price';
    if (!row.has_image && page.image && await keepImage(env, user, row.id, page.image, fetcher))
      await env.DB.prepare('UPDATE wish_items SET has_image=1, image_url=? WHERE user_id=? AND id=?').bind(page.image, user, row.id).run();
  }
  if (found) await recordPrice(env.DB, user, row.id, found.price, found.source, now);
  else await env.DB.prepare('UPDATE wish_items SET checked_at=?, check_error=? WHERE user_id=? AND id=?').bind(now.toISOString(), error || (row.url ? 'no_price' : 'no_link'), user, row.id).run();
  return found;
}

export async function claimDailyCheck(db, user, now = Date.now()) {
  const cutoff = new Date(now - 20 * 60 * 60 * 1000).toISOString();
  const result = await db.prepare(`INSERT INTO wish_sync (user_id, lease_until, last_run_at) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET lease_until=excluded.lease_until, last_run_at=excluded.last_run_at WHERE wish_sync.lease_until < ? AND wish_sync.last_run_at < ?`)
    .bind(user, now + 5 * 60 * 1000, new Date(now).toISOString(), now, cutoff).run();
  return result.meta.changes === 1;
}

export async function runDailyCheck(env, user, fetcher = fetch, pause = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  const rows = (await env.DB.prepare("SELECT * FROM wish_items WHERE user_id=? AND status!='done' ORDER BY checked_at LIMIT 40").bind(user).all()).results;
  for (const [index, row] of rows.entries()) {
    if (index) await pause(700);
    await checkItem(env, user, row, fetcher).catch(() => {});
  }
  await env.DB.prepare('UPDATE wish_sync SET lease_until=0 WHERE user_id=?').bind(user).run();
}

async function listItems(db, user) {
  const items = (await db.prepare('SELECT * FROM wish_items WHERE user_id=? ORDER BY created_at DESC LIMIT ?').bind(user, maxItems).all()).results;
  const since = kstDay(new Date(Date.now() - 90 * DAY));
  const prices = (await db.prepare('SELECT item_id, day, price FROM wish_prices WHERE user_id=? ORDER BY item_id, day').bind(user).all()).results;
  const byItem = new Map();
  for (const point of prices) (byItem.get(point.item_id) ?? byItem.set(point.item_id, []).get(point.item_id)).push(point);
  return items.map(row => {
    const points = byItem.get(row.id) ?? [];
    let previousPrice = null;
    for (let i = points.length - 1; i > 0; i--) if (points[i].price !== points[i - 1].price) { previousPrice = points[i - 1].price; break; }
    const recent = points.filter(point => point.day >= since).map(point => point.price);
    return {
      id: row.id, title: row.title, url: row.url, shop: row.shop, category: row.category, status: row.status, favorite: !!row.favorite,
      targetPrice: row.target_price, memo: row.memo, price: row.price, imageUrl: row.image_url, hasImage: !!row.has_image,
      priceSource: row.price_source, checkedAt: row.checked_at, checkError: row.check_error, boughtAt: row.bought_at,
      createdAt: row.created_at, updatedAt: row.updated_at, previousPrice: previousPrice !== null && previousPrice !== row.price ? previousPrice : null,
      low90: recent.length ? Math.min(...recent) : null,
    };
  });
}

const httpsUrl = value => typeof value === 'string' && value.startsWith('https://') && fetchableUrl(value) ? value : '';

/** Product photos for a name from Daum image search: the picture, its thumbnail and the site it is on. */
export async function findPhotos(env, query, fetcher = fetch) {
  const key = env.KAKAO_REST_API_KEY?.trim();
  if (!key) return { error: 'no_key' };
  const q = query.replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!q) return { error: 'no_query' };
  try {
    const response = await fetcher(`https://dapi.kakao.com/v2/search/image?${new URLSearchParams({ query: q, size: '18', sort: 'accuracy' })}`, {
      headers: { Authorization: `KakaoAK ${key}`, Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) { await response.body?.cancel(); return { error: response.status === 429 ? 'limited' : [401, 403].includes(response.status) ? 'key_rejected' : 'unavailable' }; }
    const body = await response.json();
    const seen = new Set(), photos = [];
    for (const doc of Array.isArray(body?.documents) ? body.documents : []) {
      const thumb = httpsUrl(doc?.thumbnail_url), url = httpsUrl(doc?.image_url) || thumb;
      if (!url || !thumb || seen.has(url)) continue;
      seen.add(url);
      let site = typeof doc.display_sitename === 'string' ? doc.display_sitename.trim().slice(0, 40) : '';
      if (!site) try { site = new URL(doc.doc_url).hostname.replace(/^www\./, ''); } catch { site = ''; }
      photos.push({ url, thumb, site });
      if (photos.length === 12) break;
    }
    return { photos };
  } catch { return { error: 'unavailable' }; }
}

async function syncInfo(env, user) {
  const row = await env.DB.prepare('SELECT lease_until, last_run_at FROM wish_sync WHERE user_id=?').bind(user).first();
  return { lastRunAt: row?.last_run_at || null, running: (row?.lease_until ?? 0) > Date.now() };
}

async function saveItem(request, env, ctx, user, fetcher) {
  let item, fromPage = false, fallback = '';
  try {
    const body = await jsonBody(request, 16 * 1024); item = validateWishInput(body?.item); fromPage = body?.priceFromPage === true;
    fallback = typeof body?.imageFallback === 'string' && body.imageFallback.length <= 2000 ? body.imageFallback : '';
  }
  catch (e) { return json({ error: e.message === 'too_large' ? 'too_large' : e.message === 'json_required' ? 'json_required' : 'invalid_item' }, e.message === 'too_large' ? 413 : e.message === 'json_required' ? 415 : 400); }
  const before = await env.DB.prepare('SELECT * FROM wish_items WHERE user_id=? AND id=?').bind(user, item.id).first();
  if (!before) {
    const count = await env.DB.prepare('SELECT COUNT(*) AS total FROM wish_items WHERE user_id=?').bind(user).first();
    if ((count?.total ?? 0) >= maxItems) return json({ error: 'too_many' }, 409);
  }
  const now = new Date().toISOString();
  const boughtAt = item.status === 'done' ? before?.bought_at || now : '';
  await env.DB.prepare(`INSERT INTO wish_items (user_id, id, title, url, shop, category, status, favorite, target_price, memo, price, price_source, image_url, has_image, bought_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
    ON CONFLICT(user_id, id) DO UPDATE SET title=excluded.title, url=excluded.url, shop=excluded.shop, category=excluded.category, status=excluded.status,
      favorite=excluded.favorite, target_price=excluded.target_price, memo=excluded.memo, image_url=excluded.image_url, bought_at=excluded.bought_at, updated_at=excluded.updated_at`)
    .bind(user, item.id, item.title, item.url, item.shop, item.category, item.status, item.favorite ? 1 : 0, item.targetPrice, item.memo, item.price, item.price === null ? '' : fromPage ? 'page' : 'manual', item.imageUrl, boughtAt, now, now).run();
  // A price typed (or kept from the link preview) on adding, or changed by hand later, is one day of the record.
  if (item.price !== null && item.price !== (before?.price ?? null)) await recordPrice(env.DB, user, item.id, item.price, fromPage ? 'page' : 'manual');
  const changedPicture = item.imageUrl && (!before?.has_image || before.image_url !== item.imageUrl);
  if (changedPicture) {
    // A found photo's full picture may refuse the server or be too big; its search thumbnail is the second try.
    const kept = keepImage(env, user, item.id, item.imageUrl, fetcher).then(ok => ok || (fallback && keepImage(env, user, item.id, fallback, fetcher))).then(ok => ok && env.DB.prepare('UPDATE wish_items SET has_image=1 WHERE user_id=? AND id=?').bind(user, item.id).run());
    // Wait for the picture when it is quick, so the list shows it right away; otherwise finish in the background.
    await Promise.race([kept.catch(() => {}), new Promise(resolve => setTimeout(resolve, 4000))]);
    defer(ctx, kept);
  }
  return json({ items: await listItems(env.DB, user) });
}

async function handleImage(request, env, user, id) {
  const bucket = env.WEBTOON_COVERS;
  if (!bucket) return json({ error: 'storage_unavailable' }, 503);
  const key = await imageKey(user, id);
  if (request.method === 'GET') {
    const stored = await bucket.get(key).catch(() => null);
    const type = stored?.httpMetadata?.contentType;
    if (!stored || !pictureTypes.has(type)) return json({ error: 'not_found' }, 404);
    return new Response(stored.body, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=604800', 'X-Content-Type-Options': 'nosniff' } });
  }
  if (request.method !== 'PUT') return json({ error: 'method_not_allowed' }, 405);
  if (!sameOrigin(request)) return json({ error: 'origin_not_allowed' }, 403);
  const declared = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() ?? '';
  if (!pictureTypes.has(declared)) return json({ error: 'image_required' }, 415);
  if (Number(request.headers.get('content-length')) > pictureMaxBytes) return json({ error: 'too_large' }, 413);
  const bytes = new Uint8Array(await request.arrayBuffer().catch(() => new ArrayBuffer(0)));
  if (!bytes.length || bytes.length > pictureMaxBytes) return json({ error: 'too_large' }, 413);
  if (imageType(bytes) !== declared) return json({ error: 'not_an_image' }, 415);
  const exists = await env.DB.prepare('SELECT id FROM wish_items WHERE user_id=? AND id=?').bind(user, id).first();
  if (!exists) return json({ error: 'not_found' }, 404);
  await bucket.put(key, bytes, { httpMetadata: { contentType: declared } });
  await env.DB.prepare('UPDATE wish_items SET has_image=1, updated_at=? WHERE user_id=? AND id=?').bind(new Date().toISOString(), user, id).run();
  return json({ saved: true });
}

export async function handleWishlist(request, env, ctx, fetcher = fetch) {
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user || user.length > 200) return json({ error: 'authentication_required' }, 401);
  if (!env.DB) return json({ error: 'database_unavailable' }, 503);
  const url = new URL(request.url), path = url.pathname, id = url.searchParams.get('id') ?? '';
  try {
    if (path === '/api/wishlist') {
      if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
      const items = await listItems(env.DB, user);
      if (items.some(item => item.status !== 'done') && await claimDailyCheck(env.DB, user)) defer(ctx, runDailyCheck(env, user, fetcher));
      return json({ items, sync: await syncInfo(env, user) });
    }
    if (path === '/api/wishlist/image') {
      if (!validId(id)) return json({ error: 'invalid_id' }, 400);
      return handleImage(request, env, user, id);
    }
    if (path === '/api/wishlist/photos') {
      if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
      // Each search spends the owner's Kakao quota, so other sites may not start one.
      if (request.headers.get('Sec-Fetch-Site') === 'cross-site') return json({ error: 'origin_not_allowed' }, 403);
      const result = await findPhotos(env, url.searchParams.get('q') ?? '', fetcher);
      return json(result, result.error === 'no_query' ? 400 : 200);
    }
    if (path === '/api/wishlist/history') {
      if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
      if (!validId(id)) return json({ error: 'invalid_id' }, 400);
      const points = (await env.DB.prepare('SELECT day, price, source FROM wish_prices WHERE user_id=? AND item_id=? ORDER BY day').bind(user, id).all()).results;
      return json({ points });
    }
    if (!sameOrigin(request)) return json({ error: 'origin_not_allowed' }, 403);
    if (path === '/api/wishlist/item') {
      if (request.method === 'PUT') return saveItem(request, env, ctx, user, fetcher);
      if (request.method !== 'DELETE') return json({ error: 'method_not_allowed' }, 405);
      if (!validId(id)) return json({ error: 'invalid_id' }, 400);
      await env.DB.batch([
        env.DB.prepare('DELETE FROM wish_items WHERE user_id=? AND id=?').bind(user, id),
        env.DB.prepare('DELETE FROM wish_prices WHERE user_id=? AND item_id=?').bind(user, id),
      ]);
      try { await env.WEBTOON_COVERS?.delete?.(await imageKey(user, id)); } catch { /* the picture stays; nothing points to it */ }
      return json({ items: await listItems(env.DB, user) });
    }
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    if (path === '/api/wishlist/preview') {
      let body;
      try { body = await jsonBody(request, 4096); } catch { return json({ error: 'invalid_request' }, 400); }
      const result = await lookupPage(typeof body?.url === 'string' ? body.url : '', fetcher);
      if (result.error === 'invalid_url') return json(result, 400);
      return json(result);
    }
    if (path === '/api/wishlist/check') {
      if (!validId(id)) return json({ error: 'invalid_id' }, 400);
      const row = await env.DB.prepare('SELECT * FROM wish_items WHERE user_id=? AND id=?').bind(user, id).first();
      if (!row) return json({ error: 'not_found' }, 404);
      const found = await checkItem(env, user, row, fetcher);
      return json({ found: !!found, items: await listItems(env.DB, user) });
    }
    return json({ error: 'not_found' }, 404);
  } catch {
    return json({ error: 'server_error' }, 500);
  }
}
