import { type NoteFields, sameNote } from './note-draft.ts';
import { koreanDate, safeUrl, todayKST, workTypes, type Entry, type WorkType } from './store.ts';

export const workCategories = ['업무', '매출', '광고', '기타'];
export const workLabels: Record<WorkType, string> = { note: '메모', todo: '할 일', bookmark: '북마크' };
export type WorkView = { type: WorkType | 'all'; category: string | null; selectedId: string | null };
export const initialWorkView: WorkView = { type: 'all', category: null, selectedId: null };
export type WorkFields = NoteFields & { type: WorkType; date: string };
type WorkDraft = { base: WorkFields; fields: WorkFields };

export const workType = (entry: Entry): WorkType => entry.workType ?? 'note';

export function workFields(entry?: Entry, type: WorkType = 'note', category = workCategories[0]): WorkFields {
  return {
    type: entry ? workType(entry) : type,
    title: entry?.title ?? '',
    detail: entry?.detail ?? '',
    category: entry?.category ?? category,
    url: entry?.url ?? '',
    date: entry?.date.slice(0, 10) ?? '',
  };
}

export function sameWorkFields(a: WorkFields, b: WorkFields) {
  return sameNote(a, b) && a.type === b.type && a.date === b.date;
}

export function workDraftKey(userId: string, entryId?: string, type?: WorkType, category?: string) {
  return 'woong-hub:work-draft:v1:' + JSON.stringify(entryId ? [userId, entryId] : [userId, null, type, category]);
}

export function parseWorkDraft(raw: string | null): WorkDraft | null {
  if (!raw || raw.length > 150_000) return null;
  const valid = (fields: unknown): fields is WorkFields => {
    if (!fields || typeof fields !== 'object') return false;
    const value = fields as WorkFields;
    return workTypes.includes(value.type) &&
      typeof value.title === 'string' && value.title.length <= 200 &&
      typeof value.detail === 'string' && value.detail.length <= 10_000 &&
      typeof value.category === 'string' && value.category.length <= 100 &&
      typeof value.url === 'string' && value.url.length <= 2_000 &&
      typeof value.date === 'string' && (!value.date || validWorkDay(value.date));
  };
  try {
    const draft = JSON.parse(raw);
    return valid(draft?.base) && valid(draft.fields) && !sameWorkFields(draft.base, draft.fields) ? draft : null;
  } catch {
    return null;
  }
}

function validWorkDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function saveWorkFields(fields: WorkFields, current: Entry | undefined, copy = false):
  { entry: Entry } | { field: 'title' | 'url' | 'date'; error: string } {
  const url = fields.url.trim() ? safeUrl(fields.url.trim()) : '';
  if ((fields.type === 'bookmark' || fields.url.trim()) && (!url || url.length > 2_000)) {
    return { field: 'url', error: 'http:// 또는 https://로 시작하는 링크를 확인해주세요.' };
  }
  const detail = fields.detail.trim();
  const fallback = fields.type === 'bookmark' ? new URL(url).hostname : fields.type === 'note' ? detail.split(/\r?\n/, 1)[0] : '';
  const title = (fields.title.trim() || fallback).slice(0, 200).trim();
  if (!title) {
    return { field: 'title', error: fields.type === 'note' ? '제목이나 메모를 입력해주세요.' : '제목을 입력해주세요.' };
  }
  if (fields.type === 'todo' && fields.date && !validWorkDay(fields.date)) {
    return { field: 'date', error: '마감일을 확인해주세요.' };
  }
  const suffix = ' · 초안 사본';
  const sameType = !!current && workType(current) === fields.type;
  return {
    entry: {
      id: !copy && current ? current.id : crypto.randomUUID(),
      kind: 'work',
      workType: fields.type,
      title: copy ? title.slice(0, 200 - suffix.length) + suffix : title,
      detail,
      category: fields.category,
      status: current?.status ?? '',
      url,
      date: fields.type === 'todo' ? fields.date : sameType ? current.date : '',
      done: sameType && current.done,
      createdAt: !copy && current ? current.createdAt : new Date().toISOString(),
    },
  };
}

export function revealWorkRecord(view: WorkView, entry: Entry): WorkView {
  return {
    type: view.type === 'all' ? 'all' : workType(entry),
    category: view.category === null ? null : entry.category,
    selectedId: entry.id,
  };
}

export function workRecordDate(entry: Entry) {
  if (workType(entry) === 'todo' && entry.done) return '완료';
  if (workType(entry) === 'todo' && entry.date) return koreanDate(entry.date.slice(0, 10)) + ' 마감';
  return koreanDate(todayKST(new Date(entry.createdAt)));
}
