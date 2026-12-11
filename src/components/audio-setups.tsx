'use client';
import {useEffect,useRef,useState,type CSSProperties,type KeyboardEvent,type PointerEvent as ReactPointerEvent} from 'react';
import {ArrowLeftRight,ArrowUpRight,Cable,Check,CircleDot,Ear,GripVertical,Headphones,Layers3,Pencil,Plus,SlidersVertical,Smartphone,Speaker,X} from 'lucide-react';
import type {Entry} from '@/lib/store';
import {isGear} from '@/lib/audio';
import {orderPresets,recentSetups,setupSlots,setupsUsing,shortGearName,slotCandidates,slotOf,type SetupSlot,type SlotChoice} from '@/lib/audio-setups';
import Dialog from './dialog';

export const slotIcons:Record<SetupSlot,typeof Headphones>={'소스':Smartphone,'DAC · 앰프':SlidersVertical,'케이블':Cable,'이어폰':Ear,'헤드폰':Headphones,'이어팁':CircleDot,'기타':Speaker};
const slotShort=(slot:SetupSlot)=>slot==='DAC · 앰프'?'앰프':slot;
const gearOf=(id:string|null,entries:Entry[])=>id?entries.find(e=>e.id===id&&isGear(e)):undefined;

/** A row of round device buttons joined by arrows. Tapping one (when onPick is given) asks to swap that device. */
export function DeviceChain({ids,entries,onPick,active=-1,small=false}:{ids:string[];entries:Entry[];onPick?:(index:number,target:HTMLElement)=>void;active?:number;small?:boolean}){
  return <ol className={`setup-chain${small?' small':''}`} aria-label="연결 순서">{ids.map((id,i)=>{
    const gear=gearOf(id,entries),slot=gear?slotOf(gear):'기타',Icon=slotIcons[slot];
    const body=<><span className="setup-puck-icon"><Icon size={small?16:20}/></span>{onPick&&<span className="setup-puck-swap"><ArrowLeftRight size={11}/></span>}</>;
    return <li key={id+i} className={i===active?'active':undefined}>
      {onPick?<button type="button" className="setup-puck" aria-label={`${gear?.title??'찾을 수 없는 장비'} 바꾸기`} onClick={event=>onPick(i,event.currentTarget)}>{body}</button>:<span className="setup-puck">{body}</span>}
      <strong title={gear?.title}>{gear?shortGearName(gear):'찾을 수 없는 장비'}</strong><small>{gear?(gear.category==='DAP'?'DAP':slotShort(slot)):'삭제됨'}</small>
    </li>;})}</ol>;
}

/** The audio tab's top card: the setup in use as a chain, and every setup one tap away. */
export function SetupNow({entries,currentId,recent,onUse,onOpen,onCreate,onSwap}:{entries:Entry[];currentId?:string;recent?:string[];onUse:(id:string)=>void;onOpen:(entry:Entry)=>void;onCreate:()=>void;onSwap:(setup:Entry,index:number,target:HTMLElement)=>void}){
  const setups=recentSetups(entries,recent),current=setups.find(s=>s.id===currentId);
  const hasGear=entries.some(isGear),railRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{railRef.current?.scrollTo({left:0,behavior:'smooth'});},[currentId]);
  if(!setups.length&&!hasGear)return null;
  const ids=current?.audio?.type==='setup'?current.audio.deviceIds:[];
  return <section className="setup-now" aria-labelledby="setup-now-title">
    <div className="setup-now-head"><div><small>지금 듣는 조합</small><h2 id="setup-now-title">{current?.title??(setups.length?'조합을 골라 주세요':'아직 만든 조합이 없어요')}</h2></div>
      {current&&<button type="button" className="setup-round" aria-label={`${current.title} 자세히`} onClick={()=>onOpen(current)}><ArrowUpRight size={16}/></button>}</div>
    {current?<><DeviceChain ids={ids} entries={entries} onPick={(i,target)=>onSwap(current,i,target)}/><p className="setup-hint"><ArrowLeftRight size={12}/>장비를 누르면 같은 분류의 다른 장비로 바로 바꿔요</p></>
      :<p className="setup-hint start">{setups.length?'아래에서 누르면 지금 듣는 조합이 돼요.':'가진 장비를 이어 나만의 조합을 만들어 보세요.'}</p>}
    <div className="setup-rail" role="group" aria-label="청음 조합 고르기" ref={railRef}>
      {setups.map(setup=>{const selected=setup.id===current?.id,devices=setup.audio?.type==='setup'?setup.audio.deviceIds:[];
        return <button key={setup.id} type="button" className={selected?'selected':undefined} aria-pressed={selected} onClick={()=>!selected&&onUse(setup.id)}>
          <span className="setup-rail-icons" aria-hidden="true">{devices.slice(0,4).map((id,i)=>{const g=gearOf(id,entries),Icon=slotIcons[g?slotOf(g):'기타'];return <i key={id+i}><Icon size={11}/></i>;})}</span>
          <b>{setup.title}</b><small>{selected?'지금':`장비 ${devices.length}개`}</small></button>;})}
      <button type="button" className="setup-rail-new" onClick={onCreate} disabled={!hasGear}><Plus size={15}/><b>새 조합</b></button>
    </div>
  </section>;
}

