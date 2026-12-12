'use client';

import { ChevronDown, Plus, X } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { eventStartDay, isCalendarDay, type CalendarEvent } from '@/lib/calendar';
import { addCalendarDays, dashboardDay, dashboardWeekStart } from '@/lib/home-dashboard';
import type { Entry } from '@/lib/store';
import Dialog from './dialog';
import {useEventClose} from './use-event-close';
import { HomeMonthPicker, HomeTimePicker } from './home-event-picker';

const weekday = new Intl.DateTimeFormat('ko-KR', { timeZone: 'UTC', weekday: 'long' });
const dateTime = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayOfWeek = (day: string) => weekday.format(new Date(day + 'T00:00:00Z'));
const monthOf = (day: string) => Number(day.slice(5, 7)) + '월';

export default function HomeEventDialog({ date, events, onClose, onSave }: {
  date: string; events: CalendarEvent[]; onClose: () => void; onSave: (entry: Entry) => boolean;
}) {
  const formId = useId();
  const [day, setDay] = useState(date);
  const [time, setTime] = useState('09:00');
  const [title, setTitle] = useState('');
  const [memo, setMemo] = useState('');
  const [error, setError] = useState('');
  const [picker, setPicker] = useState<'day' | 'time'>();
  const {requestClose, confirmation} = useEventClose(
    !!(title.trim() || memo.trim()) || day !== date || time !== '09:00', onClose
  );
  const dayTrigger = useRef<HTMLButtonElement>(null);
  const timeTrigger = useRef<HTMLButtonElement>(null);
  function closePicker() {
    setPicker(undefined);
    (picker === 'day' ? dayTrigger : timeTrigger).current?.focus({preventScroll:true});
  }
  const start = dashboardWeekStart(day);
  const week = Array.from({ length: 7 }, (_, index) => addCalendarDays(start, index));
  const agenda = dashboardDay(events, day);
  const startsBeforeDraft = (event: CalendarEvent) => event.allDay ||
    eventStartDay(event) < day || dateTime.format(new Date(event.start)) <= time;
  const split = agenda.findIndex(event => !startsBeforeDraft(event));
  const draftIndex = split === -1 ? agenda.length : split;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) { setError('일정 이름을 입력해주세요.'); return; }
    if (!isCalendarDay(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      setError('일정 날짜와 시간을 확인해주세요.');
      return;
    }
    if (!onSave({ id: crypto.randomUUID(), kind: 'event', title: title.trim(), date: day + 'T' + time,
      detail: memo.trim(), category: '', status: '', url: '', done: false, createdAt: new Date().toISOString() })) {
      setError('일정을 저장하지 못했어요. 다시 시도해주세요.');
    }
  }

  const showEvent = (event: CalendarEvent) => <li key={event.sourceId + ':' + event.id} className="home-event-row">
    <span>{event.allDay ? '종일' : dateTime.format(new Date(event.start))}</span><span>{event.title}</span>
  </li>;

  return <><Dialog title="일정 추가" onClose={picker ? closePicker : requestClose} focusField={false} viewportAware
    backdropClassName="home-popup-backdrop" className="home-popup home-event-popup" header={null}>
    <button type="button" className="home-popup-close" onClick={requestClose} aria-label="창 닫기"><X size={22}/></button>
    <form id={formId} className="home-event-form" onSubmit={submit}>
      <div className="home-event-date">
        <h2>일정 추가</h2>
        <time className="home-event-selected" dateTime={day}>
          <span>{monthOf(day)}</span><strong>{day.slice(-2)}</strong><span>{dayOfWeek(day)}</span>
        </time>
        {day === date && <p>홈에서 선택한 날짜</p>}
        <button type="button" className="home-popup-text" ref={dayTrigger} aria-expanded={picker === 'day'}
          onClick={() => picker === 'day' ? closePicker() : setPicker('day')}>다른 날짜 <ChevronDown size={13}/></button>
      </div>
      <ol className="home-event-week" aria-label="주간 날짜">
        {week.map(item => <li key={item}><button type="button" aria-pressed={day === item}
          aria-label={monthOf(item) + ' ' + Number(item.slice(-2)) + '일 ' + dayOfWeek(item)} onClick={() => setDay(item)}>
          <small>{dayOfWeek(item).slice(0, 1)}</small><strong>{Number(item.slice(-2))}</strong>
        </button></li>)}
      </ol>
      {picker === 'day' && <HomeMonthPicker value={day} onCancel={closePicker} onApply={value => { setDay(value); closePicker(); }}/>}
      <div className="home-event-agenda">
        <div className="home-event-agenda-heading"><h3>하루 일정</h3><small>KST</small></div>
        <ol aria-label="시간순 일정">
          {agenda.slice(0, draftIndex).map(showEvent)}
          <li className="home-event-row home-event-draft">
            <strong>{time}</strong>
            <div>
              <div className="home-event-input-head">
                <label htmlFor={formId + '-title'}>일정 이름</label>
                <button type="button" className="home-popup-text" ref={timeTrigger} aria-expanded={picker === 'time'}
                  onClick={() => picker === 'time' ? closePicker() : setPicker('time')}>시간 변경 <ChevronDown size={12}/></button>
              </div>
              <input id={formId + '-title'} value={title} required maxLength={200} placeholder="일정 이름"
                onChange={event => { setTitle(event.target.value); setError(''); }}/>
              {picker === 'time' && <HomeTimePicker value={time} onCancel={closePicker} onApply={value => {
                setTime(value);
                closePicker();
                requestAnimationFrame(() => timeTrigger.current?.focus({preventScroll:true}));
              }}/>}
              <details className="home-event-memo"><summary><Plus size={13}/>메모 추가</summary>
                <label className="home-popup-visually-hidden" htmlFor={formId + '-memo'}>메모</label>
                <textarea id={formId + '-memo'} rows={2} maxLength={10000} value={memo} onChange={event => setMemo(event.target.value)}/>
              </details>
            </div>
          </li>
          {agenda.slice(draftIndex).map(showEvent)}
        </ol>
        {agenda.length > 0 && <p className="home-event-readonly">기존 일정은 여기에서 확인만 할 수 있어요.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </form>
    <div className="home-popup-actions home-event-actions">
      <button type="button" className="button secondary" onClick={requestClose}>취소</button>
      <button type="submit" form={formId} className="button primary">일정 저장</button>
    </div>
  </Dialog>{confirmation}</>;
}
