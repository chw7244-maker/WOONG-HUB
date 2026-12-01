'use client';

import { useEffect, useRef, useState } from 'react';
import { BookOpen, Search } from 'lucide-react';
import type { WatchEntry } from '@/lib/watch';
import { naverWebtoonTitleId, savedWebtoonCoverUrl, webtoonEntryPlatform, type WebtoonCover, type WebtoonCoverCandidate } from '@/lib/webtoon';
import Dialog from './dialog';

type ResultRow = { entry: WatchEntry; items: WebtoonCoverCandidate[]; selected: number | null; officialError?: string };
const sourceUrl = 'https://www.kmas.or.kr/guide/openapi';
const batchSize = 20;

function coverResult(entry: WatchEntry, items: WebtoonCoverCandidate[], recommended: number | null): ResultRow {
  const recommendation = recommended === null ? undefined : items[recommended];
  return { entry, items, selected: recommendation && recommendation.cover.imageUrl !== entry.watch.webtoonCover?.imageUrl ? recommended : null };
}

async function lookupOfficial(entry: WatchEntry, url: string, signal: AbortSignal) {
  const params = new URLSearchParams({ mode: 'official', q: entry.title, url });
  const response = await fetch(`/api/watch/webtoons?${params}`, { signal });
  const result = await response.json();
  return { ok: response.ok, result };
}

export function WebtoonCandidateImage({ cover, saved = false }: { cover?: WebtoonCover; saved?: boolean }) {
  const [failed, setFailed] = useState(false);
  return <span className="webtoon-preview-image" aria-hidden="true">{!cover || failed
    ? <BookOpen size={18}/>
    : <img src={saved ? savedWebtoonCoverUrl(cover) : cover.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)}/>}
  </span>;
}

export default function WebtoonCovers({ entries, onClose, onSave }: {
  entries: WatchEntry[];
  onClose: () => void;
  onSave: (entries: WatchEntry[], message: string) => boolean;
}) {
  const [webtoons] = useState(() => entries.filter(entry => entry.watch.type === 'webtoon'));
  const [selectedId, setSelectedId] = useState('');
  const [rows, setRows] = useState<ResultRow[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(true);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const missing = webtoons.filter(entry => !entry.watch.webtoonCover);
  const queue = selectedId ? webtoons.filter(entry => entry.id === selectedId) : missing;

  async function lookup() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage('');
    let catalogAvailable = connected;
    try {
      for (const entry of queue.slice(rows.length, rows.length + batchSize)) {
        const params = new URLSearchParams({ q: entry.title, platform: webtoonEntryPlatform(entry) });
        const response = catalogAvailable ? await fetch(`/api/watch/webtoons?${params}`, { signal: controller.signal }) : null;
        const result = response ? await response.json() : { items: [], recommended: null };
        if (controller.signal.aborted) return;
        if ((!response?.ok || !result.items.length) && naverWebtoonTitleId(entry.url)) {
          const official = await lookupOfficial(entry, entry.url, controller.signal).catch(() => null);
          if (controller.signal.aborted) return;
          if (official?.ok && official.result.items.length > 0) {
            setRows(current => [...current, coverResult(entry, official.result.items, official.result.recommended)]);
            continue;
          }
        }
        if (response && !response.ok) {
          if (result.error === 'catalog_not_connected') {
            catalogAvailable = false;
            setConnected(false);
            setMessage('만화규장각을 사용하려면 API 키를 연결해주세요. 네이버웹툰 링크로도 표지를 찾을 수 있어요.');
          } else if (result.error === 'catalog_key_rejected') {
            catalogAvailable = false;
            setConnected(false);
            setMessage('만화규장각에서 인증키를 거절했어요. 네이버웹툰 링크로 표지를 찾을 수 있어요.');
          } else {
            setMessage(result.error === 'catalog_limited' ? '조회 한도에 도달했어요. 잠시 뒤 다시 시도해주세요.' : '표지 검색이 중단됐어요. 남은 작품부터 다시 조회할 수 있어요.');
            return;
          }
        }
        const items = response?.ok ? result.items : [];
        setRows(current => [...current, coverResult(entry, items, response?.ok ? result.recommended : null)]);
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
      if (ok && result.items.length > 0) {
        setRows(current => current.map(row => row.entry.id === entry.id
          ? coverResult(entry, result.items, result.recommended) : row));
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

  return <Dialog title="웹툰 표지 찾기" onClose={onClose} className="webtoon-cover-dialog" focusField={false}>
    <div className="webtoon-cover-content">
      {webtoons.length ? <>
        <p className="watch-feedback"><a href={sourceUrl} target="_blank" rel="noreferrer">만화규장각</a>에서 제목으로 표지를 찾아요. 후보가 없으면 네이버웹툰 작품 링크로 공식 표지를 찾을 수 있어요.</p>
        <label className="webtoon-cover-selection">표지를 찾을 작품
          <select value={selectedId} disabled={busy} onChange={event => {
            setSelectedId(event.target.value);
            setRows([]);
            setMessage('');
          }}>
            <option value="" disabled={!missing.length}>{missing.length ? `표지 없는 작품 모두 (${missing.length}개)` : '작품을 선택하세요'}</option>
            {webtoons.map(entry => <option key={entry.id} value={entry.id}>{entry.title}{entry.watch.webtoonCover ? ' (표지 있음)' : ''}</option>)}
          </select>
        </label>
      </> : <p className="watch-feedback">웹툰을 등록하면 표지를 찾을 수 있어요.</p>}
      {queue.length > 0 && <div className="webtoon-cover-toolbar">
        <span role="status">{rows.length} / {queue.length}개 조회</span>
        {remaining > 0 && <button className="button secondary" type="button" disabled={busy} onClick={() => void lookup()}>
          <Search size={15} aria-hidden="true"/>{busy ? '조회 중' : rows.length ? '남은 작품 조회' : '표지 찾기'}
        </button>}
      </div>}
      {message && <p className="watch-feedback" role="status">{message}</p>}
      {rows.map(({ entry, items, selected, officialError }) => {
        const currentImageUrl = entry.watch.webtoonCover?.imageUrl;
        const hasNewCover = items.some(item => item.cover.imageUrl !== currentImageUrl);
        return <fieldset key={entry.id} className="webtoon-cover-row">
          <legend>{entry.title}</legend>
          {items.length > 0 && <div className="webtoon-cover-options">
            {items.map((item, index) => {
              const isCurrent = item.cover.imageUrl === currentImageUrl;
              const source = item.cover.source === 'naver' ? '공식 표지' : item.creator;
              return <label key={index} className="webtoon-cover-option">
                <input type="radio" name={`webtoon-${entry.id}`} disabled={isCurrent} checked={selected === index} onChange={() => choose(entry.id, index)}/>
                <WebtoonCandidateImage key={item.cover.imageUrl} cover={item.cover} saved={isCurrent}/>
                <span className="webtoon-option-title"><strong>{item.title}</strong><small>{[item.platform, isCurrent ? '현재 표지' : source].filter(Boolean).join(' · ')}</small></span>
              </label>;
          })}
        </div>}
        {!hasNewCover && <>
          <p className="watch-feedback">{items.length ? '찾은 표지가 현재 표지와 같아요.' : '찾은 표지가 없어요.'} 네이버웹툰 작품 링크로 다시 찾아보세요.</p>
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