/** Swap one device of a setup for another of the same kind: fix this setup, or keep it and save a new one. */
export function SetupSwap({setup,index,anchor,entries,onClose,onApply}:{setup:Entry;index:number;anchor?:{x:number;y:number};entries:Entry[];onClose:()=>void;onApply:(mode:'edit'|'new',gearId:string)=>void}){
  const ids=setup.audio?.type==='setup'?setup.audio.deviceIds:[],currentId=ids[index],current=gearOf(currentId,entries);
  const slot=current?slotOf(current):'기타',Icon=slotIcons[slot];
  const options=slotCandidates(slot,entries,[currentId]).filter(g=>g.id===currentId||!ids.includes(g.id));
  const [picked,setPicked]=useState<string|null>(null),[mode,setMode]=useState<'edit'|'new'>('edit');
  const choice=gearOf(picked,entries);
  const style=anchor?{'--swap-x':`${anchor.x}px`,'--swap-y':`${anchor.y}px`} as CSSProperties:undefined;
  return <Dialog title={`${slotShort(slot)} 바꾸기`} onClose={onClose} className="setup-swap" backdropClassName={`setup-swap-backdrop${anchor?' anchored':''}`} backdropStyle={style} viewportAware focusField={false}
    header={<div className="setup-swap-head"><span className="setup-puck-icon"><Icon size={17}/></span><div><h2>{slotShort(slot)} 바꾸기</h2><small>{setup.title} · {index+1}번째 장비</small></div><button type="button" className="icon-button" aria-label="창 닫기" onClick={onClose}><X size={18}/></button></div>}>
    {options.length>1?<div className="setup-swap-grid" role="radiogroup" aria-label={`${slotShort(slot)} 고르기`}>{options.map(g=>{const isCurrent=g.id===currentId,on=g.id===picked,used=setupsUsing(g.id,entries,setup.id);
      return <button key={g.id} type="button" role="radio" aria-checked={on} disabled={isCurrent} className={`${isCurrent?'current':''}${on?' selected':''}`} onClick={()=>setPicked(g.id)}>
        <strong>{shortGearName(g)}</strong><small>{g.audio?.type==='gear'&&g.audio.manufacturer||g.category}</small>
        {isCurrent&&<em>지금</em>}{on&&<span className="setup-check"><Check size={13}/></span>}{!isCurrent&&used.length>0&&<i>{used[0]}{used.length>1?` 외 ${used.length-1}개`:''}에서 씀</i>}
      </button>;})}</div>
      :<p className="setup-swap-empty">같은 분류의 다른 보유 장비가 없어요. 장비 컬렉션에 먼저 추가해 주세요.</p>}
    <div className="setup-swap-foot">
      <div className="setup-seg" role="group" aria-label="바꾸는 방법"><button type="button" className={mode==='edit'?'selected':undefined} aria-pressed={mode==='edit'} onClick={()=>setMode('edit')}>이 조합 고치기</button><button type="button" className={mode==='new'?'selected':undefined} aria-pressed={mode==='new'} onClick={()=>setMode('new')}>새 조합으로 저장</button></div>
      <button type="button" className="button primary" disabled={!choice} onClick={()=>choice&&onApply(mode,choice.id)}><Check size={15}/>{choice?`${shortGearName(choice)}로 ${mode==='edit'?'바꾸기':'새 조합 만들기'}`:'바꿀 장비를 골라 주세요'}</button>
    </div>
  </Dialog>;
}

