import { webtoonCoverFromUrl } from '../src/lib/webtoon.ts';
import { coverHeaders, coverKey, coverResponse, saveImage, saveSmallCover, storedCover } from './cover-storage.mjs';

const imageKey = (user, source) => coverKey(webtoonCoverFromUrl(source).source, user, source);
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
  const fail = status => new Response(null, { status, headers: coverHeaders });
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user || user.length > 200) return fail(401);
  if (!['GET', 'PUT'].includes(request.method)) return fail(405);
  const params = new URL(request.url).searchParams;
  let source;
  try {
    source = webtoonCoverFromUrl(params.get('src')).imageUrl;
  } catch { return fail(400); }
  try {
    const key = bucket ? await imageKey(user, source) : '';
    if (request.method === 'PUT') return await saveSmallCover(request, bucket, key);
    const stored = await storedCover(bucket, key, params.get('full') === '1');
    if (stored) return stored;
    if (!coverSources(await readEntries(user)).has(source)) return fail(404);
    if (!bucket) return new Response(null, { status: 307, headers: { ...coverHeaders, Location: source } });
    const image = await saveImage(bucket, key, source, fetcher);
    return image ? coverResponse(image.bytes, image.type) : fail(502);
  } catch { return fail(502); }
}
