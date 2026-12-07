'use client';

import { useEffect, useRef, useState } from 'react';
import { BookOpen, Search } from 'lucide-react';
import type { WatchEntry } from '@/lib/watch';
import { naverWebtoonTitleId, savedWebtoonCoverUrl, usableWebtoonCovers, webtoonCoverLoads, webtoonEntryPlatform, webtoonMatchKey, type WebtoonCover, type WebtoonCoverCandidate } from '@/lib/webtoon';
import Dialog from './dialog';

type ResultRow = { entry: WatchEntry; items: WebtoonCoverCandidate[]; selected: number | null; officialError?: string };
const sourceUrl = 'https://www.kmas.or.kr/guide/openapi';
const batchSize = 20;

async function coverResult(entry: WatchEntry, items: WebtoonCoverCandidate[], recommended: number | null, signal: AbortSignal): Promise<ResultRow> {
  return { entry, ...await usableWebtoonCovers(items, recommended, entry.watch.webtoonCover?.imageUrl, signal) };
}

async function lookupOfficial(entry: WatchEntry, url: string, signal: AbortSignal) {
  const params = new URLSearchParams({ mode: url ? 'official' : 'naver', q: entry.title });
  if (url) params.set('url', url);
  else if (entry.watch.webtoonCatalog?.creator) params.set('creator', entry.watch.webtoonCatalog.creator);
  const response = await fetch(`/api/watch/webtoons?${params}`, { signal });
  const result = await response.json();
  return { ok: response.ok, result };
}

async function findNaverCover(entry: WatchEntry, url: string, signal: AbortSignal) {
  const official = await lookupOfficial(entry, url, signal).catch(() => null);
  return official?.ok ? coverResult(entry, official.result.items, official.result.recommended, signal) : undefined;
}

export function WebtoonCandidateImage({ cover, saved = false, onAvailability }: {
  cover?: WebtoonCover; saved?: boolean; onAvailability?: (available: boolean) => void;
}) {
  const [failed, setFailed] = useState(false);
  return <span className="webtoon-preview-image" aria-hidden="true">{!cover || failed
    ? <BookOpen size={18}/>
    : <img src={saved ? savedWebtoonCoverUrl(cover) : cover.imageUrl} alt="" loading={onAvailability ? 'eager' : 'lazy'} referrerPolicy="no-referrer"
      onLoad={onAvailability ? event => onAvailability(event.currentTarget.naturalWidth > 0) : undefined}
      onError={() => { setFailed(true); onAvailability?.(false); }}/>}
  </span>;
}

