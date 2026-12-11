/**
 * 관심 상품: things the owner wants to buy, kept by the server (D1) with a price record per day.
 * Shared by the page (types, formatting, chart numbers) and the worker (validation, reading prices from shop pages).
 */
export const wishStatuses = ['want', 'buy', 'done'] as const;
export type WishStatus = typeof wishStatuses[number];
export const wishStatusLabels: Record<WishStatus, string> = { want: '갖고 싶어요', buy: '살 거예요', done: '샀어요' };
export const wishCategories = ['오디오', '게임', '전자기기', '패션', '생활'];
export type PriceSource = 'page' | 'naver' | 'manual';
export const priceSourceLabels: Record<PriceSource, string> = { page: '쇼핑몰 가격', naver: '네이버 쇼핑 최저가', manual: '직접 적음' };

/** What the page sends when it adds or edits an item. */
export type WishInput = {
  id: string; title: string; url: string; shop: string; category: string; status: WishStatus; favorite: boolean;
  targetPrice: number | null; memo: string; price: number | null; imageUrl: string;
};
/** What the server returns for each item (stored fields plus a few numbers worked out from the price record). */
export type WishItem = WishInput & {
  hasImage: boolean; priceSource: PriceSource | ''; checkedAt: string; checkError: string; boughtAt: string; createdAt: string; updatedAt: string;
  /** The price before the latest change, when the latest change was a drop or a rise. */
  previousPrice: number | null;
  /** Lowest price in the last 90 days of the record. */
  low90: number | null;
};
export type PricePoint = { day: string; price: number; source: PriceSource };
export type WishSync = { lastRunAt: string | null; running: boolean; naver: boolean };

export const maxPrice = 1_000_000_000;
const idPattern = /^[A-Za-z0-9_-]{1,80}$/;

