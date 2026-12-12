'use client';

import RecordFilters from './record-filters';
import { useState } from 'react';
import { ArrowUpRight, Bookmark, BriefcaseBusiness, Circle, CircleCheck, FileText, Link2, Pencil, Plus, Search } from 'lucide-react';
import { sortTodos } from '@/lib/capture';
import { safeUrl, type Entry, type WorkType } from '@/lib/store';
import { workCategories, workLabels, workRecordDate, workType, type WorkView } from '@/lib/work-records';

const narrowView = '(max-width: 860px)';


export function WorkRecordIcon({ type, done = false }: { type: WorkType; done?: boolean }) {
  const Icon = type === 'todo' ? done ? CircleCheck : Circle : type === 'bookmark' ? Bookmark : FileText;
  return <Icon size={16} aria-hidden="true" />;
}

export default function WorkHub({ entries, view, storeUrl, onViewChange, onAdd, onEdit, onToggle }: {
  entries: Entry[]; view: WorkView; storeUrl: string;
  onViewChange: (view: WorkView) => void;
  onAdd: () => void; onEdit: (entry: Entry) => void; onToggle: (entry: Entry) => void;
}) {
  const [query, setQuery] = useState('');
  const term = query.trim().toLocaleLowerCase('ko');
  const activeCategory = view.category;
  function clearFilters() {
    setQuery('');
    onViewChange({ ...view, type: 'all', category: null });
  }
  const categories = [...new Set([...workCategories, ...entries.map(entry => entry.category), ...(activeCategory === null ? [] : [activeCategory])])];
  const categoryEntries = entries.filter(entry =>
    (activeCategory === null || entry.category === activeCategory) &&
    (!term || [entry.title, entry.detail, entry.category, entry.url].some(value => value.toLocaleLowerCase('ko').includes(term)))
  );
  const counts = { all: categoryEntries.length, note: 0, todo: 0, bookmark: 0 };
  for (const entry of categoryEntries) counts[workType(entry)]++;
  const matching = categoryEntries.filter(entry => view.type === 'all' || workType(entry) === view.type);
  const records = view.type === 'todo' ? sortTodos(matching) : matching;
  const selected = records.find(entry => entry.id === view.selectedId) ?? records[0];
  const previewType = selected ? workType(selected) : null;
  const previewUrl = selected ? safeUrl(selected.url) : '';
  const previewLink = previewUrl ? new URL(previewUrl) : null;
  const categoryLabel = (category: string) => category || '분류 없음';

  return <div className="work-hub">
    <header className="work-heading">
      <h1>업무</h1>
      <button type="button" className="button primary" aria-haspopup="dialog" onClick={onAdd}>
        <Plus size={15} aria-hidden="true" />업무 기록 추가
      </button>
    </header>

    <div className="work-layout">
      <div className="work-find">
        <Search size={16} aria-hidden="true"/>
        <input type="search" value={query} aria-label="업무 기록 검색" placeholder="제목, 내용, 분류, 링크 검색"
          onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{if(event.key==='Escape')setQuery('');}}/>
      </div>
      <aside className="work-filters" aria-label="업무 기록 필터">
        <RecordFilters scope="work" type={view.type} counts={counts} options={categories}
          selected={activeCategory} searching={!!query}
          onType={type => onViewChange({...view, type})}
          onSelect={category => onViewChange({...view, category})} onReset={clearFilters}/>
      </aside>
      <section className="work-records" aria-labelledby="work-records-heading">
        <header className="work-records-heading">
          <h2 id="work-records-heading">{activeCategory === null ? '업무 기록' : categoryLabel(activeCategory) + ' 기록'}</h2>
          <span role="status">{records.length}개</span>
        </header>
        {records.length ? <ul className="work-records-list">
          {records.map(entry => {
            const type = workType(entry);
            const isSelected = selected?.id === entry.id;
            return <li key={entry.id} className="work-record-row" data-selected={isSelected || undefined} data-type={type}>
              {type === 'todo' && <button type="button" className="work-record-check" role="checkbox" aria-checked={entry.done}
                aria-label={entry.title + (entry.done ? ' 완료 취소' : ' 완료')} onClick={() => onToggle(entry)}>
                <WorkRecordIcon type={type} done={entry.done} />
              </button>}
              <button type="button" className="work-record-open" aria-current={isSelected || undefined}
                onClick={() => window.matchMedia(narrowView).matches ? onEdit(entry) : onViewChange({ ...view, selectedId: entry.id })}>
                {type !== 'todo' && <span className="work-record-icon"><WorkRecordIcon type={type} /></span>}
                <span className="work-record-name">
                  <strong>{entry.title}</strong>
                  <small>{workLabels[type]}{entry.category && ' · ' + entry.category}</small>
                </span>
                <span className="work-record-date">{workRecordDate(entry)}</span>
              </button>
            </li>;
          })}
        </ul> : <div className="work-empty">
          <p>{entries.length ? '이 조건에 맞는 업무 기록이 없어요.' : '위의 ‘업무 기록 추가’에서 첫 메모나 할 일을 남겨보세요.'}</p>
          {!term && activeCategory !== null && <button type="button" className="button secondary" aria-haspopup="dialog" onClick={onAdd}>
            <Plus size={15} aria-hidden="true" />{categoryLabel(activeCategory)} 기록 추가
          </button>}
        </div>}
      </section>

      <aside className="work-preview" aria-labelledby="work-preview-heading">
        <header className="work-preview-heading">
          <h2 id="work-preview-heading">기록 미리보기</h2>
          {selected && <button type="button" className="work-preview-edit" aria-haspopup="dialog" onClick={() => onEdit(selected)}>
            <Pencil size={16} aria-hidden="true" />편집
          </button>}
        </header>
        {selected && previewType ? <div className="work-preview-content">
          <div className="work-preview-tags">
            <span className="work-preview-type" data-type={previewType}><WorkRecordIcon type={previewType} done={selected.done} />{workLabels[previewType]}</span>
            {selected.category && <span>{selected.category}</span>}
          </div>
          <h3>{selected.title}</h3>
          <span className="work-preview-date" data-type={previewType}>{workRecordDate(selected)}</span>
          {selected.detail && <p>{selected.detail}</p>}
          {previewLink && <a className="work-preview-link" href={previewLink.href} target="_blank" rel="noreferrer">
            <Link2 size={16} aria-hidden="true" /><span>{previewLink.host}{previewLink.pathname !== '/' && previewLink.pathname}</span><ArrowUpRight size={16} aria-hidden="true" />
          </a>}
        </div> : <p className="work-preview-empty">목록에 기록이 있으면 이곳에서 내용을 볼 수 있어요.</p>}
      </aside>

      <aside className="work-tools" aria-labelledby="work-tools-heading">
        <h2 id="work-tools-heading">업무 도구</h2>
        <a href={storeUrl} target="_blank" rel="noreferrer">
          <BriefcaseBusiness size={16} aria-hidden="true" /><span>스토어 인사이트</span><ArrowUpRight size={16} aria-hidden="true" />
        </a>
      </aside>
    </div>
  </div>;
}
