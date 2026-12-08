import { normalizeReadingCoverUrl, readingCoverIdentity } from '../src/lib/reading.ts';
import { isReadingType } from '../src/lib/watch.ts';
import { coverHeaders, coverKey, coverResponse, saveImage, saveSmallCover, storedCover } from './cover-storage.mjs';
import { findReadingCover } from './reading.mjs';

function readingSource(entry) {
  if (entry.kind === 'watch' && isReadingType(entry.watch?.type) && !entry.watch.readingCoverSource) {
    return normalizeReadingCoverUrl(entry.watch.readingCoverUrl);
  }
}

export async function archiveNewReadingCovers(bucket, user, previous, entries, fetcher = fetch) {
  const old = new Set(previous.map(readingSource));
  const additions = [...new Set(entries.map(readingSource))].filter(source => source && !old.has(source)).slice(0, 20);
  for (let index = 0; index < additions.length; index += 5) {
    await Promise.allSettled(additions.slice(index, index + 5).map(async source => {
      const key = await coverKey('reading', user, source);
      if (!await bucket.head(key)) await saveImage(bucket, key, source, fetcher);
    }));
  }
}

export async function handleReadingCover(request, env, readEntries, fetcher = fetch) {
  const fail = status => new Response(null, { status, headers: coverHeaders });
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user || user.length > 200) return fail(401);
  if (!['GET', 'PUT'].includes(request.method)) return fail(405);
  const params = new URL(request.url).searchParams;
  const full = params.get('full') === '1';
  const source = normalizeReadingCoverUrl(params.get('src'));
  const id = params.get('id');
  if (!source && (!id || id.length > 200 || params.has('src'))) return fail(400);
  const bucket = env.WEBTOON_COVERS;
  try {
    if (!source) {
      const entry = (await readEntries(user)).find(entry => entry.id === id && entry.kind === 'watch' &&
        isReadingType(entry.watch?.type) && !entry.watch.readingCoverHidden && !entry.watch.readingCoverUrl);
      const identity = entry && readingCoverIdentity(entry.watch.type, entry.url, entry.watch.isbn);
      if (!identity || (params.has('work') && params.get('work') !== identity)) return fail(404);
      const key = bucket ? await coverKey('reading-work', user, identity) : '';
      if (request.method === 'PUT') return await saveSmallCover(request, bucket, key);
      const stored = await storedCover(bucket, key, full);
      if (stored) return stored;
      const refreshed = await findReadingCover(entry, env, fetcher, request.signal);
      if (!refreshed) return fail(404);
      if (!bucket) return new Response(null, { status: 307, headers: { ...coverHeaders, Location: refreshed } });
      const image = await saveImage(bucket, key, refreshed, fetcher);
      return image ? coverResponse(image.bytes, image.type) : fail(502);
    }
    const key = bucket ? await coverKey('reading', user, source) : '';
    if (request.method === 'PUT') return await saveSmallCover(request, bucket, key);
    const stored = await storedCover(bucket, key, full);
    if (stored) return stored;
    const entry = (await readEntries(user)).find(entry => readingSource(entry) === source);
    if (!entry) return fail(404);
    if (!bucket) return new Response(null, { status: 307, headers: { ...coverHeaders, Location: source } });
    let image = await saveImage(bucket, key, source, fetcher).catch(() => null);
    if (!image) {
      const refreshed = await findReadingCover(entry, env, fetcher, request.signal);
      if (refreshed && refreshed !== source) image = await saveImage(bucket, key, refreshed, fetcher);
    }
    return image ? coverResponse(image.bytes, image.type) : fail(502);
  } catch { return fail(502); }
}
