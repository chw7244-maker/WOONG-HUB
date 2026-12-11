'use client';

// Track covers for the 결산 view. First the worker (/api/music/history/cover, which keeps what it finds in D1).
// The worker serves the picture from this site's own storage. When it fails, the browser asks Spotify's public oEmbed
// itself (it allows any origin), a few at a time, downloads the picture (Spotify's image servers allow any origin too)
// and hands both back to the worker, so the next visit gets it straight from this site.

// v=2: browsers kept the old 302 answers (to Spotify's image servers) for a month; a new address skips them.
export const workerCover = (id: string, attempt = 0) => `/api/music/history/cover?track=${id}&v=2${attempt ? `&try=${attempt}` : ''}`;

const coverHost = (host: string) => host === 'i.scdn.co' || host === 'mosaic.scdn.co' || /^[a-z0-9-]+\.spotifycdn\.com$/.test(host);
const found = new Map<string, Promise<string>>();
const direct = new Map<string, string>();
/** The cover's address on Spotify's own image server, once the browser has looked it up. */
export const directCover = (id: string) => direct.get(id) ?? '';
// The worker's own cover requests also take turns: a 결산 page holds hundreds of covers, and asking for all at once
// made Spotify refuse most of them (429/5xx → 502), so they showed as blanks until a slow one-by-one pass.
const waiting: (() => void)[] = [];
let loading = 0;
export const workerCoverLimit = 6;
/** Wait for a free turn to load a cover from the worker; call the returned function once it has loaded or failed. */
export function coverTurn(): Promise<() => void> {
  return new Promise(resolve => {
    const start = () => {
      loading++;
      let done = false;
      resolve(() => { if (done) return; done = true; loading--; waiting.shift()?.(); });
    };
    if (loading < workerCoverLimit) start(); else waiting.push(start);
  });
}
const queue: (() => void)[] = [];
let running = 0;

function slot<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      running++;
      task().then(resolve, reject).finally(() => { running--; queue.shift()?.(); });
    };
    if (running < 3) start(); else queue.push(start);
  });
}

async function ask(id: string): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise(r => setTimeout(r, 800 * attempt));
    try {
      const response = await fetch('https://open.spotify.com/oembed?url=' + encodeURIComponent('https://open.spotify.com/track/' + id), { credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (response.status === 404 || response.status === 400) return '';
      if (!response.ok) continue;
      const url = new URL(String((await response.json())?.thumbnail_url ?? ''));
      if (url.protocol !== 'https:' || !coverHost(url.hostname)) return '';
      void fetch('/api/music/history/cover', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ track: id, url: url.href }) }).catch(() => {});
      direct.set(id, url.href);
      return await keep(id, url.href);
    } catch { /* network or bad JSON: try again */ }
  }
  return '';
}

// Download the picture and hand it to the worker. Shown from this site when that worked, else as a local copy,
// else straight from Spotify.
async function keep(id: string, href: string) {
  try {
    const picture = await fetch(href, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    const type = picture.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() ?? '';
    if (!picture.ok || !['image/jpeg', 'image/png', 'image/webp'].includes(type)) return href;
    const blob = await picture.blob();
    const saved = await fetch(`${workerCover(id)}`, { method: 'PUT', headers: { 'Content-Type': type }, body: blob }).catch(() => null);
    if (saved?.ok) return `${workerCover(id)}&kept=1`;
    return URL.createObjectURL(blob);
  } catch { return href; }
}

/** Cover URL straight from Spotify, or '' when there is none. One lookup per track per page load. */
export function browserCover(id: string) {
  let promise = found.get(id);
  if (!promise) { promise = slot(() => ask(id)); found.set(id, promise); }
  return promise;
}
