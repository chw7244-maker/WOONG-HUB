import test from 'node:test';
import assert from 'node:assert/strict';
import { initial, validateData } from '../src/lib/store.ts';
import { mergeData } from '../src/lib/merge.ts';
import { searchEntries } from '../src/lib/search.ts';
import { initialWorkView, parseWorkDraft, revealWorkRecord, saveWorkFields, workDraftKey, workFields, workType } from '../src/lib/work-records.ts';

const record = {
  id: 'example-work', kind: 'work', title: '소재 확인', detail: '업무 예시', category: '광고',
  status: '', url: '', date: '', done: false, createdAt: '2026-12-01T00:00:00.000Z',
};
const document = (entries) => ({ ...initial, entries });

test('legacy work entries read as notes, and typed work entries round-trip through sync and backup validation', () => {
  const legacy = validateData(document([record])).entries[0];
  assert.deepEqual(legacy, record);
  assert.equal(workType(legacy), 'note');

  const saved = saveWorkFields({ ...workFields(legacy), type: 'todo', date: '2026-12-04' }, legacy).entry;
  assert.equal(saved.id, legacy.id);
  assert.equal(saved.kind, 'work');
  assert.equal(saved.workType, 'todo');
  assert.equal(saved.date, '2026-12-04');
  assert.deepEqual(mergeData(document([legacy]), document([saved]), document([legacy])).data.entries, [saved]);
  assert.equal(searchEntries([saved], '업무 기록 할 일')[0].entry.id, saved.id);
  assert.throws(() => validateData(document([{ ...saved, kind: 'todo' }])));
  assert.throws(() => validateData(document([{ ...saved, workType: 'bookmark' }])));
});

test('work editor keeps drafts account-scoped and reveals a saved entry in compatible work filters', () => {
  const base = workFields(undefined, 'note', '광고');
  const fields = { ...base, type: 'bookmark', url: 'https://example.com/report' };
  assert.notEqual(workDraftKey('first', undefined, 'note', '광고'), workDraftKey('second', undefined, 'note', '광고'));
  assert.notEqual(workDraftKey('first', undefined, 'note', '광고'), workDraftKey('first', undefined, 'note', '매출'));
  assert.deepEqual(parseWorkDraft(JSON.stringify({ base, fields })), { base, fields });
  const { entry } = saveWorkFields(fields, undefined);
  assert.equal(entry.title, 'example.com');
  assert.equal(entry.category, '광고');
  assert.deepEqual(revealWorkRecord({ ...initialWorkView, type: 'note', category: '매출' }, entry), {
    type: 'bookmark', category: '광고', selectedId: entry.id,
  });
  assert.equal(saveWorkFields({ ...fields, url: 'javascript:void(0)' }, undefined).field, 'url');
  assert.equal(saveWorkFields({ ...base, type: 'todo', title: '예시', date: '2026-02-30' }, undefined).field, 'date');
});

test('editing a saved task retains completion status and preserves a concurrent version as a dated copy', () => {
  const task = { ...record, workType: 'todo', date: '2026-12-04', done: true };
  const fields = { ...workFields(task), title: '새 소재 확인' };
  const changed = saveWorkFields(fields, task).entry;
  assert.equal(changed.done, true);
  assert.equal(changed.createdAt, task.createdAt);
  const copy = saveWorkFields(fields, task, true).entry;
  assert.notEqual(copy.id, task.id);
  assert.equal(copy.date, task.date);
  assert.match(copy.title, /초안 사본$/);
});
