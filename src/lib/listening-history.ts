// Spotify "Extended streaming history" → a small summary for the music tab's 결산 view.
// The raw export holds every play with IP addresses and device details. It is read in the browser only;
// what leaves the browser is the summary below (counts, top lists, a weekday × hour table and memory picks).

/** One play as the summary needs it. Everything else in the export is dropped as soon as a file is read. */
export type Play = { ts: string; ms: number; title: string; artist: string; track: string };
/** [title, artist, Spotify track id] */
export type SummaryTrack = [string, string, string];
export type YearSummary = {
  /** Listening hours, one decimal. */
  hours: number;
  /** Plays of 30 seconds or more. */
  plays: number;
  uniqueTracks: number;
  /** Tracks first played in this period. */
  newTracks: number;
  /** Days between the first and the last play of the period, for the daily average. */
  days: number;
  /** Last day with a play, YYYY-MM-DD (Korean time). */
  lastDay: string;
  /** [track index, plays], most played first. */
  topTracks: [number, number][];
  /** [artist, hours, index of the artist's most played track], longest first. */
  topArtists: [string, number, number][];
  /** Minutes by weekday (0 = Monday) × hour (Korean time). */
  heat: number[][];
};
export type ListeningSummary = {
  version: 1;
  importedAt: string;
  first: string;
  last: string;
  tracks: SummaryTrack[];
  years: Record<string, YearSummary>;
  all: YearSummary;
  /** "MM-DD" → [year, track index]: the most played track on that day of each year. */
  days: Record<string, [number, number][]>;
  /** [track index, plays, year it was played most, last month played YYYY-MM]. */
  forgotten: [number, number, number, string][];
};

export const countedMs = 30000;
const TOP = 10;
const FORGOTTEN = 12;
const KST = 9 * 3600000;
export const summaryByteLimit = 600 * 1024;
const trackId = /^[A-Za-z0-9]{22}$/;

/** Keeps only the fields the summary uses. Podcasts, audiobooks and rows without a track are skipped. */
export function playsFromExport(input: unknown): Play[] {
  if (!Array.isArray(input)) throw new Error('스포티파이 재생 기록 파일이 아니에요.');
  const plays: Play[] = [];
  for (const row of input) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const title = r.master_metadata_track_name, artist = r.master_metadata_album_artist_name, uri = r.spotify_track_uri, ms = r.ms_played, ts = r.ts;
    if (typeof title !== 'string' || !title || typeof artist !== 'string' || typeof ts !== 'string' || typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) continue;
    const id = typeof uri === 'string' && uri.startsWith('spotify:track:') ? uri.slice(14) : '';
    if (!Number.isFinite(Date.parse(ts))) continue;
    plays.push({ ts, ms, title: title.slice(0, 200), artist: artist.slice(0, 200), track: trackId.test(id) ? id : '' });
  }
  return plays;
}

const kstDate = (ts: string) => new Date(Date.parse(ts) + KST);
const dayString = (d: Date) => d.toISOString().slice(0, 10);
const round1 = (ms: number) => Math.round(ms / 360000) / 10;
const emptyHeat = () => Array.from({ length: 7 }, () => Array<number>(24).fill(0));

type Bucket = { ms: number; plays: number; tracks: Map<string, number>; artistMs: Map<string, number>; artistTrack: Map<string, Map<string, number>>; heat: number[][]; first: Date; last: Date; newTracks: number };
const bucket = (d: Date): Bucket => ({ ms: 0, plays: 0, tracks: new Map(), artistMs: new Map(), artistTrack: new Map(), heat: emptyHeat(), first: d, last: d, newTracks: 0 });

