'use client';

import type { PatternPiece } from '@ai-designer/garment-model';
import { EDGE_LABELS, measurePiece } from '@ai-designer/pattern-model';
import { ChevronDownIcon } from 'lucide-react';
import { useMemo } from 'react';

import { fmt, type Unit } from '@/features/patterns/options';

import { useGarmentPieces, usePatternUi } from './pattern-ui';

/**
 * Measurement with the whole garment highlighted (ADR-132): every pattern piece with its size and the
 * length of each edge, to read. The body the garment is made for is chosen when the design starts; a
 * value is changed on its own piece.
 */
export function GarmentMeasurements({ unit }: { unit: Unit }) {
  const { pieces } = useGarmentPieces();
  return (
    <div className="flex flex-col gap-2 text-[12px]" data-testid="garment-measurements">
      <p className="text-muted-foreground">
        Pattern pieces as drawn, without seam allowance. Open a piece to change its measurements.
      </p>
      {pieces.map((p) => (
        <Piece key={p.pieceId} piece={p} pieces={pieces} unit={unit} />
      ))}
    </div>
  );
}

const words = (edge: string) => EDGE_LABELS[edge] ?? edge.replaceAll('_', ' ');

function Piece({
  piece,
  pieces,
  unit,
}: {
  piece: PatternPiece;
  pieces: readonly PatternPiece[];
  unit: Unit;
}) {
  const { setSelected, setMeasureHover, cad } = usePatternUi();
  const m = useMemo(() => measurePiece(piece, pieces), [piece, pieces]);
  const length = (mm: number) => `${fmt(mm, unit)} ${unit}`;
  return (
    <details open className="group rounded-md border" data-testid="garment-measure-piece">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-2 py-1.5 font-semibold [&::-webkit-details-marker]:hidden">
        <ChevronDownIcon
          className="size-3.5 shrink-0 -rotate-90 transition-transform group-open:rotate-0"
          aria-hidden
        />
        <span className="min-w-0 flex-1 truncate">{piece.name}</span>
        <span className="font-normal text-muted-foreground">
          cut {piece.cutQuantity}
          {piece.foldLine ? ' on the fold' : ''}
        </span>
      </summary>
      <dl className="border-t px-2 py-1">
        <Row label="Width" value={length(m.widthMm)} />
        <Row label="Length" value={length(m.lengthMm)} />
        {m.edges.map((e) => (
          <Row
            key={e.edge}
            label={words(e.edge)}
            value={length(e.lengthMm)}
            onHover={(on) => setMeasureHover(on ? { pieceId: piece.pieceId, edge: e.edge } : null)}
          />
        ))}
      </dl>
      <button
        type="button"
        className="w-full border-t px-2 py-1 text-left text-[11px] text-primary hover:bg-accent"
        onClick={() => {
          setMeasureHover(null);
          setSelected(piece.pieceId);
          cad.current?.reveal?.(piece.pieceId);
        }}
        data-testid="garment-measure-open"
      >
        Open {piece.name}
      </button>
    </details>
  );
}

function Row({
  label,
  value,
  onHover,
}: {
  label: string;
  value: string;
  onHover?: (on: boolean) => void;
}) {
  return (
    <div
      className="flex justify-between gap-2 rounded px-1 py-0.5 hover:bg-accent"
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
    >
      <dt className="min-w-0 truncate capitalize">{label}</dt>
      <dd className="shrink-0 tabular-nums">{value}</dd>
    </div>
  );
}