export function safeShopUrl(value: string): string {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

const text = (value: unknown, max: number) => typeof value === 'string' && value.length <= max ? value.trim() : null;
const price = (value: unknown) => value === null || value === undefined || value === '' ? null
  : typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= maxPrice ? value : undefined;

export function validateWishInput(input: unknown): WishInput {
  const v = (input ?? {}) as Record<string, unknown>;
  const id = typeof v.id === 'string' && idPattern.test(v.id) ? v.id : '';
  const title = text(v.title, 200), url = text(v.url, 2000), shop = text(v.shop, 60), category = text(v.category, 20), memo = text(v.memo, 2000), imageUrl = text(v.imageUrl, 2000);
  const status = wishStatuses.includes(v.status as WishStatus) ? v.status as WishStatus : null;
  const targetPrice = price(v.targetPrice), current = price(v.price);
  if (!id || !title || url === null || shop === null || category === null || memo === null || imageUrl === null || !status || typeof v.favorite !== 'boolean' || targetPrice === undefined || current === undefined) throw new Error('invalid_item');
  if (url && !safeShopUrl(url)) throw new Error('invalid_url');
  if (imageUrl && !imageUrl.startsWith('https://')) throw new Error('invalid_image');
  return { id, title, url: url ? safeShopUrl(url) : '', shop, category, status, favorite: v.favorite, targetPrice, memo, price: current, imageUrl };
}

/** Day in Korean time (YYYY-MM-DD). */
export const kstDay = (date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
export const won = (value: number) => value.toLocaleString('ko-KR');
/** 12. 4. style date. */
export const shortDay = (day: string) => `${Number(day.slice(5, 7))}. ${Number(day.slice(8, 10))}.`;
/** 79.9만 style label for chart axes. */
export const manwon = (value: number) => `${Number((value / 10000).toFixed(value % 10000 ? 1 : 0))}만`;

export function parsePrice(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 && value <= maxPrice ? Math.round(value) : null;
  if (typeof value !== 'string') return null;
  const digits = value.replace(/[,\s원₩]/g, '').replace(/\.0+$/, '');
  if (!/^\d+(\.\d+)?$/.test(digits)) return null;
  return parsePrice(Number(digits));
}

/** Price record summary: low/high/average over the shown days, the days the price changed, and the drop since the last change. */
export function priceStats(points: PricePoint[], sinceDay = '') {
  const shown = points.filter(point => point.day >= sinceDay);
  const prices = shown.map(point => point.price);
  const low = shown.reduce<PricePoint | null>((best, point) => !best || point.price < best.price ? point : best, null);
  const high = shown.reduce<PricePoint | null>((best, point) => !best || point.price > best.price ? point : best, null);
  const changes: { day: string; price: number; diff: number }[] = [];
  for (let i = 1; i < points.length; i++) if (points[i].price !== points[i - 1].price) changes.push({ day: points[i].day, price: points[i].price, diff: points[i].price - points[i - 1].price });
  return { low, high, average: prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length / 1000) * 1000 : null, changes: changes.reverse() };
}

/** Percentage drop from the previous price, rounded; null when the price did not go down. */
export function dropPercent(item: Pick<WishItem, 'price' | 'previousPrice'>) {
  if (item.price === null || item.previousPrice === null || item.price >= item.previousPrice) return null;
  return Math.max(1, Math.round((item.previousPrice - item.price) / item.previousPrice * 100));
}
export const reachedTarget = (item: Pick<WishItem, 'price' | 'targetPrice' | 'status'>) =>
  item.status !== 'done' && item.price !== null && item.targetPrice !== null && item.price <= item.targetPrice;

const shopNames: [RegExp, string][] = [
  [/(^|\.)coupang\.com$/, '쿠팡'], [/(^|\.)smartstore\.naver\.com$/, '네이버 스마트스토어'], [/(^|\.)brand\.naver\.com$/, '네이버 브랜드스토어'],
  [/(^|\.)shopping\.naver\.com$/, '네이버 쇼핑'], [/(^|\.)musinsa\.com$/, '무신사'], [/(^|\.)11st\.co\.kr$/, '11번가'], [/(^|\.)gmarket\.co\.kr$/, 'G마켓'],
  [/(^|\.)auction\.co\.kr$/, '옥션'], [/(^|\.)ssg\.com$/, 'SSG'], [/(^|\.)29cm\.co\.kr$/, '29CM'], [/(^|\.)kream\.co\.kr$/, 'KREAM'],
  [/(^|\.)danawa\.com$/, '다나와'], [/(^|\.)apple\.com$/, 'Apple'], [/(^|\.)amazon\.[a-z.]+$/, '아마존'], [/(^|\.)aliexpress\.[a-z.]+$/, '알리익스프레스'],
  [/(^|\.)lotteon\.com$/, '롯데ON'], [/(^|\.)oliveyoung\.co\.kr$/, '올리브영'], [/(^|\.)ohou\.se$/, '오늘의집'], [/(^|\.)steampowered\.com$/, 'Steam'],
];
export function shopName(url: string) {
  try {
    const host = new URL(url).hostname.replace(/^www\.|^m\./, '');
    return shopNames.find(([pattern]) => pattern.test(host))?.[1] ?? host;
  } catch { return ''; }
}

type Found = { title: string; image: string; price: number | null; shop: string };
const decode = (value: string) => value.replace(/&(amp|quot|#39|apos|lt|gt);/g, (_, e: string) => ({ amp: '&', quot: '"', '#39': "'", apos: "'", lt: '<', gt: '>' } as Record<string, string>)[e]);

function walkLd(node: unknown, found: Partial<Found>) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach(child => walkLd(child, found)); return; }
  const value = node as Record<string, unknown>;
  const type = value['@type'];
  if (type === 'Product' || (Array.isArray(type) && type.includes('Product'))) {
    if (!found.title && typeof value.name === 'string') found.title = value.name;
    const image = Array.isArray(value.image) ? value.image[0] : value.image;
    if (!found.image && typeof image === 'string') found.image = image;
    else if (!found.image && image && typeof (image as { url?: unknown }).url === 'string') found.image = (image as { url: string }).url;
    const offers = Array.isArray(value.offers) ? value.offers : value.offers ? [value.offers] : [];
    for (const offer of offers as Record<string, unknown>[]) {
      const p = parsePrice(offer?.price) ?? parsePrice(offer?.lowPrice);
      if (p && (found.price === undefined || found.price === null || p < found.price)) found.price = p;
    }
  }
  if (value['@graph']) walkLd(value['@graph'], found);
}

/** Reads name, picture and price from a shop page: JSON-LD Product first, then meta tags, then a few known shop fields. */
export function readProductPage(html: string, pageUrl: string): Found {
  const found: Partial<Found> = {};
  for (const [, body] of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walkLd(JSON.parse(body.trim()), found); } catch { /* broken JSON-LD */ }
  }
  const meta = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = /(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    const content = /content\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (key && content !== undefined && !meta.has(key)) meta.set(key, decode(content));
  }
  const metaPrice = ['product:price:amount', 'og:price:amount', 'product:sale_price:amount', 'price'].map(key => parsePrice(meta.get(key))).find(Boolean) ?? null;
  // Naver smartstore keeps the shown price in its page state rather than in meta tags.
  const statePrice = parsePrice(/"discountedSalePrice"\s*:\s*(\d+)/.exec(html)?.[1]) ?? parsePrice(/"salePrice"\s*:\s*(\d+)/.exec(html)?.[1]);
  const title = found.title || meta.get('og:title') || decode(/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? '');
  let image = found.image || meta.get('og:image') || '';
  try { image = image ? new URL(image, pageUrl).href : ''; } catch { image = ''; }
  return {
    title: title.replace(/\s+/g, ' ').trim().slice(0, 200),
    image: image.startsWith('https://') ? image.slice(0, 2000) : '',
    price: found.price ?? metaPrice ?? statePrice,
    shop: (meta.get('og:site_name') || shopName(pageUrl)).trim().slice(0, 60),
  };
}

/** Naver shopping search results whose titles share most words with the item's name; the lowest of them. */
export function naverLowest(items: { title?: string; lprice?: string; mallName?: string }[], name: string) {
  const words = (value: string) => value.replace(/<[^>]+>/g, '').toLowerCase().split(/[^0-9a-z가-힣]+/).filter(word => word.length > 1);
  const wanted = words(name);
  if (!wanted.length) return null;
  let best: { price: number; mall: string } | null = null;
  for (const item of items) {
    const have = new Set(words(item.title ?? ''));
    const share = wanted.filter(word => have.has(word)).length / wanted.length;
    const p = parsePrice(item.lprice);
    if (share >= 0.6 && p && (!best || p < best.price)) best = { price: p, mall: item.mallName ?? '' };
  }
  return best;
}
