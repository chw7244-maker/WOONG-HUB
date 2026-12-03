'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Ellipsis, List, X } from 'lucide-react';
import { briefingCsvLimit, briefingEndpoint, parseBriefingCsv, seoulDay, type Briefing, type BriefingResponse } from '@/lib/briefing-csv';

const labels = { games:'게임', 'audio-music':'오디오', music:'음악' } as const;
const regions: Record<string,string> = { KR:'한국', JP:'일본', GLOBAL:'글로벌' };

function BriefingStory({ item }: { item: Briefing['items'][number] }) {
  return <details className="briefing-story">
    <summary><span>{labels[item.category]}</span><strong>{item.title}</strong><ChevronRight size={15} aria-hidden="true"/></summary>
    <div className="briefing-story-body">
      <p>{item.summary}</p>
      {item.why && <p className="muted">{item.why}</p>}
      <div className="briefing-meta"><time dateTime={item.eventDate}>{item.eventDate}</time>{item.status === 'upcoming' ? ' 예정' : ' 소식'}
        {regions[item.region] ? ' · ' + regions[item.region] : ''}{item.sourceDate ? ' · 원문 ' + item.sourceDate : ''}
      </div>
      <a href={item.url} target="_blank" rel="noopener noreferrer">{item.source} 원문</a>
    </div>
  </details>;
}