export function summarize(plays: Play[], importedAt = new Date().toISOString()): ListeningSummary {
  if (!plays.length) throw new Error('재생 기록에서 노래를 찾지 못했어요.');
  const sorted = [...plays].sort((a, b) => a.ts.localeCompare(b.ts));
  const key = (p: Play) => p.title + '\u0000' + p.artist;
  const info = new Map<string, Play>();
  const years = new Map<number, Bucket>();
  let all: Bucket | null = null;
  const firstSeen = new Map<string, number>();
  const lastSeen = new Map<string, Date>();
  const totalPlays = new Map<string, number>();
  const playsByYear = new Map<string, Map<number, number>>();
  const dayPlays = new Map<string, Map<string, number>>();
  for (const p of sorted) {
    const d = kstDate(p.ts), y = d.getUTCFullYear(), k = key(p);
    if (!info.has(k) || (!info.get(k)!.track && p.track)) info.set(k, p);
    const targets: Bucket[] = [];
    if (!years.has(y)) years.set(y, bucket(d));
    all ??= bucket(d);
    targets.push(years.get(y)!, all);
    for (const b of targets) {
      b.last = d;
      b.ms += p.ms;
      b.artistMs.set(p.artist, (b.artistMs.get(p.artist) ?? 0) + p.ms);
      if (p.ms < countedMs) continue;
      b.plays++;
      b.tracks.set(k, (b.tracks.get(k) ?? 0) + 1);
      const at = b.artistTrack.get(p.artist) ?? new Map<string, number>();
      at.set(k, (at.get(k) ?? 0) + 1); b.artistTrack.set(p.artist, at);
      b.heat[(d.getUTCDay() + 6) % 7][d.getUTCHours()] += p.ms;
    }
    if (p.ms < countedMs) continue;
    if (!firstSeen.has(k)) { firstSeen.set(k, y); years.get(y)!.newTracks++; all.newTracks++; }
    lastSeen.set(k, d);
    totalPlays.set(k, (totalPlays.get(k) ?? 0) + 1);
    const py = playsByYear.get(k) ?? new Map<number, number>(); py.set(y, (py.get(y) ?? 0) + 1); playsByYear.set(k, py);
    const day = dayString(d);
    const dp = dayPlays.get(day) ?? new Map<string, number>(); dp.set(k, (dp.get(k) ?? 0) + 1); dayPlays.set(day, dp);
  }
  const tracks: SummaryTrack[] = [];
  const index = new Map<string, number>();
  const ref = (k: string) => {
    let i = index.get(k);
    if (i === undefined) { const p = info.get(k)!; i = tracks.length; tracks.push([p.title, p.artist, p.track]); index.set(k, i); }
    return i;
  };
  const most = <T,>(m: Map<T, number>) => [...m].sort((a, b) => b[1] - a[1]);
  const finish = (b: Bucket): YearSummary => ({
    hours: round1(b.ms), plays: b.plays, uniqueTracks: b.tracks.size, newTracks: b.newTracks,
    days: Math.max(1, Math.round((Date.UTC(b.last.getUTCFullYear(), b.last.getUTCMonth(), b.last.getUTCDate()) - Date.UTC(b.first.getUTCFullYear(), b.first.getUTCMonth(), b.first.getUTCDate())) / 86400000) + 1),
    lastDay: dayString(b.last),
    topTracks: most(b.tracks).slice(0, TOP).map(([k, n]) => [ref(k), n]),
    topArtists: most(b.artistMs).filter(([a]) => b.artistTrack.has(a)).slice(0, TOP).map(([a, ms]) => [a, round1(ms), ref(most(b.artistTrack.get(a)!)[0][0])]),
    heat: b.heat.map(row => row.map(ms => Math.round(ms / 60000))),
  });
  const yearSummaries: Record<string, YearSummary> = {};
  for (const [y, b] of [...years].sort((a, b) => a[0] - b[0])) yearSummaries[y] = finish(b);
  const days: Record<string, [number, number][]> = {};
  for (const [day, m] of [...dayPlays].sort((a, b) => a[0].localeCompare(b[0]))) {
    (days[day.slice(5)] ??= []).push([Number(day.slice(0, 4)), ref(most(m)[0][0])]);
  }
  const lastPlay = all!.last;
  const yearAgo = lastPlay.getTime() - 365 * 86400000;
  const forgotten: ListeningSummary['forgotten'] = most(totalPlays)
    .filter(([k]) => lastSeen.get(k)!.getTime() < yearAgo).slice(0, FORGOTTEN)
    .map(([k, n]) => [ref(k), n, most(playsByYear.get(k)!)[0][0], dayString(lastSeen.get(k)!).slice(0, 7)]);
  return { version: 1, importedAt, first: dayString(all!.first), last: dayString(lastPlay), tracks, years: yearSummaries, all: finish(all!), days, forgotten };
}

const isText = (v: unknown, max = 200): v is string => typeof v === 'string' && v.length <= max;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isDay = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

function validYear(v: unknown, trackCount: number): v is YearSummary {
  const y = v as YearSummary;
  const idx = (i: unknown) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < trackCount;
  return !!y && typeof y === 'object' && [y.hours, y.plays, y.uniqueTracks, y.newTracks, y.days].every(isCount) && isDay(y.lastDay)
    && Array.isArray(y.topTracks) && y.topTracks.length <= TOP && y.topTracks.every(t => Array.isArray(t) && idx(t[0]) && isCount(t[1]))
    && Array.isArray(y.topArtists) && y.topArtists.length <= TOP && y.topArtists.every(a => Array.isArray(a) && isText(a[0]) && isCount(a[1]) && idx(a[2]))
    && Array.isArray(y.heat) && y.heat.length === 7 && y.heat.every(r => Array.isArray(r) && r.length === 24 && r.every(isCount));
}

