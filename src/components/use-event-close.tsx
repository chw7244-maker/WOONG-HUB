'use client';

import {useEffect, useState} from 'react';
import Dialog from './dialog';

export function useEventClose(changed: boolean, onClose: () => void) {
  const [confirming, setConfirming] = useState(false);
  const resume = () => setConfirming(false);
  function requestClose() {
    if (changed) setConfirming(true);
    else onClose();
  }

  useEffect(() => {
    if (!changed) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed]);

  const confirmation = confirming && (
    <Dialog title="작성 중인 일정을 닫을까요?" onClose={resume} focusField={false}
      backdropStyle={{zIndex: 170}} className="event-close-confirm">
      <p className="dialog-description">저장하지 않은 변경 내용이 사라집니다.</p>
      <div className="dialog-footer">
        <button type="button" className="button secondary" onClick={onClose}>변경사항 버리기</button>
        <button type="button" className="button primary" onClick={resume}>계속 작성</button>
      </div>
    </Dialog>
  );
  return {requestClose, confirmation};
}
