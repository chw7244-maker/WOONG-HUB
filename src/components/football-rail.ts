'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

/**
 * A sideways card rail: arrow buttons, edge flags for the fade mask, and dragging with the mouse. Touch and trackpads
 * scroll it natively; a drag that moved the rail swallows the click that ends it, so a card does not open by accident.
 */
export function useRail<T extends HTMLElement>(count: number) {
  const ref = useRef<T>(null);
  const drag = useRef<{ x: number; left: number; moved: boolean; id: number } | null>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  const [dragging, setDragging] = useState(false);
  const measure = useCallback(() => {
    const list = ref.current;
    if (list) setEdges({ start: list.scrollLeft <= 2, end: list.scrollLeft + list.clientWidth >= list.scrollWidth - 2 });
  }, []);
  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [count, measure]);
  const move = (direction: number) => ref.current?.scrollBy({ left: direction * Math.max(180, ref.current.clientWidth - 180), behavior: 'smooth' });
  const onPointerDown = (event: ReactPointerEvent<T>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0 || !ref.current) return;
    drag.current = { x: event.clientX, left: ref.current.scrollLeft, moved: false, id: event.pointerId };
  };
  const onPointerMove = (event: ReactPointerEvent<T>) => {
    const state = drag.current, list = ref.current;
    if (!state || !list) return;
    const dx = event.clientX - state.x;
    if (!state.moved && Math.abs(dx) < 5) return;
    if (!state.moved) {
      state.moved = true;
      setDragging(true);
      list.setPointerCapture(state.id);
    }
    list.scrollLeft = state.left - dx;
  };
  const end = () => {
    const state = drag.current;
    drag.current = null;
    if (!state?.moved) return;
    setDragging(false);
    const list = ref.current;
    if (list?.hasPointerCapture(state.id)) list.releasePointerCapture(state.id);
    // The click that follows the drag lands on whatever card is under the pointer; drop it.
    const swallow = (click: MouseEvent) => { click.stopPropagation(); click.preventDefault(); };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
  };
  return {
    ref, edges, move, measure,
    railProps: {
      ref, onScroll: measure, onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end,
      onDragStart: (event: { preventDefault: () => void }) => event.preventDefault(),
      'data-start': edges.start || undefined, 'data-end': edges.end || undefined, 'data-dragging': dragging || undefined,
    },
  };
}
