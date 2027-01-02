'use client';

import { materialQuantity, materialUnit } from '@ai-designer/design-ai';
import { TriangleAlertIcon, XIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useEditor } from '../store-context';

import { usePatternSideTab } from './library-store';
import { needsOnTab, pieceNeeds } from './material-status';
import { materialLabel, MaterialThumb } from './materials-panel';
import { pieceProfile } from './piece-panels';

/**
 * What is on a piece (ADR-128): opens over the piece's icons while the pointer is on them, and stays
 * after a click, with a way to the piece's fabric and materials.
 */
interface Open {
  pieceId: string;
  at: { x: number; y: number };
  pinned: boolean;
}

export function usePieceCard(select: (pieceId: string) => void) {
  const [open, setOpen] = useState<Open | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  const close = useCallback(() => {
    stop();
    setOpen(null);
  }, []);
  const leaveSoon = useCallback(() => {
    stop();
    timer.current = setTimeout(() => setOpen((o) => (o?.pinned ? o : null)), 200);
  }, []);
  const onBadges = useCallback(
    (pieceId: string, what: 'hover' | 'leave' | 'click', r: DOMRect) => {
      if (what === 'leave') return leaveSoon();
      stop();
      const at = { x: r.left, y: r.bottom + 6 };
      if (what === 'click') {
        select(pieceId);
        setOpen({ pieceId, at, pinned: true });
      } else setOpen((o) => (o?.pinned ? o : { pieceId, at, pinned: false }));
    },
    [leaveSoon, select],
  );
  return { open, close, onBadges, stay: stop, leaveSoon };
}

export function PieceCard({ card }: { card: ReturnType<typeof usePieceCard> }) {
  const { open, close, stay, leaveSoon } = card;
  const state = useEditor((s) => s.display);
  const tab = usePatternSideTab((s) => s.tab);
  const box = useRef<HTMLDivElement>(null);
  const pinned = open?.pinned ?? false;
  useEffect(() => {
    if (!pinned) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', esc);
    };
  }, [pinned, close]);
  const piece = open ? state.patternPieces?.find((p) => p.pieceId === open.pieceId) : null;
  if (!open || !piece) return null;
  const part = pieceProfile(piece)?.key;
  const needs = needsOnTab(pieceNeeds(state, piece), tab);
  const show = (next: 'fabric' | 'materials') => {
    usePatternSideTab.getState().setTab(next);
    close();
  };
  const width = 256;
  return (
    <div
      ref={box}
      role={pinned ? 'dialog' : 'tooltip'}
      aria-label={`On the ${piece.name}`}
      className="fixed z-40 flex flex-col gap-1.5 rounded-md border bg-popover p-2.5 text-[12px] text-popover-foreground shadow-md"
      style={{
        width,
        left: Math.max(8, Math.min(open.at.x, window.innerWidth - width - 8)),
        top: Math.min(open.at.y, window.innerHeight - 90 - needs.length * 40),
      }}
      onPointerEnter={stay}
      onPointerLeave={leaveSoon}
      data-testid="piece-card"
    >
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate font-semibold">On the {piece.name}</h3>
        {pinned ? (
          <button
            type="button"
            className="rounded p-0.5 hover:bg-accent"
            aria-label="Close"
            onClick={close}
          >
            <XIcon className="size-3.5" aria-hidden />
          </button>
        ) : null}
      </div>
      <ul className="flex flex-col gap-1.5">
        {needs.map((n) => {
          const m = n.material;
          if (!m)
            return (
              <li key={n.key} className="flex items-center gap-2 text-status-needs-review">
                <TriangleAlertIcon className="size-4 shrink-0" aria-hidden />
                {n.label} missing
              </li>
            );
          const here = part ? m.partQuantities?.[part] : undefined;
          const all = m.type === 'fabric' ? null : materialQuantity(state, m).n;
          const unit = materialUnit(m.type);
          const details = [
            materialLabel(m),
            m.colorName,
            m.size,
            here !== undefined && typeof m.quantity !== 'number'
              ? `${here} ${unit} here`
              : all !== null
                ? `${all} ${unit} per garment`
                : m.type === 'fabric'
                  ? m.composition
                  : null,
          ].filter(Boolean);
          return (
            <li key={n.key} className="flex items-center gap-2">
              <MaterialThumb material={m} size={28} />
              <span className="min-w-0">
                <span className="block truncate font-medium">{m.name}</span>
                <span className="block text-[11px] text-muted-foreground">
                  {details.join(' · ')}
                </span>
                {n.short ? (
                  <span className="block text-[11px] text-status-needs-review">{n.short}</span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
      {pinned ? (
        <div className="flex gap-1.5 border-t pt-1.5">
          {(['fabric', 'materials'] as const).map((t) => (
            <button
              key={t}
              type="button"
              className="flex-1 rounded border px-2 py-1 text-[11px] hover:bg-accent"
              onClick={() => show(t)}
              data-testid={`piece-card-${t}`}
            >
              {t === 'fabric' ? 'Change fabric' : 'Change materials'}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground">Click the icons to change them.</p>
      )}
    </div>
  );
}
