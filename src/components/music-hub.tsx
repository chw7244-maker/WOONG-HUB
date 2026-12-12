'use client';
import {useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {ArrowUpRight,Check,ChevronLeft,ChevronRight,Database,Disc3,FolderOpen,Heart,Music2,Plus,Pencil,RefreshCw,Search,Star,Trash2} from 'lucide-react';
import Link from 'next/link';
import {type Entry,safeUrl} from '@/lib/store';
import {emptyMusic,lastListenedAt,musicCoverUrl,musicFormats,musicStatuses,musicStats,validateAlbum,validateMusic,type AlbumMetadata} from '@/lib/music';
import {recentListening} from '@/lib/home-dashboard';
import Dialog from './dialog';
import { LocalPlaylistExports, LocalPlaylistTracks } from './local-playlist';
import SpotifyPlaylistCopy from './spotify-playlist-copy';
import {SpotifyConnection,SpotifyPlayer,ListeningJournal,PlaylistFavorite,playlistDraft} from './spotify-music';
import { SpotifyLivePlayer } from './spotify-playback';
import { SectionFilters, SectionStats } from './section-controls';
import { PageActions } from './page-actions';
import MusicListening from './music-listening';

function AlbumArt({url,title}:{url?:string;title:string}){
  const [failed,setFailed]=useState(false),[loaded,setLoaded]=useState(false);
  return <div className="album-art"><div className="album-art-placeholder"><span className="album-vinyl"><i/></span><Music2 size={20}/></div>{url&&!failed&&<img className={loaded?'loaded':''} src={url} alt={`${title} 앨범 표지`} referrerPolicy="no-referrer" loading="lazy" onLoad={()=>setLoaded(true)} onError={()=>setFailed(true)}/>}</div>;
}

/** Recent albums as an overlapping cover flow: the middle cover opens its record, a side cover moves to the middle. The Spotify strip sits under it. */
const coverFlowLimit=15;
function MusicCoverFlow({entries,onOpen}:{entries:Entry[];onOpen:(entry:Entry)=>void}){
  const [index,setIndex]=useState(0);
  const seen=new Set<string>(),picks:Entry[]=[];
  for(const entry of [...recentListening(entries),...[...entries].sort((a,b)=>b.createdAt.localeCompare(a.createdAt))]){
    if(picks.length>=coverFlowLimit||seen.has(entry.id)||!musicCoverUrl(entry.music))continue;
    seen.add(entry.id);picks.push(entry);
  }
  const n=picks.length,current=picks[Math.min(index,n-1)];
  const swipe=useRef<{x:number;id:number}|null>(null);
  const step=(d:number)=>setIndex(i=>((Math.min(i,n-1)+d)%n+n)%n);
  if(!current)return <section className="music-hero music-hero-empty" aria-label="Spotify"><SpotifyLivePlayer strip/></section>;
  const year=(current.music?.releaseDate||current.music?.catalog?.firstReleaseDate||'').slice(0,4);
  return <section className="music-hero" aria-label="최근 앨범과 Spotify">
    <div className="music-hero-backdrop" aria-hidden="true" style={{backgroundImage:`url("${musicCoverUrl(current.music)}")`}}/>
    <div className="music-flow" role="group" aria-label="최근 앨범" data-count={n}
      onKeyDown={e=>{if(e.key==='ArrowLeft'){e.preventDefault();step(-1);}else if(e.key==='ArrowRight'){e.preventDefault();step(1);}}}
      onPointerDown={e=>{swipe.current={x:e.clientX,id:e.pointerId};}}
      onPointerUp={e=>{const s0=swipe.current;swipe.current=null;if(!s0||Math.abs(e.clientX-s0.x)<40)return;
        // A swipe or mouse drag steps one album; swallow the click it ends with so the cover under the pointer does not open.
        step(e.clientX<s0.x?1:-1);const swallow=(c:MouseEvent)=>{c.stopPropagation();c.preventDefault();};
        window.addEventListener('click',swallow,{capture:true,once:true});setTimeout(()=>window.removeEventListener('click',swallow,{capture:true}),0);}}
      onPointerCancel={()=>{swipe.current=null;}} onDragStart={e=>e.preventDefault()}>{picks.map((entry,i)=>{
      let offset=((i-index)%n+n)%n;if(offset>n/2)offset-=n;
      return <button type="button" key={entry.id} className="music-flow-card" data-offset={offset} tabIndex={offset===0?0:-1}
        aria-label={offset===0?`${entry.title} 상세 보기`:`${entry.title} 가운데로`} onClick={()=>offset===0?onOpen(entry):setIndex(i)}>
        <AlbumArt key={musicCoverUrl(entry.music)} url={musicCoverUrl(entry.music)} title={entry.title}/>
      </button>;})}</div>
    {n>1&&<><button type="button" className="music-flow-arrow prev" aria-label="이전 앨범" onClick={()=>step(-1)}><ChevronLeft size={18} aria-hidden="true"/></button>
      <button type="button" className="music-flow-arrow next" aria-label="다음 앨범" onClick={()=>step(1)}><ChevronRight size={18} aria-hidden="true"/></button></>}
    <div className="music-hero-caption"><strong>{current.title}</strong><small>{[current.music?.artist,year].filter(Boolean).join(' · ')}</small></div>
    <SpotifyLivePlayer strip/>
  </section>;
}

export default function MusicHub({entries,audio=[],audioRecent,audioPinned,title,summary,quickAdd,onAdd,onEdit,onDelete,onSave}:{entries:Entry[];audio?:Entry[];audioRecent?:string[];audioPinned?:string;title:string;summary:string;quickAdd:ReactNode;onAdd:()=>void;onEdit:(entry:Entry)=>void;onDelete:(entry:Entry)=>void;onSave:(entry:Entry)=>boolean}){
  const [view,setView]=useState('albums'),[favoritesOnly,setFavoritesOnly]=useState(true);
  const [spotifyCopyId,setSpotifyCopyId]=useState<string|null>(null);
  const allEntries=entries;
  entries=entries.filter(e=>view==='playlists'?e.music?.type==='playlist'&&(!favoritesOnly||e.music.favorite!==false):e.music?.type!=='playlist');
  const addPlaylist=()=>{setView('playlists');setStatus('전체');setFormat('전체');setFavoritesOnly(true);onEdit(playlistDraft());};
  const add=()=>view==='playlists'?addPlaylist():onAdd();
  const [status,setStatus]=useState('전체'),[format,setFormat]=useState('전체'),[sort,setSort]=useState('recent'),[selectedId,setSelectedId]=useState<string|null>(null);
  const stats=musicStats(allEntries),selected=allEntries.find(e=>e.id===selectedId);
  const savedPlaylist=selected?.music?.localPlaylist;
  const copyEntry=allEntries.find(entry=>entry.id===spotifyCopyId&&entry.music?.localPlaylist);
  const albums=entries.filter(e=>(status==='전체'||e.status===status)&&(format==='전체'||e.category===format)).sort((a,b)=>sort==='name'?a.title.localeCompare(b.title,'ko'):sort==='artist'?(a.music?.artist??'').localeCompare(b.music?.artist??'','ko'):sort==='rating'?(b.music?.rating??-1)-(a.music?.rating??-1):sort==='listened'?lastListenedAt(b.music).localeCompare(lastListenedAt(a.music)):b.createdAt.localeCompare(a.createdAt));
  // The links from 내 음원 라이브러리 open the saved record once sync loads it.
  const opened=useRef(false);
  useEffect(()=>{
    if(opened.current)return;
    const url=new URL(window.location.href),param=url.searchParams.has('playlist')?'playlist':'album';
    const id=url.searchParams.get(param);
    if(!id||!allEntries.some(e=>e.id===id&&(e.music?.type==='playlist')===(param==='playlist')))return;
    if(param==='playlist'){setView('playlists');setFavoritesOnly(false);}
    opened.current=true;setSelectedId(id);url.searchParams.delete(param);window.history.replaceState(null,'',url.pathname+url.search+url.hash);
  },[allEntries]);
  const pick=(id:string)=>{setView(id);setStatus('전체');setFormat('전체');setSelectedId(null);};
  const albumCount=allEntries.filter(e=>e.music?.type!=='playlist').length,playlistCount=allEntries.filter(e=>e.music?.type==='playlist').length;
  return <div className="music-hub">
    <div className="page-heading section-heading"><div><h1>{title}</h1><p>{summary}</p></div>
      <PageActions addLabel={view==='playlists'?'플레이리스트 추가':'앨범 추가'} onAdd={view==='journal'||view==='listening'?undefined:add} menuLabel="음악 메뉴">
        <div className="page-action-quick">{quickAdd}</div>
        <Link href="/music/local/" className="page-action-item"><FolderOpen size={16} aria-hidden="true"/>내 음원 라이브러리</Link>
        <Link href="/music/spotify/" className="page-action-item"><Music2 size={16} aria-hidden="true"/>Spotify 플레이어와 라이브러리</Link>
      </PageActions>
    </div>
    <MusicCoverFlow entries={allEntries.filter(e=>e.music?.type!=='playlist')} onOpen={entry=>setSelectedId(entry.id)}/>
    <div className="glass-segment music-view-tabs" role="group" aria-label="음악 보기">{[['albums','앨범',albumCount],['playlists','플레이리스트',playlistCount],['journal','감상 기록',null],['listening','결산',null]].map(([id,label,count])=><button key={String(id)} type="button" className={view===id?'selected':''} aria-pressed={view===id} onClick={()=>pick(String(id))}>{label}{count!==null&&<span>{count}</span>}</button>)}</div>
    {view==='listening'?<MusicListening/>:view==='journal'?<ListeningJournal entries={allEntries} audio={audio} audioRecent={audioRecent} audioPinned={audioPinned} onSave={onSave}/>:<>
    {view==='playlists'&&<div className="playlist-toolbar"><label><input type="checkbox" checked={favoritesOnly} onChange={e=>setFavoritesOnly(e.target.checked)}/>즐겨찾기만 보기</label></div>}
    <div className="collection-bar"><span className="collection-count" role="status">{albums.length}{view==='playlists'?'개 플레이리스트':'장의 앨범'}</span>
      <SectionFilters active={Number(status!=='전체')+Number(format!=='전체')+Number(sort!=='recent')}><label><span>상태</span><select aria-label="음악 상태" value={status} onChange={e=>setStatus(e.target.value)}>{['전체',...new Set([...musicStatuses,...entries.map(e=>e.status).filter(Boolean)])].map(s=><option key={s} value={s}>{s==='전체'?'전체':`${s} (${entries.filter(e=>e.status===s).length})`}</option>)}</select></label><label><span>포맷</span><select aria-label="음악 포맷" value={format} onChange={e=>setFormat(e.target.value)}>{['전체',...new Set([...musicFormats,...entries.map(e=>e.category).filter(Boolean)])].map(f=><option key={f}>{f}</option>)}</select></label><label><span>정렬</span><select aria-label="앨범 정렬" value={sort} onChange={e=>setSort(e.target.value)}><option value="recent">최근 등록순</option><option value="name">앨범명순</option><option value="artist">아티스트순</option><option value="rating">별점순</option><option value="listened">최근 감상일순</option></select></label></SectionFilters></div>
    {albums.length?<ul className="music-wall">{albums.map(entry=>{
      const cover=musicCoverUrl(entry.music),playlist=entry.music?.type==='playlist',flag=!playlist&&entry.status&&entry.status!=='컬렉션'?entry.status:'';
      const localPlaylist=entry.music?.localPlaylist;
      const year=(entry.music?.releaseDate||entry.music?.catalog?.firstReleaseDate||'').slice(0,4),rating=entry.music?.rating;
      return <li className="music-tile" key={entry.id}>
        <button type="button" className="music-tile-open" aria-label={`${entry.title} 상세 보기`} onClick={()=>setSelectedId(entry.id)}>
          <span className="music-tile-art"><AlbumArt key={cover||'empty'} url={cover} title={entry.title}/>{flag&&<span className="music-tile-flag">{flag}</span>}</span>
          <span className="music-tile-text"><strong>{entry.title}</strong><small>{localPlaylist?`${localPlaylist.tracks.length}곡`:entry.music?.artist||(playlist?'나의 플레이리스트':'아티스트 미기록')}{year&&!playlist?` · ${year}`:''}</small>
            <span className="music-tile-meta"><span>{playlist?'플레이리스트':entry.category||'포맷 미기록'}</span><span className={rating==null?'':'rated'}>{rating==null?'미평가':`★ ${rating}`}</span></span></span>
        </button>
        {playlist&&<span className="music-tile-heart"><PlaylistFavorite entry={entry} onSave={onSave}/></span>}
      </li>;})}</ul>:<section className="panel collection-start"><Disc3 size={40} strokeWidth={1.5} aria-hidden="true"/><h2>{status!=='전체'||format!=='전체'?'조건에 맞는 음악이 없어요':view==='playlists'?'자주 찾는 플레이리스트부터.':'오래 듣고 싶은 앨범부터.'}</h2><p>{status!=='전체'||format!=='전체'?'필터에서 상태나 포맷을 바꿔보세요.':view==='playlists'?'내 음원 라이브러리에서 만든 목록이나 Spotify 플레이리스트를 추가해보세요. 등록한 항목이 보이지 않으면 ‘즐겨찾기만 보기’를 꺼주세요.':'앨범을 검색하거나 직접 입력하고, 좋아하는 곡과 나만의 감상을 함께 남겨보세요.'}</p>{(status!=='전체'||format!=='전체'||(view==='playlists'&&favoritesOnly&&allEntries.some(e=>e.music?.type==='playlist')))?<button type="button" className="button secondary" onClick={()=>{setStatus('전체');setFormat('전체');if(view==='playlists')setFavoritesOnly(false);}}>필터 초기화</button>:<button className="button primary" onClick={add}><Plus size={15}/>{view==='playlists'?'플레이리스트 추가하기':'앨범 추가하기'}</button>}</section>}
    {view==='albums'&&<SectionStats label="앨범 컬렉션 요약"><section className="music-overview" aria-label="음악 컬렉션 현황"><div><Disc3 size={18}/><span>나의 앨범</span><strong>{stats.count}<small>장</small></strong></div><div><Music2 size={18}/><span>컬렉션</span><strong>{stats.collection}<small>장</small></strong></div><div><Heart size={18}/><span>위시리스트</span><strong>{stats.wishlist}<small>장</small></strong></div><div><Star size={18}/><span>나의 평균 별점</span><strong className={stats.average===null?'music-unrated':''}>{stats.average===null?'아직 기록 전':`${stats.average.toFixed(1)}`}<small>{stats.average===null?'': '/ 5'}</small></strong><small>{stats.rated}개 앨범의 직접 평가 기준</small></div></section></SectionStats>}
    <p className="music-caption">앨범 검색 <a href="https://musicbrainz.org" target="_blank" rel="noreferrer">MusicBrainz</a> · 표지 <a href="https://coverartarchive.org" target="_blank" rel="noreferrer">Cover Art Archive</a>. 별점과 감상은 직접 기록한 내용입니다.</p>
    {selected&&<Dialog title={selected.title} onClose={()=>setSelectedId(null)} className="music-dialog section-detail"><div className="album-detail"><div className="album-detail-top"><AlbumArt key={musicCoverUrl(selected.music)||'empty'} url={musicCoverUrl(selected.music)} title={selected.title}/><div><span className="badge">{selected.category||'포맷 미기록'}</span><p>{selected.music?.artist||(selected.music?.type==='playlist'?'나의 플레이리스트':'아티스트 미기록')}</p><span className="badge">{selected.status||'상태 미기록'}</span></div></div>
      {savedPlaylist&&<section className="music-local-playlist">
        <h3>곡 목록</h3>
        <LocalPlaylistTracks tracks={savedPlaylist.tracks}/>
        <LocalPlaylistExports key={selected.id} title={selected.title} playlist={savedPlaylist} onSpotify={()=>setSpotifyCopyId(selected.id)}/>
      </section>}
      {(!savedPlaylist||selected.music?.favoriteTrack)&&<><h3>오래 듣고 싶은 곡</h3><p className="album-favorite">{selected.music?.favoriteTrack||'아직 기록한 곡이 없어요.'}</p></>}
      {selected.music?.tags.length?<div className="music-tags">{selected.music.tags.map(t=><span key={t}>#{t}</span>)}</div>:null}<h3>나의 감상</h3><p className="album-memo">{selected.detail||'아직 남긴 감상이 없어요.'}</p>{selected.music?.spotify&&<SpotifyPlayer key={selected.music.spotify.id} spotify={selected.music.spotify}/>}<ListeningJournal entries={[selected]} onSave={onSave}/><dl className="album-specs">{selected.music?.type!=='playlist'&&<><div><dt>장르 · 분류</dt><dd>{selected.music?.genre||'미기록'}</dd></div><div><dt>기록한 발매일</dt><dd>{selected.music?.releaseDate||'미기록'}</dd></div></>}<div><dt>나의 별점</dt><dd>{selected.music?.rating==null?'미기록':`${selected.music.rating} / 5`}</dd></div><div><dt>최근 감상일</dt><dd>{lastListenedAt(selected.music)||'미기록'}</dd></div></dl>{selected.music?.catalog&&<section className="album-source"><h3>MusicBrainz 앨범 정보</h3><strong>{selected.music.catalog.title} · {selected.music.catalog.artist}</strong><p>최초 발매 {selected.music.catalog.firstReleaseDate||'정보 없음'}{selected.music.catalog.type?` · ${selected.music.catalog.type}`:''}</p><a className="text-button blue" href={selected.music.catalog.sourceUrl} target="_blank" rel="noreferrer">원본 정보 보기<ArrowUpRight size={13}/></a><small>{new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'numeric',day:'numeric'}).format(new Date(selected.music.catalog.checkedAt))} 확인 · 표지는 제공 여부에 따라 표시됩니다.</small></section>}{selected.url&&selected.url!==selected.music?.catalog?.sourceUrl&&<a className="text-button muted album-related" href={safeUrl(selected.url)} target="_blank" rel="noreferrer">음악 관련 링크 열기<ArrowUpRight size={13}/></a>}</div><div className="dialog-footer"><button type="button" className="button secondary music-delete" onClick={()=>{setSelectedId(null);onDelete(selected);}}><Trash2 size={14}/>삭제</button><button className="button secondary" onClick={()=>setSelectedId(null)}>닫기</button><button className="button primary" onClick={()=>{setSelectedId(null);onEdit(selected);}}><Pencil size={14}/>감상 수정</button></div></Dialog>}
    {copyEntry?.music?.localPlaylist&&<SpotifyPlaylistCopy key={copyEntry.id} title={copyEntry.title}
      tracks={copyEntry.music.localPlaylist.tracks} onClose={()=>setSpotifyCopyId(null)}/>}
    </>}
  </div>;
}

export function MusicEntryModal({entry,onSave,onClose}:{entry?:Entry;onSave:(entry:Entry)=>boolean;onClose:()=>void}){
  const base=entry?.music??emptyMusic();
  const type=base.type??'album',isPlaylist=type==='playlist';
  const [spotify,setSpotify]=useState(base.spotify);
  const [title,setTitle]=useState(entry?.title??''),[artist,setArtist]=useState(base.artist),[genre,setGenre]=useState(base.genre),[releaseDate,setReleaseDate]=useState(base.releaseDate),[format,setFormat]=useState(entry?.category||'디지털'),[status,setStatus]=useState(entry?.status||'컬렉션'),[rating,setRating]=useState(base.rating===null?'':String(base.rating)),[favoriteTrack,setFavoriteTrack]=useState(base.favoriteTrack),[tags,setTags]=useState(base.tags.join(', ')),[detail,setDetail]=useState(entry?.detail??''),[url,setUrl]=useState(entry?.url??''),[catalog,setCatalog]=useState(base.catalog),[searchTitle,setSearchTitle]=useState(base.catalog?.title??entry?.title??''),[searchArtist,setSearchArtist]=useState(base.artist),[results,setResults]=useState<AlbumMetadata[]|null>(null),[candidate,setCandidate]=useState<AlbumMetadata|null>(null),[loading,setLoading]=useState(false),[lookupError,setLookupError]=useState(''),[lookupMessage,setLookupMessage]=useState(''),[error,setError]=useState('');
  const alive=useRef(true),abort=useRef<AbortController|null>(null);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;abort.current?.abort();};},[]);
  async function search(){
    setLookupError('');setLookupMessage('');setResults(null);setCandidate(null);
    if(!searchTitle.trim()){setLookupError('검색할 앨범명을 입력해주세요.');return;}if(searchTitle.trim().length<2&&searchArtist.trim().length<2){setLookupError('한 글자 앨범은 아티스트와 함께 검색해주세요.');return;}
    abort.current?.abort();const controller=new AbortController();abort.current=controller;setLoading(true);
    try{const response=await fetch('/api/music/albums?'+new URLSearchParams({album:searchTitle.trim(),artist:searchArtist.trim()}),{credentials:'same-origin',cache:'no-store',signal:controller.signal});if(!response.ok)throw new Error(response.status===429?'검색 간격을 조금 두고 다시 확인해주세요.':response.status===503?'음악 DB의 요청이 많습니다. 잠시 후 다시 검색하거나 직접 입력해주세요.':'앨범 검색을 불러오지 못했어요. 직접 입력하거나 다시 시도해주세요.');const body=await response.json();if(!Array.isArray(body.albums)||body.albums.length>8)throw new Error('앨범 응답을 확인하지 못했어요.');const values=body.albums.map(validateAlbum);if(alive.current)setResults(values);}catch(e){if(alive.current&&!controller.signal.aborted)setLookupError(e instanceof Error?e.message:'앨범 검색 연결을 확인해주세요.');}finally{if(alive.current)setLoading(false);}
  }
  function apply(){if(!candidate)return;setCatalog(candidate);if(!title.trim())setTitle(candidate.title);if(!artist.trim())setArtist(candidate.artist);if(!releaseDate.trim())setReleaseDate(candidate.firstReleaseDate);if(!url.trim())setUrl(candidate.sourceUrl);setResults(null);setCandidate(null);setLookupMessage('앨범 정보를 채웠어요. 아래에서 감상을 더하고 저장해주세요.');}
  function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();setError('');try{if(!title.trim())throw new Error(isPlaylist?'플레이리스트명을 입력해주세요.':'앨범명을 입력해주세요.');if(url.trim()&&!safeUrl(url.trim()))throw new Error('http:// 또는 https://로 시작하는 관련 링크를 입력해주세요.');const music=validateMusic({...base,type,spotify,artist:artist.trim(),genre:genre.trim(),releaseDate:releaseDate.trim(),rating:rating===''?null:Number(rating),listenedAt:String(new FormData(event.currentTarget).get('listenedAt')??''),favoriteTrack:favoriteTrack.trim(),tags:tags.split(/[,，\n]/).map(t=>t.trim().replace(/^#+/, '')).filter(Boolean),catalog});onSave({id:entry?.id??crypto.randomUUID(),kind:'music',title:title.trim(),detail:detail.trim(),category:format,status,url:url.trim()?safeUrl(url.trim()):'',date:entry?.date??'',done:entry?.done??false,createdAt:entry?.createdAt??new Date().toISOString(),music});}catch(e){setError(e instanceof Error?e.message:'입력 내용을 확인해주세요.');}}
  const enter=(e:React.KeyboardEvent)=>{if(e.key==='Enter'){e.preventDefault();if(!loading)void search();}};
  return <Dialog title={`${isPlaylist?'플레이리스트':'앨범'} ${entry?.title?'수정':'추가'}`} onClose={onClose} className="music-dialog"><form onSubmit={submit}><div className="entry-form">
    {!base.localPlaylist&&<SpotifyConnection type={type} value={spotify} onChange={setSpotify} onApply={value=>{if(!title.trim())setTitle(value.title);}}/>}
    {!isPlaylist&&<details className="album-import" open={!entry?.title}><summary>앨범 정보 검색</summary><p>MusicBrainz에서 앨범을 확인한 뒤 선택하세요. 직접 작성한 제목·아티스트·감상은 유지됩니다.</p><div className="form-two-columns"><label>검색할 앨범명<input aria-label="검색할 앨범명" maxLength={120} value={searchTitle} disabled={loading} onChange={e=>{setSearchTitle(e.target.value);setResults(null);setCandidate(null);}} onKeyDown={enter} placeholder="앨범명 입력"/></label><label>검색할 아티스트<input aria-label="검색할 아티스트" maxLength={120} value={searchArtist} disabled={loading} onChange={e=>{setSearchArtist(e.target.value);setResults(null);setCandidate(null);}} onKeyDown={enter} placeholder="선택 사항"/></label></div><button type="button" className="button secondary album-search-button" disabled={loading} onClick={()=>{void search();}}><Search size={14} className={loading?'album-loading-icon':''}/>{loading?'검색 중':'앨범 검색'}</button>{lookupError&&<p className="form-error" role="alert">{lookupError}</p>}{results&&<div className="album-search-results">{results.length?results.map(album=><button type="button" key={album.id} className={candidate?.id===album.id?'selected':''} aria-label={`${album.title} · ${album.artist} · ${album.firstReleaseDate||'발매일 미정'} 선택`} onClick={()=>setCandidate(album)}><AlbumArt key={album.coverUrl} url={album.coverUrl} title={album.title}/><span><strong>{album.title}</strong><small>{album.artist}</small><em>{album.firstReleaseDate||'발매일 정보 없음'}{album.type?` · ${album.type}`:''}</em></span>{candidate?.id===album.id&&<Check size={15}/>}</button>):<p>검색 결과가 없어요. 앨범명·아티스트를 바꾸거나 아래에서 직접 입력해주세요.</p>}</div>}{candidate&&<button type="button" className="button primary album-apply" onClick={apply}><Check size={14}/>선택한 앨범 정보 사용</button>}{lookupMessage&&<p className="album-import-message" role="status">{lookupMessage}</p>}</details>}
    <label>{isPlaylist?'플레이리스트명 *':'앨범명 *'}<input autoFocus required maxLength={200} value={title} onChange={e=>setTitle(e.target.value)} placeholder="오래 듣고 싶은 앨범"/></label><label>{isPlaylist?'만든 사람 · 큐레이터':'아티스트'}<input maxLength={200} value={artist} onChange={e=>setArtist(e.target.value)} placeholder="아티스트 · 연주자"/></label>
    <div className="form-two-columns"><label>포맷<select value={format} onChange={e=>setFormat(e.target.value)}>{[...new Set([...musicFormats,format])].map(f=><option key={f}>{f}</option>)}</select></label><label>상태<select value={status} onChange={e=>setStatus(e.target.value)}>{[...new Set([...musicStatuses,status])].map(s=><option key={s}>{s}</option>)}</select></label></div>
    {!isPlaylist&&<div className="form-two-columns"><label>장르 · 분류<input maxLength={100} value={genre} onChange={e=>setGenre(e.target.value)} placeholder="재즈, 클래식, 일렉트로닉 등"/></label><label>발매일 · 연도<input maxLength={10} value={releaseDate} onChange={e=>setReleaseDate(e.target.value)} placeholder="2026 또는 2026-11-17"/></label></div>}
    <div className="form-two-columns"><label>나의 별점<select value={rating} onChange={e=>setRating(e.target.value)}><option value="">미기록</option>{Array.from({length:11},(_,i)=>(10-i)/2).map(value=><option key={value} value={value}>{value} / 5</option>)}</select></label><label>최근 감상일<input name="listenedAt" type="date" defaultValue={base.listenedAt}/></label></div>
    <label>좋아하는 곡<input maxLength={200} value={favoriteTrack} onChange={e=>setFavoriteTrack(e.target.value)} placeholder="자꾸 다시 듣게 되는 한 곡"/></label><label>태그<input maxLength={254} value={tags} onChange={e=>setTags(e.target.value)} placeholder="쉼표로 구분 · 최대 8개"/></label>
    {catalog&&<div className="album-linked"><div><span className="badge">MusicBrainz 연결</span><strong>{catalog.title} · {catalog.artist}</strong></div><button type="button" className="text-button muted" onClick={()=>{setCatalog(undefined);setLookupMessage('앨범 정보 연결을 해제했어요. 직접 기록한 내용은 유지됩니다.');}}>연결 해제</button></div>}
    <label>관련 링크<input type="url" maxLength={2000} value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://"/></label><label>나의 감상<textarea rows={5} maxLength={10000} value={detail} onChange={e=>setDetail(e.target.value)} placeholder="어떤 장비와 함께, 어떤 기분으로 들었나요?"/></label>{error&&<p className="form-error" role="alert">{error}</p>}</div><div className="dialog-footer"><span><Database size={12}/>기기에 보관 후 서버와 동기화합니다</span><button type="button" className="button secondary" onClick={onClose}>취소</button><button type="submit" className="button primary"><Check size={15}/>저장하기</button></div></form></Dialog>;
}
