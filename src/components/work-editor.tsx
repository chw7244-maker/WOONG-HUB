'use client';

import { useRef, useState, type FormEvent } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Link2, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { addCalendarDays } from '@/lib/calendar';
import { detectCapture } from '@/lib/capture';
import { koreanDate, workTypes, type Entry, type WorkType } from '@/lib/store';
import {
  parseWorkDraft, sameWorkFields, saveWorkFields, workCategories, workDraftKey, workFields, workLabels,
  workRecordDate, workType, type WorkFields,
} from '@/lib/work-records';
import Dialog from './dialog';
import { useEditorViewport } from './editor-viewport';

export default function WorkEditor({ userId, entry, entries, initialType, initialCategory, today, onClose, onOpen, onSave, onDelete }: {
  userId: string | null; entry?: Entry; entries: Entry[]; initialType?: WorkType; initialCategory?: string; today: string;
  onClose: () => void; onOpen: (entry: Entry) => void; onSave: (entry: Entry) => boolean; onDelete: (entry: Entry) => void;
}) {
  const key = userId ? workDraftKey(userId, entry?.id, initialType, initialCategory) : '';
  const [draft] = useState(() => {
    try { return key ? parseWorkDraft(localStorage.getItem(key)) : null; } catch { return null; }
  });
  const [base] = useState(() => draft?.base ?? workFields(entry, initialType, initialCategory));
  const [fields, setFields] = useState(() => draft?.fields ?? base);
  const [draftFailed, setDraftFailed] = useState(false);
  const [confirm, setConfirm] = useState<{ next?: Entry } | null>(null);
  const [error, setError] = useState('');
  const [dateOpen, setDateOpen] = useState(false);
  const [metadataOpen, setMetadataOpen] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 860px)').matches);
  const titleRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const style = useEditorViewport();
  const dirty = !sameWorkFields(base, fields);
  const latest = entry ? entries.find(record => record.id === entry.id) : undefined;
  const copy = Boolean(entry && (!latest || !sameWorkFields(workFields(latest), base)));
  const capture = fields.type === 'note' && today ? detectCapture([fields.title, fields.detail].filter(Boolean).join('\n'), today) : null;
  const suggestion = capture?.kind === 'todo' || capture?.kind === 'bookmark' ? capture : null;
  const categories = [...new Set([...workCategories, ...entries.map(record => record.category), fields.category])];
  const canSubmit = Boolean(fields.title.trim() || (fields.type === 'note' && fields.detail.trim()) || (fields.type === 'bookmark' && fields.url.trim()));

  function change(update: Partial<WorkFields>) {
    const next = { ...fields, ...update };
    setFields(next);
    setError('');
    try {
      if (!key) throw new Error();
      if (sameWorkFields(base, next)) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify({ base, fields: next }));
      setDraftFailed(false);
    } catch {
      setDraftFailed(true);
    }
  }

  function move(next?: Entry) {
    if (next?.id === entry?.id && next) return;
    if (dirty && draftFailed) setConfirm({ next });
    else if (next) onOpen(next);
    else onClose();
  }

  function convertSuggestion() {
    if (!suggestion) return;
    if (suggestion.kind === 'todo') {
      const detail = fields.title ? fields.detail : fields.detail.split(/\r?\n/).slice(1).join('\n');
      change({ type: 'todo', title: suggestion.title, date: suggestion.date, detail });
    } else {
      change({ type: 'bookmark', title: suggestion.title, url: suggestion.url });
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = saveWorkFields(fields, latest ?? entry, copy);
    if ('error' in result) {
      setError(result.error);
      if (result.field === 'title') titleRef.current?.focus();
      if (result.field === 'url') {
        setMetadataOpen(true);
        requestAnimationFrame(() => urlRef.current?.focus());
      }
      if (result.field === 'date') {
        setDateOpen(true);
        requestAnimationFrame(() => dateRef.current?.focus());
      }
      return;
    }
    if (onSave(result.entry)) {
      try { if (key) localStorage.removeItem(key); } catch { /* The record is already saved. */ }
    } else {
      setError('저장하지 못했어요. 저장 상태를 확인하고 다시 시도해주세요.');
    }
  }

  const saveLabel = entry && fields.type === 'note' ? '완료' : workLabels[fields.type] + ' 저장';
  const draftStatus = dirty
    ? draftFailed ? '이 기기에 초안을 보관하지 못했어요.' : '이 기기에 초안 보관됨'
    : fields.type === 'note' && !entry ? 'Ctrl + Enter로 저장' : '';
  const categorySelect = <label className="work-paper-category">
    <span>분류</span>
    <select value={fields.category} onChange={event => change({ category: event.target.value })}>
      {categories.map(category => <option key={category} value={category}>{category || '분류 없음'}</option>)}
    </select>
  </label>;
  const linkInput = <label className="work-paper-link">
    <span>{fields.type === 'bookmark' ? '북마크 링크' : '관련 링크'}</span>
    <Link2 size={16} aria-hidden="true" />
    <input ref={urlRef} type="url" maxLength={2000} value={fields.url} placeholder="https://"
      onChange={event => change({ url: event.target.value })} />
  </label>;
  const close = () => move();

  return <>
    <Dialog title="업무 기록" onClose={close} className="work-editor-dialog" backdropClassName="hub-note-backdrop work-editor-backdrop"
      backdropStyle={style} header={null} focusField={false}>
      <form className="work-editor-form" onSubmit={submit} noValidate onKeyDown={event => {
        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.nativeEvent.isComposing && canSubmit) {
          event.preventDefault();
          event.currentTarget.requestSubmit();
        }
      }}>
        <header className="work-editor-header">
          <button type="button" className="work-editor-back" onClick={close}><ChevronLeft size={19} aria-hidden="true" />뒤로</button>
          <h2>업무 기록</h2>
          <button type="button" className="work-editor-close" onClick={close}><X size={16} aria-hidden="true" />닫기</button>
          <button type="submit" className="button primary work-editor-mobile-save" disabled={!canSubmit}>{entry ? '완료' : '저장'}</button>
        </header>

        <div className="work-editor-layout">
          <div className="work-editor-pane">
            <div className="work-editor-types" role="group" aria-label="작성 유형">
              {workTypes.map(type => <button key={type} type="button" aria-pressed={fields.type === type}
                onClick={() => change({ type })}>{workLabels[type]}</button>)}
            </div>

            <div className="work-paper" data-type={fields.type}>
              {draftStatus && <p className="work-editor-mobile-status" role="status">{draftStatus}</p>}
              <input ref={titleRef} className="work-paper-title" aria-label="제목" maxLength={200} value={fields.title}
                placeholder={fields.type === 'note' ? '새 메모' : '제목'}
                onChange={event => change({ title: event.target.value })} />

              {fields.type === 'note' && <details className="work-paper-details" open={metadataOpen}
                onToggle={event => setMetadataOpen(event.currentTarget.open)}>
                <summary>
                  <SlidersHorizontal size={16} aria-hidden="true" /><span>분류 및 링크</span>
                  <span className="work-paper-meta-summary">{fields.category || '분류 없음'}{fields.url.trim() && ' · 링크 있음'}</span>
                  <ChevronDown size={16} aria-hidden="true" />
                </summary>
                <div className="work-paper-metadata">{categorySelect}{linkInput}</div>
              </details>}

              {fields.type === 'todo' && <div className="work-paper-task">
                <div className="work-paper-task-dates" role="group" aria-label="마감일 설정">
                  <span className="work-date-display"><CalendarDays size={16} aria-hidden="true" />{fields.date ? '마감 · ' + koreanDate(fields.date) : '마감일 없음'}</span>
                  <button type="button" aria-pressed={Boolean(today && fields.date === today)} disabled={!today}
                    onClick={() => change({ date: today })}>오늘</button>
                  <button type="button" aria-pressed={Boolean(today && fields.date === addCalendarDays(today, 1))} disabled={!today}
                    onClick={() => change({ date: addCalendarDays(today, 1) })}>내일</button>
                  <button type="button" aria-expanded={dateOpen} onClick={() => {
                    setDateOpen(!dateOpen);
                    if (!dateOpen) requestAnimationFrame(() => dateRef.current?.focus());
                  }}>날짜 선택</button>
                  {categorySelect}
                </div>
                {dateOpen && <div className="work-paper-custom-date">
                  <label>마감일<input ref={dateRef} type="date" value={fields.date} onChange={event => change({ date: event.target.value })} /></label>
                  {fields.date && <button type="button" className="text-button" onClick={() => change({ date: '' })}>마감일 지우기</button>}
                </div>}
              </div>}

              {fields.type === 'bookmark' && <div className="work-paper-bookmark">{linkInput}{categorySelect}</div>}

              {(fields.type !== 'bookmark' || fields.detail || entry?.detail) && <textarea className="work-paper-writing"
                aria-label={fields.type === 'note' ? '메모 본문' : '메모 (선택)'} maxLength={10_000}
                placeholder={fields.type === 'note' ? '메모를 작성하세요' : '메모 (선택)'} value={fields.detail}
                onChange={event => change({ detail: event.target.value })} />}

              {suggestion && <div className="work-paper-suggestion">
                <button type="button" className="work-suggestion-chip" onClick={convertSuggestion}>
                  {suggestion.kind === 'todo' ? <CalendarDays size={16} aria-hidden="true" /> : <Link2 size={16} aria-hidden="true" />}
                  {suggestion.kind === 'todo' ? '할 일로 전환 · ' + koreanDate(suggestion.date) : '북마크로 전환'}
                </button>
                <button type="button" className="text-button" onClick={convertSuggestion}>
                  자세히 편집<ChevronRight size={15} aria-hidden="true" />
                </button>
              </div>}
              {copy && <p className="work-editor-message" role="status">다른 기기에서 원본이 바뀌었거나 삭제됐어요. 현재 내용은 사본으로 저장됩니다.</p>}
              {error && <p className="work-editor-message form-error" role="alert">{error}</p>}
            </div>

            <footer className="work-editor-actions">
              <span className="work-editor-desktop-status" role="status">{draftStatus}</span>
              {latest && <button type="button" className="work-editor-delete text-button" onClick={() => onDelete(latest)}>
                <Trash2 size={15} aria-hidden="true" />삭제
              </button>}
              <button type="submit" className="button primary work-editor-desktop-save" disabled={!canSubmit}>{saveLabel}</button>
            </footer>
          </div>

          <aside className="work-editor-recent" aria-label="최근 업무 기록">
            <h3>최근 업무 기록</h3>
            {entries.length ? <ul>
              {entries.slice(0, 3).map(record => <li key={record.id}>
                <button type="button" aria-current={record.id === entry?.id || undefined} onClick={() => move(record)}>
                  <span><strong>{record.title}</strong><small>{workLabels[workType(record)]} · {workRecordDate(record)}</small></span>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </li>)}
            </ul> : <p>아직 업무 기록이 없어요.</p>}
          </aside>
        </div>
      </form>
    </Dialog>
    {confirm && <Dialog title="초안을 저장하지 못했어요" onClose={() => setConfirm(null)}>
      <p className="dialog-description">이 화면을 닫으면 입력한 내용이 사라집니다.</p>
      <div className="dialog-footer">
        <button type="button" className="button secondary" onClick={() => confirm.next ? onOpen(confirm.next) : onClose()}>저장 없이 닫기</button>
        <button type="button" className="button primary" onClick={() => setConfirm(null)}>계속 작성</button>
      </div>
    </Dialog>}
  </>;
}
