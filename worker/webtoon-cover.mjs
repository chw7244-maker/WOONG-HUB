import { webtoonCoverFromUrl } from '../src/lib/webtoon.ts';

const imageTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const maxBytes = 2 * 1024 * 1024;
const responseHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Cookie' };

async function imageKey(user, source) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([user, source])));
  return `${webtoonCoverFromUrl(source).source}/v1/${Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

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

async function saveImage(bucket, key, source, fetcher) {
  const image = await fetchImage(source, fetcher);
  if (image) {
    await bucket.put(key, image.bytes, { onlyIf: { etagDoesNotMatch: '*' },
      httpMetadata: { contentType: image.type } }).catch(() => {});
  }
  return image;
}

const coverSources = entries => new Set(entries.filter(entry => entry.kind === 'watch' && entry.watch?.type === 'webtoon')
  .map(entry => entry.watch.webtoonCover?.imageUrl).filter(Boolean));

export async function archiveNewWebtoonCovers(bucket, user, previous, entries, fetcher = fetch) {
  const old = coverSources(previous);
  const additions = [...coverSources(entries)].filter(source => !old.has(source)).slice(0, 20);
  for (let index = 0; index < additions.length; index += 3) {
    await Promise.allSettled(additions.slice(index, index + 3).map(async source => {
      const key = await imageKey(user, source);
      if (!await bucket.head(key)) await saveImage(bucket, key, source, fetcher);
    }));
  }
}

export async function handleWebtoonCover(request, bucket, readEntries, fetcher = fetch) {
  const fail = status => new Response(null, { status, headers: responseHeaders });
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user || user.length > 200) return fail(401);
  if (request.method !== 'GET') return fail(405);
  let source;
  try {
    source = webtoonCoverFromUrl(new URL(request.url).searchParams.get('src')).imageUrl;
  } catch { return fail(400); }
  try {
    const key = bucket ? await imageKey(user, source) : '';
    const stored = await bucket?.get(key).catch(() => null);
    const storedType = stored?.httpMetadata?.contentType;
    if (stored && imageTypes.has(storedType)) {
      return new Response(stored.body, { headers: { ...responseHeaders, 'Content-Type': storedType } });
    }
    if (!coverSources(await readEntries(user)).has(source)) return fail(404);
    if (!bucket) return new Response(null, { status: 307, headers: { ...responseHeaders, Location: source } });
    const image = await saveImage(bucket, key, source, fetcher);
    return image ? new Response(image.bytes, { headers: { ...responseHeaders, 'Content-Type': image.type } }) : fail(502);
  } catch { return fail(502); }
}
