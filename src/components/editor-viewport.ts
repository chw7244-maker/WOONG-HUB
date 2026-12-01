'use client';

import { useEffect, useState, type CSSProperties } from 'react';

export function useEditorViewport() {
  const [viewport, setViewport] = useState<{ height: number; top: number } | null>(null);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const update = () => setViewport({ height: view.height, top: view.offsetTop });
    update();
    view.addEventListener('resize', update);
    view.addEventListener('scroll', update);
    return () => {
      view.removeEventListener('resize', update);
      view.removeEventListener('scroll', update);
    };
  }, []);
  return viewport ? { '--hub-note-height': `${viewport.height}px`, '--hub-note-top': `${viewport.top}px` } as CSSProperties : undefined;
}
