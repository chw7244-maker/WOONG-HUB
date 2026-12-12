import { useRef } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { workTypes, type WorkType } from '@/lib/store';

export type RecordFilter = WorkType | 'all';
export const filterLabels = {all:'전체', note:'메모', todo:'할 일', bookmark:'북마크'};
const kinds = ['all', ...workTypes] as const;

export default function RecordFilters({scope, type, counts, options, selected, onType, onSelect, onReset, searching}: {
  scope: 'work' | 'library';
  type: RecordFilter;
  counts: Record<RecordFilter, number>;
  options: string[];
  selected: string | null;
  onType: (type: RecordFilter) => void;
  onSelect: (option: string | null) => void;
  onReset: () => void;
  searching?: boolean;
}) {
  const first = useRef<HTMLButtonElement>(null);
  const work = scope === 'work';
  const label = work ? '업무 분류' : '태그';
  const active = searching || type !== 'all' || selected !== null;
  return <div className="record-filters">
    <div className="record-filter-title">
      <h2>기록 종류</h2>
      {active && <button type="button" onClick={() => { onReset(); first.current?.focus({preventScroll:true}); }}>
        <RefreshCw size={13} aria-hidden="true"/>초기화
      </button>}
    </div>
    <div className={work ? 'record-kinds work-types' : 'record-kinds library-filters'} role="group" aria-label="기록 종류">
      {kinds.map(kind => <button key={kind} type="button" ref={kind === 'all' ? first : undefined}
        aria-pressed={type === kind} onClick={() => onType(type === kind ? 'all' : kind)}>
        {type === kind && <Check size={14} aria-hidden="true"/>}
        <span>{filterLabels[kind]}</span><small>{counts[kind]}</small>
      </button>)}
    </div>
    {(options.length > 0 || selected !== null) && <>
      <h2>{label}</h2>
      <div className="record-options" role="group" aria-label={label}>
        {[null, ...options].map(option => <button type="button" key={option === null ? 'all' : 'option-' + option}
          aria-pressed={option === selected} onClick={() => onSelect(option === selected ? null : option)}>
          {option === selected && <Check size={14} aria-hidden="true"/>}
          <span>{option === null ? '전체' : work ? option || '분류 없음' : '#' + option}</span>
        </button>)}
      </div>
    </>}
  </div>;
}
