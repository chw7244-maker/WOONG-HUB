'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowDownWideNarrow, ArrowUpRight, Bell, Check, Gamepad2, Headphones, Heart, ImagePlus, Link2, Monitor, Package, Plus, RefreshCw, Shirt, Sofa, Trash2, X, type LucideIcon } from 'lucide-react';
import Dialog from './dialog';
import {
  dropPercent, kstDay, manwon, priceSourceLabels, priceStats, reachedTarget, shortDay, wishCategories, wishStatusLabels, wishStatuses, won,
  type PricePoint, type WishInput, type WishItem, type WishStatus, type WishSync,
} from '@/lib/wishlist';

type Sort = 'recent' | 'low' | 'drop';
const sortLabels: Record<Sort, string> = { recent: '최근 담은 순', low: '가격 낮은 순', drop: '많이 내린 순' };
const categoryIcons: Record<string, LucideIcon> = { 오디오: Headphones, 게임: Gamepad2, 전자기기: Monitor, 패션: Shirt, 생활: Sofa };
const errorLabels: Record<string, string> = { blocked: '쇼핑몰이 자동 확인을 막았어요', unavailable: '쇼핑몰이 응답하지 않았어요', no_price: '페이지에서 가격을 찾지 못했어요', not_a_page: '상품 페이지가 아니에요', no_link: '링크가 없어서 자동으로 확인할 수 없어요' };

