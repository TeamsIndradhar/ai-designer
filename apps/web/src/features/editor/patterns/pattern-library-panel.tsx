'use client';

import type { PatternLibraryItem, SavePatternLibraryItem } from '@ai-designer/contracts';
import {
  garmentSpec,
  type PartSurfaceInput,
  type PatternPiece,
  type PatternSpec,
  patternSpecSchema,
} from '@ai-designer/garment-model';
import {
  applyLibraryItem,
  effectsLabel,
  libraryPayload,
  libraryParts,
  type PartInfo,
  partInfo,
  partEffects,
  partPreview,
  partStyles,
  withPartStyle,
  withSurface,
} from '@ai-designer/pattern-model';
import { useMutation } from '@tanstack/react-query';
import { CheckIcon, ChevronRightIcon, LibraryIcon, PaletteIcon } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { patternLibraryApi } from '@/features/library/pattern-library-api';
import {
  LibraryItemCard,
  SaveToLibraryDialog,
  useInvalidateLibrary,
  useSavedPatterns,
} from '@/features/library/saved-patterns';
import { useOrganization } from '@/features/organizations/organization-provider';
import { Thumb } from '@/features/patterns/cad/part-library';
import { SurfaceEditor } from '@/features/patterns/surface/surface-editor';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { PanelTabContent, PanelTabs } from '../components/panel-tabs';
import { useEditor } from '../store-context';

import { usePartFocus, usePatternLeftTab } from './library-store';
import { ALL_GARMENTS, useGarmentPieces, usePatternUi, useRedraft, useSetSpec } from './pattern-ui';
import { PatternPieceList } from './pattern-workspace';
import { pieceProfile, useSelectedPiece } from './piece-panels';
import { SketchPanel } from './sketch-panel';

/**
 * Library tab of the pattern editor (ADR-077): every part the garment offers — collar, front, back,
 * sleeve, cuffs, pockets, legs… — with its styles drawn as small drafted pieces. Picking a style
 * redrafts the garment; each style says what else it changes (a camp collar adds a back neck
 * facing, notched lapels reshape the front). Parts not in the garment yet (no collar) can be added.
 */

const TABS = [
  { id: 'pieces', label: 'Pieces' },
  { id: 'library', label: 'Library' },
  { id: 'sketch', label: 'Sketch' },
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
      render={(tab) =>
        tab === 'pieces' ? (
          <PatternPieceList />
        ) : tab === 'sketch' ? (
          <SketchPanel />
        ) : (
          <PatternLibraryPanel />
        )
      }
    />
  );
}

const templateOf = (p: PatternPiece) => p.draft?.template ?? p.partOf ?? null;

export function PatternLibraryPanel() {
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
  // U2 (ADR-115): with a piece selected only its part's styles are shown.
  const profile = pieceProfile(useSelectedPiece());
  if (!spec) return null;
  if (profile) {
    const own = libraryParts(spec, profile.garment).filter((p) => p.id === profile.id);
    return (
      <div
        className="flex h-full min-w-0 flex-col gap-1 overflow-x-hidden overflow-y-auto p-2 text-[12px]"
        data-testid="pattern-library"
      >
        <p className="flex items-center gap-1.5 px-1 text-[11px] text-muted-foreground">
          <LibraryIcon className="size-3.5" aria-hidden /> Styles for the{' '}
          {profile.title.toLowerCase()}. Clear the selection to see every part.
        </p>
        {own.map((p) => (
          <PartRow
            key={`${p.garment}-${p.id}`}
            part={p}
            spec={spec}
            canEdit={canEdit}
            pieces={garments.pieces}
            open
            onToggle={() => undefined}
          />
        ))}
      </div>
    );
  }
  return (
    <div
      className="flex h-full min-w-0 flex-col gap-1 overflow-x-hidden overflow-y-auto p-2 text-[12px]"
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
              className={cn('rounded-md border px-2 py-0.5', choice(t.key === garment))}
            >
              {t.name}
            </button>
          ))}
        </div>
      ) : null}
      <GarmentColours spec={spec} garment={garment} canEdit={canEdit} />
      <SavedGarments spec={spec} garment={garment} canEdit={canEdit} />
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
  const colours = g === -1;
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
          <div className="flex flex-wrap gap-1" role="tablist">
            {groups.map((x, i) => (
              <button
                key={x.key}
                type="button"
                role="tab"
                aria-selected={!colours && x.key === group.key}
                onClick={() => setG(i)}
                className={cn(
                  'rounded px-1.5 py-0.5 text-[11px]',
                  choice(!colours && x.key === group.key),
                )}
                data-testid={`library-group-${x.key}`}
              >
                {x.label}
              </button>
            ))}
            <button
              type="button"
              role="tab"
              aria-selected={colours}
              onClick={() => setG(-1)}
              className={cn(
                'flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px]',
                choice(colours),
              )}
              data-testid="library-group-colour"
            >
              <PaletteIcon className="size-3" aria-hidden /> Colour &amp; print
            </button>
          </div>
          {colours ? (
            <PartColours spec={spec} part={part} canEdit={canEdit} />
          ) : (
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
          )}
          <SavedForPart part={part} spec={spec} canEdit={canEdit} />
        </div>
      ) : null}
    </section>
  );
}