function BriefingList({ value, preview = false }: { value: Briefing; preview?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const restId = useId();
  const ordered = Object.keys(labels).flatMap(category => value.items.filter(item => item.category === category).sort((a,b) => a.rank - b.rank));
  const featured = preview ? ordered : Object.keys(labels).flatMap(category => ordered.find(item => item.category === category) ?? []);
  const rest = ordered.filter(item => !featured.includes(item));
  return <div className="briefing-list">
    {featured.map(item => <BriefingStory key={item.url} item={item}/>)}
    {rest.length > 0 && <>
      <div id={restId} hidden={!expanded}>{expanded && rest.map(item => <BriefingStory key={item.url} item={item}/>)}</div>
      <button type="button" className="briefing-more" aria-expanded={expanded} aria-controls={restId} onClick={() => setExpanded(!expanded)}>
        {expanded ? '대표 소식만 보기' : `브리핑 ${value.items.length}건 모두 보기`}<ChevronDown size={16} aria-hidden="true"/>
      </button>
    </>}
  </div>;
}

export default function NewsBriefing() {
  const [enabled,setEnabled] = useState(false);
  const [day,setDay] = useState(seoulDay);
  const [published,setPublished] = useState<BriefingResponse|null>(null);
  const [draft,setDraft] = useState<{ csv:string; value:Briefing }|null>(null);
  const [saved,setSaved] = useState('');
  const [readError,setReadError] = useState('');
  const [importError,setImportError] = useState('');
  const [editing,setEditing] = useState(false);
  const [managing,setManaging] = useState(false);
  const managementId = useId();
  const importId = useId();
  const actionsButton = useRef<HTMLButtonElement>(null);
  const current = published?.day === day ? published.briefing : null;
  const [busy,setBusy] = useState(false);
  const [loading,setLoading] = useState(true);
  const fileRequest = useRef(0);
  useEffect(() => {
    if (!day) return;
    const controller = new AbortController();
    setLoading(true); setReadError('');
    fetch(briefingEndpoint + '?day=' + encodeURIComponent(day),{signal:controller.signal,cache:'no-store'})
      .then(async response => {
        if (controller.signal.aborted) return;
        if (response.status === 404) { setEnabled(false); return; }
        if (!response.ok) { setEnabled(true); throw new Error('브리핑을 불러오지 못했어요.'); }
        const data = await response.json() as BriefingResponse;
        if (!controller.signal.aborted) { setEnabled(true); setPublished(data); }
      })
      .catch(() => { if (!controller.signal.aborted) setReadError('브리핑을 불러오지 못했어요.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  },[day]);

  async function preview(file?: File) {
    const id = ++fileRequest.current;
    setDraft(null); setImportError(''); setSaved('');
    if (!file) return;
    try {
      if (file.size > briefingCsvLimit) throw new Error('CSV는 128KB까지 올릴 수 있어요.');
      let csv: string;
      try { csv = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()); }
      catch { throw new Error('파일을 CSV UTF-8 형식으로 저장해 주세요.'); }
      const value = parseBriefingCsv(csv);
      if (id === fileRequest.current) setDraft({csv,value});
    } catch (error) {
      if (id === fileRequest.current) setImportError(error instanceof Error ? error.message : 'CSV를 읽지 못했어요.');
    }
  }
  async function save() {
    if (!draft || busy) return;
    setBusy(true); setImportError(''); setSaved('');
    try {
      const response = await fetch(briefingEndpoint,{method:'PUT',headers:{'Content-Type':'text/csv; charset=utf-8'},body:draft.csv});
      const result = await response.json();
      if (!response.ok) throw new Error(response.status === 409 ? '이 날짜에는 다른 브리핑이 이미 있어요. 기존 내용은 그대로 두었어요.' : result.message || '저장하지 못했어요. 다시 시도해 주세요.');
      setPublished(result); setDay(result.day); setEditing(false); setDraft(null);
      actionsButton.current?.focus();
      setSaved(result.result === 'unchanged' ? '이미 같은 브리핑이 저장돼 있어요.' : `${result.briefing.items.length}건을 저장했어요.`);
    } catch (error) { setImportError(error instanceof Error ? error.message : '저장하지 못했어요.'); }
    finally { setBusy(false); }
  }
  if (!enabled) return null;
  return <section className="briefing-panel" aria-labelledby="briefing-title" onKeyDown={event => {
    if (event.key === 'Escape' && managing) { setManaging(false); actionsButton.current?.focus(); }
  }}>
    <div className="briefing-heading">
      <span className="briefing-icon"><List size={18} aria-hidden="true"/></span>
      <h2 id="briefing-title">오늘의 브리핑{current && <span>{published?.source === 'automated' ? '자동 · ' : ''}{current.items.length}건</span>}</h2>
      <button ref={actionsButton} type="button" className="briefing-menu" aria-label="브리핑 관리" aria-controls={managementId} aria-expanded={managing}
        onClick={() => setManaging(!managing)}><Ellipsis size={21} aria-hidden="true"/></button>
    </div>
    <div className="briefing-actions" id={managementId} hidden={!managing}>
      <label>브리핑 날짜 <input type="date" value={day} aria-label="브리핑 날짜" onChange={e => { if (e.target.value) setDay(e.target.value); }}/></label>
      <button type="button" className="button secondary" aria-controls={importId} aria-expanded={editing} disabled={busy} onClick={() => {
        fileRequest.current++; setEditing(!editing); setDraft(null); setImportError(''); setSaved('');
      }}>{editing ? '가져오기 닫기' : 'CSV 가져오기'}</button>
    </div>
    {saved && <p className="briefing-status" role="status">{saved}</p>}
    <div id={importId} hidden={!editing}>
      {editing && <div className="briefing-import">
        <button type="button" className="briefing-menu briefing-close" aria-label="가져오기 닫기" disabled={busy} onClick={() => {
          fileRequest.current++; setEditing(false); setDraft(null); setImportError(''); actionsButton.current?.focus();
        }}><X size={17} aria-hidden="true"/></button>
        <label>브리핑 CSV 파일 <input type="file" accept=".csv,text/csv" disabled={busy} onChange={e => { void preview(e.target.files?.[0]); }}/></label>
        {importError && <p role="alert">{importError}</p>}
        {draft && <>
          <h3>미리보기 · {draft.value.day} · {draft.value.items.length}건</h3>
          <p>저장을 누르기 전에는 반영되지 않아요.</p>
          <BriefingList key={draft.value.day} value={draft.value} preview/>
          <button type="button" className="button primary" disabled={busy} onClick={() => void save()}>{busy ? '저장 중' : '브리핑 저장'}</button>
        </>}
      </div>}
    </div>
    {day !== seoulDay() && <p className="briefing-status"><time dateTime={day}>{day}</time> 브리핑</p>}
    {readError ? <p className="briefing-status" role="status">{readError}</p> : loading ? <p className="briefing-status" aria-live="polite">불러오는 중…</p> :
      current ? <BriefingList key={day} value={current}/> : <p className="briefing-status">이 날짜에 저장된 브리핑이 없어요.</p>}
  </section>;
}
