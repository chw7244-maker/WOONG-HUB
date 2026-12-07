'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { MoreHorizontal, Plus } from 'lucide-react';

/** The round + and ⋯ buttons beside a page title. The ⋯ menu holds the less frequent actions. */
export function PageActions({ addLabel, onAdd, addDisabled = false, menuLabel, children }: {
  addLabel: string; onAdd?: () => void; addDisabled?: boolean; menuLabel: string; children?: ReactNode;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      const node = menu.current;
      if (node?.open && !node.contains(event.target as Node)) node.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      const node = menu.current;
      if (event.key !== 'Escape' || !node?.open || document.querySelector('[aria-modal="true"]')) return;
      node.open = false;
      node.querySelector('summary')?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape); };
  }, []);
  return <div className="page-actions">
    {onAdd && <button type="button" className="page-action-add" aria-label={addLabel} title={addLabel} disabled={addDisabled}
      onClick={event => { event.currentTarget.focus({ preventScroll: true }); onAdd(); }}><Plus size={20} aria-hidden="true"/></button>}
    {children && <details ref={menu} className="page-action-menu">
      <summary aria-label={menuLabel} title={menuLabel}><MoreHorizontal size={20} aria-hidden="true"/></summary>
      <div className="page-action-panel">{children}</div>
    </details>}
  </div>;
}

/** Closes the surrounding ⋯ menu, for menu items that open a dialog or start an action. */
export function closePageMenu(target: EventTarget | null) {
  const menu = (target as HTMLElement | null)?.closest('details.page-action-menu') as HTMLDetailsElement | null;
  if (menu) menu.open = false;
}
