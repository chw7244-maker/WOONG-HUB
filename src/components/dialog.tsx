'use client';
import {useEffect,useRef,type CSSProperties,type KeyboardEventHandler,type ReactNode} from 'react';
import {X} from 'lucide-react';

// Only the topmost dialog handles Escape and traps keyboard focus.
const dialogStack:symbol[]=[];
let previousOverflow='';

export default function Dialog({title,onClose,children,onKeyDown,returnFocus,className='',backdropClassName='',backdropStyle,header,focusField=true,viewportAware=false}: {
  returnFocus?:HTMLElement; title:string; onClose:()=>void; children:ReactNode; onKeyDown?:KeyboardEventHandler<HTMLDivElement>; className?:string;
  backdropClassName?:string; backdropStyle?:CSSProperties; header?:ReactNode; focusField?:boolean; viewportAware?:boolean;
}){
  const ref=useRef<HTMLDivElement>(null);
  const backdropRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const viewport=window.visualViewport, backdrop=backdropRef.current;
    if(!viewportAware||!viewport||!backdrop)return;
    const update=()=>{
      backdrop.style.setProperty('--visible-height',viewport.height+'px');
      backdrop.style.setProperty('--visible-top',viewport.offsetTop+'px');
    };
    update();
    viewport.addEventListener('resize',update);
    viewport.addEventListener('scroll',update);
    return()=>{
      viewport.removeEventListener('resize',update);
      viewport.removeEventListener('scroll',update);
    };
  },[viewportAware]);
  const closeRef=useRef(onClose);
  closeRef.current=onClose;

  useEffect(()=>{
    const dialogId=Symbol();
    if(!dialogStack.length)previousOverflow=document.body.style.overflow;
    dialogStack.push(dialogId);
    document.body.style.overflow='hidden';
    const previous=returnFocus??(document.activeElement as HTMLElement|null);
    const el=ref.current;
    const focusable=()=>Array.from(el?.querySelectorAll<HTMLElement>('button, a[href], input, textarea, select, summary, [tabindex="0"]')??[])
      .filter(node=>!node.matches(':disabled')&&node.getClientRects().length>0);
    const timer=setTimeout(()=>{
      if(dialogStack.at(-1)!==dialogId)return;
      const field=focusField?focusable().find(node=>['INPUT','TEXTAREA','SELECT'].includes(node.tagName)):undefined;
      (field??el)?.focus({preventScroll:true});
    },0);
    const handle=(event:KeyboardEvent)=>{
      if(dialogStack.at(-1)!==dialogId)return;
      if(event.key==='Escape'){
        if(event.isComposing || event.keyCode===229 || event.defaultPrevented)return;
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if(event.key!=='Tab')return;
      const elements=focusable();
      if(!elements.length){event.preventDefault();return;}
      const first=elements[0],last=elements[elements.length-1];
      if(event.shiftKey&&(document.activeElement===first||document.activeElement===el)){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    };
    document.addEventListener('keydown',handle);
    return()=>{
      const wasTop=dialogStack.at(-1)===dialogId;
      dialogStack.splice(dialogStack.indexOf(dialogId),1);
      clearTimeout(timer);
      if(!dialogStack.length)document.body.style.overflow=previousOverflow;
      document.removeEventListener('keydown',handle);
      // A result may have already transferred focus to a new editor.
      const active=document.activeElement;
      if(wasTop && previous?.isConnected && (active===document.body || !active || el?.contains(active))) {
        previous.focus({preventScroll:true});
      }
    };
  },[focusField,returnFocus]);

  return <div ref={backdropRef} className={`modal-backdrop ${backdropClassName}`} style={backdropStyle} onMouseDown={event=>{if(event.target===event.currentTarget){event.preventDefault();onClose();}}}>
    <div className={`dialog ${className}`} ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onKeyDown={onKeyDown}>
      {header===undefined?<div className="dialog-heading"><h2>{title}</h2><button type="button" className="icon-button" aria-label="창 닫기" onClick={onClose}><X size={18} aria-hidden="true"/></button></div>:header}
      {children}
    </div>
  </div>;
}
