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

export async function storedCover(bucket, key) {
  const stored = await bucket?.get(key).catch(() => null);
  const type = stored?.httpMetadata?.contentType;
  if (stored && imageTypes.has(type)) return coverResponse(stored.body, type);
}

export const coverResponse = (body, type) => new Response(body, { headers: { ...savedCoverHeaders, 'Content-Type': type } });

function imageType(bytes) {
  const ascii = (start, end) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && ascii(1, 8) === 'PNG\r\n\x1a\n') return 'image/png';
  if (['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
}

async function fetchImage(source, fetcher) {
  const response = await fetcher(source, {
    redirect: 'manual', signal: AbortSignal.timeout(6000),
    headers: { Accept: 'image/png,image/jpeg,image/webp,image/gif,application/octet-stream' },
  });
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

export async function saveImage(bucket, key, source, fetcher) {
  const image = await fetchImage(source, fetcher);
  if (image) {
    await bucket.put(key, image.bytes, { onlyIf: { etagDoesNotMatch: '*' },
      httpMetadata: { contentType: image.type } }).catch(() => {});
  }
  return image;
}
