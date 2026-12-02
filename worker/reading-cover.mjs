import { normalizeReadingCoverUrl } from '../src/lib/reading.ts';
import { isReadingType } from '../src/lib/watch.ts';
import { coverHeaders, coverKey, coverResponse, saveImage, storedCover } from './cover-storage.mjs';
import { findReadingCover } from './reading.mjs';

function readingSource(entry) {
  if (entry.kind === 'watch' && isReadingType(entry.watch?.type)) return normalizeReadingCoverUrl(entry.watch.readingCoverUrl);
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
  if (request.method !== 'GET') return fail(405);
  const source = normalizeReadingCoverUrl(new URL(request.url).searchParams.get('src'));
  if (!source) return fail(400);
  const bucket = env.WEBTOON_COVERS;
  try {
    const key = bucket ? await coverKey('reading', user, source) : '';
    const stored = await storedCover(bucket, key);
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
