'use client';

import { useEffect, useRef, useState } from 'react';
import { BookOpen, Search } from 'lucide-react';
import { bookCoverUrl, bookIsbnKey, daumBookCoverSource, nationalLibraryCoverSource, normalizeReadingCoverUrl, type BookCoverSource, type ReadingCandidate } from '@/lib/reading';
import { catalogCoverUrl, watchCoverUrl, watchTypes, type WatchCatalogItem, type WatchEntry, type WatchType } from '@/lib/watch';
import Dialog from './dialog';

type CoverType = Exclude<WatchType, 'webtoon'>;
type Candidate = { title: string; info: string; image: string; author?: string; apply: (entry: WatchEntry) => WatchEntry };
type AuthorMatch = 'same' | 'different' | undefined;
type ResultRow = { entry: WatchEntry; items: Candidate[]; selected: number | null; error?: string };
const batchSize = 10;
const candidateLimit = 6;
const unit = (type: CoverType) => type === 'book' ? '권' : '개';
const sources = {
  book: '국립중앙도서관에서 ISBN이나 제목으로 표지를 찾고, 없으면 다음 책에서 같은 ISBN의 표지를 확인해요. ISBN이 있는 도서는 같은 판본의 표지만 보여줘요.',
  novel: '네이버 시리즈와 카카오페이지에서 같은 제목의 작품 표지를 찾아요.',
  movie: 'TMDB에서 같은 제목의 영화 포스터를 찾아요. 포스터를 고르면 TMDB 작품 정보도 함께 바뀌어요.',
  tv: 'TMDB에서 같은 제목의 드라마 포스터를 찾아요. 포스터를 고르면 TMDB 작품 정보도 함께 바뀌어요.',
  anime: 'TMDB 애니메이션에서 한국어 제목으로 TV 시리즈와 극장판 포스터를 함께 찾아요. 없으면 AniList 표지를 보여줘요.',
} as const;

function imageLoads(url: string, signal: AbortSignal) {
  return new Promise<boolean>(resolve => {
    if (!url) { resolve(false); return; }
    const image = new Image();
    const done = (ok: boolean) => { signal.removeEventListener('abort', abort); resolve(ok); };
    const abort = () => { image.src = ''; resolve(false); };
    signal.addEventListener('abort', abort, { once: true });
    image.referrerPolicy = 'no-referrer';
    image.onload = () => done(image.naturalWidth > 0);
    image.onerror = () => done(false);
    image.src = url;
  });
}

async function fetchJson(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  const result = await response.json().catch(() => null);
  return { ok: response.ok, result };
}

async function bookCandidates(entry: WatchEntry, signal: AbortSignal, query?: string): Promise<Candidate[]> {
  const isbn = query ? undefined : bookIsbnKey(entry.watch.isbn);
  const params = new URLSearchParams({ q: query || (entry.watch.isbn && isbn ? entry.watch.isbn : entry.title), field: isbn ? 'isbn' : 'title' });
  const { ok, result } = await fetchJson(`/api/watch/books?${params}`, signal);
  if (!ok) throw new Error(result?.error ?? 'lookup_failed');
  const items = (result.items as ReadingCandidate[]).filter(item => !isbn || bookIsbnKey(item.isbn) === isbn).slice(0, candidateLimit);
  const candidates: Candidate[] = [];
  for (const item of items) {
    let cover: { url: string; source: BookCoverSource } | undefined;
    const original = item.thumbnail && bookCoverUrl(item.thumbnail, nationalLibraryCoverSource);
    if (original && await imageLoads(original, signal)) cover = { url: original, source: nationalLibraryCoverSource };
    else if (item.isbn) {
      const fallback = await fetchJson(`/api/watch/book-cover?${new URLSearchParams({ isbn: item.isbn })}`, signal).catch(() => null);
      const url = fallback?.ok && fallback.result?.cover?.source === daumBookCoverSource && bookCoverUrl(fallback.result.cover.url, daumBookCoverSource);
      if (url && await imageLoads(url, signal)) cover = { url, source: daumBookCoverSource };
    }
    if (signal.aborted) return [];
    if (!cover || candidates.some(candidate => candidate.image === cover.url)) continue;
    const chosen = cover;
    candidates.push({ title: item.title, image: chosen.url, author: item.author,
      info: [item.author, item.publisher, item.edition, item.isbn && `ISBN ${item.isbn}`, chosen.source === daumBookCoverSource ? '다음 책' : '국립중앙도서관'].filter(Boolean).join(' · '),
      apply: current => ({ ...current, watch: { ...current.watch, readingCoverUrl: chosen.url, readingCoverSource: chosen.source,
        readingCoverHidden: undefined, updatedAt: new Date().toISOString() } }) });
  }
  return candidates;
}