const api = async <T,>(path: string, init?: RequestInit & { json?: unknown }) => {
  const response = await fetch(path, {
    ...init, credentials: 'same-origin',
    headers: init?.json !== undefined ? { 'Content-Type': 'application/json' } : init?.headers,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error ?? 'request_failed');
  return body as T;
};
const pictureOf = (item: WishItem) => item.hasImage ? `/api/wishlist/image?id=${encodeURIComponent(item.id)}&v=${encodeURIComponent(item.updatedAt)}` : item.imageUrl;
const timeLabel = (iso: string) => {
  if (!iso) return '';
  const date = new Date(iso), day = kstDay(date), time = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
  return `${day === kstDay() ? '오늘' : shortDay(day)} ${time}`;
};

function Picture({ item, large = false }: { item: Pick<WishItem, 'id' | 'hasImage' | 'imageUrl' | 'updatedAt' | 'category' | 'title'>; large?: boolean }) {
  const [broken, setBroken] = useState(false);
  const src = pictureOf(item as WishItem);
  const Icon = categoryIcons[item.category] ?? Package;
  useEffect(() => setBroken(false), [src]);
  return src && !broken
    ? <img src={src} alt="" loading={large ? 'eager' : 'lazy'} referrerPolicy="no-referrer" onError={() => setBroken(true)}/>
    : <span className="wish-picture-empty" aria-hidden="true"><Icon size={large ? 56 : 40} strokeWidth={1.4}/></span>;
}

function Card({ item, onOpen, onFavorite }: { item: WishItem; onOpen: () => void; onFavorite: () => void }) {
  const drop = dropPercent(item);
  const isLow = item.price !== null && item.low90 !== null && item.price <= item.low90 && item.previousPrice !== null && !drop;
  return <article className={`wish-item${item.status === 'done' ? ' bought' : ''}`}>
    <button type="button" className="wish-item-open" onClick={onOpen} aria-label={`${item.title} 자세히 보기`}>
      <span className="wish-img">
        <Picture item={item}/>
        {drop ? <span className="wish-badge drop">▼ {drop}%</span> : reachedTarget(item) ? <span className="wish-badge target">목표 가격</span> : null}
        {(drop || isLow) && item.low90 !== null && item.price !== null && item.price <= item.low90 && <span className="wish-low">석 달 최저</span>}
      </span>
      <strong>{item.title}</strong>
      <span className="wish-shop">{item.shop || '쇼핑몰 없음'}</span>
      <span className="wish-price">
        {item.price !== null ? <b>{won(item.price)}원</b> : <b className="none">가격 없음</b>}
        {item.previousPrice !== null && item.price !== null && item.previousPrice > item.price && <s>{won(item.previousPrice)}</s>}
        {item.targetPrice !== null && !drop && item.status !== 'done' && <em>목표 {won(item.targetPrice)}</em>}
      </span>
      <span className={`wish-state ${item.status}`}>{item.status === 'done' && item.boughtAt ? `${shortDay(kstDay(new Date(item.boughtAt)))} 샀어요` : wishStatusLabels[item.status]}</span>
    </button>
    <button type="button" className="wish-heart" aria-pressed={item.favorite} aria-label={item.favorite ? `${item.title} 하트 빼기` : `${item.title} 하트 누르기`} onClick={onFavorite}>
      <Heart size={15} fill={item.favorite ? 'currentColor' : 'none'} aria-hidden="true"/>
    </button>
  </article>;
}

export default function WishlistHub({ onAlerts }: { onAlerts?: (items: WishItem[]) => void }) {
  const [items, setItems] = useState<WishItem[] | null>(null);
  const [sync, setSync] = useState<WishSync | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<WishStatus | 'all'>('all');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<{ draft: WishInput; fromPage: boolean; note?: string; isNew: boolean } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const sortMenu = useRef<HTMLDetailsElement>(null);

  const accept = useCallback((list: WishItem[]) => { setItems(list); onAlerts?.(list); }, [onAlerts]);
  const load = useCallback(async () => {
    try { const body = await api<{ items: WishItem[]; sync: WishSync }>('/api/wishlist'); accept(body.items); setSync(body.sync); setError(''); }
    catch { setError('관심 상품을 불러오지 못했어요.'); }
  }, [accept]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 3500); return () => clearTimeout(timer); }, [toast]);
  // The daily check runs in the background after the first load; read the list again once it has had time.
  useEffect(() => { if (!sync?.running) return; const timer = setTimeout(() => void load(), 25000); return () => clearTimeout(timer); }, [sync?.running, load]);

  const all = items ?? [];
  const categories = useMemo(() => [...new Set([...wishCategories, ...all.map(item => item.category).filter(Boolean)])], [all]);
  const byCategory = category ? all.filter(item => item.category === category) : all;
  const counts = Object.fromEntries(wishStatuses.map(s => [s, byCategory.filter(item => item.status === s).length])) as Record<WishStatus, number>;
  const shown = byCategory.filter(item => status === 'all' || item.status === status).sort((a, b) => {
    if (sort === 'low') return (a.price ?? Infinity) - (b.price ?? Infinity);
    if (sort === 'drop') return (dropPercent(b) ?? 0) - (dropPercent(a) ?? 0) || b.createdAt.localeCompare(a.createdAt);
    return b.createdAt.localeCompare(a.createdAt);
  });
  const toBuy = all.filter(item => item.status === 'buy');
  const toBuyTotal = toBuy.reduce((sum, item) => sum + (item.price ?? 0), 0);
  const dropped = all.filter(item => item.status !== 'done' && dropPercent(item));
  const droppedTotal = dropped.reduce((sum, item) => sum + ((item.previousPrice ?? 0) - (item.price ?? 0)), 0);
  const closestTarget = all.filter(item => item.status !== 'done' && item.targetPrice !== null && item.price !== null && item.price > item.targetPrice)
    .sort((a, b) => (a.price! - a.targetPrice!) - (b.price! - b.targetPrice!))[0];
  const year = kstDay().slice(0, 4);
  const bought = all.filter(item => item.status === 'done' && item.boughtAt && kstDay(new Date(item.boughtAt)).startsWith(year));
  const catCount = (c: string) => all.filter(item => item.category === c).length;

  const blank = (over: Partial<WishInput> = {}): WishInput => ({ id: crypto.randomUUID(), title: '', url: '', shop: '', category: category || wishCategories[0], status: 'want', favorite: false, targetPrice: null, memo: '', price: null, imageUrl: '', ...over });
  async function importLink(event?: FormEvent) {
    event?.preventDefault();
    const url = link.trim();
    if (!url) { setEditor({ draft: blank(), fromPage: false, isNew: true }); return; }
    setBusy(true);
    try {
      const found = await api<{ title?: string; image?: string; price?: number | null; shop?: string; error?: string }>('/api/wishlist/preview', { method: 'POST', json: { url } });
      setEditor({
        draft: blank({ url, title: found.title ?? '', imageUrl: found.image ?? '', price: found.price ?? null, shop: found.shop ?? '' }),
        fromPage: !!found.price, isNew: true,
        note: found.error ? `${errorLabels[found.error] ?? '쇼핑몰 정보를 읽지 못했어요'}. 이름과 가격을 직접 적어 주세요.` : found.price ? '링크에서 가져왔어요' : '가격은 직접 적어 주세요',
      });
      setLink('');
    } catch (e) {
      setToast(e instanceof Error && e.message === 'invalid_url' ? 'http:// 또는 https:// 로 시작하는 상품 링크를 넣어 주세요.' : '링크를 읽지 못했어요. 다시 시도해 주세요.');
    } finally { setBusy(false); }
  }
  async function save(draft: WishInput, fromPage: boolean, file?: Blob | null) {
    const body = await api<{ items: WishItem[] }>('/api/wishlist/item', { method: 'PUT', json: { item: draft, priceFromPage: fromPage } });
    if (file) {
      await fetch(`/api/wishlist/image?id=${encodeURIComponent(draft.id)}`, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': file.type }, body: file });
      await load();
    } else accept(body.items);
  }
  async function patch(item: WishItem, change: Partial<WishInput>, message?: string) {
    const draft: WishInput = { id: item.id, title: item.title, url: item.url, shop: item.shop, category: item.category, status: item.status, favorite: item.favorite, targetPrice: item.targetPrice, memo: item.memo, price: item.price, imageUrl: item.imageUrl, ...change };
    setItems(list => list?.map(other => other.id === item.id ? { ...other, ...change } : other) ?? list);
    try { await save(draft, false); if (message) setToast(message); } catch { setToast('저장하지 못했어요.'); void load(); }
  }
  const opened = all.find(item => item.id === openId) ?? null;

  return <div className="wish">
    <aside className="wish-side">
      <form className="wish-card wish-capture" onSubmit={importLink} aria-label="링크로 담기">
        <h2>링크로 담기</h2>
        <label className="wish-link"><Link2 size={16} aria-hidden="true"/><span className="sr-only">상품 링크</span>
          <input type="url" inputMode="url" placeholder="상품 링크를 붙여 넣어요" value={link} maxLength={2000} onChange={event => setLink(event.target.value)}/></label>
        <div className="wish-go">
          <button type="button" className="wish-pill ghost" onClick={() => setEditor({ draft: blank(), fromPage: false, isNew: true })}>직접 적기</button>
          <button type="submit" className="wish-pill primary" disabled={busy}>{busy ? '읽는 중…' : '가져오기'}</button>
        </div>
        <p className="wish-hint">쇼핑몰 링크를 넣으면 이름·사진·가격을 채워요. 못 가져온 칸은 직접 적어요.</p>
      </form>
      <section className="wish-card wish-sum" aria-label="살 거예요 합계">
        <h2>살 거예요</h2>
        <div className="big">{won(toBuyTotal)}<small>원</small></div>
        <p>{toBuy.length}개 · 지금 가격 기준</p>
        <ul>
          <li>가격 내려감<b>{dropped.length ? `${dropped.length}개 · ${won(droppedTotal)}원 ↓` : '없음'}</b></li>
          {closestTarget && <li>목표 가격까지<b>{won(closestTarget.price! - closestTarget.targetPrice!)}원</b></li>}
          <li>올해 산 것<b>{bought.length}개 · {won(bought.reduce((sum, item) => sum + (item.price ?? 0), 0))}원</b></li>
          <li>가격 확인<b>{sync?.running ? '확인하는 중' : sync?.lastRunAt ? `하루 한 번 · ${timeLabel(sync.lastRunAt)}` : '하루 한 번'}</b></li>
        </ul>
      </section>
      <nav className="wish-card wish-cats" aria-label="분류">
        <button type="button" aria-pressed={!category} onClick={() => setCategory('')}><span>전체</span><span>{all.length}</span></button>
        {categories.map(c => <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(category === c ? '' : c)}><span>{c}</span><span>{catCount(c)}</span></button>)}
      </nav>
    </aside>
    <section className="wish-main" aria-label="관심 상품 목록">
      <div className="wish-bar">
        <div className="glass-segment" role="group" aria-label="상태">
          <button type="button" className={status === 'all' ? 'selected' : ''} aria-pressed={status === 'all'} onClick={() => setStatus('all')}>전체 <span>{byCategory.length}</span></button>
          {wishStatuses.map(s => <button key={s} type="button" className={status === s ? 'selected' : ''} aria-pressed={status === s} onClick={() => setStatus(s)}>{wishStatusLabels[s]} <span>{counts[s]}</span></button>)}
        </div>
        <div className="wish-tools">
          <details ref={sortMenu} className="wish-sort">
            <summary aria-label={`정렬: ${sortLabels[sort]}`} title={sortLabels[sort]}><ArrowDownWideNarrow size={17} aria-hidden="true"/></summary>
            <div className="wish-sort-panel">{(Object.keys(sortLabels) as Sort[]).map(s => <button key={s} type="button" aria-pressed={sort === s} onClick={() => { setSort(s); if (sortMenu.current) sortMenu.current.open = false; }}>{sortLabels[s]}{sort === s && <Check size={14} aria-hidden="true"/>}</button>)}</div>
          </details>
          <button type="button" className="add" aria-label="관심 상품 담기" onClick={() => setEditor({ draft: blank(), fromPage: false, isNew: true })}><Plus size={18} aria-hidden="true"/></button>
        </div>
      </div>
      <div className="wish-cat-strip" role="group" aria-label="분류">
        <button type="button" aria-pressed={!category} onClick={() => setCategory('')}>전체 {all.length}</button>
        {categories.filter(c => catCount(c)).map(c => <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(category === c ? '' : c)}>{c} {catCount(c)}</button>)}
      </div>
      {error && <div className="wish-empty"><p>{error}</p><button type="button" className="wish-pill ghost" onClick={() => void load()}>다시 불러오기</button></div>}
      {!error && items === null && <div className="wish-empty"><p>관심 상품을 불러오고 있어요.</p></div>}
      {!error && items !== null && !shown.length && <div className="wish-empty"><h2>{all.length ? '여기에 맞는 상품이 없어요' : '아직 담은 상품이 없어요'}</h2><p>{all.length ? '다른 상태나 분류를 골라 보세요.' : '쇼핑몰 링크를 붙여 넣거나 + 버튼으로 사고 싶은 상품을 담아 보세요.'}</p></div>}
      {shown.length > 0 && <div className="wish-grid">{shown.map(item => <Card key={item.id} item={item} onOpen={() => setOpenId(item.id)} onFavorite={() => void patch(item, { favorite: !item.favorite })}/>)}</div>}
    </section>
    {editor && <WishEditor key={editor.draft.id} {...editor} categories={categories} onClose={() => setEditor(null)}
      onSave={async (draft, fromPage, file) => { await save(draft, fromPage, file); setEditor(null); setToast(editor.isNew ? '관심 상품에 담았어요.' : '고쳤어요.'); }}/>}
    {opened && !editor && <WishDetail item={opened} onClose={() => setOpenId(null)} onPatch={(change, message) => void patch(opened, change, message)}
      onEdit={() => setEditor({ draft: { id: opened.id, title: opened.title, url: opened.url, shop: opened.shop, category: opened.category, status: opened.status, favorite: opened.favorite, targetPrice: opened.targetPrice, memo: opened.memo, price: opened.price, imageUrl: opened.imageUrl }, fromPage: false, isNew: false })}
      onChecked={list => accept(list)} onDelete={async () => {
        try { accept((await api<{ items: WishItem[] }>(`/api/wishlist/item?id=${encodeURIComponent(opened.id)}`, { method: 'DELETE' })).items); setOpenId(null); setToast('관심 상품에서 뺐어요.'); }
        catch { setToast('지우지 못했어요.'); }
      }}/>}
    {toast && <div className="toast"><Check size={16} aria-hidden="true"/><span role="status">{toast}</span><button type="button" className="icon-button" aria-label="알림 닫기" onClick={() => setToast('')}><X size={14}/></button></div>}
  </div>;
}

