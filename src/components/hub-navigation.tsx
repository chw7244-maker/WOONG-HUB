'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowUpRight, Bell, BriefcaseBusiness, CalendarDays, ChevronDown, Ellipsis, House, Layers3, Newspaper, PanelLeft, Settings2, ShoppingBag, StickyNote, type LucideIcon } from 'lucide-react';
import Dialog from './dialog';
import { hobbyOf, hobbyPages } from './hobby-library';

const sharedPages = [
  { id: 'home', label: '홈', icon: House },
  { id: 'calendar', label: '일정', icon: CalendarDays },
  { id: 'hobbies', label: '취미', icon: Layers3 },
];
const libraryPage = { id: 'library', label: '기록', icon: StickyNote };
const newsPage = { id: 'news', label: '뉴스', icon: Newspaper };
const wishlistPage = { id: 'wishlist', label: '관심 상품', icon: ShoppingBag };
const desktopPages = [sharedPages[0], sharedPages[1], newsPage, libraryPage, wishlistPage];
const hobbyShortcuts = (['watch', 'games', 'music', 'audio', 'football'] as const).map(id => hobbyPages[id]);
const mobilePages = [...sharedPages, newsPage];
const utilityPages = [
  { id: 'work', label: '업무', icon: BriefcaseBusiness },
  { id: 'settings', label: '설정', icon: Settings2 },
];
const morePages = [libraryPage, wishlistPage, ...utilityPages];
const pageHref = (id: string) => id === 'home' ? '/' : `/${id}/`;

function DesktopRail({ section }: { section: string }) {
  const [expanded, setExpanded] = useState(false);
  const rail = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const activeHobby = hobbyOf(section);

  useEffect(() => {
    if (!expanded) return;
    const desktop = window.matchMedia('(min-width: 761px)');
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !rail.current?.contains(event.target)) setExpanded(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      setExpanded(false);
      toggle.current?.focus({ preventScroll: true });
    }
    function closeOnMobile() {
      if (!desktop.matches) setExpanded(false);
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    desktop.addEventListener('change', closeOnMobile);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
      desktop.removeEventListener('change', closeOnMobile);
    };
  }, [expanded]);

  function pageLink({ id, label, icon: Icon }: { id: string; label: string; icon: LucideIcon }) {
    return <Link key={id} className="hub-rail-link" href={pageHref(id)} aria-label={label}
      aria-current={id === section ? 'page' : id === activeHobby ? 'location' : undefined}
      onClick={() => setExpanded(false)}>
      <Icon size={18} aria-hidden="true"/>
      <span className="hub-rail-label" aria-hidden="true">{label}</span>
    </Link>;
  }

  return <div className="hub-desktop-rail-anchor">
    <div ref={rail} className="hub-desktop-rail" data-expanded={expanded}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setExpanded(false);
      }}>
      <div className="hub-rail-heading">
        <button type="button" className="hub-rail-toggle" ref={toggle} aria-controls="hub-desktop-pages"
          aria-expanded={expanded} aria-label={expanded ? '메뉴 접기' : '메뉴 펼치기'} onClick={() => setExpanded(value => !value)}>
          <PanelLeft size={16} aria-hidden="true"/>
          <span className="hub-rail-label" aria-hidden="true">메뉴 펼치기</span>
        </button>
        {expanded && <span aria-hidden="true">둘러보기</span>}
      </div>
      <nav id="hub-desktop-pages" aria-label="PC 주 메뉴">
        <div className="hub-rail-primary">{desktopPages.map(pageLink)}</div>
        <div className="hub-rail-hobbies">
          {(expanded || section === 'hobbies') && <Link className="hub-rail-hobby-root" href="/hobbies/" aria-label="취미"
            aria-current={section === 'hobbies' ? 'page' : undefined} onClick={() => setExpanded(false)}>
            <Layers3 size={16} aria-hidden="true"/><span className="hub-rail-label" aria-hidden="true">취미</span>
            {expanded && <ChevronDown size={15} aria-hidden="true"/>}
          </Link>}
          <div className="hub-rail-hobby-links" role="group" aria-label="취미">{hobbyShortcuts.map(pageLink)}</div>
        </div>
        <div className="hub-rail-utility">{utilityPages.map(pageLink)}</div>
      </nav>
    </div>
  </div>;
}