async function novelCandidates(entry: WatchEntry, signal: AbortSignal, query?: string): Promise<Candidate[]> {
  const params = new URLSearchParams({ q: (query || entry.title).slice(0, 100), type: 'novel' });
  const { ok, result } = await fetchJson(`/api/watch/reading?${params}`, signal);
  if (!ok) throw new Error(result?.error ?? 'lookup_failed');
  const candidates: Candidate[] = [];
  for (const item of (result.items as ReadingCandidate[]).slice(0, candidateLimit)) {
    const image = normalizeReadingCoverUrl(item.thumbnail);
    if (!image || candidates.some(candidate => candidate.image === image)) continue;
    candidates.push({ title: item.title, image, author: item.author, info: [item.author, item.platform].filter(Boolean).join(' · '),
      apply: current => ({ ...current, watch: { ...current.watch, readingCoverUrl: image, readingCoverSource: undefined,
        readingCoverHidden: undefined, updatedAt: new Date().toISOString() } }) });
  }
  return candidates;
}

async function screenCandidates(type: 'movie' | 'tv' | 'anime', entry: WatchEntry, signal: AbortSignal, query?: string): Promise<Candidate[]> {
  const params = new URLSearchParams({ q: (query || entry.title).slice(0, 100), type });
  const { ok, result } = await fetchJson(`/api/watch/search?${params}`, signal);
  if (!ok) throw new Error(result?.error ?? 'lookup_failed');
  return (result.items as WatchCatalogItem[]).filter(item => catalogCoverUrl(item)).slice(0, candidateLimit).map(item => ({
    title: item.title, image: catalogCoverUrl(item),
    info: [item.year, type === 'anime' && (item.media === 'movie' ? '극장판' : 'TV'), item.source === 'anilist' ? 'AniList' : 'TMDB'].filter(Boolean).join(' · '),
    // A new poster replaces an anime season's own poster too, so the picked image is the one shown.
    apply: current => ({ ...current, watch: { ...current.watch, catalog: item, seasonPosterPath: undefined, updatedAt: new Date().toISOString() } }) }));
}

function candidatesFor(type: CoverType, entry: WatchEntry, signal: AbortSignal, query?: string) {
  if (type === 'book') return bookCandidates(entry, signal, query);
  if (type === 'novel') return novelCandidates(entry, signal, query);
  return screenCandidates(type, entry, signal, query);
}

const titleKey = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
const peopleKeys = (value?: string) => (value ?? '').normalize('NFKC').toLowerCase().split(/[,·;/|]|\s+(?:지음|저|글|그림|옮김|역)\b/)
  .map(part => part.replace(/\(.*?\)|지음|옮김|[\s\p{P}\p{S}]/gu, '')).filter(part => part.length > 1);

/** Whether a candidate is by the same author as the saved work. Unknown when either side has no author. */
export function authorMatch(entry: WatchEntry, item: Candidate): AuthorMatch {
  const mine = peopleKeys(entry.watch.author), theirs = peopleKeys(item.author);
  if (!mine.length || !theirs.length) return undefined;
  return mine.some(name => theirs.some(other => other.includes(name) || name.includes(other))) ? 'same' : 'different';
}

/** Picks a candidate only when it is surely the same work: a book with a matching ISBN, or an exactly matching title by the same author. */
function preselected(type: CoverType, entry: WatchEntry, items: Candidate[], searched = false) {
  if (type === 'book' && !searched && bookIsbnKey(entry.watch.isbn) && items.length) return 0;
  const index = items.findIndex(item => titleKey(item.title) === titleKey(entry.title) && authorMatch(entry, item) !== 'different');
  return index >= 0 ? index : null;
}

function lookupError(type: CoverType, error: unknown) {
  const code = error instanceof Error ? error.message : '';
  if (code === 'catalog_limited') return '조회 한도에 도달했어요. 잠시 뒤 다시 시도해주세요.';
  if (code === 'catalog_not_connected' || code === 'catalog_key_rejected') {
    return type === 'book' ? '국립중앙도서관 검색 연결을 확인해주세요.' : type === 'novel' ? '웹소설 검색 연결을 확인해주세요.' : 'TMDB 연결을 확인해주세요.';
  }
  return '표지를 찾지 못했어요. 잠시 뒤 다시 시도해주세요.';
}

function CandidateImage({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  return <span className="webtoon-preview-image work-cover-candidate" aria-hidden="true">{failed
    ? <BookOpen size={18}/> : <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)}/>}</span>;
}