/** Checks a summary before it is stored or shown. Throws on anything else. */
export function validateSummary(input: unknown): ListeningSummary {
  const s = input as ListeningSummary;
  if (!s || typeof s !== 'object' || s.version !== 1 || !isText(s.importedAt, 40) || !isDay(s.first) || !isDay(s.last)) throw new Error('invalid_summary');
  if (!Array.isArray(s.tracks) || s.tracks.length > 6000 || !s.tracks.every(t => Array.isArray(t) && t.length === 3 && isText(t[0]) && isText(t[1]) && (t[2] === '' || trackId.test(t[2])))) throw new Error('invalid_summary');
  const n = s.tracks.length;
  if (!s.years || typeof s.years !== 'object' || Object.keys(s.years).length > 30 || !Object.entries(s.years).every(([y, v]) => /^\d{4}$/.test(y) && validYear(v, n)) || !validYear(s.all, n)) throw new Error('invalid_summary');
  if (!s.days || typeof s.days !== 'object' || Object.keys(s.days).length > 366 || !Object.entries(s.days).every(([d, list]) => /^\d{2}-\d{2}$/.test(d) && Array.isArray(list) && list.length <= 30 && list.every(e => Array.isArray(e) && Number.isInteger(e[0]) && Number.isInteger(e[1]) && e[1] >= 0 && e[1] < n))) throw new Error('invalid_summary');
  if (!Array.isArray(s.forgotten) || s.forgotten.length > FORGOTTEN || !s.forgotten.every(f => Array.isArray(f) && Number.isInteger(f[0]) && f[0] >= 0 && f[0] < n && isCount(f[1]) && Number.isInteger(f[2]) && typeof f[3] === 'string' && /^\d{4}-\d{2}$/.test(f[3]))) throw new Error('invalid_summary');
  return { version: 1, importedAt: s.importedAt, first: s.first, last: s.last, tracks: s.tracks, years: s.years, all: s.all, days: s.days, forgotten: s.forgotten };
}

/** "평일엔 18시, 주말엔 19시에 가장 많이 들었어요." from a heat table. */
export function peakHours(heat: number[][]) {
  const weekday = Array<number>(24).fill(0), weekend = Array<number>(24).fill(0);
  heat.forEach((row, d) => row.forEach((v, h) => { (d < 5 ? weekday : weekend)[h] += v; }));
  const peak = (a: number[]) => a.some(v => v > 0) ? a.indexOf(Math.max(...a)) : null;
  // The quietest three-hour stretch over the whole week.
  const total = weekday.map((v, h) => v + weekend[h]);
  let quiet = 0, low = Infinity;
  for (let h = 0; h < 24; h++) { const s = total[h] + total[(h + 1) % 24] + total[(h + 2) % 24]; if (s < low) { low = s; quiet = h; } }
  return { weekday: peak(weekday), weekend: peak(weekend), quiet };
}

// ---- Reading the export in the browser -------------------------------------------------------------

const audioFile = /(?:^|\/)Streaming_History_Audio_[^/]*\.json$/i;
const zipFileLimit = 200 * 1024 * 1024;

async function inflate(data: Uint8Array) {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Reads the Streaming_History_Audio_*.json files out of the export zip (stored or deflated entries). */
export async function audioFilesFromZip(file: Blob): Promise<string[]> {
  if (file.size > zipFileLimit) throw new Error('파일이 너무 커요. 스포티파이에서 받은 zip을 그대로 올려 주세요.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('zip 파일을 읽지 못했어요.');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const texts: string[] = [];
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('zip 파일을 읽지 못했어요.');
    const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true), extra = view.getUint16(at + 30, true), comment = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extra + comment;
    if (!audioFile.test(name)) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + size);
    if (method === 0) texts.push(decoder.decode(raw));
    else if (method === 8) texts.push(decoder.decode(await inflate(raw)));
    else throw new Error('이 zip은 읽을 수 없는 방식으로 압축돼 있어요.');
  }
  return texts;
}

