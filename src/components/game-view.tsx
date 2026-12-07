'use client';

import {useEffect, useState} from 'react';
import {Gamepad2, Image as ImageIcon, LayoutGrid, List} from 'lucide-react';

export function GameCover({imageUrl,fallbackUrl,title,thumb=false,preserveNarrow=false,eager=false}:{
  imageUrl?:string;fallbackUrl?:string;title:string;thumb?:boolean;preserveNarrow?:boolean;eager?:boolean;
}) {
  const [failedImages,setFailedImages] = useState<string[]>([]);
  const [narrowImage,setNarrowImage] = useState<string>();
  const src=[imageUrl,fallbackUrl].find(url=>url&&!failedImages.includes(url));
  const showWhole=Boolean(src)&&preserveNarrow&&narrowImage===src;
  return <div className={'game-cover'+(thumb?' game-thumb':'')+(showWhole?' game-cover-whole':'')}>
    {src ? <>
      {showWhole&&<img className="game-cover-ambient" src={src} alt="" aria-hidden="true" referrerPolicy="no-referrer"/>}
      <img key={src} src={src} alt={thumb?'':title} loading={eager?'eager':'lazy'} referrerPolicy="no-referrer"
        onError={()=>setFailedImages(previous=>[...previous,src])}
        onLoad={preserveNarrow?event=>{
          const {naturalWidth,naturalHeight}=event.currentTarget;
          // Preserve portraits and near-square images that would lose much of their artwork in the horizontal frame.
          if(naturalHeight&&naturalWidth/naturalHeight<=5/4)setNarrowImage(src);
        }:undefined}/>
    </> : <div className="game-cover-placeholder"><Gamepad2 size={thumb?20:43} strokeWidth={thumb?1.6:1.1} aria-hidden="true"/></div>}
  </div>;
}

export function useDeviceChoice<T extends string>(key:string,fallback:T,allowed:readonly T[],legacy?:Record<string,T>) {
  const [value,setValue] = useState<T>(fallback);
  useEffect(()=>{
    try {
      const saved = localStorage.getItem(key);
      const known = saved && (legacy?.[saved] ?? allowed.find(choice=>choice===saved));
      if (known) setValue(known);
    } catch { /* Storage can be unavailable in this browser. */ }
  },[key]); // The options are fixed for each storage key.
  const update = (next:T) => {
    setValue(next);
    try { localStorage.setItem(key,next); } catch { /* Keep the in-memory selection. */ }
  };
  return [value,update] as const;
}

type GameView = 'list' | 'cover';
const gameViews = ['list','cover'] as const;

export function useGameView(platform:'games'|'steam'|'xbox') {
  return useDeviceChoice<GameView>(`woong-hub:${platform}-view`,'cover',gameViews,{cards:'cover'});
}

export function GameViewToggle({view,onChange,label,coverFirst=false,iconOnly=false}:{view:GameView;onChange:(view:GameView)=>void;label:string;coverFirst?:boolean;iconOnly?:boolean}) {
  const options = coverFirst ? ['cover','list'] as const : gameViews;
  return <div className={iconOnly?'game-view-toggle icon-toggle':'game-view-toggle'} role="group" aria-label={label}>
    {options.map(option => <button key={option} type="button" aria-pressed={view===option} aria-label={iconOnly?option==='cover'?'표지로 보기':'목록으로 보기':undefined} title={iconOnly?option==='cover'?'표지':'목록':undefined} onClick={()=>onChange(option)}>
      {iconOnly?option==='cover'?<LayoutGrid size={17} aria-hidden="true"/>:<List size={17} aria-hidden="true"/>:option==='cover'?<><ImageIcon size={15} aria-hidden="true"/>표지</>:<><List size={15} aria-hidden="true"/>목록</>}
    </button>)}
  </div>;
}