/** Shrinks a picture chosen on the device to at most 1000px on the long side, as JPEG. */
async function shrinkPicture(file: File): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; });
    const scale = Math.min(1, 1000 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale); canvas.height = Math.round(image.naturalHeight * scale);
    const context = canvas.getContext('2d'); if (!context) return null;
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.86));
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

const priceText = (value: number | null) => value === null ? '' : won(value);
const readPrice = (value: string) => { const digits = value.replace(/[^\d]/g, ''); return digits ? Math.min(Number(digits), 1_000_000_000) : null; };

function WishEditor({ draft: initial, fromPage, note, isNew, categories, onClose, onSave }: {
  draft: WishInput; fromPage: boolean; note?: string; isNew: boolean; categories: string[]; onClose: () => void; onSave: (draft: WishInput, fromPage: boolean, file?: Blob | null) => Promise<void>;
}) {
  const [draft, setDraft] = useState(initial);
  const [priceTouched, setPriceTouched] = useState(false);
  const [file, setFile] = useState<Blob | null>(null);
  const [preview, setPreview] = useState('');
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const set = (change: Partial<WishInput>) => setDraft(value => ({ ...value, ...change }));
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  async function pick(chosen?: File) {
    if (!chosen) return;
    const small = await shrinkPicture(chosen);
    if (!small || small.size > 1024 * 1024) { setError('사진을 읽지 못했어요. 다른 사진을 골라 주세요.'); return; }
    setFile(small); setPreview(URL.createObjectURL(small)); setError('');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.title.trim()) { setError('상품 이름을 적어 주세요.'); return; }
    setSaving(true);
    try { await onSave({ ...draft, title: draft.title.trim(), category: draft.category.trim() || '생활' }, fromPage && !priceTouched, file); }
    catch (e) { setError(e instanceof Error && e.message === 'invalid_url' ? '링크는 http:// 또는 https:// 로 시작해야 해요.' : '저장하지 못했어요. 다시 시도해 주세요.'); setSaving(false); }
  }
  const pictureItem = { id: draft.id, hasImage: false, imageUrl: draft.imageUrl, updatedAt: '', category: draft.category, title: draft.title };
  return <Dialog title={isNew ? '관심 상품 담기' : '관심 상품 고치기'} onClose={onClose} className="wish-dialog" focusField={isNew && !draft.title}
    header={<div className="wish-dialog-head"><h2>{isNew ? '관심 상품 담기' : '관심 상품 고치기'}</h2>{note && <small>{note}</small>}<button type="button" className="icon-button" aria-label="창 닫기" onClick={onClose}><X size={19}/></button></div>}>
    <form className="wish-form" onSubmit={submit}>
      <div className="wish-form-side">
        <button type="button" className="wish-img wish-img-pick" onClick={() => fileInput.current?.click()} aria-label="사진 고르기">
          {preview ? <img src={preview} alt=""/> : <Picture item={pictureItem} large/>}
          <span className="wish-img-change"><ImagePlus size={14} aria-hidden="true"/>사진 바꾸기</span>
        </button>
        <input ref={fileInput} type="file" accept="image/*" hidden onChange={event => void pick(event.target.files?.[0])}/>
        <label className="wish-f"><span>링크</span><input type="url" inputMode="url" placeholder="https://" maxLength={2000} value={draft.url} onChange={event => set({ url: event.target.value })}/></label>
        <p className="wish-form-note">사진은 HUB에 따로 보관해요. 쇼핑몰 링크가 바뀌거나 내려가도 사진은 남아요.</p>
      </div>
      <div className="wish-fields">
        <label className="wish-f"><span>이름</span><input required maxLength={200} placeholder="상품 이름" value={draft.title} onChange={event => set({ title: event.target.value })}/></label>
        <div className="wish-row">
          <label className="wish-f"><span>지금 가격</span><input inputMode="numeric" placeholder="모르면 비워 둬요" value={priceText(draft.price)} onChange={event => { setPriceTouched(true); set({ price: readPrice(event.target.value) }); }}/></label>
          <label className="wish-f"><span>목표 가격 (선택)</span><input inputMode="numeric" placeholder="이 값이 되면 알림" value={priceText(draft.targetPrice)} onChange={event => set({ targetPrice: readPrice(event.target.value) })}/></label>
        </div>
        <label className="wish-f"><span>쇼핑몰</span><input maxLength={60} placeholder="예: 쿠팡" value={draft.shop} onChange={event => set({ shop: event.target.value })}/></label>
        <div className="wish-f"><span id="wish-cat-label">분류</span><div className="wish-chips" role="group" aria-labelledby="wish-cat-label">
          {categories.map(c => <button key={c} type="button" aria-pressed={draft.category === c} onClick={() => set({ category: c })}>{c}</button>)}
          {newCategory === null ? <button type="button" aria-label="분류 새로 만들기" onClick={() => setNewCategory('')}>+</button>
            : <input className="wish-chip-input" autoFocus maxLength={20} placeholder="새 분류" value={newCategory} onChange={event => setNewCategory(event.target.value)}
                onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (newCategory.trim()) set({ category: newCategory.trim() }); setNewCategory(null); } }}
                onBlur={() => { if (newCategory.trim()) set({ category: newCategory.trim() }); setNewCategory(null); }}/>}
          {!categories.includes(draft.category) && draft.category && <button type="button" aria-pressed="true">{draft.category}</button>}
        </div></div>
        <div className="wish-f"><span id="wish-status-label">상태</span><div className="wish-chips" role="group" aria-labelledby="wish-status-label">
          {wishStatuses.map(s => <button key={s} type="button" aria-pressed={draft.status === s} onClick={() => set({ status: s })}>{wishStatusLabels[s]}</button>)}
        </div></div>
        <label className="wish-f"><span>메모</span><textarea rows={2} maxLength={2000} placeholder="고를 때 생각할 점" value={draft.memo} onChange={event => set({ memo: event.target.value })}/></label>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="wish-foot"><button type="button" className="wish-pill ghost" onClick={onClose}>취소</button><button type="submit" className="wish-pill primary" disabled={saving}>{saving ? '저장하는 중…' : isNew ? '담기' : '저장'}</button></div>
    </form>
  </Dialog>;
}