const surfaceLabel = (s: PartSurfaceInput | null) =>
  s
    ? [s.colorName, s.print?.kind && s.print.kind !== 'solid' ? s.print.kind : null, s.fabricName]
        .filter(Boolean)
        .join(' ')
    : '';

/** Colour, print and fabric of the whole garment (ADR-079). */
function GarmentColours({
  spec,
  garment,
  canEdit,
}: {
  spec: PatternSpec;
  garment: string;
  canEdit: boolean;
}) {
  const { active } = useOrganization();
  const setSpec = useSetSpec();
  const [open, setOpen] = useState(false);
  const value = spec.surface?.[garment]?.base ?? null;
  return (
    <section className="rounded-md border bg-background" data-testid="library-garment-colour">
      <button
        type="button"
        className="flex w-full items-center gap-1.5 px-2 py-1.5 text-left hover:bg-accent"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        data-testid="library-garment-colour-toggle"
      >
        <ChevronRightIcon className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
        <PaletteIcon className="size-3.5 text-muted-foreground" aria-hidden />
        <span className="shrink-0 font-medium whitespace-nowrap">Colour &amp; print</span>
        <span className="ml-auto min-w-0 truncate text-[11px] text-muted-foreground">
          {value ? surfaceLabel(value) || 'set' : 'whole garment'}
        </span>
      </button>
      {open ? (
        <div className="border-t p-2">
          <SurfaceEditor
            orgId={active.id}
            scope="whole garment"
            value={value}
            disabled={!canEdit}
            onChange={(next) =>
              setSpec(
                withSurface(spec, garment, null, next),
                next
                  ? `Garment colour: ${surfaceLabel(next) || 'changed'}`
                  : 'Garment colour removed',
              )
            }
          />
        </div>
      ) : null}
    </section>
  );
}