export default function WorkCovers({ type, entries, initialId, onClose, onSave }: {
  type: CoverType;
  entries: WatchEntry[];
  initialId?: string;
  onClose: () => void;
  onSave: (entries: WatchEntry[], message: string) => boolean;
}) {
  const label = watchTypes[type];
  const [works] = useState(() => entries.filter(entry => entry.watch.type === type));
  const [selectedId, setSelectedId] = useState(() => initialId && entries.some(entry => entry.id === initialId) ? initialId : '');
  const [query, setQuery] = useState('');
  const [sameAuthorOnly, setSameAuthorOnly] = useState(true);
  const [rows, setRows] = useState<ResultRow[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [available, setAvailable] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    const controller = new AbortController();
    const saved = works.flatMap(entry => { const url = watchCoverUrl(entry.watch, entry); return url ? [{ id: entry.id, url }] : []; });
    async function verify() {
      for (let offset = 0; offset < saved.length && !controller.signal.aborted; offset += 4) {
        const checks = await Promise.all(saved.slice(offset, offset + 4).map(async ({ id, url }) => [id, await imageLoads(url, controller.signal)] as const));
        if (!controller.signal.aborted) setAvailable(current => new Map([...current, ...checks]));
      }
    }
    void verify();
    return () => controller.abort();
  }, [works]);
  const hasCover = (entry: WatchEntry) => Boolean(watchCoverUrl(entry.watch, entry));
  const checking = works.some(entry => hasCover(entry) && !available.has(entry.id));
  const missing = works.filter(entry => !hasCover(entry) || available.get(entry.id) === false);
  const selectedWork = works.find(entry => entry.id === selectedId);
  const queue = selectedWork ? [selectedWork] : missing;
  const remaining = queue.length - rows.length;
  const selectedCount = rows.filter(row => row.selected !== null).length;

  async function lookup(search?: string, restart = false) {
    if (request.current || (!selectedId && checking)) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage('');
    try {
      if (restart) setRows([]);
      const done = restart ? 0 : rows.length;
      for (const entry of queue.slice(done, done + batchSize)) {
        let row: ResultRow;
        try {
          const items = await candidatesFor(type, entry, controller.signal, search?.trim() || undefined);
          row = { entry, items, selected: preselected(type, entry, items, Boolean(search?.trim())) };
        } catch (error) {
          if (controller.signal.aborted) return;
          row = { entry, items: [], selected: null, error: lookupError(type, error) };
        }
        if (controller.signal.aborted) return;
        setRows(current => [...current, row]);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      request.current = null;
    }
  }

  // Opening the finder for one work searches right away.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !selectedWork || selectedId !== initialId) return;
    opened.current = true;
    void lookup();
  });

  function choose(id: string, selected: number | null) {
    setRows(current => current.map(row => row.entry.id === id ? { ...row, selected } : row));
  }

  function apply() {
    const latest = new Map(entries.map(entry => [entry.id, entry]));
    const updates = rows.flatMap(row => {
      const entry = latest.get(row.entry.id);
      const candidate = row.selected === null ? undefined : row.items[row.selected];
      if (!entry || !candidate || entry.watch.type !== type || entry.title !== row.entry.title) return [];
      return [candidate.apply(entry)];
    });
    if (!updates.length) {
      setMessage('기록이 바뀌어 적용할 표지가 없어요. 창을 다시 열어 확인해주세요.');
      return;
    }
    const skipped = selectedCount - updates.length;
    const notice = `${label} ${updates.length}${unit(type)}의 표지를 바꿨어요.${skipped ? ` 바뀐 기록 ${skipped}${unit(type)}는 건너뛰었어요.` : ''}`;
    if (onSave(updates, notice)) onClose();
    else setMessage('표지를 저장하지 못했어요. 다시 시도해주세요.');
  }

  return <Dialog title={`${label} 표지 찾기`} onClose={onClose} className="webtoon-cover-dialog" backdropClassName="work-over-slide" focusField={false}>
    <div className="webtoon-cover-content">
      {works.length ? <>
        <p className="watch-feedback">{sources[type]}</p>
        {checking && <p className="watch-feedback" role="status">저장된 표지를 열어 확인하고 있어요.</p>}
        <label className="webtoon-cover-selection">표지를 찾을 {label}
          <select value={selectedId} disabled={busy} onChange={event => {
            setSelectedId(event.target.value);
            setQuery('');
            setRows([]);
            setMessage('');
          }}>
            <option value="" disabled={!missing.length || checking}>{checking ? '표지 확인 중'
              : missing.length ? `표지 없거나 깨진 ${label} 모두 (${missing.length}${unit(type)})` : '작품을 선택하세요'}</option>
            {works.map(entry => {
              const status = available.get(entry.id);
              const state = !hasCover(entry) ? '표지 없음' : status === false ? '표지 다시 찾기' : status === true ? '표지 있음' : '표지 확인 중';
              return <option key={entry.id} value={entry.id}>{entry.title} ({state})</option>;
            })}
          </select>
        </label>
      </> : <p className="watch-feedback">작품을 등록하면 표지를 찾을 수 있어요.</p>}
      {selectedWork && <div className="work-cover-current">
        <CandidateImage src={watchCoverUrl(selectedWork.watch, selectedWork)}/>
        <span><strong>{selectedWork.title}</strong><small>{[selectedWork.watch.author, selectedWork.watch.publisher || selectedWork.watch.readingPlatform, selectedWork.watch.catalog?.year, '지금 표지'].filter(Boolean).join(' · ')}</small></span>
      </div>}
      {selectedWork && <form className="work-cover-query" onSubmit={event => { event.preventDefault(); void lookup(query.trim() || undefined, true); }}>
        <label><span className="webtoon-visually-hidden">검색어</span>
          <input type="search" value={query} maxLength={100} disabled={busy} placeholder={selectedWork.title}
            onChange={event => setQuery(event.target.value)}/></label>
        <button type="submit" className="button primary" disabled={busy}><Search size={15} aria-hidden="true"/>{rows.length ? '다시 찾기' : '찾기'}</button>
      </form>}
      {rows.some(row => row.items.some(item => authorMatch(row.entry, item))) && <label className="work-cover-filter">
        <input type="checkbox" checked={sameAuthorOnly} onChange={event => setSameAuthorOnly(event.target.checked)}/>저자가 같은 후보만 보기
      </label>}
      {queue.length > 0 && !selectedWork && !checking && <div className="webtoon-cover-toolbar">
        <span role="status">{rows.length} / {queue.length}{unit(type)} 조회</span>
        {remaining > 0 && <button className="button secondary" type="button" disabled={busy} onClick={() => void lookup()}>
          <Search size={15} aria-hidden="true"/>{busy ? '조회 중' : rows.length ? '남은 작품 조회' : '표지 찾기'}
        </button>}
      </div>}
      {message && <p className="watch-feedback" role="status">{message}</p>}
      {rows.map(({ entry, items, selected, error }) => <fieldset key={entry.id} className="webtoon-cover-row">
        <legend>{entry.title}</legend>
        {items.length > 0 ? <div className="webtoon-cover-options">
          {items.map((item, index) => {
            const match = authorMatch(entry, item);
            if (sameAuthorOnly && match === 'different' && selected !== index) return null;
            return <label key={item.image} className="webtoon-cover-option" data-match={match}>
              <input type="radio" name={`work-cover-${entry.id}`} checked={selected === index} onChange={() => choose(entry.id, index)}/>
              <CandidateImage src={item.image}/>
              <span className="webtoon-option-title">{match && <em className="work-cover-match">{match === 'same' ? '저자 일치' : '저자 다름'}</em>}
                <strong>{item.title}</strong><small>{item.info}</small></span>
            </label>;
          })}
        </div> : null}
        {sameAuthorOnly && items.length > 0 && items.every(item => authorMatch(entry, item) === 'different') && <p className="watch-feedback">저자가 같은 후보가 없어요. 검색어를 고쳐 다시 찾거나, 위 체크를 끄고 다른 후보를 확인해 주세요.</p>}
        {items.length > 0 && selected === null && <p className="watch-feedback">{type === 'book' && !bookIsbnKey(entry.watch.isbn)
          ? 'ISBN이 없어 같은 책인지 알 수 없어요. 제목과 저자를 확인하고 맞는 표지만 골라주세요.'
          : '제목이 똑같은 후보가 없어요. 같은 작품인지 확인하고 골라주세요.'}</p>}
        {!items.length && <p className="watch-feedback" role={error ? 'alert' : undefined}>{error ?? '표시할 수 있는 표지를 찾지 못했어요. 작품 수정에서 제목을 확인해보세요.'}</p>}
        {selected !== null && <button type="button" className="text-button muted" onClick={() => choose(entry.id, null)}>이 작품 건너뛰기</button>}
      </fieldset>)}
    </div>
    <div className="dialog-footer">
      {!busy && !selectedCount && rows.length > 0 && <span role="status">선택한 표지가 있어야 적용할 수 있어요.</span>}
      <button className="button secondary" type="button" onClick={onClose}>취소</button>
      {works.length > 0 && <button className="button primary" type="button" disabled={busy || !selectedCount} onClick={apply}>
        {selectedCount ? `${selectedCount}${unit(type)} 표지 적용` : '표지 적용'}</button>}
    </div>
  </Dialog>;
}
