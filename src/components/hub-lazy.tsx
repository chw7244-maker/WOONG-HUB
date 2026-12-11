'use client';

import dynamic from 'next/dynamic';

/*
 * Each tab, and each dialog opened by a button, lives in its own JavaScript chunk.
 * The first screen downloads only the shared shell plus the current tab, so a phone
 * starts drawing sooner. The remaining chunks are fetched quietly once the page is idle,
 * so switching tabs or opening a dialog afterwards still feels instant.
 */
const load = {
  news: () => import('./news-hub'),
  audio: () => import('./audio-hub'),
  games: () => import('./game-platforms'),
  gamesHub: () => import('./games-hub'),
  music: () => import('./music-hub'),
  quickAdd: () => import('./quick-add'),
  library: () => import('./library-hub'),
  local: () => import('./local-music'),
  spotify: () => import('./spotify-account'),
  search: () => import('./unified-search'),
  calendar: () => import('./calendar-hub'),
  note: () => import('./note-editor'),
  workEditor: () => import('./work-editor'),
  homeEvent: () => import('./home-event-dialog'),
  work: () => import('./work-hub'),
  settings: () => import('./connection-settings'),
  football: () => import('./football-hub'),
  watch: () => import('./watch-hub'),
  wishlist: () => import('./wishlist-hub'),
};
type Chunk = keyof typeof load;

export const NewsHub = dynamic(load.news);
export const AudioHub = dynamic(load.audio);
export const AudioEntryModal = dynamic(() => load.audio().then(m => m.AudioEntryModal));
export const GamePlatforms = dynamic(load.games);
export const GameEntryModal = dynamic(() => load.gamesHub().then(m => m.GameEntryModal));
export const MusicHub = dynamic(load.music);
export const MusicEntryModal = dynamic(() => load.music().then(m => m.MusicEntryModal));
export const AlbumQuickAdd = dynamic(() => load.quickAdd().then(m => m.AlbumQuickAdd));
export const LibraryHub = dynamic(load.library);
export const LocalMusic = dynamic(load.local);
export const SpotifyAccount = dynamic(load.spotify);
export const UnifiedSearch = dynamic(load.search);
export const CalendarHub = dynamic(load.calendar);
export const NoteEditor = dynamic(load.note);
export const WorkEditor = dynamic(load.workEditor);
export const HomeEventDialog = dynamic(load.homeEvent);
export const WorkHub = dynamic(load.work);
export const ConnectionSettings = dynamic(load.settings);
export const FootballHub = dynamic(load.football);
export const WatchHub = dynamic(load.watch);
export const WishlistHub = dynamic(load.wishlist);
export const WatchEntryModal = dynamic(() => load.watch().then(m => m.WatchEntryModal));

const sectionChunks: Record<string, Chunk[]> = {
  news: ['news'], audio: ['audio'], music: ['music', 'quickAdd'], local: ['local'], spotify: ['spotify'],
  calendar: ['calendar'], library: ['library'], work: ['work'], settings: ['settings'],
  football: ['football'], watch: ['watch'], wishlist: ['wishlist'], steam: ['games'], xbox: ['games'], games: ['games'],
};

/** Starts downloading the current tab right away, in parallel with the saved data. */
export function preloadSection(section: string) {
  for (const chunk of sectionChunks[section] ?? []) void load[chunk]().catch(() => undefined);
}

let warmed = false;
/** Fetches every other tab and dialog once the browser has nothing else to do. */
export function preloadAll() {
  if (warmed || typeof window === 'undefined') return;
  warmed = true;
  const chunks = Object.values(load);
  const next = () => {
    const chunk = chunks.shift();
    if (!chunk) return;
    void chunk().catch(() => undefined).finally(() => idle(next));
  };
  idle(next);
}

function idle(callback: () => void) {
  if ('requestIdleCallback' in window) window.requestIdleCallback(callback, { timeout: 4000 });
  else setTimeout(callback, 300);
}
