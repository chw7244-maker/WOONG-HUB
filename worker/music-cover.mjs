// /api/music/cover?id=<MusicBrainz release group>: the album's Cover Art Archive picture, kept in private storage.
// Cover Art Archive answers through two redirects to an archive.org mirror, which often takes seconds,
// so the first view saves the picture and later views are served from storage with a week of browser cache.
import { coverHeaders, coverKey, coverResponse, saveImage, storedCover } from './cover-storage.mjs';

const releaseGroup = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const archiveHost = host => host === 'coverartarchive.org' || host === 'archive.org' || host.endsWith('.archive.org');
export const musicCatalogCoverSource = id => `https://coverartarchive.org/release-group/${id}/front-250`;

export async function handleMusicCover(request, bucket, readEntries, fetcher = fetch) {
  const fail = status => new Response(null, { status, headers: coverHeaders });
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user || user.length > 200) return fail(401);
  if (request.method !== 'GET') return fail(405);
  const id = new URL(request.url).searchParams.get('id');
  if (!id || !releaseGroup.test(id)) return fail(400);
  try {
    const key = bucket ? await coverKey('music', user, id) : '';
    const stored = await storedCover(bucket, key);
    if (stored) return stored;
    if (!(await readEntries(user)).some(entry => entry.kind === 'music' && entry.music?.catalog?.id === id)) return fail(404);
    const source = musicCatalogCoverSource(id);
    if (!bucket) return new Response(null, { status: 307, headers: { ...coverHeaders, Location: source } });
    const image = await saveImage(bucket, key, source, fetcher, archiveHost);
    return image ? coverResponse(image.bytes, image.type) : fail(502);
  } catch { return fail(502); }
}
