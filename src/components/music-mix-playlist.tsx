'use client';

import { useRef, useState } from 'react';
import { Check, ExternalLink, X } from 'lucide-react';
import type { ListeningMix, ListeningSummary } from '@/lib/listening-history';
import type { SpotifyEntity } from '@/lib/spotify-account';
import Dialog from './dialog';
import { spotifyFetch, SpotifyApiError, useSpotify } from './spotify-provider';

const cover = (id: string) => `/api/music/history/cover?track=${id}`;

/** 결산 mix → private Spotify playlist. The summary already holds track ids, so songs go in without a search step. */
export default function MusicMixPlaylist({ mix, summary, onClose }: { mix: ListeningMix; summary: ListeningSummary; onClose: () => void }) {
  const spotify = useSpotify();
  const ready = spotify.status?.features.playlistCopy;
  const [name, setName] = useState(`${mix.name} · WOONG`.slice(0, 100));
  const [off, setOff] = useState<Set<number>>(new Set());
  const [writing, setWriting] = useState(false);
  const [done, setDone] = useState<Pick<SpotifyEntity, 'id' | 'url'> | null>(null);
  const [error, setError] = useState('');
  const creation = useRef<{ requestId: string; name: string; playlist?: Pick<SpotifyEntity, 'id' | 'url'> } | null>(null);
  const chosen = mix.tracks.filter(t => !off.has(t.index));
  const first = mix.tracks.slice(0, 4);

  async function create() {
    if (writing || done || !chosen.length || !name.trim()) return;
    setWriting(true); setError('');
    try {
      const operation = creation.current ?? { requestId: crypto.randomUUID(), name: name.trim() };
      creation.current = operation;
      if (!operation.playlist) {
        const { playlist } = await spotifyFetch<{ playlist: SpotifyEntity }>('command', { body: { action: 'playlist-create', requestId: operation.requestId, name: operation.name } });
        operation.playlist = playlist;
      }
      await spotifyFetch('command', { body: { action: 'playlist-fill', requestId: crypto.randomUUID(), playlistId: operation.playlist.id,
        uris: chosen.map(t => `spotify:track:${summary.tracks[t.index][2]}`) } });
      setDone(operation.playlist);
    } catch (e) {
      const code = e instanceof SpotifyApiError ? e.code : '';
      if (!creation.current?.playlist && e instanceof SpotifyApiError && e.status < 500 && !['spotify_request_pending', 'spotify_request_reused'].includes(code)) creation.current = null;
      setError(code === 'spotify_rate_limited' || code === 'spotify_quota_exceeded' ? 'Spotify 요청 한도에 도달했어요. 잠시 뒤 다시 눌러 주세요.'
        : code === 'spotify_scope_required' || code === 'spotify_forbidden' || code === 'spotify_reconnect_required' ? (e as Error).message
        : creation.current?.playlist ? '목록은 만들었지만 곡 추가를 확인하지 못했어요. 다시 누르면 같은 목록에 이어서 담아요.'
        : creation.current ? 'Spotify가 목록을 만들었는지 확인하지 못했어요. 다시 누르면 같은 요청 상태를 확인해요.'
        : e instanceof Error ? e.message : 'Spotify에 만들지 못했어요.');
    } finally { setWriting(false); }
  }

  const toggle = (index: number) => setOff(prev => { const next = new Set(prev); if (next.has(index)) next.delete(index); else next.add(index); return next; });
  const locked = writing || !!creation.current?.playlist;

  return <Dialog title={`${mix.title} 플레이리스트 만들기`} onClose={() => { if (!writing) onClose(); }} className="mx-dialog" header={null}>
    <div className="mx-side">
      <div className="mx-side-bg" aria-hidden="true" style={{ backgroundImage: `url("${cover(summary.tracks[first[0].index][2])}")` }}/>
      <div className="mx-mosaic" aria-hidden="true">{first.map(t => <img key={t.index} src={cover(summary.tracks[t.index][2])} alt="" referrerPolicy="no-referrer"/>)}</div>
      <div className="mx-sidecopy">
        <span className="mx-badge"><i/>결산에서 · {mix.kicker}</span>
        <label>플레이리스트 이름<input value={name} maxLength={100} readOnly={locked || !!done} onChange={e => setName(e.target.value)}/></label>
      </div>
      <p>{mix.about} 빼고 싶은 곡은 눌러서 해제하세요.</p>
    </div>
    <div className="mx-main">
      <div className="mx-mh">
        <div>{!done && <><h2>담을 노래</h2><small>{mix.tracks.length}곡 중 {chosen.length}곡 선택</small></>}</div>
        <button type="button" className="mx-x" aria-label="창 닫기" disabled={writing} onClick={onClose}><X size={16}/></button>
      </div>
      {done ? <div className="mx-done" role="status">
        <span className="ok"><Check size={30} aria-hidden="true"/></span>
        <h2>플레이리스트를 만들었어요</h2>
        <p>{name.trim()} · {chosen.length}곡을 비공개로 담았어요.</p>
        <a className="mx-cta" href={done.url} target="_blank" rel="noreferrer"><i/>Spotify에서 열기<ExternalLink size={14} aria-hidden="true"/></a>
      </div> : <>
        <ul className="mx-rows">{mix.tracks.map(t => { const track = summary.tracks[t.index]; const on = !off.has(t.index); return <li key={t.index}>
          <button type="button" className={on ? '' : 'off'} aria-pressed={on} disabled={locked} onClick={() => toggle(t.index)}>
            <span className="mx-ck">{on && <Check size={13} strokeWidth={3} aria-hidden="true"/>}</span>
            <img src={cover(track[2])} alt="" loading="lazy" referrerPolicy="no-referrer"/>
            <span className="t"><strong>{track[0]}</strong><small>{track[1]}</small></span><em>{t.note}</em>
          </button></li>; })}</ul>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="mx-foot">
          {spotify.loading ? <small role="status">Spotify 연결을 확인하는 중이에요.</small>
            : ready ? <><small>Spotify 내 라이브러리에 비공개로 만들어요.</small>
              <button type="button" className="mx-cta" disabled={writing || !chosen.length || !name.trim()} onClick={() => void create()}>
                <i/>{writing ? 'Spotify에 만드는 중…' : creation.current ? '다시 확인' : `Spotify에 만들기 · ${chosen.length}곡`}</button></>
            : <><small>{spotify.error || (spotify.status?.configured ? '비공개 플레이리스트를 만들려면 Spotify 권한을 연결해 주세요.' : 'Spotify 연결 설정을 확인해 주세요.')}</small>
              {spotify.status?.configured && <button type="button" className="mx-cta" disabled={spotify.busy} onClick={() => void spotify.connect('playlistCopy')}>
                <i/>{spotify.status.connected ? 'Spotify 권한 연결' : 'Spotify 계정 연결'}</button>}</>}
        </div>
      </>}
    </div>
  </Dialog>;
}
