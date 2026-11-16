'use client';

import type { PatternPiece, PatternSpec } from '@ai-designer/garment-model';
import {
  effectsLabel,
  libraryParts,
  type PartInfo,
  partInfo,
  partEffects,
  partPreview,
  partStyles,
  withPartStyle,
} from '@ai-designer/pattern-model';
import { CheckIcon, ChevronRightIcon, LibraryIcon } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Thumb } from '@/features/patterns/cad/part-library';
import { cn } from '@/lib/utils';

import { PanelTabContent, PanelTabs } from '../components/panel-tabs';
import { useEditor } from '../store-context';

import { usePartFocus, usePatternLeftTab } from './library-store';
import { ALL_GARMENTS, useGarmentPieces, usePatternUi, useRedraft } from './pattern-ui';
import { PatternPieceList } from './pattern-workspace';

/**
 * Library tab of the pattern editor (ADR-077): every part the garment offers — collar, front, back,
 * sleeve, cuffs, pockets, legs… — with its styles drawn as small drafted pieces. Picking a style
 * redrafts the garment; each style says what else it changes (a camp collar adds a back neck
 * facing, notched lapels reshape the front). Parts not in the garment yet (no collar) can be added.
 */

const TABS = [
  { id: 'pieces', label: 'Pieces' },
  { id: 'library', label: 'Library' },
] as const;

export function PatternLeftTabs() {
  return (
    <PanelTabs name="pattern-left" label="Pattern panel" tabs={TABS} store={usePatternLeftTab} />
  );
}

export function PatternLeftContent() {
  return (
    <PanelTabContent
      name="pattern-left"
      store={usePatternLeftTab}
      render={(tab) => (tab === 'pieces' ? <PatternPieceList /> : <PatternLibraryPanel />)}
    />
  );
}

const templateOf = (p: PatternPiece) => p.draft?.template ?? p.partOf ?? null;

function PatternLibraryPanel() {
  const spec = useEditor((s) => s.display.patternSpec) ?? null;
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const garments = useGarmentPieces();
  const [pick, setPick] = useState<string>('main');
  const garment =
    garments.tabs.length === 0
      ? 'main'
      : garments.active !== ALL_GARMENTS
        ? garments.active
        : garments.tabs.some((t) => t.key === pick)
          ? pick
          : garments.tabs[0]!.key;
  const parts = useMemo(() => (spec ? libraryParts(spec, garment) : []), [spec, garment]);
  const focus = usePartFocus((s) => s.focus);
  const setFocus = usePartFocus((s) => s.setFocus);
  if (!spec) return null;
  return (
    <div
      className="flex h-full flex-col gap-1 overflow-auto p-2 text-[12px]"
      data-testid="pattern-library"
    >
      <p className="flex items-center gap-1.5 px-1 text-[11px] text-muted-foreground">
        <LibraryIcon className="size-3.5" aria-hidden /> Styles for every part. Picking one redrafts
        the garment.
      </p>
      {garments.tabs.length && garments.active === ALL_GARMENTS ? (
        <div className="flex flex-wrap gap-1 px-1" role="group" aria-label="Garment">
          {garments.tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              aria-pressed={t.key === garment}
              onClick={() => setPick(t.key)}
              className={cn(
                'rounded-md border px-2 py-0.5',
                t.key === garment ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
              )}
            >
              {t.name}
            </button>
          ))}
        </div>
      ) : null}
      {parts.map((p) => (
        <PartRow
          key={`${p.garment}-${p.id}`}
          part={p}
          spec={spec}
          canEdit={canEdit}
          pieces={garments.pieces}
          open={focus?.id === p.id && focus.garment === p.garment}
          onToggle={(open) => setFocus(open ? { id: p.id, garment: p.garment } : null)}
        />
      ))}
    </div>
  );
}

