'use client';

import LoadingRows from './loading-rows';
import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { AudioLines, Bell, CalendarDays, ShoppingBag, Check, ChevronDown, ChevronLeft, Gamepad2, Headphones, ListTodo, Moon, Newspaper, Plus, SlidersHorizontal, Sun, X, BriefcaseBusiness, Database, type LucideIcon, SquarePen } from 'lucide-react';
import WeatherCard, { WeatherCitySelect, useForecast } from './weather';
import {musicSummary,spotifyMusicDraft} from '@/lib/music';
import {rememberTheme} from '@/lib/theme-boot';
import { useCalendarSnapshot } from './calendar-snapshot';
import HubNavigation from './hub-navigation';
import WeekBoard, { HomeHero, HomeTasks, HomeUpcoming } from './home-dashboard';
import { dashboardEvents, pinnedSetup } from '@/lib/home-dashboard';
import Dialog from './dialog';
import {useEventClose} from './use-event-close';
import { isSetup } from '@/lib/audio';
import { pushRecentSetup } from '@/lib/audio-setups';
import { useHubSync } from './sync-provider';
import { CloudStorageSettings, SyncIndicator, SyncNotice } from './sync-status';
import { type Entry, type HubData, type Kind, type WorkType, validateData, todayKST, koreanDate, safeUrl, mediaWidgets, mediaWidgetVisible, newWidgets } from '@/lib/store';
import { initialWorkView, revealWorkRecord, workDraftKey } from '@/lib/work-records';
import { isReadingType, isWatchEntry, restoreWatchProgress, watchStatusLabels, watchTypeFilter, type WatchDetails, type WatchEntry, type WatchStatus, type WatchType } from '@/lib/watch';
import HobbyLibrary from './hobby-library';
import { HobbyMatch, useFootball } from './football-core';
import { saveFixture, savedFixtureEvents, type Fixture } from '@/lib/football';
import HomeWidgetControls from './home-widget-controls';
import { HomeFootball, HomeNews, HomeWorks, useHomeDesktop } from './home-stories';
import { AlbumQuickAdd, AudioEntryModal, AudioHub, CalendarHub, ConnectionSettings, FootballHub, GameEntryModal, GamePlatforms, HomeEventDialog, LibraryHub, LocalMusic, MusicEntryModal, MusicHub, NewsHub, NoteEditor, SpotifyAccount, UnifiedSearch, WatchEntryModal, WatchHub, WishlistHub, WorkEditor, WorkHub, preloadSection, preloadAll } from './hub-lazy';
import { reachedTarget, won, type WishItem } from '@/lib/wishlist';
import { MobileHalfRow, MobileNextMatch, MobileStandings, MobileTasks, MobileUpcoming, MobileWork } from './home-mobile';

const details: Record<string,{title:string;description:string;kind?:Kind}> = {
  news:{title:'뉴스 허브',description:'관심 있는 소식을 읽고, 오래 기억할 기사를 모으세요.'},
  audio:{title:'오디오',description:'장비 컬렉션과 청음 조합',kind:'audio'},
  spotify:{title:'Spotify 음악',description:'지금 듣는 음악부터 나의 플레이리스트까지.'},
  local:{title:'내 음원 라이브러리',description:'PC 음악 폴더의 곡 정보와 표지로 앨범 표지 벽을 만들어요.'},
  music:{title:'음악',description:'앨범, 플레이리스트와 감상 기록',kind:'music'},
  watch:{title:'작품',description:'웹툰 · 웹소설 · 도서 · 영화 · 드라마'},
  football:{title:'축구',description:'맨시티 경기 일정과 프리미어리그 순위표'},
  calendar:{title:'캘린더',description:'노션과 구글 일정, 나의 약속을 한곳에서.',kind:'event'},
  library:{title:'기록',description:'메모, 할 일과 북마크',kind:'note'},
  wishlist:{title:'관심 상품',description:'사고 싶은 상품과 가격 기록'},
  settings:{title:'설정',description:'내 일상에 맞게, 나만의 HUB를 가꾸세요.'}
};
const kindLabels: Record<Kind,string> = {todo:'할 일',note:'메모',bookmark:'북마크',audio:'오디오 장비',games:'게임',music:'앨범',event:'일정',work:'업무 기록',watch:'작품'};
const categories: Partial<Record<Kind,string[]>> = {audio:['이어폰','헤드폰','DAP','DAC · 앰프','케이블 · 이어팁','기타'],games:['PC','PlayStation','Nintendo','Xbox','모바일','기타'],music:['디지털','FLAC','CD','LP','스트리밍'],bookmark:['일상','오디오','게임','음악','업무','기사'],note:['일상','아이디어','취미','업무']};
const statuses: Partial<Record<Kind,string[]>> = {audio:['보유 중','위시리스트','판매 완료'],games:['플레이 예정','플레이 중','완료','위시리스트'],music:['컬렉션','위시리스트']};
const shortcuts = [
  {title:'뉴스 허브',subtitle:'나의 새로운 읽을거리',url:'/news/',icon:Newspaper,color:'blue'},
  {title:'Steam',subtitle:'다음 플레이 찾기',url:'https://store.steampowered.com/',icon:Gamepad2,color:'teal'},
  {title:'IEM Atlas',subtitle:'이어폰 탐색',url:'https://iem-atlas.woong22222.chatgpt.site',icon:Headphones,color:'purple'},
  {title:'스토어 인사이트',subtitle:'매출 · 광고 분석',url:'https://naver-sales-insight.woong22222.chatgpt.site',icon:BriefcaseBusiness,color:'green'}
];
type HubToast = { message: string; undo?: { id: string; before: WatchDetails; advanced: WatchDetails }; revert?: { before: Entry | null; after: Entry }; revertMany?: { before: Entry | null; after: Entry }[] };

