/**
 * Saved work covers are kept as the provider sent them, often 700px wide and 200–300 KB,
 * while lists show them about 120px wide and the slide at most 234px. After a large one
 * has loaded, the browser draws a 480px-wide JPEG copy and sends it back once (PUT to the
 * same address). The server then serves that copy to every device; ?full=1 keeps the original.
 */
const width = 480;
const minWidth = 560;
const minBytes = 120_000;
const storageKey = 'hub-small-covers-v1';
const queue: (() => Promise<void>)[] = [];
let running = false;

export const isSavedCover = (src: string) => /^\/api\/watch\/(?:webtoon|reading)-cover\?/.test(src);
export const fullCoverUrl = (src: string) => isSavedCover(src) ? `${src}&full=1` : src;

function sent(): string[] {
  try { const list = JSON.parse(localStorage.getItem(storageKey) ?? '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
}
function remember(src: string) {
  try { localStorage.setItem(storageKey, JSON.stringify([...sent().filter(item => item !== src), src].slice(-600))); } catch { /* private mode */ }
}

function encodedBytes(src: string) {
  try {
    const entry = performance.getEntriesByName(new URL(src, location.href).href).at(-1) as PerformanceResourceTiming | undefined;
    return entry?.encodedBodySize ?? 0;
  } catch { return 0; }
}

function needsSmallCopy(image: HTMLImageElement, src: string) {
  return isSavedCover(src) && !src.includes('full=1') && image.naturalWidth > 0 &&
    (image.naturalWidth > minWidth || (image.naturalWidth >= width && encodedBytes(src) > minBytes)) && !sent().includes(src);
}

async function upload(image: HTMLImageElement, src: string) {
  const height = Math.round(image.naturalHeight * width / image.naturalWidth);
  if (!height || height > width * 3) return remember(src);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, width, height);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
  if (!blob || blob.size > 250_000) return remember(src);
  const response = await fetch(src, { method: 'PUT', body: blob, credentials: 'same-origin', headers: { 'Content-Type': 'image/jpeg' } }).catch(() => null);
  // 204 saved, 404 the original is gone, 413/415 will not change: don't send it again. Other failures retry on a later visit.
  if (response && [204, 404, 413, 415].includes(response.status)) remember(src);
}

async function drain() {
  if (running) return;
  running = true;
  while (queue.length) await queue.shift()!().catch(() => {});
  running = false;
}

/** Call from an <img> onLoad for a saved cover. Work runs one at a time when the page is idle. */
export function shrinkSavedCover(image: HTMLImageElement, src: string) {
  if (typeof window === 'undefined' || !needsSmallCopy(image, src)) return;
  queue.push(() => needsSmallCopy(image, src) ? upload(image, src) : Promise.resolve());
  const idle = (window as Window & { requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number }).requestIdleCallback;
  if (idle) idle(() => void drain(), { timeout: 3000 }); else window.setTimeout(() => void drain(), 400);
}