function PartRow({
  part,
  spec,
  canEdit,
  pieces,
  open,
  onToggle,
}: {
  part: PartInfo;
  spec: PatternSpec;
  canEdit: boolean;
  pieces: readonly PatternPiece[];
  open: boolean;
  onToggle: (open: boolean) => void;
}) {
  const ui = usePatternUi();
  const redraft = useRedraft();
  const groups = useMemo(() => partStyles(spec, part), [spec, part]);
  const [g, setG] = useState(0);
  const group = groups[g] ?? groups[0]!;
  const own = pieces.filter((x) => {
    const info = partInfo(spec, templateOf(x));
    return info?.id === part.id && info.garment === part.garment;
  });
  const current = groups[0]!.options.find((o) => o.value === groups[0]!.current)?.label;
  return (
    <section className="rounded-md border bg-background" data-testid={`library-part-${part.id}`}>
      <button
        type="button"
        className="flex w-full items-center gap-1.5 px-2 py-1.5 text-left hover:bg-accent"
        aria-expanded={open}
        onClick={() => {
          onToggle(!open);
          // Show the part on the canvas and in the flat.
          const first = own[0];
          if (first) {
            ui.setSelected(first.pieceId);
            ui.cad.current?.reveal?.(first.pieceId);
          }
        }}
        data-testid="library-part-toggle"
      >
        <ChevronRightIcon className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
        <span className="font-medium">{part.title}</span>
        <span className="ml-auto truncate text-[11px] text-muted-foreground">
          {own.length ? current : 'not in the garment'}
        </span>
      </button>
      {open ? (
        <div className="flex flex-col gap-1.5 border-t p-2">
          {groups.length > 1 ? (
            <div className="flex flex-wrap gap-1" role="tablist">
              {groups.map((x, i) => (
                <button
                  key={x.key}
                  type="button"
                  role="tab"
                  aria-selected={x.key === group.key}
                  onClick={() => setG(i)}
                  className={cn(
                    'rounded px-1.5 py-0.5 text-[11px]',
                    x.key === group.key ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
                  )}
                  data-testid={`library-group-${x.key}`}
                >
                  {x.label}
                </button>
              ))}
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-1.5">
            {group.options.map((o) => (
              <Option
                key={String(o.value)}
                spec={spec}
                part={part}
                groupKey={group.key}
                value={o.value}
                label={o.label}
                current={o.value === group.current}
                disabled={!canEdit}
                onPick={() =>
                  redraft(
                    withPartStyle(spec, part.garment, group.key, o.value),
                    `${part.title} ${group.label.toLowerCase()}: ${o.label}`,
                  )
                }
              />
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function Option({
  spec,
  part,
  groupKey,
  value,
  label,
  current,
  disabled,
  onPick,
}: {
  spec: PatternSpec;
  part: PartInfo;
  groupKey: string;
  value: string | boolean | number;
  label: string;
  current: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  const outlines = useMemo(
    () => partPreview(spec, part, groupKey, value),
    [spec, part, groupKey, value],
  );
  const effects = useMemo(
    () => (current ? [] : partEffects(spec, part, groupKey, value)),
    [spec, part, groupKey, value, current],
  );
  const unavailable = effects === null;
  const note = effects ? effectsLabel(effects) : 'Not available for this garment';
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={disabled || current || unavailable}
      aria-pressed={current}
      title={note || undefined}
      className={cn(
        'flex flex-col items-stretch gap-0.5 rounded-md border p-1 text-left transition-colors disabled:cursor-default',
        current ? 'border-violet-500 bg-violet-50 dark:bg-violet-950/40' : 'hover:bg-accent',
        unavailable && 'opacity-40',
      )}
      data-testid="library-option"
    >
      <Thumb outlines={outlines} />
      <span className="flex items-center gap-1 text-[11px] leading-tight font-medium">
        {current ? <CheckIcon className="size-3 text-violet-600" aria-hidden /> : null}
        {label}
      </span>
      {note && !current ? (
        <span
          className="line-clamp-2 text-[10px] leading-tight text-amber-700 dark:text-amber-400"
          data-testid="library-effects"
        >
          {note}
        </span>
      ) : null}
    </button>
  );
}