type Range = 30 | 90 | 0;
function PriceChart({ points, range }: { points: PricePoint[]; range: Range }) {
  const since = range ? kstDay(new Date(Date.now() - range * 86400000)) : '';
  const before = points.filter(point => point.day < since).at(-1);
  const shown = [...(before && since ? [{ ...before, day: since }] : []), ...points.filter(point => point.day >= since)];
  if (shown.length < 2) return <p className="wd-chart-empty">{points.length ? '가격이 하루치만 있어요. 날마다 확인하면 그래프가 이어져요.' : '아직 가격 기록이 없어요.'}</p>;
  const first = Date.parse(shown[0].day), last = Math.max(Date.parse(kstDay()), Date.parse(shown.at(-1)!.day));
  const prices = shown.map(point => point.price), lowest = Math.min(...prices), highest = Math.max(...prices);
  const step = Math.max(10000, Math.ceil((highest - lowest) / 3 / 10000) * 10000);
  const min = Math.floor(lowest / step) * step - (highest === lowest ? step : 0), max = Math.ceil(highest / step) * step + (highest === lowest ? step : 0);
  const x = (day: string) => (Date.parse(day) - first) / Math.max(1, last - first) * 100;
  const y = (price: number) => (max - price) / Math.max(1, max - min) * 100;
  let line = `M0 ${y(shown[0].price)}`;
  for (const point of shown.slice(1)) line += ` H${x(point.day)} V${y(point.price)}`;
  line += ` H100`;
  const low = shown.reduce((a, b) => b.price < a.price ? b : a), now = shown.at(-1)!;
  const ticks: number[] = []; for (let v = min; v <= max; v += step) ticks.push(v);
  const labels = [shown[0].day, shown[Math.floor(shown.length / 2)].day, kstDay()].filter((day, i, list) => list.indexOf(day) === i);
  return <div className="wd-chart" role="img" aria-label={`가격 기록 그래프. 최저 ${won(low.price)}원(${shortDay(low.day)}), 지금 ${won(now.price)}원.`}>
    <div className="wd-axis">{ticks.map(v => <span key={v} style={{ top: `${y(v)}%` }}>{manwon(v)}</span>)}</div>
    <div className="wd-plot">
      {ticks.map(v => <i key={v} className="wd-grid" style={{ top: `${y(v)}%` }}/>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path d={`${line} V100 H0 Z`} className="wd-area"/>
        <path d={line} className="wd-line" vectorEffect="non-scaling-stroke"/>
      </svg>
      <i className="wd-dot low" style={{ left: `${x(low.day)}%`, top: `${y(low.price)}%` }}/>
      <span className="wd-low-label" style={{ left: `clamp(44px, ${x(low.day)}%, calc(100% - 44px))`, top: `calc(${y(low.price)}% + 12px)` }}>최저 {manwon(low.price)}</span>
      <i className="wd-dot" style={{ left: '100%', top: `${y(now.price)}%` }}/>
    </div>
    <div className="wd-days">{labels.map(day => <span key={day}>{shortDay(day)}</span>)}</div>
  </div>;
}

function WishDetail({ item, onClose, onPatch, onEdit, onChecked, onDelete }: {
  item: WishItem; onClose: () => void; onPatch: (change: Partial<WishInput>, message?: string) => void; onEdit: () => void;
  onChecked: (items: WishItem[]) => void; onDelete: () => void;
}) {
  const [points, setPoints] = useState<PricePoint[] | null>(null);
  const [range, setRange] = useState<Range>(90);
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState('');
  const [allChanges, setAllChanges] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const loadHistory = useCallback(async () => {
    try { setPoints((await api<{ points: PricePoint[] }>(`/api/wishlist/history?id=${encodeURIComponent(item.id)}`)).points); } catch { setPoints([]); }
  }, [item.id]);
  useEffect(() => { void loadHistory(); }, [loadHistory, item.price]);
  const since = range ? kstDay(new Date(Date.now() - range * 86400000)) : '';
  const stats = priceStats(points ?? [], since);
  const changes = priceStats(points ?? []).changes;
  async function checkNow() {
    setChecking(true); setNote('');
    try {
      const body = await api<{ found: boolean; items: WishItem[] }>(`/api/wishlist/check?id=${encodeURIComponent(item.id)}`, { method: 'POST' });
      onChecked(body.items);
      const after = body.items.find(other => other.id === item.id);
      setNote(body.found ? '가격을 확인했어요.' : `${errorLabels[after?.checkError ?? ''] ?? '가격을 찾지 못했어요'}. 가격은 ‘고치기’에서 직접 적을 수 있어요.`);
    } catch { setNote('확인하지 못했어요.'); } finally { setChecking(false); }
  }
  const sinceLow = item.price !== null && stats.low ? item.price - stats.low.price : 0;
  const rangeName = range === 30 ? '한 달' : range === 90 ? '석 달' : '전체 기간';
  return <Dialog title={item.title} onClose={onClose} className="wish-detail" focusField={false}
    header={<div className="wish-dialog-head"><h2 className="sr-only">{item.title}</h2><button type="button" className="icon-button" aria-label="창 닫기" onClick={onClose}><X size={19}/></button></div>}>
    <div className="wd">
      <div className="wd-left">
        <div className="wish-img"><Picture item={item} large/>
          <button type="button" className="wish-heart" aria-pressed={item.favorite} aria-label={item.favorite ? '하트 빼기' : '하트 누르기'} onClick={() => onPatch({ favorite: !item.favorite })}><Heart size={15} fill={item.favorite ? 'currentColor' : 'none'} aria-hidden="true"/></button>
        </div>
        <h2>{item.title}</h2>
        <div className="wd-shop">{[item.shop, `${shortDay(kstDay(new Date(item.createdAt)))} 담음`].filter(Boolean).join(' · ')}</div>
        <div className="wish-chips wd-state" role="group" aria-label="상태">
          {wishStatuses.map(s => <button key={s} type="button" aria-pressed={item.status === s} onClick={() => item.status !== s && onPatch({ status: s }, s === 'done' ? '샀어요로 옮겼어요. 가격 확인은 멈춰요.' : undefined)}>{wishStatusLabels[s]}</button>)}
        </div>
        {item.memo && <div className="wd-memo"><span>메모</span><p>{item.memo}</p></div>}
        <div className="wd-actions">
          {item.url ? <a className="wish-pill primary" href={item.url} target="_blank" rel="noreferrer"><ArrowUpRight size={14} aria-hidden="true"/>쇼핑몰에서 보기</a> : <span className="wish-pill primary disabled">링크 없음</span>}
          <button type="button" className="wish-pill ghost" onClick={onEdit}>고치기</button>
          <button type="button" className="wish-pill ghost icon" aria-label="관심 상품에서 빼기" onClick={() => setConfirmDelete(true)}><Trash2 size={15} aria-hidden="true"/></button>
        </div>
        {confirmDelete && <div className="wd-confirm" role="alert"><p>“{item.title}”과 가격 기록을 지울까요?</p><div><button type="button" className="wish-pill ghost" onClick={() => setConfirmDelete(false)}>취소</button><button type="button" className="wish-pill danger" onClick={onDelete}>지우기</button></div></div>}
      </div>
      <div className="wd-right">
        <div className="wd-now">
          <div><small>지금 가격</small><b>{item.price !== null ? <>{won(item.price)}<em>원</em></> : <span className="none">아직 없음</span>}</b>
            {item.priceSource && <small className="wd-source">{priceSourceLabels[item.priceSource]}</small>}</div>
          <button type="button" className="wd-check" onClick={() => void checkNow()} disabled={checking}><RefreshCw size={14} aria-hidden="true" className={checking ? 'spin' : ''}/>{checking ? '확인하는 중' : item.checkedAt ? `${timeLabel(item.checkedAt)} 확인` : '지금 확인'}</button>
        </div>
        {note && <p className="wd-note" role="status">{note}</p>}
        <div className="wd-stats">
          <div><small>최저</small><b>{stats.low ? `${won(stats.low.price)}원` : '–'}</b><i>{stats.low ? shortDay(stats.low.day) : ''}</i></div>
          <div><small>최고</small><b>{stats.high ? `${won(stats.high.price)}원` : '–'}</b><i>{stats.high ? shortDay(stats.high.day) : ''}</i></div>
          <div><small>평균</small><b>{stats.average !== null ? `${won(stats.average)}원` : '–'}</b><i>{rangeName}</i></div>
          <div className="tg"><small>목표</small><b>{item.targetPrice !== null ? `${won(item.targetPrice)}원` : '없음'}</b><i>{item.targetPrice !== null ? <><Bell size={12} aria-hidden="true"/>{reachedTarget(item) ? '목표에 닿았어요' : '닿으면 알림'}</> : '고치기에서 정해요'}</i></div>
        </div>
        <div className="wd-chart-card">
          <div className="wd-chart-head"><h3>가격 기록</h3>
            <div className="wd-range" role="group" aria-label="기간">{([[30, '1달'], [90, '3달'], [0, '전체']] as [Range, string][]).map(([value, label]) => <button key={label} type="button" aria-pressed={range === value} onClick={() => setRange(value)}>{label}</button>)}</div>
          </div>
          {points === null ? <p className="wd-chart-empty">불러오는 중…</p> : <PriceChart points={points} range={range}/>}
          {stats.low && item.price !== null && points && points.length > 1 && <p className="wd-note">{sinceLow > 0 ? `지금 가격은 ${rangeName} 최저보다 ${won(sinceLow)}원 비싸요.` : `지금이 ${rangeName} 최저 가격이에요.`}</p>}
        </div>
        <div className="wd-log"><h3>바뀐 날</h3>
          {!changes.length && <p className="wd-chart-empty">아직 가격이 바뀐 날이 없어요.</p>}
          {(allChanges ? changes : changes.slice(0, 5)).map(change => <div key={change.day} className={`wd-row ${change.diff < 0 ? 'down' : 'up'}`}>
            <span>{shortDay(change.day)}</span><b>{won(change.price)}원</b><em>{change.diff < 0 ? '▼' : '▲'} {won(Math.abs(change.diff))}{stats.low && change.price === stats.low.price && change.diff < 0 ? ' · 최저' : ''}</em></div>)}
          {changes.length > 5 && <button type="button" className="wd-more" onClick={() => setAllChanges(value => !value)}>{allChanges ? '접기' : `바뀐 날 ${changes.length}개 모두 보기`}</button>}
        </div>
      </div>
    </div>
  </Dialog>;
}
