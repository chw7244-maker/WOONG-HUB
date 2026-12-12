'use client';

import Link from 'next/link';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Clapperboard, Gamepad2, Goal, Headphones, LayoutGrid, Music2, Star } from 'lucide-react';
import { gameDisplayTitle } from '@/lib/games';
import { hobbyCards, type HobbyView } from '@/lib/hobby-library';
import type { Entry } from '@/lib/store';
import { isReadingType, isScreenType } from '@/lib/watch';
import { KmasCredit, NaverCoverCredit, TmdbCredit } from './watch-core';
import { shrinkSavedCover } from '@/lib/cover-shrink';

export const hobbyPages = {
  hobbies: { id: 'hobbies', label: '전체', icon: LayoutGrid },
  watch: { id: 'watch', label: '작품', icon: Clapperboard },
  football: { id: 'football', label: '축구', icon: Goal },
  music: { id: 'music', label: '음악', icon: Music2 },
  games: { id: 'games', label: '게임', icon: Gamepad2 },
  audio: { id: 'audio', label: '오디오', icon: Headphones },
};

/* Service pages keep the corresponding hobby selected. */
export const hobbyShortcuts = (['watch', 'games', 'music', 'audio', 'football'] as const).map(id => hobbyPages[id]);

export function hobbyOf(section: string) {
  if (section === 'spotify' || section === 'local') return 'music';
  if (section === 'steam' || section === 'xbox') return 'games';
  return Object.hasOwn(hobbyPages, section) ? section : null;
}

const views: { id: HobbyView; label: string; empty: string }[] = [
  { id: 'all', label: '전체', empty: '게임, 작품 또는 음악을 추가하면 여기에 모아 볼 수 있어요.' },
  { id: 'active', label: '진행 중', empty: '플레이 중인 게임이나 감상·독서 중인 작품이 없어요.' },
  { id: 'favorites', label: '즐겨찾기', empty: '표지 오른쪽 위 별을 눌러 즐겨찾기에 담을 수 있어요.' },
];
const shelf = 12;
type Card = ReturnType<typeof hobbyCards>[number];
const coverOf = (card: Card) => card.poster || card.artwork;
const kindLabel = (card: Card) => card.source.replace(/^작품 · /, '');
const isDone = (entry: Entry) => entry.watch?.status === 'completed' || entry.status === '완료';