type HobbyPress = { pointerId: number; x: number; y: number; timer: number; opened: boolean };

function MobileHobbyLink({ section }: { section: string }) {
  const router = useRouter();
  const activeHobby = hobbyOf(section);
  const press = useRef<HobbyPress | null>(null);
  const skipClick = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pointed, setPointed] = useState<string>();

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 761px)');
    function cancelPress() {
      if (!press.current) return;
      window.clearTimeout(press.current.timer);
      press.current = null;
      skipClick.current = true;
      setPointed(undefined);
      setOpen(false);
    }
    function cancelOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && press.current?.opened) cancelPress();
    }
    window.addEventListener('pagehide', cancelPress);
    window.addEventListener('blur', cancelPress);
    document.addEventListener('visibilitychange', cancelPress);
    document.addEventListener('keydown', cancelOnEscape);
    desktop.addEventListener('change', cancelPress);
    return () => {
      window.clearTimeout(press.current?.timer);
      press.current = null;
      window.removeEventListener('pagehide', cancelPress);
      window.removeEventListener('blur', cancelPress);
      document.removeEventListener('visibilitychange', cancelPress);
      document.removeEventListener('keydown', cancelOnEscape);
      desktop.removeEventListener('change', cancelPress);
    };
  }, []);

  function shortcutAt(x: number, y: number) {
    const target = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-hobby-shortcut]');
    return target && panel.current?.contains(target) ? target.dataset.hobbyShortcut : undefined;
  }

  function start(event: ReactPointerEvent<HTMLAnchorElement>) {
    if (press.current || !event.isPrimary || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    skipClick.current = false;
    const { pointerId, clientX, clientY } = event;
    press.current = {
      pointerId, x: clientX, y: clientY, opened: false,
      timer: window.setTimeout(() => {
        if (press.current?.pointerId !== pointerId) return;
        press.current.opened = true;
        skipClick.current = true;
        setOpen(true);
      }, 450),
    };
    event.currentTarget.setPointerCapture(pointerId);
  }

  function finish(event: ReactPointerEvent<HTMLAnchorElement>, released: boolean) {
    const current = press.current;
    if (current?.pointerId !== event.pointerId) return;
    window.clearTimeout(current.timer);
    press.current = null;
    if (!released || current.opened) skipClick.current = true;
    setOpen(false);
    setPointed(undefined);
    const destination = released && current.opened ? shortcutAt(event.clientX, event.clientY) : undefined;
    if (destination) router.push(pageHref(destination));
  }

  const hovered = hobbyShortcuts.find(hobby => hobby.id === pointed);
  return <>
    <Link className="hub-mobile-hobby" href="/hobbies/" draggable={false}
      aria-current={section === 'hobbies' ? 'page' : activeHobby ? 'location' : undefined}
      aria-expanded={open} aria-controls={open ? 'hub-hobby-shortcuts' : undefined}
      onContextMenu={event => event.preventDefault()}
      onClick={event => {
        if (event.detail !== 0 && skipClick.current) event.preventDefault();
        skipClick.current = false;
      }}
      onPointerDown={start}
      onPointerMove={event => {
        const current = press.current;
        if (current?.pointerId !== event.pointerId) return;
        if (current.opened) setPointed(shortcutAt(event.clientX, event.clientY));
        else if (Math.hypot(event.clientX - current.x, event.clientY - current.y) > 10) finish(event, false);
      }}
      onPointerUp={event => finish(event, true)}
      onPointerCancel={event => finish(event, false)}
      onLostPointerCapture={event => finish(event, false)}>
      <Layers3 size={20} aria-hidden="true"/><span>취미</span>
    </Link>
    {open && <>
      <div className="hub-hobby-dim" aria-hidden="true"/>
      <div ref={panel} id="hub-hobby-shortcuts" className="hub-hobby-shortcuts" role="group" aria-label="취미 빠른 이동">
        <div className="hub-hobby-shortcut-heading"><strong>{hovered?.label ?? '취미 빠른 이동'}</strong><span>{hovered ? '손을 떼면 이동' : '위로 밀어 선택'}</span></div>
        <div className="hub-hobby-shortcut-row">
          {hobbyShortcuts.map(({id, label, icon: Icon}) => <span key={id} className="hub-hobby-shortcut"
            data-hobby-shortcut={id} data-pointed={pointed === id || undefined}
            aria-current={section === id ? 'page' : activeHobby === id ? 'location' : undefined}>
            <Icon size={18} aria-hidden="true"/>{label}
          </span>)}
        </div>
      </div>
    </>}
  </>;
}

