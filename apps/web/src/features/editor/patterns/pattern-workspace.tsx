'use client';

import { type PatternPiece, patternSpecSchema } from '@ai-designer/garment-model';
import {
  deleteNodes,
  draftPattern,
  draftToState,
  EDGE_LABELS,
  ensurePath,
  mirrorPiece,
  nestedOutlines,
  pathEdgeLength,
  piecesToDxf,
  pieceBounds,
  pieceDimensions,
  resizePiece,
  rotatePiece,
  seamChecks,
  setEdgeLength,
  edgeAllowance,
  edgeOnFold,
  setNodePosition,
  setSegmentCurved,
  setSmooth,
  sizesFor,
  spreadPiece,
  withPath,
  partOfTemplate,
} from '@ai-designer/pattern-model';
import {
  LayoutGridIcon,
  PackageIcon,
  FlipHorizontal2Icon,
  FlipVertical2Icon,
  RotateCcwIcon,
  RotateCwIcon,
  ScissorsIcon,
  Trash2Icon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { assetContentUrl } from '@/features/assets/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { type CadSettings, PatternCad } from '@/features/patterns/cad/pattern-cad';
import { type CadTool, TOOLS } from '@/features/patterns/cad/tools';
import { type FlatGroup, FlatPanel } from '@/features/patterns/flat/flat-view';
import { GarmentStyleForms } from '@/features/patterns/garment-forms';
import { fmt, type Unit } from '@/features/patterns/options';
import { ChecksList, GarmentBasics, MeasurementsForm } from '@/features/patterns/pattern-forms';
import { fabricUrlFor } from '@/features/patterns/surface/surface-editor';
import { CustomSizesButton, SizeTableButton } from '@/features/sizes/size-table-dialogs';
import { sizeChoiceLabel, takePendingSize, withSizeChoice } from '@/features/studio/size-choice';
import { useFlag } from '@/lib/flags';
import { cn } from '@/lib/utils';

import { LookCard, useLookViews } from '../looks/look-card';
import { useFollowUpQuestions } from '../messages/follow-ups';
import { usePointShapeSuggestions } from '../messages/point-suggestions';
import { useEditor } from '../store-context';

import { AiPromptBar, usePromptScope } from './ai-prompt-bar';
import {
  ArrangeOptions,
  CategoryBar,
  OverviewDialog,
  PrintDialog,
  ConstructActions,
  FitOptions,
  OptionsStrip,
  RailAction,
  ToolRail,
  TransformActions,
  useArrange,
  ViewOptions,
} from './cad-chrome';
import { ConversationPanel } from './conversation-panel';
import { GarmentMeasurements } from './garment-measurements';
import { usePartFocus, usePatternSideTab } from './library-store';
import { MarkOptions } from './markings-panel';
import { MATERIAL_ICONS } from './material-icon';
import { needLabel, needsOnTab, pieceNeeds } from './material-status';
import { MeasurementsPanel } from './measurements-panel';
import {
  PatternUiProvider,
  ALL_GARMENTS,
  useChangePieces,
  useSetMarkups,
  useSetTrims,
  useEditPiece,
  useGarmentPieces,
  usePatternUi,
  useRedraft,
} from './pattern-ui';
import { PieceCard, usePieceCard } from './piece-card';
import { mentionsPiece } from './piece-panels';
import { RecordStepBar } from './record-step';
import { ReferenceImages } from './reference-images';
import { SketchOptions } from './sketch-panel';

export { PatternUiProvider };

/**
 * Component 2 (ADR-058/059): the pattern editor — a small CAD for flat patterns. Pieces only, with
 * real-scale rulers, grid, snapping and 1:1 zoom; the sketch as a side reference. Change the pattern
 * by measurements and style (redrafted, stays sewable), or edit pieces directly: Bézier points and
 * curves with exact coordinates, lengthen/widen across a line, exact seam lengths, resize, rotate,
 * mirror, move. Every change is a design operation (undo, save, revisions). DXF and 1:1 print out.
 */

// ── left: pieces ─────────────────────────────────────────────────────────────

/** Stable empty list (a fresh `[]` in a store selector re-renders forever). */
const NO_PIECES: never[] = [];

const NO_MARKUPS: never[] = [];

export function PatternPieceList() {
  const state = useEditor((s) => s.display);
  const { selected, setSelected } = usePatternUi();
  const { also, toggle, clear } = usePromptScope();
  const lit = (id: string) => selected === id || (!!selected && also.includes(id));
  const { pieces } = useGarmentPieces();
  const byId = new Map(state.components.map((c) => [c.componentId, c]));
  // Co-ord sets: the garment (set_garment) each part belongs to.
  const garmentOf = (id: string) => {
    let c = byId.get(id);
    for (let guard = 0; c && guard < 10; guard++) {
      if (c.componentType === 'set_garment') return c;
      c = c.parentComponentId ? byId.get(c.parentComponentId) : undefined;
    }
    return null;
  };
  const groups = state.components
    .filter((c) => c.parentComponentId !== null)
    .map((c) => ({
      c,
      g: garmentOf(c.componentId),
      pieces: pieces.filter((p) => p.componentId === c.componentId),
    }))
    .filter((g) => g.pieces.length);
  return (
    <nav
      aria-label="Pattern pieces"
      className="flex min-h-0 flex-1 flex-col overflow-auto p-2 text-[13px]"
      data-testid="piece-list"
    >
      {groups.map(({ c, g, pieces: list }, i) => (
        <div key={c.componentId} className="mb-2">
          {g && groups[i - 1]?.g?.componentId !== g.componentId ? (
            <div
              className="mt-1 mb-1 border-b px-1 pb-0.5 text-[12px] font-semibold"
              data-testid="piece-list-garment"
            >
              {g.displayName}
            </div>
          ) : null}
          <div className="px-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            {c.displayName}
          </div>
          {list.map((p) => (
            <button
              key={p.pieceId}
              type="button"
              onClick={(e) => {
                // Ctrl / ⌘-click highlights several, as on the canvas.
                if ((e.ctrlKey || e.metaKey) && selected) {
                  if (selected !== p.pieceId) toggle(p.pieceId);
                  return;
                }
                clear();
                setSelected(p.pieceId);
              }}
              aria-pressed={lit(p.pieceId)}
              className={cn(
                'flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-accent',
                lit(p.pieceId) && 'bg-accent font-medium',
              )}
              data-testid="piece-list-item"
            >
              <ScissorsIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="flex-1 truncate">{p.name}</span>
              {pieceNeeds(state, p).map((n) => {
                const Icon = MATERIAL_ICONS[n.type];
                return (
                  <span
                    key={n.key}
                    title={needLabel(n)}
                    className={
                      n.material && !n.short ? 'text-status-confirmed' : 'text-status-needs-review'
                    }
                    data-testid={n.material ? 'need-met' : 'need-missing'}
                  >
                    <Icon className="size-3.5" aria-hidden />
                    <span className="sr-only">{needLabel(n)}</span>
                  </span>
                );
              })}
              <span className="text-[11px] text-muted-foreground">×{p.cutQuantity}</span>
              {p.source === 'user' ? (
                <span
                  className="rounded bg-status-needs-review/15 px-1 text-[10px] text-status-needs-review"
                  title="Edited by hand — not redrafted"
                >
                  edited
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}

// ── centre: canvas + side reference ─────────────────────────────────────────

export function PatternViewport() {
  const state = useEditor((s) => s.display);
  const designName = useEditor((s) => s.meta.design.name);
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const ui = usePatternUi();
  const {
    selected,
    setSelected,
    unit,
    tool,
    setTool,
    category,
    settings,
    setSettings,
    nodes,
    setNodes,
  } = ui;
  const edit = useEditPiece();
  const changePieces = useChangePieces();
  const setMarkups = useSetMarkups();
  const setTrims = useSetTrims();
  const redraftStyle = useRedraft();
  const { active } = useOrganization();
  const fabricUrl = useMemo(() => fabricUrlFor(active.id), [active.id]);
  // Accessories show their picture in the box of their mark (ADR-134).
  const pictures = useMemo(
    () =>
      new Map(
        (state.materials ?? []).flatMap((m) =>
          m.type !== 'fabric' && m.assetIds[0]
            ? [[m.id, assetContentUrl(active.id, m.assetIds[0], 'preview_1024')] as const]
            : [],
        ),
      ),
    [active.id, state.materials],
  );
  const [refOpen, setRefOpen] = useState(true);
  const [calOpen, setCalOpen] = useState(false);
  const [fabricCm, setFabricCm] = useState(150);
  const cad = ui.cad;
  const garments = useGarmentPieces();
  const pieces = garments.pieces;
  // Masking: the pieces alone, without materials, measurements or anything else on them.
  const openTab = usePatternSideTab((s) => s.tab);
  const masking = category === 'details' || openTab === 'markings';
  const picked = usePromptScope((s) => s.also);
  const alsoSelected = useMemo(
    () => (ui.whole ? pieces.map((p) => p.pieceId) : picked),
    [ui.whole, pieces, picked],
  );
  useFollowUpQuestions(pieces, canEdit);
  useStartSize(canEdit);
  usePointShapeSuggestions(state.markups ?? NO_MARKUPS, canEdit);
  const piece = pieces.find((p) => p.pieceId === selected) ?? null;
  // ADR-125: each piece shows what it is made with, and what is still missing — of the open tab.
  const badges = useMemo(
    () =>
      new Map(
        pieces.map((p) => [
          p.pieceId,
          needsOnTab(pieceNeeds(state, p), openTab).map((n) => ({
            key: n.key,
            icon: MATERIAL_ICONS[n.type],
            label: needLabel(n),
            missing: !n.material || !!n.short,
            color: n.material?.color ?? null,
          })),
        ]),
      ),
    [pieces, state, openTab],
  );
  const arrange = useArrange(pieces, fabricCm);
  // All-sizes view (ADR-072).
  const spec = state.patternSpec;
  const sizeList = useMemo(
    () =>
      spec
        ? {
            all: [...sizesFor(spec.audience, spec.sizeSystem, spec.customChart ?? null)],
            base: spec.size,
          }
        : null,
    [spec],
  );
  const nested = useMemo(() => {
    if (!ui.nested?.length || !spec || !sizeList) return null;
    const order = sizeList.all.filter((s) => ui.nested!.includes(s));
    return nestedOutlines(pieces, spec, order).map((x) => ({
      ...x,
      index: sizeList.all.indexOf(x.size),
      baseIndex: sizeList.all.indexOf(sizeList.base),
    }));
  }, [ui.nested, spec, sizeList, pieces]);
  const sources = (state.sources ?? []).filter(
    (s) => s.role === 'sketch' || s.role === 'reference',
  );
  const exportDxf = () => {
    const blob = new Blob([piecesToDxf(pieces)], { type: 'application/dxf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${designName.replace(/[^\w-]+/g, '_') || 'pattern'}.dxf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const { printing, setPrinting } = ui;
  const lookViews = useLookViews();
  const card = usePieceCard(setSelected);
  const looksShown = !!lookViews.views.length || lookViews.drawing;
  // Garment flat drawn live from the pieces (ADR-065), one per garment on the All tab.
  // Switched off for now (owner request R8); `flag('garmentFlat')` brings it back.
  const flatEnabled = useFlag('garmentFlat');
  const [flatOpen, setFlatOpen] = useState(true);
  const references = (
    <ReferenceImages
      images={sources}
      className={looksShown || (flatEnabled && flatOpen) ? 'grid-cols-3' : 'grid-cols-1'}
    />
  );
  // Flat ↔ editor (ADR-077): the selected piece's part is highlighted in the flat; a click on the
  // flat selects that piece, brings it into view and opens its styles.
  const setFocus = usePartFocus((s) => s.setFocus);
  const partKeyOf = (id: string) => {
    const p = (state.patternPieces ?? []).find((x) => x.pieceId === id);
    const t = p ? (p.draft?.template ?? p.partOf ?? null) : null;
    const info = t ? partOfTemplate(t) : null;
    return info ? `${info.garment}:${info.id}` : id;
  };
  const selectedPart = selected ? partKeyOf(selected) : null;
  useEffect(() => {
    if (!selected) return;
    const p = (state.patternPieces ?? []).find((x) => x.pieceId === selected);
    const t = p ? (p.draft?.template ?? p.partOf ?? null) : null;
    const info = t ? partOfTemplate(t) : null;
    if (info) setFocus(info);
  }, [selected, state.patternPieces, setFocus]);
  const pickFromFlat = (id: string) => {
    const p = (state.patternPieces ?? []).find((x) => x.pieceId === id);
    if (!p) return;
    if (
      garments.tabs.length &&
      garments.active !== ALL_GARMENTS &&
      garments.garmentOf(p) !== garments.active
    )
      garments.setActive(garments.garmentOf(p));
    setSelected(id);
    requestAnimationFrame(() => {
      cad.current?.reveal?.(id);
      cad.current?.openStyles?.(id);
    });
  };
  const allPieces = state.patternPieces;
  const flatGroups = useMemo<FlatGroup[]>(() => {
    if (garments.tabs.length && garments.active === ALL_GARMENTS)
      return garments.tabs.map((t) => ({
        key: t.key,
        name: t.name,
        pieces: (allPieces ?? []).filter((p) => garments.garmentOf(p) === t.key),
      }));
    return [
      {
        // The garment key in the spec (its colours): a single garment is `main`.
        key: garments.tabs.some((t) => t.key === garments.active) ? garments.active : 'main',
        name: garments.tabs.find((t) => t.key === garments.active)?.name ?? null,
        pieces,
      },
    ];
  }, [garments.tabs, garments.active, garments.garmentOf, allPieces, pieces]);
  const options =
    category === 'arrange' ? (
      <ArrangeOptions
        fabricCm={fabricCm}
        onFabric={setFabricCm}
        usedMm={arrange.packed.lengthMm}
        unit={unit}
        onPack={arrange.pack}
        onTidy={arrange.tidy}
        canEdit={canEdit}
      />
    ) : category === 'sketch' ? (
      <SketchOptions />
    ) : category === 'details' ? (
      <MarkOptions />
    ) : tool === 'fit' ? (
      <FitOptions spec={state.patternSpec!} piece={piece} unit={unit} canEdit={canEdit} />
    ) : null;
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="pattern-workspace">
      {garments.tabs.length ? (
        <div
          role="tablist"
          aria-label="Garments"
          className="flex items-center gap-0.5 border-b bg-muted/40 px-2 pt-1"
          data-testid="garment-tabs"
        >
          {[...garments.tabs, { key: ALL_GARMENTS, name: 'All garments' }].map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={garments.active === t.key}
              onClick={() => {
                garments.setActive(t.key);
                const p = (state.patternPieces ?? []).find((x) => x.pieceId === selected);
                if (p && t.key !== ALL_GARMENTS && garments.garmentOf(p) !== t.key)
                  setSelected(null);
              }}
              className={cn(
                '-mb-px rounded-t-md border px-3 py-1 text-[12px]',
                garments.active === t.key
                  ? 'border-b-background bg-background font-medium'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
              data-testid={`garment-tab-${t.key}`}
            >
              {t.name}
              {t.key !== ALL_GARMENTS ? (
                <span className="ml-1.5 text-[10px] text-muted-foreground">
                  {
                    (state.patternPieces ?? []).filter((p) => garments.garmentOf(p) === t.key)
                      .length
                  }
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
      <CategoryBar canEdit={canEdit}>
        <ViewOptions
          settings={settings}
          onSettings={setSettings}
          onDxf={exportDxf}
          refOpen={refOpen}
          onRef={() => setRefOpen((v) => !v)}
          hasRef={sources.length > 0 || lookViews.views.length > 0}
          {...(sizeList ? { sizes: sizeList } : {})}
          nested={ui.nested}
          onNested={ui.setNested}
          flatOpen={flatEnabled && flatOpen}
          {...(flatEnabled ? { onFlat: () => setFlatOpen((v) => !v) } : {})}
        />
      </CategoryBar>
      <OptionsStrip>{options}</OptionsStrip>
      {/* U5 (ADR-118): ask the AI in words; the selection is the scope. */}
      <AiPromptBar />
      <div className="flex min-h-0 flex-1">
        <ConversationPanel />
        <ToolRail
          canEdit={canEdit}
          actions={
            category === 'transform' ? (
              <TransformActions piece={piece} canEdit={canEdit} />
            ) : category === 'build' ? (
              <ConstructActions piece={piece} canEdit={canEdit} />
            ) : category === 'arrange' ? (
              <>
                <RailAction
                  label="Pack on fabric"
                  icon={PackageIcon}
                  disabled={!canEdit}
                  onClick={arrange.pack}
                  testId="rail-pack"
                />
                <RailAction
                  label="Tidy by part"
                  icon={LayoutGridIcon}
                  disabled={!canEdit}
                  onClick={arrange.tidy}
                  testId="rail-tidy"
                />
              </>
            ) : null
          }
        />
        <div className="relative min-w-0 flex-1">
          <RecordStepBar />
          <PatternCad
            pieces={pieces}
            unit={unit}
            editable={canEdit}
            tool={tool}
            onTool={setTool}
            settings={settings}
            selectedId={selected}
            onSelect={(id) => {
              setSelected(id);
              usePromptScope.getState().clear();
            }}
            alsoSelected={alsoSelected}
            onToggleAlso={(id) => {
              if (ui.whole) ui.setWhole(false);
              usePromptScope.getState().toggle(id);
            }}
            nodes={nodes}
            onNodes={setNodes}
            onCommit={(p, label, group) => edit(p, label, group)}
            onChangePieces={changePieces}
            markups={state.markups ?? NO_MARKUPS}
            onMarkups={setMarkups}
            {...(masking ? { plain: true } : { badges })}
            onBadges={card.onBadges}
            trims={state.trims ?? NO_MARKUPS}
            onTrims={setTrims}
            materials={state.materials ?? NO_MARKUPS}
            pictures={pictures}
            linked={ui.linked}
            family={state.patternSpec?.family}
            nested={nested}
            spec={state.patternSpec ?? null}
            onStyle={(s, label) => redraftStyle(s, label)}
            onOpenStyles={() => {
              usePatternSideTab.getState().setTab('library');
            }}
            apiRef={cad}
            highlight={ui.measureHover}
            fabric={
              category === 'arrange'
                ? { x: 0, y: 0, width: fabricCm * 10, length: arrange.packed.lengthMm }
                : null
            }
            overlay={
              printing === 'overview' ? (
                <OverviewDialog
                  pieces={state.patternPieces ?? []}
                  garmentPieces={
                    garments.tabs.length && garments.active !== ALL_GARMENTS
                      ? garments.pieces
                      : null
                  }
                  garmentName={garments.tabs.find((t) => t.key === garments.active)?.name ?? null}
                  title={designName}
                  subtitle={[
                    state.patternSpec?.audience,
                    state.patternSpec?.size ? `size ${state.patternSpec.size}` : null,
                    new Date().toISOString().slice(0, 10),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  trims={state.trims ?? []}
                  onClose={() => setPrinting(null)}
                />
              ) : printing === 'actual' ? (
                <PrintDialog
                  pieces={state.patternPieces ?? []}
                  garmentPieces={
                    garments.tabs.length && garments.active !== ALL_GARMENTS
                      ? garments.pieces
                      : null
                  }
                  garmentName={garments.tabs.find((t) => t.key === garments.active)?.name ?? null}
                  selected={piece}
                  title={designName}
                  onClose={() => setPrinting(null)}
                  onCalibrate={() => setCalOpen(true)}
                />
              ) : calOpen ? (
                <Calibration
                  settings={settings}
                  onChange={setSettings}
                  onClose={() => setCalOpen(false)}
                />
              ) : null
            }
          />
        </div>
        {flatEnabled && flatOpen ? (
          <FlatPanel
            groups={flatGroups}
            audience={state.patternSpec?.audience}
            designName={designName}
            onClose={() => setFlatOpen(false)}
            hot={(id) => !!selectedPart && partKeyOf(id) === selectedPart}
            onPick={pickFromFlat}
            surfaces={state.patternSpec?.surface}
            fabricUrl={fabricUrl}
            trims={state.trims}
          >
            {/* One panel beside the canvas: the sketch reference sits under the flat. */}
            {refOpen && sources.length ? (
              <section
                className="flex flex-col gap-2 border-t pt-2"
                aria-label="Reference"
                data-testid="reference-panel"
              >
                {references}
              </section>
            ) : null}
          </FlatPanel>
        ) : refOpen && (sources.length || looksShown) ? (
          <aside
            className={cn(
              'flex shrink-0 flex-col gap-3 overflow-auto border-l bg-muted/30 p-2',
              looksShown ? 'w-56' : 'w-24',
            )}
            aria-label="Reference"
            data-testid="reference-panel"
          >
            <LookCard {...lookViews} />
            {references}
          </aside>
        ) : null}
        <PieceCard card={card} />
      </div>
    </div>
  );
}

/** True size: measure the bar with a real ruler and type what you measured. */
function Calibration({
  settings,
  onChange,
  onClose,
}: {
  settings: CadSettings;
  onChange: (s: CadSettings) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('10');
  const px = settings.pxPerMm * 100;
  return (
    <div
      className="absolute top-8 left-8 z-20 flex w-80 flex-col gap-2 rounded-lg border bg-background p-3 text-[12px] shadow-lg"
      data-testid="calibration"
    >
      <div className="font-medium">Calibrate true size (1:1)</div>
      <p className="text-muted-foreground">
        Hold a ruler against the bar below and enter its real length in centimetres.
      </p>
      <div
        className="h-3 bg-foreground"
        style={{ width: px }}
        aria-label="10 cm bar at the current calibration"
      />
      <div className="flex items-center gap-2">
        <Input
          className="h-7 w-20 text-[12px]"
          inputMode="decimal"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Measured length of the bar (cm)"
        />
        cm
        <Button
          size="sm"
          className="h-7 text-xs"
          onClick={() => {
            const cm = Number(text.replace(',', '.'));
            if (cm > 1 && cm < 50) onChange({ ...settings, pxPerMm: (settings.pxPerMm * 10) / cm });
            setText('10');
          }}
        >
          Apply
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 text-xs"
          onClick={() => onChange({ ...settings, pxPerMm: 96 / 25.4 })}
        >
          Reset
        </Button>
        <Button size="sm" variant="ghost" className="ml-auto h-7 text-xs" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}

// ── sidebar: measure · sizes · style · fit (owner request S2) ───────────────

/** Seams whose lengths no longer match (the Fit tab's badge). */
export function useFitIssueCount(): number {
  const pieces = useEditor((s) => s.display.patternPieces);
  const spec = useEditor((s) => s.display.patternSpec);
  return useMemo(
    () => (spec ? seamChecks(pieces ?? [], spec).filter((c) => c.status !== 'ok').length : 0),
    [pieces, spec],
  );
}

const SHAPE_TOOLS: readonly { tool: CadTool; label: string }[] = [
  { tool: 'lengthen', label: 'Lengthen' },
  { tool: 'widen', label: 'Widen' },
  { tool: 'scale', label: 'Scale' },
  { tool: 'fit', label: 'Size by measurement' },
];

export function PatternSidePanel({ tab: asked }: { tab: 'measure' | 'sizes' | 'style' | 'fit' }) {
  const state = useEditor((s) => s.display);
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const { selected, unit, setTool, whole } = usePatternUi();
  const tab = asked;
  const redraft = useRedraft();
  const spec = state.patternSpec!;
  const pieces = useMemo(() => state.patternPieces ?? [], [state.patternPieces]);
  const allChecks = useMemo(() => seamChecks(pieces, spec), [pieces, spec]);
  const piece = pieces.find((p) => p.pieceId === selected) ?? null;
  // U2 (ADR-115): a selected piece shows the seams it is part of.
  const checks = useMemo(() => {
    if (!piece) return allChecks;
    const own = allChecks.filter((c) => mentionsPiece(c.label, piece));
    return own.length ? own : allChecks;
  }, [allChecks, piece]);
  const edited = pieces.filter((p) => p.source === 'user');
  return (
    <div className="min-h-0 flex-1 overflow-auto p-3" data-testid={`side-${tab}`}>
      {edited.length && tab !== 'fit' ? (
        <div
          className="mb-3 rounded-md border border-status-needs-review/50 p-2 text-[12px]"
          data-testid="edited-banner"
        >
          {edited.length} piece{edited.length === 1 ? ' was' : 's were'} edited by hand. Size and
          measurement changes are carried over to {edited.length === 1 ? 'it' : 'them'} (graded,
          your edits kept); a style change keeps {edited.length === 1 ? 'it' : 'them'} as{' '}
          {edited.length === 1 ? 'it is' : 'they are'}.
          <Button
            size="sm"
            variant="outline"
            className="mt-1.5 h-7 w-full text-xs"
            disabled={!canEdit}
            onClick={() => redraft(spec, 'Redraft all pieces', true)}
          >
            <RotateCcwIcon /> Redraft them from the measurements
          </Button>
        </div>
      ) : null}
      {tab === 'measure' ? (
        piece ? (
          <div className="flex flex-col gap-4">
            <MeasurementsPanel piece={piece} pieces={pieces} unit={unit} disabled={!canEdit} />
            <section className="flex flex-col gap-3 border-t pt-3" data-testid="measure-tools">
              <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                Size, cut and transformations
              </h3>
              <PieceForm piece={piece} unit={unit} disabled={!canEdit} />
              <div className="flex flex-wrap gap-1" role="group" aria-label="Shape and size tools">
                {SHAPE_TOOLS.map((t) => (
                  <Button
                    key={t.tool}
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={!canEdit}
                    onClick={() => setTool(t.tool)}
                    data-testid={`measure-tool-${t.tool}`}
                  >
                    {t.label}
                  </Button>
                ))}
              </div>
            </section>
          </div>
        ) : whole ? (
          <GarmentMeasurements unit={unit} />
        ) : (
          <p className="text-[12px] text-muted-foreground">
            Click a piece on the canvas, or pick one in “Highlight pattern pieces”, to see its
            measurements. “Highlight whole garment” shows the measurements of every piece.
          </p>
        )
      ) : tab === 'sizes' ? (
        <div className="flex flex-col gap-3">
          <GarmentBasics
            spec={spec}
            disabled={!canEdit}
            onChange={(s, label) => redraft(s, label)}
          />
          {/* U4 (ADR-117): compare every size of the standard; start custom sizes from one. */}
          <div
            className="flex flex-wrap gap-2 [&>*]:w-auto [&>*]:flex-1"
            data-testid="size-table-actions"
          >
            <SizeTableButton spec={spec} />
            <CustomSizesButton
              spec={spec}
              disabled={!canEdit}
              onUse={(s, label) => redraft(s, label)}
            />
          </div>
          <MeasurementsForm
            spec={spec}
            unit={unit}
            disabled={!canEdit}
            onChange={(s, label) => redraft(s, label)}
          />
        </div>
      ) : tab === 'style' ? (
        <GarmentStyleForms
          spec={spec}
          disabled={!canEdit}
          onChange={(s, label) => redraft(patternSpecSchema.parse(s), label)}
        />
      ) : (
        <>
          <p className="mb-2 text-[12px] text-muted-foreground">
            Seams that are sewn together, measured on the pieces as they are now.
          </p>
          <ChecksList checks={checks} unit={unit} />
        </>
      )}
    </div>
  );
}

function PieceForm({
  piece,
  unit,
  disabled,
}: {
  piece: PatternPiece;
  unit: Unit;
  disabled: boolean;
}) {
  const edit = useEditPiece();
  const state = useEditor((s) => s.display);
  const { nodes, setNodes } = usePatternUi();
  const dims = pieceDimensions(piece);
  const path = useMemo(() => ensurePath(piece), [piece]);
  const b = pieceBounds(piece);
  const resetPiece = () => {
    const draft = draftPattern(state.patternSpec!);
    const fresh = draftToState(state, draft, { redraftEdited: true }).patternPieces.find(
      (p) => p.draft?.template === piece.draft?.template,
    );
    if (fresh)
      edit(
        {
          ...fresh,
          pieceId: piece.pieceId,
          componentId: piece.componentId,
          ...(piece.canvas ? { canvas: piece.canvas } : {}),
        },
        `Redraft ${piece.name}`,
      );
  };
  const set = (patch: Partial<PatternPiece>, label: string) =>
    edit({ ...piece, ...patch, source: 'user', status: 'needs_review' }, label);
  const single = nodes.length === 1 ? nodes[0]! : null;
  const nd = single !== null ? path[single] : null;
  return (
    <div className="flex flex-col gap-3 text-[12px]" data-testid="piece-form">
      <div>
        <div className="text-sm font-semibold">{piece.name}</div>
        <div className="text-muted-foreground">
          {piece.source === 'user' ? 'Edited by hand' : 'Drafted from the measurements'} · cut{' '}
          {piece.cutQuantity}
          {piece.foldLine ? ' on the fold' : piece.mirrored ? ' as a mirrored pair' : ''} ·{' '}
          {path.length} points
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <LengthField
          label={`Width (${unit})`}
          mm={dims.width}
          unit={unit}
          disabled={disabled}
          testId="piece-input-width"
          onCommit={(mm) => edit(resizePiece(piece, { width: mm }), `Width of ${piece.name}`)}
        />
        <LengthField
          label={`Height (${unit})`}
          mm={dims.height}
          unit={unit}
          disabled={disabled}
          testId="piece-input-height"
          onCommit={(mm) => edit(resizePiece(piece, { height: mm }), `Height of ${piece.name}`)}
        />
        <label className="flex flex-col gap-1">
          <span>Seam allowance (mm)</span>
          <Input
            className="h-7 text-[12px]"
            type="number"
            min={0}
            max={50}
            disabled={disabled}
            defaultValue={piece.seamAllowanceMm ?? 0}
            key={`sa-${piece.pieceId}-${piece.seamAllowanceMm}`}
            onBlur={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 0 && v <= 50 && v !== piece.seamAllowanceMm)
                set({ seamAllowanceMm: v }, `Seam allowance of ${piece.name}`);
            }}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span>Cut quantity</span>
          <Input
            className="h-7 text-[12px]"
            type="number"
            min={1}
            max={12}
            disabled={disabled}
            defaultValue={piece.cutQuantity}
            key={`cut-${piece.pieceId}-${piece.cutQuantity}`}
            onBlur={(e) => {
              const v = Math.round(Number(e.target.value));
              if (v >= 1 && v <= 48 && v !== piece.cutQuantity)
                set({ cutQuantity: v }, `Cut quantity of ${piece.name}`);
            }}
          />
        </label>
      </div>

      <section className="flex flex-col gap-1.5" data-testid="transform-section">
        <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          Transform
        </h3>
        <div className="flex flex-wrap gap-1">
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            disabled={disabled}
            onClick={() => edit(rotatePiece(piece, -90), `Rotate ${piece.name}`)}
            title="Rotate 90° left"
          >
            <RotateCcwIcon /> 90°
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            disabled={disabled}
            onClick={() => edit(rotatePiece(piece, 90), `Rotate ${piece.name}`)}
            title="Rotate 90° right"
            data-testid="rotate-right"
          >
            <RotateCwIcon /> 90°
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            disabled={disabled}
            onClick={() => edit(mirrorPiece(piece, 'vertical'), `Mirror ${piece.name}`)}
            title="Flip horizontally"
            data-testid="mirror-h"
          >
            <FlipHorizontal2Icon />
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            disabled={disabled}
            onClick={() => edit(mirrorPiece(piece, 'horizontal'), `Mirror ${piece.name}`)}
            title="Flip vertically"
          >
            <FlipVertical2Icon />
          </Button>
        </div>
        <RotateField
          disabled={disabled}
          onRotate={(deg) => edit(rotatePiece(piece, deg), `Rotate ${piece.name} ${deg}°`)}
        />
      </section>

      <SpreadSection
        piece={piece}
        unit={unit}
        disabled={disabled}
        bounds={b}
        onApply={(p, label) => edit(p, label)}
      />

      <section className="flex flex-col gap-1.5" data-testid="point-section">
        <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          Points
        </h3>
        {nd && single !== null ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <LengthField
                label={`X (${unit})`}
                mm={nd.x}
                unit={unit}
                disabled={disabled}
                allowNegative
                testId="node-x"
                onCommit={(mm) =>
                  edit(
                    withPath(piece, setNodePosition(path, single, { x: mm, y: nd.y })),
                    `Move a point of ${piece.name}`,
                  )
                }
              />
              <LengthField
                label={`Y (${unit})`}
                mm={nd.y}
                unit={unit}
                disabled={disabled}
                allowNegative
                testId="node-y"
                onCommit={(mm) =>
                  edit(
                    withPath(piece, setNodePosition(path, single, { x: nd.x, y: mm })),
                    `Move a point of ${piece.name}`,
                  )
                }
              />
            </div>
            <div className="flex flex-wrap gap-1">
              <Button
                size="sm"
                variant="outline"
                className={cn('h-7 text-xs', !nd.smooth && 'bg-accent')}
                disabled={disabled}
                onClick={() =>
                  edit(withPath(piece, setSmooth(path, single, false)), 'Corner point')
                }
              >
                Corner
              </Button>
              <Button
                size="sm"
                variant="outline"
                className={cn('h-7 text-xs', nd.smooth && 'bg-accent')}
                disabled={disabled}
                onClick={() => edit(withPath(piece, setSmooth(path, single, true)), 'Smooth point')}
                data-testid="node-smooth"
              >
                Smooth
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={disabled}
                onClick={() =>
                  edit(
                    withPath(
                      piece,
                      setSegmentCurved(
                        path,
                        single,
                        !(nd.out || path[(single + 1) % path.length]!.in),
                      ),
                    ),
                    'Curve / straighten a segment',
                  )
                }
              >
                {nd.out || path[(single + 1) % path.length]!.in
                  ? 'Straighten next segment'
                  : 'Curve next segment'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={disabled || path.length <= 3}
                onClick={() => {
                  edit(
                    withPath(piece, deleteNodes(path, [single])),
                    `Delete a point of ${piece.name}`,
                  );
                  setNodes([]);
                }}
              >
                <Trash2Icon /> Delete
              </Button>
            </div>
            <p className="text-muted-foreground">
              Seam: {EDGE_LABELS[nd.seg] ?? (nd.seg || '—')} · coordinates from the piece origin
            </p>
          </>
        ) : (
          <p className="text-muted-foreground">
            {nodes.length > 1
              ? `${nodes.length} points selected — drag them, nudge with the arrow keys (Shift ×10, Alt ×0.1) or press Delete.`
              : 'Use the point tool (A): click a point, Shift-click or drag a box for several, double-click a seam to add a point, drag the round handles to shape curves.'}
          </p>
        )}
      </section>

      <section>
        <h3 className="mb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          Seam lengths ({unit}) — type to set exactly
        </h3>
        <table className="w-full" data-testid="piece-edges">
          <thead>
            <tr className="text-[10px] text-muted-foreground">
              <th className="text-left font-normal">Seam</th>
              <th className="text-left font-normal">Length</th>
              <th className="text-right font-normal">Intake</th>
              <th className="text-right font-normal">SA mm</th>
            </tr>
          </thead>
          <tbody>
            {[...new Set(path.map((n) => n.seg).filter(Boolean))].map((name) => {
              const L = pathEdgeLength(path, name);
              const intake = piece.edges?.find((e) => e.name === name)?.intakeMm ?? 0;
              return (
                <tr key={name} className="border-b last:border-0">
                  <td className="py-0.5">{EDGE_LABELS[name] ?? name.replaceAll('_', ' ')}</td>
                  <td className="w-24 py-0.5">
                    <LengthField
                      mm={L}
                      unit={unit}
                      disabled={disabled}
                      compact
                      testId={`edge-${name}`}
                      onCommit={(mm) =>
                        edit(
                          setEdgeLength(piece, name, mm, 'end'),
                          `Set ${EDGE_LABELS[name] ?? name} of ${piece.name} to ${fmt(mm, unit)} ${unit}`,
                        )
                      }
                    />
                  </td>
                  <td className="py-0.5 pl-2 text-right text-muted-foreground tabular-nums">
                    {intake ? `−${fmt(intake, unit)}` : ''}
                  </td>
                  <td className="w-14 py-0.5 pl-2 text-right">
                    {edgeOnFold(piece, name) ? (
                      <span
                        className="text-[11px] text-violet-600"
                        title="Cut on the fold: no seam allowance"
                      >
                        fold
                      </span>
                    ) : (
                      <Input
                        className="h-6 px-1 text-right text-[12px] tabular-nums"
                        type="number"
                        min={0}
                        max={100}
                        aria-label={`Seam allowance of the ${EDGE_LABELS[name] ?? name}`}
                        disabled={disabled}
                        data-testid={`edge-sa-${name}`}
                        defaultValue={edgeAllowance(piece, name)}
                        key={`esa-${piece.pieceId}-${name}-${edgeAllowance(piece, name)}`}
                        onBlur={(e) => {
                          const v = Number(e.target.value);
                          if (
                            !Number.isFinite(v) ||
                            v < 0 ||
                            v > 100 ||
                            v === edgeAllowance(piece, name)
                          )
                            return;
                          const rest = { ...(piece.allowances ?? {}) };
                          if (v === (piece.seamAllowanceMm ?? 0)) delete rest[name];
                          else rest[name] = v;
                          edit(
                            { ...piece, allowances: rest },
                            `Seam allowance of the ${EDGE_LABELS[name] ?? name} of ${piece.name}: ${v} mm`,
                          );
                        }}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-1 text-muted-foreground">
          Setting a length moves the seam&apos;s end point along the seam. Each seam can have its
          own allowance (e.g. a deeper hem); fold edges never get one.
        </p>
      </section>

      {piece.notes.length ? (
        <ul className="list-disc pl-4 text-muted-foreground">
          {piece.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
      {piece.source === 'user' && piece.draft?.template ? (
        <Button size="sm" variant="outline" disabled={disabled} onClick={resetPiece}>
          <RotateCcwIcon /> Redraft this piece
        </Button>
      ) : null}
    </div>
  );
}

function LengthField({
  label,
  mm,
  unit,
  disabled,
  onCommit,
  testId,
  compact,
  allowNegative,
}: {
  label?: string;
  mm: number;
  unit: Unit;
  disabled?: boolean;
  onCommit: (mm: number) => void;
  testId?: string;
  compact?: boolean;
  allowNegative?: boolean;
}) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? fmt(mm, unit);
  const commit = () => {
    if (text === null) return;
    const v = Number(text.replace(',', '.'));
    setText(null);
    if (!Number.isFinite(v) || (!allowNegative && v <= 0)) return;
    const next = unit === 'mm' ? v : unit === 'in' ? v * 25.4 : v * 10;
    if (Math.abs(next - mm) > 0.04) onCommit(Math.round(next * 100) / 100);
  };
  const input = (
    <Input
      className={cn('h-7 text-[12px] tabular-nums', compact && 'text-right')}
      inputMode="decimal"
      disabled={disabled}
      value={shown}
      aria-label={label}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setText(null);
      }}
      data-testid={testId}
    />
  );
  if (!label) return input;
  return (
    <label className="flex flex-col gap-1">
      <span>{label}</span>
      {input}
    </label>
  );
}

function RotateField({
  disabled,
  onRotate,
}: {
  disabled: boolean;
  onRotate: (deg: number) => void;
}) {
  const [deg, setDeg] = useState('');
  return (
    <div className="flex items-center gap-2">
      <span>Rotate by</span>
      <Input
        className="h-7 w-20 text-[12px]"
        inputMode="decimal"
        value={deg}
        disabled={disabled}
        onChange={(e) => setDeg(e.target.value)}
        aria-label="Rotation in degrees"
        placeholder="0"
      />
      °
      <Button
        size="sm"
        variant="outline"
        className="h-7 text-xs"
        disabled={disabled || !Number(deg)}
        onClick={() => {
          onRotate(Number(deg.replace(',', '.')));
          setDeg('');
        }}
      >
        Rotate
      </Button>
    </div>
  );
}

/** Numeric lengthen / widen: at a position across the piece, by an amount (negative = shorten). */
function SpreadSection({
  piece,
  unit,
  disabled,
  bounds,
  onApply,
}: {
  piece: PatternPiece;
  unit: Unit;
  disabled: boolean;
  bounds: { x: number; y: number; width: number; height: number };
  onApply: (p: PatternPiece, label: string) => void;
}) {
  const [mode, setMode] = useState<'lengthen' | 'widen'>('lengthen');
  const [at, setAt] = useState('50');
  const [amount, setAmount] = useState('');
  const toMm = (t: string) => {
    const v = Number(t.replace(',', '.'));
    return Number.isFinite(v) ? (unit === 'mm' ? v : unit === 'in' ? v * 25.4 : v * 10) : NaN;
  };
  const apply = () => {
    const pct = Math.min(99, Math.max(1, Number(at) || 50)) / 100;
    const a = toMm(amount);
    if (!Number.isFinite(a) || !a) return;
    const line =
      mode === 'lengthen'
        ? { point: { x: bounds.x, y: bounds.y + bounds.height * pct }, dir: { x: 1, y: 0 } }
        : { point: { x: bounds.x + bounds.width * pct, y: bounds.y }, dir: { x: 0, y: -1 } };
    onApply(
      spreadPiece(piece, line, a),
      `${a > 0 ? (mode === 'lengthen' ? 'Lengthen' : 'Widen') : mode === 'lengthen' ? 'Shorten' : 'Narrow'} ${piece.name} by ${fmt(Math.abs(a), unit)} ${unit}`,
    );
    setAmount('');
  };
  return (
    <section className="flex flex-col gap-1.5" data-testid="spread-section">
      <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        Lengthen / widen
      </h3>
      <div className="flex gap-1 rounded-md border p-0.5">
        {(['lengthen', 'widen'] as const).map((m) => (
          <Button
            key={m}
            size="sm"
            variant="ghost"
            aria-pressed={mode === m}
            className={cn('h-6 flex-1 text-xs', mode === m && 'bg-accent')}
            onClick={() => setMode(m)}
          >
            {m === 'lengthen' ? 'Length' : 'Width'}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span>At (% of the {mode === 'lengthen' ? 'height' : 'width'})</span>
          <Input
            className="h-7 text-[12px]"
            inputMode="decimal"
            value={at}
            disabled={disabled}
            onChange={(e) => setAt(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span>
            Change ({unit}, − to {mode === 'lengthen' ? 'shorten' : 'narrow'})
          </span>
          <Input
            className="h-7 text-[12px]"
            inputMode="decimal"
            value={amount}
            disabled={disabled}
            onChange={(e) => setAmount(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && apply()}
            placeholder="e.g. 2"
            data-testid="spread-input"
          />
        </label>
      </div>
      <Button
        size="sm"
        variant="outline"
        className="h-7 text-xs"
        disabled={disabled || !amount}
        onClick={apply}
        data-testid="spread-numeric-apply"
      >
        Apply
      </Button>
      <p className="text-muted-foreground">
        Or use the tools on the canvas: L (length) and W (width) — click where to cut, drag to
        spread.
      </p>
    </section>
  );
}

/** Status bar of the pattern editor: connection, active tool, selection, pending saves. */
export function PatternStatusBar() {
  const online = useEditor((s) => s.save.online);
  const pending = useEditor((s) => s.queue.queued.length + (s.queue.inFlight?.ops.length ?? 0));
  const pieces = useEditor((s) => s.display.patternPieces) ?? NO_PIECES;
  const { tool, selected, nodes } = usePatternUi();
  const piece = pieces.find((p) => p.pieceId === selected);
  return (
    <>
      <span data-testid="connectivity">{online ? 'Online' : 'Offline — changes are kept'}</span>
      <span data-testid="status-tool">{TOOLS[tool].label}</span>
      <span>
        {piece
          ? `${piece.name}${nodes.length ? ` · ${nodes.length} point${nodes.length > 1 ? 's' : ''}` : ''}`
          : 'Nothing selected'}
      </span>
      <span>{pieces.length} pieces</span>
      {pending ? <span>{pending} pending</span> : null}
    </>
  );
}

/**
 * Size first (V7, ADR-120): the size chosen on the New design page is applied once when the new
 * design first opens — one undoable change, whichever way the design was started.
 */
function useStartSize(canEdit: boolean) {
  const projectId = useEditor((s) => s.meta.project.id);
  const createdAt = useEditor((s) => s.meta.design.createdAt);
  const spec = useEditor((s) => s.display.patternSpec);
  const redraft = useRedraft();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !canEdit || !spec) return;
    done.current = true;
    const pending = takePendingSize(projectId, createdAt);
    if (!pending) return;
    const next = withSizeChoice(spec, pending);
    if (
      next === spec ||
      (next.sizeSystem === spec.sizeSystem &&
        next.size === spec.size &&
        (next.customChart?.id ?? null) === (spec.customChart?.id ?? null))
    )
      return;
    redraft(next, `Size chosen at the start: ${sizeChoiceLabel(pending)}`);
  }, [canEdit, spec, projectId, createdAt, redraft]);
}