export default function HobbyLibrary({ entries, favoriteIds, onFavorite, onOpen, match, setup }: {
  entries: Entry[]; favoriteIds?: string[]; onFavorite: (id: string) => void; onOpen: (entry: Entry) => void; match: ReactNode; setup?: Entry;
}) {
  const [view, setView] = useState(views[0]);
  const [limit, setLimit] = useState(shelf);
  const rail = useRef<HTMLUListElement>(null);
  const favorites = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const all = useMemo(() => hobbyCards(entries, 'all', favorites), [entries, favorites]);
  const active = useMemo(() => all.filter(card => card.active), [all]);
  const cards = useMemo(() => view.id === 'all' ? all : view.id === 'active' ? active : hobbyCards(entries, 'favorites', favorites), [all, active, entries, view.id, favorites]);
  const counts = useMemo(() => {
    const count = (kind: string) => entries.filter(entry => entry.kind === kind).length;
    return { watch: count('watch'), games: count('games'), music: count('music'), audio: count('audio'), football: undefined } as Record<string, number | undefined>;
  }, [entries]);
  const viewCount = (id: HobbyView) => id === 'all' ? all.length : id === 'active' ? active.length : all.filter(card => favorites.has(card.entry.id)).length;
  const shown = cards.slice(0, limit);
  const hero = active.find(coverOf) ?? active[0] ?? all.find(coverOf) ?? all[0];
  const next = active.filter(card => card !== hero).slice(0, 3);
  const renderCard = (card: Card) => <HobbyCoverCard key={card.entry.id} card={card} favorite={favorites.has(card.entry.id)} onFavorite={onFavorite} onOpen={onOpen}/>;
  const scrollRail = (direction: number) => rail.current?.scrollBy({ left: direction * rail.current.clientWidth * .8, behavior: 'smooth' });

  return <>
    <div className="page-heading section-heading hobby-library-heading"><h1>취미 라이브러리</h1></div>
    <section className="hobby-library" aria-labelledby="hobby-collection-title">
      <nav className="hobby-destinations" aria-label="취미 분야">
        {hobbyShortcuts.map(({id, label, icon: Icon}) =>
          <Link key={id} href={`/${id}/`}><Icon size={18} aria-hidden="true"/><span>{label}</span>
            {counts[id] !== undefined && <em aria-label={`${counts[id]}개`}>{counts[id]}</em>}</Link>)}
      </nav>
      <div className="hobby-home-top">
        {hero ? <HobbyHero card={hero} next={next} favorite={favorites.has(hero.entry.id)} onFavorite={onFavorite} onOpen={onOpen}/>
          : <div className="hobby-hero hobby-hero-empty"><div className="hobby-hero-copy"><small>시작하기</small><h2>첫 기록을 추가해 보세요</h2>
            <p>위에서 작품, 게임, 음악을 열고 기록을 남기면 여기에 이어서 볼 것이 떠요.</p></div></div>}
        <div className="hobby-home-side">
          {match}
          {setup ? <button type="button" className="hobby-library-note" onClick={() => onOpen(setup)}>
            <span>고정한 청음 조합</span><strong>{setup.title}</strong>
            {setup.audio?.type === 'setup' && <small>장비 {setup.audio.deviceIds.length}개</small>}
          </button> : <Link href="/audio/" className="hobby-library-note"><span>청음 조합</span><strong>고정한 조합 없음</strong><small>오디오에서 조합 고르기</small></Link>}
          <dl className="hobby-home-stats">
            <div><dt>진행 중</dt><dd>{active.length}</dd></div>
            <div><dt>완료</dt><dd>{all.filter(card => isDone(card.entry)).length}</dd></div>
            <div><dt>전체 기록</dt><dd>{all.length}</dd></div>
          </dl>
        </div>
      </div>
      {active.length > 1 && <section className="hobby-home-shelf" aria-labelledby="hobby-active-title">
        <div className="hobby-home-head"><h2 id="hobby-active-title">진행 중</h2>
          <span className="hobby-home-arrows">
            <button type="button" className="icon-button" aria-label="이전 기록" onClick={() => scrollRail(-1)}><ChevronLeft size={18} aria-hidden="true"/></button>
            <button type="button" className="icon-button" aria-label="다음 기록" onClick={() => scrollRail(1)}><ChevronRight size={18} aria-hidden="true"/></button>
          </span></div>
        <ul ref={rail} className="hobby-cover-grid hobby-cover-rail">{active.filter(card => card !== hero).map(renderCard)}</ul>
      </section>}
      <div className="hobby-library-label">
        <h2 id="hobby-collection-title">내 컬렉션</h2>
        <div className="hobby-library-views glass-segment" role="group" aria-label="컬렉션 보기">
          {views.map(option => <button type="button" key={option.id} aria-pressed={view.id === option.id} className={view.id === option.id ? 'selected' : undefined} onClick={() => {
            if (view.id === option.id) return;
            setView(option);
            setLimit(shelf);
          }}>{option.label} <span>{viewCount(option.id)}</span></button>)}
        </div>
        <span className="hobby-library-sort">최근 활동순</span>
        <span className="sr-only" role="status">{cards.length}개</span>
      </div>
      {cards.length ? <ul className="hobby-cover-grid">{shown.map(renderCard)}</ul>
        : <p className="hobby-library-empty">{view.id === views[0].id ? '위에서 작품, 게임, 음악을 열고 첫 기록을 추가해 보세요.' : view.empty}</p>}
      {cards.length > limit && <button className="button secondary hobby-library-more" type="button" onClick={() => setLimit(limit + shelf)}>기록 더 보기</button>}
      {[...shown, hero, ...next, ...active].some(card => card?.poster && card.entry.watch && isScreenType(card.entry.watch.type) && !card.entry.watch.catalog?.source) && <TmdbCredit/>}
      {[...shown, hero, ...active].some(card => card?.entry.watch?.webtoonCover?.source === 'kmas') && <KmasCredit/>}
      {[...shown, hero, ...active].some(card => card?.entry.watch?.webtoonCover?.source === 'naver') && <NaverCoverCredit/>}
    </section>
  </>;
}

function CardLink({ card, onOpen, className, children }: { card: Card; onOpen: (entry: Entry) => void; className: string; children: ReactNode }) {
  return card.href ? <Link className={className} href={card.href}>{children}</Link>
    : <button type="button" className={className} onClick={() => onOpen(card.entry)}>{children}</button>;
}

