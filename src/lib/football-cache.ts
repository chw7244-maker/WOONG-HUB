import { footballFreshness, premierLeagueSeason, type FootballData, type FootballSource, type FootballView } from './football.ts';

const cacheKey = (view: FootballView) => `woong-hub.football.v1.${view}`;
type SnapshotStorage = Pick<Storage, 'getItem' | 'setItem'>;
const validDate = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
const validMatch = (item: { id?: unknown; home?: unknown; away?: unknown; kickOff?: unknown } | null) => item
  && typeof item.id === 'string' && typeof item.home === 'string' && typeof item.away === 'string' && validDate(item.kickOff);

function readSource<T>(source: FootballSource<T> | null, maxItems: number, valid: (item: T) => unknown): FootballSource<T> | null {
  if (!source || !validDate(source.checkedAt) || !Array.isArray(source.items) || source.items.length > maxItems || !source.items.every(valid)) return null;
  return { checkedAt: source.checkedAt, items: source.items, stale: source.stale === true };
}

function readSnapshot(view: FootballView, storage: SnapshotStorage): FootballData | undefined {
  try {
    const value: FootballData = JSON.parse(storage.getItem(cacheKey(view)) ?? 'null');
    if (!Number.isSafeInteger(value?.season)) return;
    const fixtures = readSource(value.fixtures, 500, validMatch);
    const standings = readSource(value.standings, 20, row => row && typeof row.name === 'string' && Number.isSafeInteger(row.teamId));
    const results = readSource(value.results, 5, validMatch);
    if (fixtures || standings || results) return { season: value.season, fixtures, standings, results };
  } catch { return; }
}

function newest<T>(saved: FootballSource<T> | null, incoming: FootballSource<T> | null): FootballSource<T> | null {
  if (!saved) return incoming;
  if (!incoming) return { ...saved, stale: true };
  return Date.parse(saved.checkedAt) > Date.parse(incoming.checkedAt) ? saved : incoming;
}

export function mergeFootballData(saved: FootballData | undefined, incoming: FootballData): FootballData {
  if (!saved) return incoming;
  const sameSeason = saved.season === incoming.season;
  return { season: incoming.season, fixtures: newest(saved.fixtures, incoming.fixtures),
    standings: newest(sameSeason ? saved.standings : null, incoming.standings),
    results: newest(sameSeason ? saved.results : null, incoming.results) };
}

export function footballView(data: FootballData, view: FootballView, now = Date.now()): FootballData {
  const season = premierLeagueSeason(new Date(now));
  const mark = <T>(source: FootballSource<T> | null): FootballSource<T> | null => source && ({
    ...source, stale: source.stale || now - Date.parse(source.checkedAt) >= footballFreshness,
  });
  const fixtures = mark(data.fixtures);
  const fullSeason = view === 'full' && data.season === season;
  return { season, fixtures: fixtures && view !== 'calendar' ? { ...fixtures,
    items: fixtures.items.filter(match => Date.parse(match.kickOff) >= now).slice(0, view === 'home' ? 5 : 24) } : fixtures,
    standings: fullSeason ? mark(data.standings) : null, results: fullSeason ? mark(data.results) : null };
}

export function readFootballCache(view: FootballView, storage?: SnapshotStorage, now = Date.now()) {
  try {
    const store = storage ?? window.localStorage;
    const saved = readSnapshot(view, store);
    if (view === 'calendar') return saved && footballView(saved, view, now);
    // A schedule already loaded in another view can fill the current view while its request runs.
    const shared = readSnapshot('calendar', store)?.fixtures ?? readSnapshot(view === 'home' ? 'full' : 'home', store)?.fixtures;
    const fixtures = saved?.fixtures ?? shared ?? null;
    if (saved || fixtures) return footballView({ season: saved?.season ?? premierLeagueSeason(new Date(now)),
      fixtures, standings: saved?.standings ?? null, results: saved?.results ?? null }, view, now);
  } catch { return; }
}

export function writeFootballCache(view: FootballView, data: FootballData, storage?: SnapshotStorage) {
  try {
    const store = storage ?? window.localStorage;
    const current = readSnapshot(view, store);
    const snapshot = mergeFootballData(current, data);
    if (snapshot.fixtures || snapshot.standings || snapshot.results) store.setItem(cacheKey(view), JSON.stringify(snapshot));
  } catch { /* The in-memory result remains visible when browser storage is unavailable. */ }
}