/** The setup editor's chain: the person sets the order of slots (drag, ×, + 칸), then taps one device per slot. */
export function SetupBuilder({entries,slots,onChange}:{entries:Entry[];slots:SlotChoice[];onChange:(slots:SlotChoice[])=>void}){
  const [adding,setAdding]=useState(false),[dragging,setDragging]=useState<number|null>(null);
  const trackRef=useRef<HTMLDivElement>(null);
  const order=slots.map(s=>s.slot),rest=setupSlots.filter(s=>!order.includes(s));
  const presets=orderPresets(entries);
  const picked=slots.map(s=>s.id).filter((id):id is string=>!!id);
  function move(from:number,to:number){if(to<0||to>=slots.length||from===to)return;const next=[...slots];const [item]=next.splice(from,1);next.splice(to,0,item);onChange(next);}
  function applyOrder(next:SetupSlot[]){onChange(next.map(slot=>slots.find(s=>s.slot===slot)??{slot,id:null}));}
  function startDrag(index:number,event:ReactPointerEvent<HTMLElement>){
    event.preventDefault();(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);setDragging(index);
  }
  function dragMove(event:ReactPointerEvent<HTMLElement>){
    if(dragging===null)return;
    const chips=[...(trackRef.current?.querySelectorAll<HTMLElement>('.setup-order-chip')??[])];
    const target=chips.findIndex(chip=>{const r=chip.getBoundingClientRect();return event.clientX>=r.left&&event.clientX<=r.right&&event.clientY>=r.top-6&&event.clientY<=r.bottom+6;});
    if(target>=0&&target!==dragging){move(dragging,target);setDragging(target);}
  }
  function keyMove(index:number,event:KeyboardEvent){
    const step=event.key==='ArrowLeft'||event.key==='ArrowUp'?-1:event.key==='ArrowRight'||event.key==='ArrowDown'?1:0;
    if(!step)return;event.preventDefault();move(index,index+step);
    requestAnimationFrame(()=>trackRef.current?.querySelectorAll<HTMLElement>('.setup-order-grip')[index+step]?.focus());
  }
  return <div className="setup-builder">
    <div className="setup-order">
      <div className="setup-order-head"><strong>연결 순서</strong><small>끌어서 순서 바꾸기 · ×로 빼기</small></div>
      <div className="setup-order-track" ref={trackRef}>
        {slots.map((s,i)=>{const Icon=slotIcons[s.slot];return <span key={s.slot} className="setup-order-item">{i>0&&<span className="setup-order-arrow" aria-hidden="true">›</span>}
          <span className={`setup-order-chip${dragging===i?' dragging':''}`}>
            <button type="button" className="setup-order-grip" aria-label={`${s.slot} 순서 옮기기 (화살표 키)`} onPointerDown={event=>startDrag(i,event)} onPointerMove={dragMove} onPointerUp={()=>setDragging(null)} onPointerCancel={()=>setDragging(null)} onKeyDown={event=>keyMove(i,event)}><GripVertical size={15}/></button>
            <Icon size={14}/>{s.slot}
            <button type="button" className="setup-order-remove" aria-label={`${s.slot} 칸 빼기`} onClick={()=>onChange(slots.filter((_,j)=>j!==i))}><X size={12}/></button>
          </span></span>;})}
        {rest.length>0&&<span className="setup-order-add"><button type="button" className={adding?'open':undefined} aria-expanded={adding} onClick={()=>setAdding(v=>!v)}><Plus size={14}/>칸</button>
          {adding&&<span className="setup-order-menu" role="menu">{rest.map(slot=>{const Icon=slotIcons[slot];return <button key={slot} type="button" role="menuitem" onClick={()=>{onChange([...slots,{slot,id:null}]);setAdding(false);}}><Icon size={14}/>{slot}</button>;})}</span>}</span>}
      </div>
      <div className="setup-presets"><small>자주 쓰는 순서</small>{presets.map(p=>{const on=p.join('>')===order.join('>');return <button key={p.join('>')} type="button" className={on?'selected':undefined} aria-pressed={on} onClick={()=>applyOrder(p)}>{p.map(slotShort).join(' › ')}</button>;})}</div>
    </div>
    {picked.length>0&&<div className="setup-builder-preview"><DeviceChain ids={picked} entries={entries} small/></div>}
    {slots.map((s,i)=>{const options=slotCandidates(s.slot,entries,[s.id]);
      return <div key={s.slot} className="setup-slot"><div className="setup-slot-head"><span>{i+1}</span><strong>{s.slot}</strong>{s.slot==='소스'&&<small>DAP</small>}</div>
        {options.length?<div className="setup-slot-chips" role="radiogroup" aria-label={`${s.slot} 장비`}>{options.map(g=>{const on=g.id===s.id;
          return <button key={g.id} type="button" role="radio" aria-checked={on} className={on?'selected':undefined} title={g.title} onClick={()=>onChange(slots.map((x,j)=>j===i?{...x,id:on?null:g.id}:x))}>{on&&<Check size={13}/>}{shortGearName(g)}</button>;})}</div>
          :<p className="setup-slot-empty">보유 중인 {slotShort(s.slot)} 장비가 없어요.</p>}
      </div>;})}
    {!slots.length&&<p className="setup-slot-empty">+ 칸으로 연결할 장비 종류를 더해 주세요.</p>}
    <p className="setup-builder-note">보유 중인 장비만 보여요 · 칸 순서대로 연결 순서가 저장돼요</p>
  </div>;
}