function HobbyHero({ card, next, favorite, onFavorite, onOpen }: {
  card: Card; next: Card[]; favorite: boolean; onFavorite: (id: string) => void; onOpen: (entry: Entry) => void;
}) {
  const image = coverOf(card);
  const [failed, setFailed] = useState('');
  const shown = image && image !== failed ? image : '';
  const title = card.entry.kind === 'games' ? gameDisplayTitle(card.entry.title) : card.entry.title;
  return <article className="hobby-hero" aria-labelledby="hobby-hero-title" data-kind={card.entry.kind}>
    {shown && <img className="hobby-hero-backdrop" src={shown} alt="" aria-hidden="true" referrerPolicy="no-referrer"/>}
    <span className="hobby-hero-cover hobby-cover-art" data-kind={card.entry.kind} data-fit={card.poster ? undefined : 'contain'} aria-hidden="true">
      <KindIcon entry={card.entry} size={40}/>
      {shown && <img src={shown} alt="" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(image)}/>}
    </span>
    <div className="hobby-hero-copy">
      <small>{card.active ? '이어서' : '최근 기록'} · {kindLabel(card)}</small>
      <h2 id="hobby-hero-title">{title}</h2>
      {card.status && <p>{card.status}</p>}
      <div className="hobby-hero-actions">
        <CardLink card={card} onOpen={onOpen} className="hobby-hero-open">열기</CardLink>
        <button type="button" className="hobby-hero-favorite" aria-label={`${card.entry.title} 즐겨찾기`} aria-pressed={favorite} onClick={() => onFavorite(card.entry.id)}>
          <Star size={18} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true"/>
        </button>
      </div>
    </div>
    {next.length > 0 && <div className="hobby-hero-next">
      <h3>다음으로 이어서</h3>
      <ul>{next.map(item => <li key={item.entry.id}><CardLink card={item} onOpen={onOpen} className="hobby-hero-next-item">
        <span className="hobby-cover-art" data-kind={item.entry.kind} data-fit={item.poster ? undefined : 'contain'} aria-hidden="true">
          <KindIcon entry={item.entry} size={18}/>{coverOf(item) && <img src={coverOf(item)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"/>}
        </span>
        <span><strong>{item.entry.kind === 'games' ? gameDisplayTitle(item.entry.title) : item.entry.title}</strong><small>{[kindLabel(item), item.status].filter(Boolean).join(' · ')}</small></span>
      </CardLink></li>)}</ul>
    </div>}
  </article>;
}

function KindIcon({ entry, size }: { entry: Entry; size: number }) {
  const Icon = entry.kind === 'games' ? Gamepad2 : entry.kind === 'music' ? Music2
    : entry.watch && isReadingType(entry.watch.type) ? BookOpen : Clapperboard;
  return <Icon size={size} strokeWidth={1.4}/>;
}

function HobbyCoverCard({ card, favorite, onFavorite, onOpen }: {
  card: Card; favorite: boolean; onFavorite: (id: string) => void; onOpen: (entry: Entry) => void;
}) {
  const { entry } = card;
  const image = card.poster || card.artwork;
  const [failedImage, setFailedImage] = useState('');
  const contents = <>
    <span className="hobby-cover-art" data-kind={entry.kind} data-fit={card.poster ? undefined : 'contain'} aria-hidden="true">
      <KindIcon entry={entry} size={34}/>
      {image && image !== failedImage && <img src={image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
        onLoad={event => shrinkSavedCover(event.currentTarget, image)} onError={() => setFailedImage(image)}/>}
    </span>
    <span className="hobby-cover-copy"><small>{card.source}</small><strong>{entry.kind === 'games' ? gameDisplayTitle(entry.title) : entry.title}</strong>{card.status && <span>{card.status}</span>}</span>
  </>;
  return <li className="hobby-cover-card">
    {card.href ? <Link className="hobby-cover-action" href={card.href}>{contents}</Link>
      : <button type="button" className="hobby-cover-action" onClick={() => onOpen(entry)}>{contents}</button>}
    <button type="button" className="hobby-cover-favorite icon-button" aria-label={`${entry.title} 즐겨찾기`} aria-pressed={favorite} onClick={() => onFavorite(entry.id)}>
      <Star size={17} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true"/>
    </button>
  </li>;
}