function Empty({icon:Icon,title,description,action,label='추가하기'}:{icon:LucideIcon;title:string;description?:string;action?:()=>void;label?:string}) {return <div className="empty"><div className="empty-icon"><Icon size={24} strokeWidth={1.5}/></div><h3>{title}</h3>{description&&<p>{description}</p>}{action&&<button className="text-button blue" onClick={action}><Plus size={14}/>{label}</button>}</div>;}
function PanelHeading({title,sub,children}:{title:string;sub?:string;children?:React.ReactNode}){return <div className="panel-heading"><h2>{title}{sub&&<span className="heading-count">{sub}</span>}</h2>{children}</div>;}

export default function Hub({section}:{section:string}) {
  if(typeof window!=='undefined')preloadSection(section);
  const sync=useHubSync();
  const {data,ready}=sync;
  const calendar=useCalendarSnapshot(ready&&['home','calendar','settings'].includes(section));
  const [now,setNow]=useState<Date|null>(null);
  const [quickAddOpen,setQuickAddOpen]=useState(false);
  const [toast,setToast]=useState<HubToast|null>(null);
  const [modal,setModal]=useState<{kind:Kind;entry?:Entry;watchType?:WatchType;workType?:WorkType;workCategory?:string;homeEventDate?:string}|null>(null),[searchOrigin,setSearchOrigin]=useState<HTMLElement|null>(null),[query,setQuery]=useState(''),[pendingImport,setPendingImport]=useState<HubData|null>(null),[deleteEntry,setDeleteEntry]=useState<Entry|null>(null),[notificationOpen,setNotificationOpen]=useState(false),[editWidgets,setEditWidgets]=useState(false);
  const [workView,setWorkView]=useState(initialWorkView);
  const [wishAlerts,setWishAlerts]=useState<WishItem[]>([]);
  const takeWishAlerts=useCallback((items:WishItem[])=>setWishAlerts(items.filter(reachedTarget)),[]);
  const [watchTab,setWatchTab]=useState<WatchType|'all'>('all');
  const fileRef=useRef<HTMLInputElement>(null);
  const homeChosenDay=useRef('');
  useEffect(()=>{
    const refresh=()=>setNow(new Date());
    refresh();
    const timer=setInterval(refresh,60000);
    const resume=()=>{if(document.visibilityState==='visible')refresh();};
    document.addEventListener('visibilitychange',resume);
    return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',resume);};
  },[]);
  useEffect(()=>{if(ready)preloadAll();},[ready]);
  // 관심 상품 that reached their target price show in the bell. Opening any page also lets the daily price check start.
  useEffect(()=>{if(!ready||section==='wishlist')return;let live=true;fetch('/api/wishlist',{credentials:'same-origin'}).then(r=>r.ok?r.json():null).then(body=>{if(live&&Array.isArray(body?.items))takeWishAlerts(body.items);}).catch(()=>{});return()=>{live=false;};},[ready,section,sync.userId,takeWishAlerts]);
  useEffect(()=>{if(!ready)return;document.documentElement.dataset.theme=data.preferences.theme;rememberTheme(data.preferences.theme);const color=getComputedStyle(document.documentElement).getPropertyValue('--theme-color').trim();if(color)document.querySelector('meta[name="theme-color"]')?.setAttribute('content',color);},[ready,data.preferences.theme]);
  useEffect(()=>{setToast(null);setWorkView(initialWorkView);},[sync.userId]);
  useLayoutEffect(()=>{
    if(section!=='watch')return;
    const readWatchTab=()=>setWatchTab(watchTypeFilter(new URLSearchParams(window.location.search).get('type')));
    readWatchTab();
    window.addEventListener('popstate',readWatchTab);
    return ()=>window.removeEventListener('popstate',readWatchTab);
  },[section]);
  useLayoutEffect(()=>{
    if(section!=='watch'||!ready||watchTab!=='all'||watchTypeFilter(new URLSearchParams(window.location.search).get('type'))!=='all')return;
    const overviewScroll=window.history.state?.woongWatchOverviewScroll;
    if(typeof overviewScroll==='number')window.scrollTo({top:overviewScroll,behavior:'instant'});
  },[section,ready,watchTab]);

  function changeWatchTab(next:WatchType|'all'){
    if(next===watchTab)return;
    const history=window.history;
    const url=new URL(window.location.href);
    if(next==='all'&&history.state?.woongWatchFromOverview){
      history.back();
      return;
    }
    if(next==='all')url.searchParams.delete('type');
    else url.searchParams.set('type',next);
    if(watchTab==='all'){
      history.replaceState({...history.state,woongWatchOverviewScroll:window.scrollY},'',window.location.href);
      history.pushState({woongWatchFromOverview:true},'',url);
    }else{
      history.replaceState(history.state,'',url);
    }
    setWatchTab(next);
    window.scrollTo({top:0,behavior:'instant'});
  }
  useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(null),toast.undo||toast.revert||toast.revertMany?12000:4500);return()=>clearTimeout(t);},[toast]);
  useEffect(()=>{const handle=(event:KeyboardEvent)=>{if(document.querySelector('[role="dialog"]'))return;if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'){event.preventDefault();setSearchOrigin(document.activeElement instanceof HTMLElement && document.activeElement!==document.body
      ? document.activeElement : document.querySelector<HTMLElement>('.hub-search-trigger') ?? document.body);}if(event.key==='Escape')setNotificationOpen(false);};document.addEventListener('keydown',handle);return()=>document.removeEventListener('keydown',handle);},[]);
  function persist(next:HubData) {return sync.client.change(next);}
  function notify(message:string){setToast({message});}
  function addHomeEvent(date:string){setModal({kind:'event',homeEventDate:date});}
  function addCalendarEvent(date:string){setModal({kind:'event',entry:{id:crypto.randomUUID(),kind:'event',title:'',detail:'',category:'',status:'',url:'',date:date+'T09:00',done:false,createdAt:new Date().toISOString()}});}
  function save(entry:Entry, feedback?:HubToast){
    const current=data.entries.find(e=>e.id===entry.id);
    const exists=!!current;
    const xboxTitleId=entry.game?.xboxTitleId;
    if(xboxTitleId&&xboxTitleId!==current?.game?.xboxTitleId&&data.entries.some(e=>e.id!==entry.id&&e.game?.xboxTitleId===xboxTitleId)){
      notify('이미 다른 HUB 게임에 연결된 Xbox 기록이에요.');
      return false;
    }
    if(!persist({...data,entries:exists?data.entries.map(e=>e.id===entry.id?entry:e):[entry,...data.entries]}))return false;
    setModal(null);
    setToast(feedback??{message:`${entry.music?.type==='playlist'?'플레이리스트':kindLabels[entry.kind]} ${exists?'수정했어요':'기록했어요'}`});
    return true;
  }
  function saveWork(entry:Entry){
    if(!save(entry,{message:'업무 기록을 저장했어요.'}))return false;
    if(section==='work')setWorkView(view=>revealWorkRecord(view,entry));
    return true;
  }
  /** Moves a work to another state from its card, with an undo in the notice. */
  function changeWatchStatus(entry:WatchEntry,status:WatchStatus){
    const current=data.entries.find(item=>item.id===entry.id);
    if(!current||!isWatchEntry(current)||current.watch.status===status)return;
    const next:WatchEntry={...current,watch:{...current.watch,status,updatedAt:new Date().toISOString()}};
    const label=watchStatusLabels(current.watch.type)[status];
    const message=status==='completed'?`${isReadingType(current.watch.type)?'읽기 완료':'감상 완료'}로 기록했어요.`:`${label}(으)로 옮겼어요.`;
    save(next,{message,undo:{id:current.id,before:current.watch,advanced:next.watch}});
  }
  function rateWatch(entry:WatchEntry,rating:number){
    const current=data.entries.find(item=>item.id===entry.id);
    if(!current||!isWatchEntry(current))return;
    quickSave({...current,watch:{...current.watch,rating,updatedAt:new Date().toISOString()}},`별점 ${rating.toFixed(1)}점을 남겼어요.`);
  }
  function undoWatchProgress(){
    if(!toast?.undo)return;
    const {id,before,advanced}=toast.undo;
    const current=data.entries.find(entry=>entry.id===id);
    const restored=current&&isWatchEntry(current)?restoreWatchProgress(current,before,advanced):null;
    if(restored)save(restored,{message:'이전 상태로 되돌렸어요.'});
    else notify('작품 기록이 바뀌어 되돌릴 수 없어요.');
  }
  /** A change made in place (a game's stars, memo line or status), saved at once with an undo in the notice. */
  function quickSave(next:Entry,message:string){
    const before=data.entries.find(e=>e.id===next.id);
    if(before)save(next,{message,revert:{before,after:next}});
  }
  /** A record added from a quick add box, with an undo that removes it again while nothing else changed it. */
  /** Several records at once (Steam wishlist import, store details): updates by id, adds the rest, one save. */
  function bulkSave(list:Entry[],message:string|null,undoable=false){
    if(!list.length){if(message)notify(message);return false;}
    const byId=new Map(list.map(e=>[e.id,e])),current=new Map(data.entries.map(e=>[e.id,e]));
    if(!persist({...data,entries:[...list.filter(e=>!current.has(e.id)),...data.entries.map(e=>byId.get(e.id)??e)]}))return false;
    if(message)setToast(undoable?{message,revertMany:list.map(after=>({before:current.get(after.id)??null,after}))}:{message});
    return true;
  }
  /** Undoes a bulk save record by record: a record changed again since is left as it is. */
  function revertBulk(){
    if(!toast?.revertMany)return;
    const items=toast.revertMany,current=new Map(data.entries.map(e=>[e.id,e]));
    const untouched=items.filter(({after})=>JSON.stringify(current.get(after.id))===JSON.stringify(after)),restore=new Map(untouched.map(i=>[i.after.id,i.before]));
    if(!untouched.length){notify('기록이 다시 바뀌어 되돌릴 수 없어요.');return;}
    if(persist({...data,entries:data.entries.flatMap(e=>!restore.has(e.id)?[e]:restore.get(e.id)?[restore.get(e.id)!]:[])}))notify(untouched.length===items.length?'가져오기 전으로 되돌렸어요.':`${untouched.length}개를 되돌렸어요. 그사이 바뀐 ${items.length-untouched.length}개는 그대로 뒀어요.`);
  }
  function quickAdd(entry:Entry,message:string){return save(entry,{message,revert:{before:null,after:entry}});}
  function revertQuickSave(){
    if(!toast?.revert)return;
    const {before,after}=toast.revert;
    const current=data.entries.find(e=>e.id===after.id);
    if(current&&JSON.stringify(current)===JSON.stringify(after)){if(before)save(before,{message:'바꾸기 전으로 되돌렸어요.'});else if(persist({...data,entries:data.entries.filter(e=>e.id!==after.id)}))notify('추가한 기록을 지웠어요.');}
    else notify('기록이 다시 바뀌어 되돌릴 수 없어요.');
  }
  function toggle(e:Entry){persist({...data,entries:data.entries.map(x=>x.id===e.id?{...x,done:!x.done}:x)});}
  function remove(){
    if(!deleteEntry || !persist({...data,entries:data.entries.filter(e=>e.id!==deleteEntry.id)}))return;
    if(deleteEntry.kind==='work'&&sync.userId){
      try{localStorage.removeItem(workDraftKey(sync.userId,deleteEntry.id));}catch{ /* The record is already deleted. */ }
    }
    if(modal?.entry?.id===deleteEntry.id)setModal(null);
    setDeleteEntry(null);
    notify('기록을 삭제했어요.');
  }
  function preference(update:Partial<HubData['preferences']>){persist({...data,preferences:{...data.preferences,...update}});}
  /** Make a setup the one in use: pinned on the audio tab and first in the recent list, in one change. */
  function chosenSetupPreferences(id:string){return {...data.preferences,pinnedAudioSetup:id,audioSetupRecent:pushRecentSetup(data.preferences.audioSetupRecent,id)};}
  function chooseSetup(id:string){const setup=data.entries.find(e=>e.id===id);if(persist({...data,preferences:chosenSetupPreferences(id)}))setToast({message:`지금 듣는 조합을 ‘${setup?.title??'조합'}’로 바꿨어요`});}
  function saveSetup(entry:Entry,use:boolean){
    const exists=data.entries.some(e=>e.id===entry.id);
    if(!persist({...data,entries:exists?data.entries.map(e=>e.id===entry.id?entry:e):[entry,...data.entries],preferences:use?chosenSetupPreferences(entry.id):data.preferences}))return false;
    setModal(null);setToast({message:exists?`‘${entry.title}’ 조합을 고쳤어요`:`‘${entry.title}’ 조합을 만들었어요${use?' · 지금 듣는 조합':''}`});
    return true;
  }
  function toggleHobbyFavorite(id:string){
    const favoriteIds=new Set(data.preferences.hobbyFavoriteIds);
    if(favoriteIds.has(id))favoriteIds.delete(id);
    else favoriteIds.add(id);
    preference({hobbyFavoriteIds:[...favoriteIds]});
  }
  const entries=(kind:Kind)=>data.entries.filter(e=>e.kind===kind);
  const today=now?todayKST(now):'',events=entries('event').filter(e=>e.date.slice(0,10)>=today).sort((a,b)=>a.date.localeCompare(b.date));
  const selectedSetup=pinnedSetup(entries('audio'),data.preferences.pinnedAudioSetup);
  const hiddenNewWidgets=data.preferences.hiddenNewWidgets??[];
  const visible=(w:string)=>newWidgets.includes(w)?!hiddenNewWidgets.includes(w):mediaWidgets.includes(w)?mediaWidgetVisible(data.preferences,w):data.preferences.widgets.includes(w);
  const homeForecast=useForecast(data.preferences.city,ready&&section==='home'&&visible('weather'));
  function addTodo(title:string){return save({id:crypto.randomUUID(),kind:'todo',title,detail:'',category:'',status:'',url:'',date:today,done:false,createdAt:new Date().toISOString()},{message:'오늘 할 일에 추가했어요.'});}
  const calendarEntries=entries('event');
  const hiddenCalendars=data.preferences.calendarHiddenSources??[];
  const savedFixtures=data.preferences.savedFixtures??[];
  const savedFixtureIds=new Set(savedFixtures.map(fixture=>fixture.id));
  const hasSavedFixtures=savedFixtures.length>0;
  const football=useFootball(hasSavedFixtures?'calendar':'home',ready&&(
    (section==='home'&&visible('calendar')&&hasSavedFixtures) ||
    (section==='calendar'&&hasSavedFixtures) || section==='hobbies'
  ));
  const homeDesktop=useHomeDesktop();
  const homeHolidays=new Set((calendar.data?.snapshot?.sources??[]).filter(source=>/휴일|holiday/i.test(source.name)).map(source=>source.id));
  const homeFootball=useFootball('full',ready&&section==='home'&&visible('football'));
  const matchEvents=savedFixtureEvents(savedFixtures,football.data?.fixtures,now?.getTime()??Date.now(),football.error);
  const homeEvents=section==='home'&&visible('calendar')?dashboardEvents(calendarEntries,calendar.data?.snapshot,hiddenCalendars,matchEvents):[];
  function addFixture(match:Fixture){
    if(match.postponed==='cancelled'||savedFixtureIds.has(match.id))return;
    if(persist({...data,preferences:{...data.preferences,savedFixtures:[...savedFixtures,saveFixture(match)]}}))notify('맨시티 경기를 내 일정에 담았어요.');
  }
  function removeFixture(id:string){
    if(!savedFixtureIds.has(id))return;
    if(persist({...data,preferences:{...data.preferences,savedFixtures:savedFixtures.filter(fixture=>fixture.id!==id)}}))notify('경기를 내 일정에서 뺐어요.');
  }
  const editEvent=(entry:Entry)=>setModal({kind:'event',entry});
  function toggleWidget(id:string,enabled:boolean){if(newWidgets.includes(id)){preference({hiddenNewWidgets:enabled?hiddenNewWidgets.filter(w=>w!==id):[...hiddenNewWidgets,id]});}else if(mediaWidgets.includes(id)){const current=data.preferences.mediaWidgets??mediaWidgets;preference({mediaWidgets:enabled?[...current,id]:current.filter(w=>w!==id)});}else preference({widgets:enabled?[...data.preferences.widgets,id]:data.preferences.widgets.filter(w=>w!==id)});}
  function exportData(){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`woong-hub-${today}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notify('HUB 백업 파일을 내보냈어요.');}
  function exportLegacy(){if(!sync.migration)return;const url=URL.createObjectURL(new Blob([JSON.stringify(sync.migration,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`woong-hub-before-migration-${today}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  async function importFile(file?:File){if(!file)return;try{if(file.size>10*1024*1024)throw new Error('10MB 이하의 백업 파일을 선택해주세요.');setPendingImport(validateData(JSON.parse(await file.text())));}catch(e){notify(e instanceof Error?e.message:'백업을 읽지 못했어요.');}if(fileRef.current)fileRef.current.value='';}
  const gameSection=section==='games'||section==='steam'||section==='xbox'?section:null;
  const currentInfo=details[section];
  const activeKind:Kind=currentInfo?.kind??'note';
  const workEntries=section==='work'||modal?.kind==='work'
    ? entries('work').sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)) : [];
  const widgetsEditor=<HomeWidgetControls visible={visible} onToggle={toggleWidget}/>;
  const openEntry=(entry:Entry)=>setModal({kind:entry.kind,entry});
  return <div className={section==='home'?'app-shell journal-home':'app-shell'}>
    <HubNavigation section={section}
      hasNotifications={events.some(event=>event.date.startsWith(today))||wishAlerts.length>0} notificationOpen={notificationOpen}
      onSearch={setSearchOrigin}
      onNotifications={()=>setNotificationOpen(value=>!value)}
      onQuickAdd={section==='home'&&ready?()=>setQuickAddOpen(true):undefined}/>
    <div className="workspace hub-workspace">
      {notificationOpen&&<section className="notification-popover panel"><PanelHeading title="오늘의 알림"><button className="icon-button" aria-label="알림 닫기" onClick={()=>setNotificationOpen(false)}><X size={16}/></button></PanelHeading>{wishAlerts.map(item=><Link key={item.id} href="/wishlist/" className="notification-row" onClick={()=>setNotificationOpen(false)}><ShoppingBag size={16}/><span>{item.title}<small>목표 가격에 닿았어요 · {won(item.price??0)}원</small></span></Link>)}{events.filter(e=>e.date.startsWith(today)).length?events.filter(e=>e.date.startsWith(today)).map(e=><button key={e.id} className="notification-row" onClick={()=>{setNotificationOpen(false);setModal({kind:'event',entry:e});}}><CalendarDays size={16}/><span>{e.title}<small>{koreanDate(e.date)}</small></span></button>):wishAlerts.length?null:<Empty icon={Bell} title="지금은 새 알림이 없어요" description="오늘 등록한 일정이 여기에 표시돼요."/>}</section>}
      <main className="main-content">
        <div className="sync-status-row"><SyncIndicator/></div>
        <SyncNotice onLegacyBackup={exportLegacy}/>
        {!ready?(sync.phase==='connecting'
          ? <LoadingRows label="나의 서버 저장소를 확인하고 있어요." rows={4} artwork />
          : <div className="loading-state" role="status"><AudioLines size={36}/><p>서버에 다시 연결하면 기록을 불러옵니다.</p>
            <button className="button secondary" onClick={()=>void sync.client.retry()}>다시 연결</button></div>):section==='home'?<section className="today-dashboard" aria-label="홈">
          <div className="today-primary">
            <header className="today-hero">
              <HomeHero today={today}/>
              {visible('weather')&&<WeatherCard city={data.preferences.city} onCityChange={city=>preference({city})} compact state={homeForecast}/>}
            </header>
            {homeDesktop?<>
            {(visible('calendar')||visible('todos'))&&<div className="today-planner">
              {visible('calendar')&&<WeekBoard userId={sync.userId} today={today} events={homeEvents} entries={calendarEntries}
                hidden={hiddenCalendars} calendar={calendar} onEdit={editEvent} onAdd={addHomeEvent} onSelectionChange={day=>{homeChosenDay.current=day;}}/>}
              {visible('todos')&&<HomeTasks today={today} entries={data.entries} onEdit={openEntry} onToggle={toggle} onAdd={addTodo}/>}
            </div>}
            {visible('watch')&&<HomeWorks entries={entries('watch')} onAdd={()=>setModal({kind:'watch'})}
              onEdit={openEntry} onDelete={setDeleteEntry} onSave={save} onStatus={changeWatchStatus}/>}
            {visible('calendar')&&<HomeUpcoming today={today} events={homeEvents} loading={calendar.loading}/>}
            </>:<>
              {visible('calendar')&&<MobileUpcoming onAdd={()=>addHomeEvent(today)} today={today} events={homeEvents} loading={calendar.loading} holidays={homeHolidays}/>}
              {(visible('todos')||visible('football'))&&<MobileHalfRow>
                {visible('todos')&&<MobileTasks today={today} entries={data.entries} onAdd={()=>setModal({kind:'todo'})}/>}
                {visible('football')&&<MobileNextMatch football={homeFootball} now={now}/>}
              </MobileHalfRow>}
              {visible('watch')&&<MobileWork entries={entries('watch')} onEdit={openEntry} onDelete={setDeleteEntry} onSave={save} onStatus={changeWatchStatus}/>}
              {visible('football')&&<MobileStandings football={homeFootball}/>}
            </>}
          </div>
          {homeDesktop&&<aside className="today-sidebar" aria-label="축구와 뉴스">
            {visible('football')&&<HomeFootball now={now} football={homeFootball} saved={savedFixtureIds} onSave={addFixture}/>}
            {visible('news')&&<HomeNews/>}
          </aside>}
          <div className="today-settings">
            <button type="button" className="today-link" aria-haspopup="dialog" onClick={()=>setEditWidgets(true)}>
              <SlidersHorizontal size={15} aria-hidden="true"/>홈 위젯 편집
            </button>
          </div>
        </section>:<>
                    {!['news','hobbies','work','watch','music','audio'].includes(section)&&!gameSection&&<div className={`page-heading section-heading${section==='calendar'?' calendar-page-heading':''}`}><div><h1>{currentInfo?.title}</h1><p>{currentInfo?.description}</p></div>{currentInfo?.kind&&!['audio','music','calendar','library'].includes(section)&&<button className="button primary" onClick={()=>setModal({kind:activeKind})}><Plus size={15}/>{kindLabels[activeKind]} 추가</button>}</div>}
          {section==='hobbies'?<HobbyLibrary entries={data.entries} favoriteIds={data.preferences.hobbyFavoriteIds} onFavorite={toggleHobbyFavorite} onOpen={openEntry} match={<HobbyMatch now={now} football={football}/>} setup={selectedSetup}/>:section==='football'?<FootballHub saved={savedFixtureIds} onSave={addFixture}/>:section==='watch'?
            <WatchHub key={sync.userId} entries={entries('watch')} type={watchTab} onTypeChange={changeWatchTab} onStatus={changeWatchStatus} onRate={rateWatch}
              onAdd={watchType=>setModal({kind:'watch',watchType})} onEdit={openEntry} onDelete={setDeleteEntry} onSave={save}
              onSaveCovers={(list,message)=>bulkSave(list,message,true)}/>
          :section==='settings'?<div className="settings-grid settings-sections">
            <nav className="settings-jump" aria-label="설정 항목">
              <a href="#connections">서비스 연결</a><a href="#appearance">표시와 테마</a><a href="#widgets">홈 위젯</a><a href="#sync">데이터와 백업</a>
            </nav>
            <ConnectionSettings userId={sync.userId} ready={ready} calendar={calendar} hidden={data.preferences.calendarHiddenSources??[]} today={today}/>
            <section className="panel settings-panel" id="appearance"><PanelHeading title="화면과 테마"/><p className="muted">지금의 분위기에 맞는 테마를 선택하세요.</p><div className="theme-choices">{(['dark','light'] as const).map(t=><button key={t} className={`theme-choice ${data.preferences.theme===t?'selected':''}`} aria-pressed={data.preferences.theme===t} onClick={()=>preference({theme:t})}><span className={`theme-preview ${t}`}><i/><i/><i/></span>{t==='dark'?<Moon size={15}/>:<Sun size={15}/>} {t==='dark'?'다크':'라이트'}{data.preferences.theme===t&&<Check size={15}/>}</button>)}</div></section>
            <section className="panel settings-panel" id="weather"><PanelHeading title="날씨 지역"/><p className="muted">선택한 도시의 현재 날씨와 예보를 홈에 표시합니다.</p><label className="field-label" htmlFor="city">도시</label><WeatherCitySelect id="city" city={data.preferences.city} onChange={city=>preference({city})}/><small className="setting-caption">시간과 일정의 기준은 대한민국 표준시(KST)입니다.</small></section>
            <section className="panel settings-panel" id="widgets"><PanelHeading title="홈 위젯"/>{widgetsEditor}</section>
            <CloudStorageSettings count={data.entries.length} onExport={exportData} onImport={()=>fileRef.current?.click()}/>
            <input ref={fileRef} hidden type="file" accept=".json,application/json" onChange={e=>importFile(e.target.files?.[0])}/>
            <details className="panel settings-panel integration-settings settings-services"><summary>공개 정보와 기타 서비스<ChevronDown size={16}/></summary>{[{name:'날씨 · Open-Meteo',desc:'선택한 지역의 날씨를 화면을 열 때 조회',state:'API 조회'},{name:'WOONG 뉴스 허브',desc:'공개 매체 RSS 직접 수집 · 읽음 · 스크랩 동기화',state:'연결됨'},{name:'음악 DB · MusicBrainz',desc:'앨범 정보 검색 · 별점과 감상은 직접 기록',state:'API 조회'},{name:'Steam 상점',desc:'상점 링크로 게임 정보 조회 · 플레이 기록은 직접 입력',state:'API 조회'},{name:'개인 서버 저장소',desc:'ChatGPT 로그인 · 사용자별 DB · 기기 간 동기화',state:sync.phase==='synced'?'연결됨':'동기화 확인'},{name:'AI 브리핑 · 가격 알림',desc:'별도 API와 수집 작업 연결 후 제공',state:'연결 전'}].map(x=><div className="integration-row" key={x.name}><div><strong>{x.name}</strong><small>{x.desc}</small></div><span className={`badge ${['API 조회','연결됨'].includes(x.state)?'blue':''}`}>{x.state}</span></div>)}</details>
          </div>:section==='news'?<NewsHub games={entries('games')} documentRevision={sync.revision}/>:section==='audio'?<AudioHub title={currentInfo?.title??'오디오'} description={currentInfo?.description??''} entries={entries('audio')} pinned={data.preferences.pinnedAudioSetup} recent={data.preferences.audioSetupRecent} onUse={chooseSetup} onSaveSetup={saveSetup} onAdd={()=>setModal({kind:'audio'})} onEdit={entry=>setModal({kind:'audio',entry})} onDelete={setDeleteEntry} onImport={({added,updated})=>bulkSave([...added,...updated],`CSV에서 ${[added.length?`장비 ${added.length}개를 추가`:'',updated.length?`${updated.length}개를 수정`:''].filter(Boolean).join('하고 ')}했어요.`,true)} onRecategorize={changes=>{const next=new Map(changes.map(change=>[change.id,change.category]));if(persist({...data,entries:data.entries.map(e=>next.has(e.id)?{...e,category:next.get(e.id)!}:e)}))setToast({message:`장비 ${changes.length}개의 분류를 바꿨어요`});}}/>:gameSection?<GamePlatforms key={sync.userId} active={gameSection} entries={entries('games')} onAdd={()=>setModal({kind:'games'})} onEdit={entry=>setModal({kind:'games',entry})} onDelete={setDeleteEntry} onSave={save} onQuickAdd={quickAdd} onQuickSave={quickSave} onBulkSave={bulkSave}/>:section==='local'?<><Link href="/music/" className="text-button muted spotify-back"><ChevronLeft size={14}/>앨범 컬렉션으로 돌아가기</Link><LocalMusic collection={entries('music')} onCollect={quickAdd} onUpdate={quickSave} onUpdateMany={(list,message)=>bulkSave(list,message,true)}/></>:section==='spotify'?<><Link href="/music/" className="text-button muted spotify-back"><ChevronLeft size={14}/>앨범 컬렉션으로 돌아가기</Link><SpotifyAccount detailed collections={entries('music')} onCollect={entity=>setModal({kind:'music',entry:spotifyMusicDraft(entity)})}/></>:section==='music'?<MusicHub onSave={save} entries={entries('music')} audio={entries('audio')} audioRecent={data.preferences.audioSetupRecent} audioPinned={data.preferences.pinnedAudioSetup} title={currentInfo?.title??'음악'} summary={entries('music').length&&today?musicSummary(entries('music'),today):currentInfo?.description??''} quickAdd={<AlbumQuickAdd entries={entries('music')} onAdd={quickAdd}/>} onAdd={()=>setModal({kind:'music'})} onEdit={entry=>setModal({kind:'music',entry})} onDelete={setDeleteEntry}/>:section==='calendar'?<CalendarHub calendar={calendar} entries={calendarEntries} matches={matchEvents} onRemoveMatch={removeFixture} today={today} hidden={data.preferences.calendarHiddenSources??[]} onHiddenChange={ids=>preference({calendarHiddenSources:ids})} onAdd={addCalendarEvent} onEdit={entry=>setModal({kind:'event',entry})}/>:<>
            {section==='wishlist'?<WishlistHub onAlerts={takeWishAlerts}/>:section==='library'?<LibraryHub entries={[...entries('note'),...entries('todo'),...entries('bookmark')]} today={today} pinnedId={data.preferences.pinnedNote} onPin={id=>preference({pinnedNote:id})} onAdd={quickAdd} onChange={quickSave} onOpen={openEntry} onToggle={toggle} onDelete={setDeleteEntry}/>:section==='work'&&
              <WorkHub entries={workEntries} view={workView} storeUrl={shortcuts[3].url} onViewChange={setWorkView}
                onAdd={()=>setModal({kind:'work',workType:workView.type==='all'?'note':workView.type,workCategory:workView.category??undefined})}
                onEdit={openEntry} onToggle={toggle}/>}
          </>}
        </>}
        <footer className="footer"><span><span className="footer-wordmark">W.</span>조금 더 나다운 일상을 위해.</span><span>WOONG HUB<span className="footer-separator">/</span>Made for your everyday</span></footer>
      </main>
    </div>
    {toast&&<div className={`toast${toast.undo||toast.revert||toast.revertMany?' watch-progress-toast':''}`}><Check size={16} aria-hidden="true"/><span role="status">{toast.message}</span>
      {(toast.undo||toast.revert||toast.revertMany)&&<button type="button" className="text-button blue" onClick={toast.undo?undoWatchProgress:toast.revertMany?revertBulk:revertQuickSave}>되돌리기</button>}
      <button type="button" className="icon-button" aria-label="알림 닫기" onClick={()=>setToast(null)}><X size={14}/></button>
    </div>}
    {quickAddOpen&&<Dialog title="빠른 추가" onClose={()=>setQuickAddOpen(false)} className="home-add-dialog" focusField={false}>
      <div className="home-add-options">
        <button type="button" disabled={!today} onClick={()=>{setQuickAddOpen(false);addHomeEvent((visible('calendar')&&homeChosenDay.current)||today);}}><CalendarDays size={19} aria-hidden="true"/>일정 추가</button>
        <button type="button" onClick={()=>{setQuickAddOpen(false);setModal({kind:'todo'});}}><ListTodo size={19} aria-hidden="true"/>할 일 추가</button>
        <button type="button" onClick={()=>{setQuickAddOpen(false);setModal({kind:'note'});}}><SquarePen size={19} aria-hidden="true"/>메모 쓰기</button>
      </div>
    </Dialog>}
    {modal?.kind==='work'&&<WorkEditor key={JSON.stringify([sync.userId,modal.entry?.id,modal.workType,modal.workCategory])}
      userId={sync.userId} entry={modal.entry} entries={workEntries} initialType={modal.workType} initialCategory={modal.workCategory}
      today={today} onClose={()=>setModal(null)} onOpen={openEntry} onSave={saveWork} onDelete={setDeleteEntry}/>}
    {modal&&modal.kind!=='work'&&(modal.homeEventDate?<HomeEventDialog date={modal.homeEventDate} events={visible('calendar')?homeEvents:dashboardEvents(calendarEntries,calendar.data?.snapshot,hiddenCalendars,matchEvents)} onClose={()=>setModal(null)} onSave={save}/>:modal.kind==='watch'?<WatchEntryModal popupStyle={section==='home'||section==='watch'} homeAdd={section==='home'&&!modal.entry} entries={entries('watch')} entry={modal.entry} defaultType={modal.watchType} onClose={()=>setModal(null)} onSave={save}/>:modal.kind==='audio'?<AudioEntryModal entry={modal.entry} entries={entries('audio')} onClose={()=>setModal(null)} onSave={entry=>entry.audio?.type==='setup'&&!data.entries.some(e=>e.id===entry.id)?saveSetup(entry,true):save(entry)}/>:modal.kind==='games'?<GameEntryModal entry={modal.entry} sheetOnMobile={gameSection==='games'} isNew={!data.entries.some(e=>e.id===modal.entry?.id)} onClose={()=>setModal(null)} onSave={save}/>:modal.kind==='music'?<MusicEntryModal entry={modal.entry} onClose={()=>setModal(null)} onSave={save}/>:modal.kind==='note'?<NoteEditor key={JSON.stringify([sync.userId,modal.entry?.id])} userId={sync.userId} entry={modal.entry} latest={data.entries.find(e=>e.id===modal.entry?.id)} onClose={()=>setModal(null)} onSave={save}/>:<EntryModal kind={modal.kind} entry={modal.entry} onClose={()=>setModal(null)} onSave={save}/>)}
    {editWidgets&&<Dialog title="홈 위젯 설정" onClose={()=>setEditWidgets(false)} className="home-widget-dialog" focusField={false}>{widgetsEditor}<div className="dialog-footer"><button className="button primary" type="button" onClick={()=>setEditWidgets(false)}>닫기</button></div></Dialog>}
    {searchOrigin&&ready&&<UnifiedSearch returnFocus={searchOrigin} key={sync.userId} entries={data.entries} query={query} onQuery={setQuery} onClose={()=>setSearchOrigin(null)} onEdit={entry=>{setSearchOrigin(null);setModal({kind:entry.kind,entry});}}/>}
    {pendingImport&&<Dialog title="백업을 가져올까요?" onClose={()=>setPendingImport(null)}><p className="dialog-description">현재 {data.entries.length}개의 기록을 백업 파일의 {pendingImport.entries.length}개 기록과 설정으로 교체합니다. 현재 데이터를 먼저 내보내두는 것을 권장합니다.</p><div className="button-row dialog-actions"><button className="button secondary" onClick={exportData}>현재 데이터 내보내기</button><button className="button secondary" onClick={()=>setPendingImport(null)}>취소</button><button className="button danger" onClick={()=>{if(persist(pendingImport)){setPendingImport(null);notify('백업을 가져왔어요.');}}}>교체하여 가져오기</button></div></Dialog>}
    {deleteEntry&&<Dialog title="기록을 삭제할까요?" onClose={()=>setDeleteEntry(null)}><p className="dialog-description">“{deleteEntry.title}” 기록을 삭제합니다. 삭제한 기록은 백업 파일에서 복구할 수 있습니다.</p>{deleteEntry.kind==='audio'&&!isSetup(deleteEntry)&&entries('audio').some(e=>e.audio?.type==='setup'&&e.audio.deviceIds.includes(deleteEntry.id))&&<p className="dialog-description">이 장비를 사용하는 조합은 유지되며, 해당 연결에 ‘찾을 수 없는 장비’가 표시됩니다. 조합 수정에서 다른 장비로 바꿀 수 있어요.</p>}<div className="dialog-actions button-row"><button className="button secondary" onClick={()=>setDeleteEntry(null)}>취소</button><button className="button danger" onClick={remove}>삭제하기</button></div></Dialog>}
  </div>;
}

