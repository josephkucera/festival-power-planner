import { useEffect, useRef } from 'react';
import type { Point } from '../domain/model';

export interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
}

interface Props {
  /** Viewport position where the menu opens. */
  at: Point;
  items: MenuItem[];
  onClose: () => void;
}

/** Small context menu at a viewport position; closes on outside click, Escape or scroll. */
export function ContextMenu({ at, items, onClose }: Props) {
  const ref = useRef<HTMLUListElement>(null);

  useEffect(() => {
    ref.current?.querySelector('button')?.focus();
    const onPointer = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    window.addEventListener('wheel', onClose);
    return () => {
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('wheel', onClose);
    };
  }, [onClose]);

  // Keep the menu inside the window.
  const left = Math.min(at.x, window.innerWidth - 240);
  const top = Math.min(at.y, window.innerHeight - items.length * 34 - 12);

  return (
    <ul ref={ref} className="context-menu" role="menu" style={{ left, top }}>
      {items.map((item) => (
        <li key={item.label} role="none">
          <button
            role="menuitem"
            className={item.danger ? 'danger' : ''}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
          >
            {item.label}
          </button>
        </li>
      ))}
    </ul>
  );
}