/** The listening editor's 청음 조합 field: setups as chips, or a free text of the person's own. */
export function SetupPicker({entries,recent,currentId,value,onChange}:{entries:Entry[];recent?:string[];currentId?:string;value:string;onChange:(value:string)=>void}){
  const setups=recentSetups(entries,recent).slice(0,6);
  const matched=setups.find(s=>s.title===value);
  const [typing,setTyping]=useState(!!value&&!matched);
  if(!setups.length)return <label>청음 장비 · 환경<input name="equipment" maxLength={200} value={value} onChange={event=>onChange(event.target.value)} placeholder="헤드폰, 이어폰, 스피커 또는 청음 환경"/></label>;
  return <div className="setup-picker"><input type="hidden" name="equipment" value={value}/>
    <span className="setup-picker-label">청음 조합 · 장비</span>
    <div className="setup-rail compact" role="radiogroup" aria-label="청음 조합">
      {setups.map(s=>{const on=!typing&&s.title===value;return <button key={s.id} type="button" role="radio" aria-checked={on} className={on?'selected':undefined} onClick={()=>{setTyping(false);onChange(on?'':s.title);}}><Layers3 size={14}/><b>{s.title}</b>{s.id===currentId&&<small>지금</small>}</button>;})}
      <button type="button" role="radio" aria-checked={typing} className={`setup-rail-new${typing?' selected':''}`} onClick={()=>{setTyping(true);if(matched)onChange('');}}><Pencil size={13}/><b>직접 입력</b></button>
    </div>
    {typing&&<input aria-label="청음 장비 · 환경 직접 입력" maxLength={200} value={value} onChange={event=>onChange(event.target.value)} placeholder="헤드폰, 이어폰, 스피커 또는 청음 환경" autoFocus/>}
  </div>;
}
