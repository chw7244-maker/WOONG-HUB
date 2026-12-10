const imageTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const maxBytes = 2 * 1024 * 1024;
export const coverHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Cookie' };
// A saved cover never changes for its key (user + source), so the browser may keep it for a week
// and quietly refresh it after that. Errors and redirects keep coverHeaders (no-store).
export const savedCoverHeaders = { ...coverHeaders, 'Cache-Control': 'private, max-age=604800, stale-while-revalidate=2592000' };

export async function coverKey(namespace, user, source) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([user, source])));
  return `${namespace}/v1/${Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

// The browser makes a small copy of a large saved cover (480px wide) and sends it back once.
// Lists and slides are served that copy; ?full=1 (the share card) still gets the original.
export const smallCoverKey = key => `${key}/small`;
const smallMaxBytes = 300 * 1024;
const smallTypes = new Set(['image/jpeg', 'image/webp']);

export async function storedCover(bucket, key, full = false) {
  for (const candidate of full ? [key] : [smallCoverKey(key), key]) {
    const stored = await bucket?.get(candidate).catch(() => null);
    const type = stored?.httpMetadata?.contentType;
    if (stored && imageTypes.has(type)) return coverResponse(stored.body, type);
  }
}

/** PUT of a small copy for a cover that is already saved. Same-origin only, JPEG/WebP only, never overwrites. */
export async function saveSmallCover(request, bucket, key) {
  const fail = status => new Response(null, { status, headers: coverHeaders });
  if (request.headers.get('Origin') !== new URL(request.url).origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') return fail(403);
  const declared = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (!bucket || !smallTypes.has(declared)) return fail(415);
  if (Number(request.headers.get('Content-Length')) > smallMaxBytes) return fail(413);
  const bytes = new Uint8Array(await request.arrayBuffer().catch(() => new ArrayBuffer(0)));
  if (!bytes.length || bytes.length > smallMaxBytes) return fail(413);
  if (imageType(bytes) !== declared) return fail(415);
  if (!await bucket.head(key).catch(() => null)) return fail(404);
  await bucket.put(smallCoverKey(key), bytes, { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: declared } }).catch(() => {});
  return fail(204);
}

export const coverResponse = (body, type) => new Response(body, { headers: { ...savedCoverHeaders, 'Content-Type': type } });

export function imageType(bytes) {
  const ascii = (start, end) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && ascii(1, 8) === 'PNG\r\n\x1a\n') return 'image/png';
  if (['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
}

export async function fetchImage(source, fetcher, followTo) {
  let response, url = source;
  for (let hop = 0; ; hop++) {
    response = await fetcher(url, {
      redirect: 'manual', signal: AbortSignal.timeout(6000),
      headers: { Accept: 'image/png,image/jpeg,image/webp,image/gif,application/octet-stream' },
    });
    // Only an explicitly allowed host chain is followed (Cover Art Archive → archive.org mirrors).
    const location = followTo && [301, 302, 303, 307, 308].includes(response.status) && response.headers.get('Location');
    if (!location || hop >= 3) break;
    let next;
    try { next = new URL(location, url); } catch { break; }
    if (next.protocol !== 'https:' || next.username || next.password || next.port || !followTo(next.hostname)) break;
    await response.body?.cancel();
    url = next.href;
  }
  const declared = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (response.status !== 200 || !response.body || Number(response.headers.get('Content-Length')) > maxBytes ||
    (declared && declared !== 'application/octet-stream' && !imageTypes.has(declared))) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const type = imageType(bytes);
  return type && (!imageTypes.has(declared) || declared === type) ? { bytes, type } : null;
}

export async function saveImage(bucket, key, source, fetcher, followTo) {
  const image = await fetchImage(source, fetcher, followTo);
  if (image) {
    await bucket.put(key, image.bytes, { onlyIf: { etagDoesNotMatch: '*' },
      httpMetadata: { contentType: image.type } }).catch(() => {});
  }
  return image;
}