export default function HubNavigation({
  section, hasNotifications, notificationOpen, onSearch, onNotifications, onQuickAdd,
}: {
  section: string; hasNotifications: boolean; notificationOpen: boolean;
  onSearch: () => void; onNotifications: () => void;
  onQuickAdd?: () => void;
}) {
  const [more, setMore] = useState(false);
  const active = hobbyOf(section) ? 'hobbies' : section;
  const utilityActive = utilityPages.some(page => page.id === section);
  useEffect(() => {
    if (!more) return;
    const desktop = window.matchMedia('(min-width: 761px)');
    const closeOnDesktop = () => { if (desktop.matches) setMore(false); };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [more]);
  return <>
    <header className="hub-header">
      <div className="hub-header-inner">
        <Link href="/" className="hub-wordmark" aria-label="WOONG HUB"><span className="hub-brand-mark"><span className="journal-icon journal-brand-icon" aria-hidden="true"/></span><span className="hub-brand-name">WOONG HUB</span></Link>
        <div className="hub-header-actions">
          <button type="button" className="hub-search-trigger" aria-label="내 공간 검색" onClick={onSearch}><span className="journal-icon journal-search-icon" aria-hidden="true"/><span className="hub-search-label">검색</span><kbd>Ctrl K</kbd></button>
          <button type="button" className="hub-round-button notification-button" aria-label="알림 보기" aria-expanded={notificationOpen} onClick={onNotifications}><Bell size={18}/>{hasNotifications && <i/>}</button>
          {onQuickAdd && <button type="button" className="button primary journal-quick-add" aria-haspopup="dialog" aria-label="추가" onClick={event=>{event.currentTarget.focus({preventScroll:true});onQuickAdd();}}><span className="journal-icon journal-plus-icon" aria-hidden="true"/><span className="journal-quick-add-label">추가</span></button>}
        </div>
      </div>
    </header>
    <DesktopRail section={section}/>
    <nav className="hub-bottom-nav" aria-label="모바일 주 메뉴">
      {mobilePages.map(({ id, label, icon: Icon }) => id === 'hobbies' ? <MobileHobbyLink key={`hobbies-${section}`} section={section}/> : (
        <Link key={id} href={pageHref(id)} aria-current={active === id ? section === id ? 'page' : 'location' : undefined}><Icon size={20} aria-hidden="true"/><span>{label}</span></Link>
      ))}
      <button type="button" className="hub-more-trigger" aria-haspopup="dialog" aria-expanded={more}
        data-active={utilityActive || section === libraryPage.id || undefined} onClick={() => setMore(true)}>
        <Ellipsis size={20} aria-hidden="true"/><span>더보기</span>
      </button>
    </nav>
    {more && <Dialog title="더보기" onClose={() => setMore(false)} className="hub-more-dialog" focusField={false}>
      <nav aria-label="더보기 메뉴">{morePages.map(({ id, label, icon: Icon }) => <Link key={id} href={pageHref(id)} aria-current={section === id ? 'page' : undefined} onClick={() => setMore(false)}>
        <Icon size={19} aria-hidden="true"/><span>{label}</span><ArrowUpRight size={15} aria-hidden="true"/>
      </Link>)}</nav>
    </Dialog>}
  </>;
}