export default function WebtoonCovers({ entries, initialId, onClose, onSave }: {
  initialId?: string;
  entries: WatchEntry[];
  onClose: () => void;
  onSave: (entries: WatchEntry[], message: string) => boolean;
}) {
  const [webtoons] = useState(() => entries.filter(entry => entry.watch.type === 'webtoon'));
  const [selectedId, setSelectedId] = useState(() => initialId && entries.some(entry => entry.id === initialId && entry.watch.type === 'webtoon') ? initialId : '');
  const [rows, setRows] = useState<ResultRow[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(true);
  const [available, setAvailable] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    const controller = new AbortController();
    const saved = webtoons.flatMap(({ id, watch }) => watch.webtoonCover ? [{ id, url: savedWebtoonCoverUrl(watch.webtoonCover) }] : []);
    async function verifySavedCovers() {
      for (let offset = 0; offset < saved.length && !controller.signal.aborted; offset += 4) {
        const checks = await Promise.all(saved.slice(offset, offset + 4).map(async ({ id, url }) =>
          [id, await webtoonCoverLoads(url, controller.signal)] as const));
        if (!controller.signal.aborted) setAvailable(current => new Map([...current, ...checks]));
      }
    }
    void verifySavedCovers();
    return () => controller.abort();
  }, [webtoons]);
  const checking = webtoons.some(entry => entry.watch.webtoonCover && !available.has(entry.id));
  const missing = webtoons.filter(entry => !entry.watch.webtoonCover || available.get(entry.id) === false);
  const selectedWork = webtoons.find(entry => entry.id === selectedId);
  const currentCover = selectedWork?.watch.webtoonCover;
  const queue = selectedWork ? [selectedWork] : missing;

  async function lookup() {
    if (request.current || (!selectedId && checking)) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage('');
    let catalogAvailable = connected;
    try {
      for (const entry of queue.slice(rows.length, rows.length + batchSize)) {
        const platform = webtoonEntryPlatform(entry);
        const platformName = platform || entry.watch.webtoonCatalog?.platform || '';
        const officialLink = naverWebtoonTitleId(entry.url) ? entry.url : '';
        const preferNaver = Boolean(officialLink) || webtoonMatchKey(platformName) === webtoonMatchKey('네이버웹툰');
        const naver = preferNaver ? await findNaverCover(entry, officialLink, controller.signal) : undefined;
        if (controller.signal.aborted) return;
        if (naver?.items.length) {
          setRows(current => [...current, naver]);
          continue;
        }
        let row: ResultRow = { entry, items: [], selected: null };
        if (catalogAvailable) {
          const params = new URLSearchParams({ q: entry.title, platform });
          const response = await fetch(`/api/watch/webtoons?${params}`, { signal: controller.signal }).catch(() => null);
          const result = await response?.json().catch(() => null);
          if (controller.signal.aborted) return;
          if (response?.ok && result) row = await coverResult(entry, result.items, result.recommended, controller.signal);
          else {
            const error = result?.error;
            catalogAvailable = false;
            if (error === 'catalog_not_connected' || error === 'catalog_key_rejected') setConnected(false);
            setMessage(error === 'catalog_limited' ? '만화규장각 조회 한도에 도달했어요. 네이버웹툰 검색은 계속할 수 있어요.'
              : '만화규장각에 연결하지 못했어요. 네이버웹툰 검색은 계속할 수 있어요.');
          }
        }
        if (!row.items.length && !platformName && !preferNaver) row = await findNaverCover(entry, '', controller.signal) ?? row;
        if (controller.signal.aborted) return;
        setRows(current => [...current, row]);
      }
    } catch {
      if (!controller.signal.aborted) setMessage('연결이 끊겼어요. 남은 작품부터 다시 조회할 수 있어요.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      request.current = null;
    }
  }

  async function lookupByLink(entry: WatchEntry, url: string) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    function showError(officialError: string) {
      setRows(current => current.map(row => row.entry.id === entry.id ? { ...row, officialError } : row));
    }
    try {
      const { ok, result } = await lookupOfficial(entry, url, controller.signal);
      if (controller.signal.aborted) return;
      const replacement = await coverResult(entry, ok ? result.items : [], ok ? result.recommended : null, controller.signal);
      if (controller.signal.aborted) return;
      if (replacement.items.length) {
        setRows(current => current.map(row => row.entry.id === entry.id
          ? replacement : row));
      } else {
        showError(result.error === 'invalid_official_link' ? '네이버웹툰의 작품 링크를 입력해주세요.'
          : result.error === 'official_title_mismatch' ? '링크의 작품 제목이 보관함의 제목과 달라요.'
            : '공식 표지를 찾지 못했어요. 작품 링크를 확인하고 다시 시도해주세요.');
      }
    } catch {
      if (!controller.signal.aborted) showError('연결이 끊겼어요. 다시 시도해주세요.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      request.current = null;
    }
  }

  const remaining = queue.length - rows.length;
  const selectedCount = rows.filter(row => row.selected !== null).length;
  function choose(id: string, selected: number | null) {
    setRows(current => current.map(row => row.entry.id === id ? { ...row, selected } : row));
  }
  function apply() {
    const latest = new Map(entries.map(entry => [entry.id, entry]));
    const updates = rows.flatMap((row) => {
      const entry = latest.get(row.entry.id);
      const cover = row.selected === null ? undefined : row.items[row.selected]?.cover;
      if (!entry || !cover || entry.watch.type !== 'webtoon' ||
        entry.watch.webtoonCover?.imageUrl !== row.entry.watch.webtoonCover?.imageUrl ||
        cover.imageUrl === entry.watch.webtoonCover?.imageUrl ||
        entry.title !== row.entry.title || entry.url !== row.entry.url) return [];
      return [{ ...entry, watch: { ...entry.watch, webtoonCover: cover } }];
    });
    if (!updates.length) {
      setMessage('기록이 바뀌어 적용할 표지가 없어요. 창을 다시 열어 확인해주세요.');
      return;
    }
    const skipped = selectedCount - updates.length;
    const action = rows.some(row => row.selected !== null && row.entry.watch.webtoonCover) ? '바꿨어요' : '채웠어요';
    const notice = `웹툰 ${updates.length}개의 표지를 ${action}.${skipped ? ` 바뀐 기록 ${skipped}개는 건너뛰었어요.` : ''}`;
    if (onSave(updates, notice)) onClose();
    else setMessage('표지를 저장하지 못했어요. 다시 시도해주세요.');
  }

  return <Dialog title="웹툰 표지 찾기" onClose={onClose} className="webtoon-cover-dialog" backdropClassName="work-over-slide" focusField={false}>
    <div className="webtoon-cover-content">
      {webtoons.length ? <>
        <p className="watch-feedback"><a href={sourceUrl} target="_blank" rel="noreferrer">만화규장각</a>과 네이버웹툰에서 표지를 찾아요. 네이버웹툰 작품은 제목만으로 공식 표지를 찾을 수 있어요.</p>
        {checking && <p className="watch-feedback" role="status">저장된 표지를 열어 확인하고 있어요.</p>}
        <label className="webtoon-cover-selection">표지를 찾을 작품
          <select value={selectedId} disabled={busy} onChange={event => {
            setSelectedId(event.target.value);
            setRows([]);
            setMessage('');
          }}>
            <option value="" disabled={!missing.length || checking}>{checking ? '표지 확인 중' : missing.length ? `표지 없거나 깨진 작품 모두 (${missing.length}개)` : '작품을 선택하세요'}</option>
            {webtoons.map(entry => {
              const status = available.get(entry.id);
              const label = status === true ? '표지 있음' : status === false ? '표지 다시 찾기' : entry.watch.webtoonCover ? '표지 확인 중' : '표지 없음';
              return <option key={entry.id} value={entry.id}>{entry.title} ({label})</option>;
            })}
          </select>
        </label>
        {selectedWork && currentCover && <div className="webtoon-selected">
          <WebtoonCandidateImage key={selectedWork.id} cover={currentCover} saved onAvailability={loaded =>
            setAvailable(current => current.get(selectedWork.id) === loaded ? current : new Map(current).set(selectedWork.id, loaded))}/>
          <span className="webtoon-option-title"><strong>현재 표지</strong><small>{available.get(selectedWork.id) === false
            ? '저장된 표지를 열 수 없어요.' : currentCover.source === 'naver' ? '네이버웹툰 공식 표지' : '만화규장각 표지'}</small></span>
        </div>}
      </> : <p className="watch-feedback">웹툰을 등록하면 표지를 찾을 수 있어요.</p>}
      {queue.length > 0 && (selectedId || !checking) && <div className="webtoon-cover-toolbar">
        <span role="status">{rows.length} / {queue.length}개 조회</span>
        {remaining > 0 && <button className="button secondary" type="button" disabled={busy} onClick={() => void lookup()}>
          <Search size={15} aria-hidden="true"/>{busy ? '조회 중' : rows.length ? '남은 작품 조회' : '표지 찾기'}
        </button>}
      </div>}
      {message && <p className="watch-feedback" role="status">{message}</p>}
      {rows.map(({ entry, items, selected, officialError }) => {
        return <fieldset key={entry.id} className="webtoon-cover-row">
          <legend>{entry.title}</legend>
          {items.length > 0 && <div className="webtoon-cover-options">
            {items.map((item, index) => {
              return <label key={index} className="webtoon-cover-option">
                <input type="radio" name={`webtoon-${entry.id}`} checked={selected === index} onChange={() => choose(entry.id, index)}/>
                <WebtoonCandidateImage key={item.cover.imageUrl} cover={item.cover}/>
                <span className="webtoon-option-title"><strong>{item.title}</strong><small>{[item.platform, item.creator, item.cover.source === 'naver' ? '공식 표지' : ''].filter(Boolean).join(' · ')}</small></span>
              </label>;
          })}
        </div>}
        {!items.length && <>
          <p className="watch-feedback">표시할 수 있는 새 표지가 없어요. 네이버웹툰 작품 링크로 다시 찾아보세요.</p>
          <form className="webtoon-cover-link" onSubmit={event => {
            event.preventDefault();
            const url = String(new FormData(event.currentTarget).get('officialUrl') ?? '').trim();
            void lookupByLink(entry, url);
          }}>
            <input type="url" name="officialUrl" aria-label={`${entry.title} 네이버웹툰 작품 링크`}
              defaultValue={naverWebtoonTitleId(entry.url) ? entry.url : ''} placeholder="https://comic.naver.com/…" maxLength={2000} required/>
            <button type="submit" className="button secondary" disabled={busy}>공식 표지 찾기</button>
          </form>
          {officialError && <p className="watch-feedback" role="alert">{officialError}</p>}
        </>}
        {selected !== null && <button type="button" className="text-button muted" onClick={() => choose(entry.id, null)}>이 작품 건너뛰기</button>}
      </fieldset>;
      })}
    </div>
    <div className="dialog-footer">
      {!busy && !selectedCount && rows.length > 0 && <span role="status">선택한 표지가 있어야 적용할 수 있어요.</span>}
      <button className="button secondary" type="button" onClick={onClose}>취소</button>
      {webtoons.length > 0 && <button className="button primary" type="button" disabled={busy || !selectedCount} onClick={apply}>{selectedCount ? `${selectedCount}개 표지 적용` : '표지 적용'}</button>}
    </div>
  </Dialog>;
}