/** zip 하나 또는 Streaming_History_Audio_*.json 여러 개 → 요약. */
export async function summaryFromFiles(files: File[]): Promise<ListeningSummary> {
  const texts: string[] = [];
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) texts.push(...await audioFilesFromZip(file));
    else if (audioFile.test(file.name)) texts.push(await file.text());
  }
  if (!texts.length) throw new Error('Streaming_History_Audio 파일을 찾지 못했어요. 스포티파이에서 받은 zip을 그대로 올려 주세요.');
  const plays: Play[] = [];
  for (const text of texts) {
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { throw new Error('재생 기록 파일을 읽지 못했어요.'); }
    for (const p of playsFromExport(parsed)) plays.push(p);
  }
  return summarize(plays);
}

/** Spotify adds at most this many songs per playlist in one go (same cap as worker/spotify-data.mjs). */
export const mixTrackLimit = 25;
export type MixTrack = { index: number; note: string };
export type ListeningMix = { key: string; kicker: string; title: string; name: string; sub: string; about: string; tracks: MixTrack[] };

const monthDay = (d: Date) => `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
const withId = (summary: ListeningSummary, tracks: MixTrack[]) => tracks.filter(t => summary.tracks[t.index]?.[2]).slice(0, mixTrackLimit);

/**
 * Ready-made playlists from the summary: songs around this date in past years, a year's top songs,
 * all-time top songs and forgotten songs. Only songs with a Spotify track id are kept, so they can be added without searching.
 */
export function listeningMixes(summary: ListeningSummary, today: string, yearId: string): ListeningMix[] {
  const thisYear = Number(today.slice(0, 4));
  const center = Date.UTC(2000, Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)));
  const near: (MixTrack & { gap: number; year: number })[] = [];
  const seen = new Set<number>();
  for (let offset = -7; offset <= 7; offset++) {
    const day = new Date(center + offset * 864e5);
    const key = `${String(day.getUTCMonth() + 1).padStart(2, '0')}-${String(day.getUTCDate()).padStart(2, '0')}`;
    for (const [year, index] of summary.days[key] ?? []) {
      if (year >= thisYear || seen.has(index)) continue;
      seen.add(index);
      near.push({ index, gap: Math.abs(offset), year, note: `${year} · ${monthDay(day)}` });
    }
  }
  near.sort((a, b) => a.gap - b.gap || b.year - a.year);
  const aroundTracks = withId(summary, near);
  const years = near.map(t => t.year);
  const start = new Date(center - 7 * 864e5), end = new Date(center + 7 * 864e5);
  const from = monthDay(start), to = start.getUTCMonth() === end.getUTCMonth() ? `${end.getUTCDate()}일` : monthDay(end);
  const month = Number(today.slice(5, 7));
  const yearKey = yearId === 'all' ? Object.keys(summary.years).at(-1)! : yearId;
  const year = summary.years[yearKey];
  const tops = (list: [number, number][]) => withId(summary, list.map(([index, plays]) => ({ index, note: `${plays}회` })));
  const mixes: ListeningMix[] = [
    { key: 'around', kicker: '이맘때', title: `${month}월 이맘때 듣던 노래`, name: `${month}월 이맘때`,
      sub: years.length ? `${Math.min(...years)}–${Math.max(...years)}년 ${from}–${to} · ${aroundTracks.length}곡` : '',
      about: `지난해들의 ${from}부터 ${to}까지, 하루 가장 많이 들은 노래를 모았어요.`, tracks: aroundTracks },
    { key: 'year', kicker: `${yearKey}년`, title: `${yearKey} 많이 들은 노래`, name: `${yearKey} 많이 들은 노래`,
      sub: `${yearKey}년에 가장 많이 들은 ${year?.topTracks.length ?? 0}곡`, about: `${yearKey}년에 30초 넘게 들은 횟수가 많은 순서예요.`, tracks: year ? tops(year.topTracks) : [] },
    { key: 'all', kicker: '전체 기간', title: `${summary.first.slice(0, 4)}–${summary.last.slice(0, 4)} 가장 많이 들은 노래`, name: '가장 많이 들은 노래',
      sub: `전체 기록에서 ${summary.all.topTracks.length}곡`, about: '전체 기록에서 30초 넘게 들은 횟수가 많은 순서예요.', tracks: tops(summary.all.topTracks) },
    { key: 'forgotten', kicker: '다시 듣기', title: '잊고 지낸 노래', name: '잊고 지낸 노래',
      sub: `1년 넘게 안 들은 ${summary.forgotten.length}곡`, about: '자주 들었지만 마지막으로 들은 지 1년이 넘은 노래예요.',
      tracks: withId(summary, summary.forgotten.map(([index, plays, peak]) => ({ index, note: `${peak}년 · ${plays}회` }))) },
  ];
  return mixes.filter(mix => mix.tracks.length);
}
