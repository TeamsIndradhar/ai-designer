import type { LucideIcon } from 'lucide-react';

export interface PieceBadge {
  key: string;
  icon: LucideIcon;
  /** "Cotton lawn", or "Buttons missing". */
  label: string;
  missing: boolean;
  /** The material's colour, when it has one. */
  color?: string | null;
}

/** The materials of a piece as small round icons over its top edge; amber = still missing. */
export function PieceBadges({
  badges,
  bounds,
  k,
  strong,
  onPoint,
}: {
  badges: readonly PieceBadge[];
  bounds: { x: number; y: number; width: number };
  /** Millimetres per screen pixel: the icons keep their size at every zoom. */
  k: number;
  strong: boolean;
  /**
   * The pointer is on the icons (`hover`), left them (`leave`) or clicked them. Null while a drawing
   * tool is active: then clicks go to the piece underneath.
   */
  onPoint?: ((what: 'hover' | 'leave' | 'click', at: DOMRect) => void) | null;
}) {
  const size = 16;
  const gap = 4;
  // Narrow on screen (zoomed out): only what is missing, if even that fits.
  const room = Math.max(1, Math.floor(bounds.width / k / (size + gap)));
  const list = (
    badges.length > room
      ? [...badges].sort((a, b) => Number(b.missing) - Number(a.missing))
      : badges
  ).slice(0, room);
  if (bounds.width / k < size) return null;
  return (
    <g
      transform={`translate(${bounds.x} ${bounds.y}) scale(${k})`}
      opacity={strong ? 1 : 0.85}
      pointerEvents={onPoint ? 'all' : 'none'}
      style={onPoint ? { cursor: 'pointer' } : undefined}
      onPointerEnter={(e) => onPoint?.('hover', e.currentTarget.getBoundingClientRect())}
      onPointerLeave={(e) => onPoint?.('leave', e.currentTarget.getBoundingClientRect())}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onPoint?.('click', e.currentTarget.getBoundingClientRect());
      }}
      data-testid="piece-badges"
    >
      {/* One target for the row, gaps included. */}
      <rect
        x={-3}
        y={-size - 21}
        width={list.length * (size + gap) + 2}
        height={size + 6}
        fill="transparent"
      />
      {list.map((b, i) => (
        <g
          key={b.key}
          transform={`translate(${i * (size + gap)} ${-size - 18})`}
          data-missing={b.missing}
          aria-label={b.label}
          data-testid="piece-badge"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={size / 2}
            fill={b.missing ? '#fef3c7' : '#ffffff'}
            stroke={b.missing ? '#d97706' : (b.color ?? '#16a34a')}
            strokeWidth={b.missing ? 1.5 : 2}
            strokeDasharray={b.missing ? '2.5 2' : undefined}
          />
          <b.icon
            x={3.5}
            y={3.5}
            width={9}
            height={9}
            color={b.missing ? '#b45309' : '#166534'}
            strokeWidth={2.4}
          />
        </g>
      ))}
    </g>
  );
}