function EntryModal({kind,entry,onClose,onSave}:{kind:Kind;entry?:Entry;onClose:()=>void;onSave:(e:Entry)=>void}) {
  const [title,setTitle]=useState(entry?.title??''),[detail,setDetail]=useState(entry?.detail??''),[category,setCategory]=useState(entry?.category||categories[kind]?.[0]||''),[status,setStatus]=useState(entry?.status||statuses[kind]?.[0]||''),[url,setUrl]=useState(entry?.url??''),[date]=useState(entry?.date?(kind==='event'&&!entry.date.includes('T')?`${entry.date}T09:00`:entry.date):''),[error,setError]=useState('');
  const isEdit=!!entry?.title;
  const [dateChanged,setDateChanged]=useState(false);
  const initial=useRef({title,detail,category,status}).current;
  const {requestClose,confirmation}=useEventClose(kind==='event' && (
    title!==initial.title || detail!==initial.detail || category!==initial.category ||
    status!==initial.status || dateChanged
  ),onClose);
  function submit(e:FormEvent){e.preventDefault();const submittedDate=['todo','event'].includes(kind)?String(new FormData(e.currentTarget as HTMLFormElement).get('entryDate')??''):date;if(!title.trim()){setError('제목을 입력해주세요.');return;}if((kind==='bookmark'||url.trim())&&!safeUrl(url.trim())){setError('http:// 또는 https://로 시작하는 주소를 입력해주세요.');return;}if(kind==='event'&&!submittedDate){setError('일정 날짜를 선택해주세요.');return;}onSave({id:entry?.id??crypto.randomUUID(),kind,title:title.trim(),detail:detail.trim(),category,status,url:url.trim()?safeUrl(url.trim()):'',date:submittedDate,done:entry?.done??false,createdAt:entry?.createdAt??new Date().toISOString()});}
  return <><Dialog title={`${kindLabels[kind]} ${isEdit?'수정':'추가'}`} onClose={requestClose}><form onSubmit={submit}><div className="entry-form"><label>제목 <span className="blue">*</span><input autoFocus required maxLength={200} placeholder={kind==='audio'?'제조사와 모델명':kind==='music'?'아티스트 · 앨범명':kind==='games'?'게임 이름':'어떤 내용을 기록할까요?'} value={title} onChange={e=>setTitle(e.target.value)}/></label><div className="form-two-columns">{categories[kind]&&<label>분류<select value={category} onChange={e=>setCategory(e.target.value)}>{categories[kind]?.map(c=><option key={c}>{c}</option>)}</select></label>}{statuses[kind]&&<label>상태<select value={status} onChange={e=>setStatus(e.target.value)}>{statuses[kind]?.map(s=><option key={s}>{s}</option>)}</select></label>}</div>{['todo','event'].includes(kind)&&<label>{kind==='event'?'일정 날짜 *':'마감일 (선택)'}<input required={kind==='event'} type={kind==='event'?'datetime-local':'date'} name="entryDate" onChange={e=>setDateChanged(e.currentTarget.value!==date)} defaultValue={date.includes('T')&&kind==='todo'?date.slice(0,10):date}/><small>대한민국 표준시(KST) 기준</small></label>}{!['todo','event','note'].includes(kind)&&<label>{kind==='bookmark'?'URL *':'관련 링크 (선택)'}<input type="url" required={kind==='bookmark'} placeholder="https://" maxLength={2000} value={url} onChange={e=>setUrl(e.target.value)}/></label>}<label>{kind==='audio'?'사양 · 구매 정보 · 청음 메모':kind==='music'?'장르 · 별점 · 감상 메모':kind==='games'?'플레이 기록 · 점수 · 메모':'내용 · 메모'}<textarea rows={5} maxLength={10000} placeholder="나중의 나에게 남겨두고 싶은 이야기" value={detail} onChange={e=>setDetail(e.target.value)}/></label>{error&&<p className="form-error" role="alert">{error}</p>}</div><div className="dialog-footer"><span><Database size={12}/>기기에 보관 후 서버와 동기화합니다</span><button type="button" className="button secondary" onClick={requestClose}>취소</button><button type="submit" className="button primary"><Check size={15}/>저장하기</button></div></form></Dialog>{confirmation}</>;
}
