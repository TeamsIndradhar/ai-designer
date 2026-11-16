'use client';

import { type LucideIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { cn } from '@/lib/utils';

/**
 * Right-click menu of the pattern canvas (ADR-073). What it offers depends on what is under the
 * cursor (a seam, a dart, a point, a piece, empty canvas) and on the active tool; the items are
 * built by the canvas, this only draws them.
 */

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  disabled?: boolean;
  /** Shortcut shown on the right. */
  hint?: string;
}

export interface MenuSection {
  /** "Side seam of Front" */
  title?: string;
  items: MenuItem[];
}

export function ContextMenu({
  at,
  sections,
  onClose,
}: {
  /** Position inside the canvas container (px). */
  at: { x: number; y: number };
  sections: MenuSection[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [onClose]);
  // Keep the menu inside the canvas.
  const style = { left: at.x, top: at.y };
  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Pattern actions"
      className="absolute z-30 max-h-[70vh] w-60 overflow-auto rounded-md border bg-popover p-1 text-[12px] text-popover-foreground shadow-lg"
      style={style}
      data-testid="context-menu"
      onContextMenu={(e) => e.preventDefault()}
    >
      {sections
        .filter((s) => s.items.length)
        .map((s, i) => (
          <div key={i} className={cn(i > 0 && 'mt-1 border-t pt-1')}>
            {s.title ? (
              <div className="truncate px-2 py-1 text-[11px] font-semibold text-muted-foreground">
                {s.title}
              </div>
            ) : null}
            {s.items.map((it) => (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                disabled={it.disabled}
                onClick={() => {
                  onClose();
                  it.onSelect();
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-accent focus:bg-accent focus:outline-none disabled:opacity-40"
                data-testid="context-item"
              >
                {it.icon ? (
                  <it.icon className="size-3.5 shrink-0 text-muted-foreground" />
                ) : (
                  <span className="w-3.5" />
                )}
                <span className="flex-1 truncate">{it.label}</span>
                {it.hint ? (
                  <span className="text-[10px] text-muted-foreground">{it.hint}</span>
                ) : null}
              </button>
            ))}
          </div>
        ))}
    </div>
  );
}