/** Colour, print and fabric of one part over the garment's (a white collar, striped cuffs). */
function PartColours({
  spec,
  part,
  canEdit,
}: {
  spec: PatternSpec;
  part: PartInfo;
  canEdit: boolean;
}) {
  const { active } = useOrganization();
  const setSpec = useSetSpec();
  const g = spec.surface?.[part.garment];
  return (
    <SurfaceEditor
      orgId={active.id}
      scope={part.title.toLowerCase()}
      value={g?.parts[part.id] ?? null}
      inherited={g?.base ?? null}
      disabled={!canEdit}
      onChange={(next) =>
        setSpec(
          withSurface(spec, part.garment, part.id, next),
          next
            ? `${part.title} colour: ${surfaceLabel(next) || 'changed'}`
            : `${part.title}: same colour as the garment`,
        )
      }
    />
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

/** Put a library item into the design (one undoable operation). */
function useApplyLibraryItem() {
  const { active } = useOrganization();
  const state = useEditor((s) => s.display);
  const apply = useEditor((s) => s.apply);
  const invalidate = useInvalidateLibrary();
  return useMutation({
    mutationFn: async ({ item, garment }: { item: PatternLibraryItem; garment: string }) => {
      const detail = await patternLibraryApi.use(active.id, item.id);
      const out = applyLibraryItem(state, state.patternSpec!, garment, {
        patternSpec: detail.payload.patternSpec as unknown as PatternSpec,
        patternPieces: detail.payload.patternPieces as unknown as PatternPiece[],
        partId: detail.partId,
      });
      apply(
        {
          type: 'set_pattern_draft',
          patternSpec: out.patternSpec,
          components: out.components,
          patternPieces: out.patternPieces,
          garmentType: out.garmentType,
          garmentCategory: out.garmentCategory,
        },
        { label: `Use ${item.name} (${item.displayId}) from the library` },
      );
      return { item, replaced: out.replaced };
    },
    onSuccess: async ({ item, replaced }) => {
      toast.success(`Used “${item.name}”`, {
        description: `${replaced} piece${replaced === 1 ? '' : 's'} from the library; the rest redrafted to match.`,
      });
      await invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not use it'),
  });
}

/** Saved garments of this family (search), and "save this garment". */
function SavedGarments({
  spec,
  garment,
  canEdit,
}: {
  spec: PatternSpec;
  garment: string;
  canEdit: boolean;
}) {
  const { can } = useOrganization();
  const state = useEditor((s) => s.display);
  const designId = useEditor((s) => s.meta.design.id);
  const designName = useEditor((s) => s.meta.design.name);
  const family = useMemo(
    () => garmentSpec(patternSpecSchema.parse(spec), garment).family,
    [spec, garment],
  );
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const q = useDeferredValue(text.trim());
  const [saving, setSaving] = useState(false);
  const saved = useSavedPatterns(
    { kind: 'garment', family, scope: 'all', sort: 'recent', limit: 24, ...(q ? { q } : {}) },
    open,
  );
  const use = useApplyLibraryItem();
  return (
    <section className="rounded-md border bg-background" data-testid="library-saved-garments">
      <div className="flex items-center gap-1 px-2 py-1.5">
        <button
          type="button"
          className="flex flex-1 items-center gap-1.5 text-left"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          data-testid="library-saved-toggle"
        >
          <ChevronRightIcon className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
          <span className="font-medium">Saved garments</span>
        </button>
        {can('artifact.create') ? (
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-[11px] text-violet-700 hover:bg-accent dark:text-violet-300"
            onClick={() => setSaving(true)}
            data-testid="library-save-garment"
          >
            Save this garment…
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="flex flex-col gap-1.5 border-t p-2">
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search saved garments…"
            className="h-7 text-[12px]"
            aria-label="Search saved garments"
          />
          {saved.items.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">
              {saved.isLoading ? 'Loading…' : 'No saved garments of this kind yet.'}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-1.5">
              {saved.items.map((item) => (
                <LibraryItemCard
                  key={item.id}
                  item={item}
                  compact
                  actions={
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 w-full text-[11px]"
                      disabled={!canEdit || use.isPending}
                      onClick={() => use.mutate({ item, garment })}
                      data-testid="saved-use"
                    >
                      Use
                    </Button>
                  }
                />
              ))}
            </div>
          )}
        </div>
      ) : null}
      <SaveToLibraryDialog
        open={saving}
        onClose={() => setSaving(false)}
        title="Save this garment to the library"
        defaultName={designName}
        build={() => ({
          kind: 'garment',
          sourceDesignId: designId,
          payload: libraryPayload(
            spec,
            state.patternPieces ?? [],
            garment,
          ) as unknown as SavePatternLibraryItem['payload'],
        })}
      />
    </section>
  );
}

/** Saved versions of one part (any garment of the family), and "save this part". */
function SavedForPart({
  part,
  spec,
  canEdit,
}: {
  part: PartInfo;
  spec: PatternSpec;
  canEdit: boolean;
}) {
  const { can } = useOrganization();
  const state = useEditor((s) => s.display);
  const designId = useEditor((s) => s.meta.design.id);
  const designName = useEditor((s) => s.meta.design.name);
  const saved = useSavedPatterns({
    kind: 'part',
    partId: part.id,
    scope: 'all',
    sort: 'popular',
    limit: 24,
  });
  const use = useApplyLibraryItem();
  const [saving, setSaving] = useState(false);
  const present = (state.patternPieces ?? []).some((p) => {
    const t = p.draft?.template ?? p.partOf ?? null;
    const info = t ? partInfo(spec, t) : null;
    return info?.id === part.id && info.garment === part.garment;
  });
  return (
    <div className="flex flex-col gap-1.5 border-t pt-2" data-testid="library-saved-parts">
      <div className="flex items-center">
        <span className="text-[11px] font-semibold text-muted-foreground">
          Saved {part.title.toLowerCase()}
        </span>
        {present && can('artifact.create') ? (
          <button
            type="button"
            className="ml-auto rounded px-1.5 py-0.5 text-[11px] text-violet-700 hover:bg-accent dark:text-violet-300"
            onClick={() => setSaving(true)}
            data-testid="library-save-part"
          >
            Save this {part.title.toLowerCase()}…
          </button>
        ) : null}
      </div>
      {saved.items.length ? (
        <div className="grid grid-cols-2 gap-1.5">
          {saved.items.map((item) => (
            <LibraryItemCard
              key={item.id}
              item={item}
              compact
              actions={
                <Button
                  size="sm"
                  variant="outline"
                  className="h-6 w-full text-[11px]"
                  disabled={!canEdit || use.isPending}
                  onClick={() => use.mutate({ item, garment: part.garment })}
                  data-testid="saved-use"
                >
                  Use
                </Button>
              }
            />
          ))}
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground">None saved yet.</p>
      )}
      <SaveToLibraryDialog
        open={saving}
        onClose={() => setSaving(false)}
        title={`Save this ${part.title.toLowerCase()} to the library`}
        defaultName={`${designName} — ${part.title.toLowerCase()}`}
        build={() => ({
          kind: 'part',
          partId: part.id,
          sourceDesignId: designId,
          payload: libraryPayload(
            spec,
            state.patternPieces ?? [],
            part.garment,
            part.id,
          ) as unknown as SavePatternLibraryItem['payload'],
        })}
      />
    </div>
  );
}
