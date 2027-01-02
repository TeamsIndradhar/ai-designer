'use client';

import type { PatternPiece, PatternSpec, Trim } from '@ai-designer/garment-model';
import {
  foldPiece,
  layoutCanvas,
  withCopiesFootprint,
  type Lever,
  mirrorPiece,
  packCanvas,
  pieceBounds,
  type PieceDim,
  overviewPlan,
  overviewPrintHtml,
  printPlan,
  rotatePiece,
  solveLever,
  suggestLevers,
  symmetryAxis,
  printablePieces,
  tiledPrintHtml,
  unfoldPiece,
  CUSTOM_PAPER_MM,
  PRINT_PAPERS,
  type PrintPaper,
} from '@ai-designer/pattern-model';
import {
  ChevronDownIcon,
  DownloadIcon,
  FlipHorizontal2Icon,
  FlipVertical2Icon,
  FoldHorizontalIcon,
  Grid3x3Icon,
  ImageIcon,
  LayersIcon,
  LayoutGridIcon,
  LockIcon,
  CopyIcon,
  PackageIcon,
  PrinterIcon,
  RotateCcwIcon,
  RotateCwIcon,
  ShirtIcon,
  SquareDashedIcon,
  UnfoldHorizontalIcon,
} from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import type { CadSettings } from '@/features/patterns/cad/pattern-cad';
import { CATEGORIES, type CadTool, MAIN_CATEGORIES, TOOLS } from '@/features/patterns/cad/tools';
import { fmt, parseLength, type Unit } from '@/features/patterns/options';
import { useFlag } from '@/lib/flags';
import { ACTIVE_CLASS, choice, LOCKED_CLASS } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { useEditPiece, useEditPieces, usePatternUi, useRedraft } from './pattern-ui';

/**
 * Pattern editor chrome (ADR-062): the category bar above the canvas, the tool rail on its left,
 * and the options strip for the active tool or category (size by measurement, arrange, view &
 * output). Tools themselves live in the canvas (`PatternCad`).
 */

type SettingKey = 'showGrid' | 'showAllowance' | 'showCopies';

/** The tool groups, then what the canvas shows, in one line (ADR-129). */
export function CategoryBar({ canEdit, children }: { canEdit: boolean; children?: ReactNode }) {
  const { category, setCategory } = usePatternUi();
  const moreTools = useFlag('moreTools');
  return (
    <div
      className="flex flex-wrap items-center gap-1.5 border-b bg-panel/95 px-2 py-1 text-xs"
      data-testid="cad-toolbar"
    >
      <div role="tablist" aria-label="Tool categories" className="flex flex-wrap gap-1.5">
        {CATEGORIES.filter((c) => MAIN_CATEGORIES.includes(c.id)).map((c) => {
          const editsOnly = c.tools.every((t) => TOOLS[t].edits);
          return (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={category === c.id}
              disabled={!canEdit && editsOnly}
              onClick={() => setCategory(c.id)}
              className={cn(
                'flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[12px] shadow-xs transition-colors disabled:opacity-40',
                choice(category === c.id),
              )}
              data-testid={`category-${c.id}`}
            >
              <c.icon className="size-3.5" aria-hidden />
              {c.label}
            </button>
          );
        })}
      </div>
      {moreTools ? <MoreTools canEdit={canEdit} /> : null}
      {children}
    </div>
  );
}

/** The other tool groups (S1): one dropdown; the group picked shows on the button. */
function MoreTools({ canEdit }: { canEdit: boolean }) {
  const { category, setCategory } = usePatternUi();
  const rest = CATEGORIES.filter((c) => !MAIN_CATEGORIES.includes(c.id));
  const current = rest.find((c) => c.id === category) ?? null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            'flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[12px] shadow-xs transition-colors',
            choice(!!current),
          )}
          data-testid="more-tools"
        >
          {current ? <current.icon className="size-3.5" aria-hidden /> : null}
          {current ? current.label : 'More tools'}
          <ChevronDownIcon className="size-3.5" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-48"
        onCloseAutoFocus={(e) => {
          // Already working on the canvas: leave the focus there (Enter applies, not reopens).
          const now = document.activeElement;
          if (now && now !== document.body && !(e.currentTarget as Node).contains(now))
            e.preventDefault();
        }}
      >
        {rest.map((c) => (
          <DropdownMenuItem
            key={c.id}
            disabled={!canEdit && c.tools.every((t) => TOOLS[t].edits)}
            onSelect={() => setCategory(c.id)}
            className={cn('text-[12px]', category === c.id && 'font-medium text-primary')}
            data-testid={`category-${c.id}`}
          >
            <c.icon className="size-3.5" aria-hidden />
            {c.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ToolRail({ canEdit, actions }: { canEdit: boolean; actions?: ReactNode }) {
  const { category, tool, setTool } = usePatternUi();
  const def = CATEGORIES.find((c) => c.id === category)!;
  return (
    <div
      role="toolbar"
      aria-label={`${def.label} tools`}
      aria-orientation="vertical"
      className="flex w-11 shrink-0 flex-col items-center gap-1 border-r bg-panel/95 py-2"
      data-testid="tool-rail"
    >
      {def.tools.map((t) => {
        const d = TOOLS[t];
        return (
          <Button
            key={t}
            size="icon-sm"
            variant="default"
            title={d.key ? `${d.label} (${d.key})` : d.label}
            aria-label={d.label}
            aria-pressed={tool === t}
            disabled={!canEdit && d.edits}
            className={cn('size-8', tool === t && ACTIVE_CLASS)}
            onClick={() => setTool(t)}
            data-testid={`tool-${t}`}
          >
            <d.icon />
          </Button>
        );
      })}
      {actions ? (
        <div className="mt-1 flex flex-col items-center gap-1 border-t pt-2">{actions}</div>
      ) : null}
    </div>
  );
}

/** Rail buttons that act at once (no mode): flips, 90° turns, arrange. */
export function RailAction({
  label,
  icon: Icon,
  onClick,
  disabled,
  testId,
}: {
  label: string;
  icon: typeof RotateCwIcon;
  onClick: () => void;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <Button
      size="icon-sm"
      variant="default"
      className="size-8"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
    >
      <Icon />
    </Button>
  );
}

/** Transform actions on the selected piece. */
/** Construction rail (ADR-070): unfold a piece cut on the fold, or cut a symmetric piece on the fold. */
export function ConstructActions({
  piece,
  canEdit,
}: {
  piece: PatternPiece | null;
  canEdit: boolean;
}) {
  const edit = useEditPiece();
  const symmetric = useMemo(
    () => (piece && !piece.foldLine ? !!symmetryAxis(piece) : false),
    [piece],
  );
  const keep = (p: PatternPiece) => (piece?.canvas ? { ...p, canvas: piece.canvas } : p);
  return (
    <>
      <RailAction
        label={
          piece?.foldLine
            ? `Unfold ${piece.name} (whole piece)`
            : 'Unfold (select a piece cut on the fold)'
        }
        icon={UnfoldHorizontalIcon}
        disabled={!canEdit || !piece?.foldLine}
        onClick={() => {
          const next = piece ? unfoldPiece(piece) : null;
          if (piece && next) edit(keep(next), `Unfold ${piece.name}`);
        }}
        testId="rail-unfold"
      />
      <RailAction
        label={
          symmetric
            ? `Cut ${piece?.name} on the fold (it is symmetric)`
            : 'Cut on the fold (select a symmetric piece)'
        }
        icon={FoldHorizontalIcon}
        disabled={!canEdit || !symmetric}
        onClick={() => {
          const next = piece ? foldPiece(piece) : null;
          if (piece && next) edit(keep(next), `Cut ${piece.name} on the fold`);
        }}
        testId="rail-fold"
      />
    </>
  );
}

export function TransformActions({
  piece,
  canEdit,
}: {
  piece: PatternPiece | null;
  canEdit: boolean;
}) {
  const edit = useEditPiece();
  const off = !piece || !canEdit;
  const keep = (p: PatternPiece) => (piece?.canvas ? { ...p, canvas: piece.canvas } : p);
  return (
    <>
      <RailAction
        label="Rotate 90° left"
        icon={RotateCcwIcon}
        disabled={off}
        onClick={() => piece && edit(keep(rotatePiece(piece, -90)), `Rotate ${piece.name} −90°`)}
        testId="rail-rotate-left"
      />
      <RailAction
        label="Rotate 90° right"
        icon={RotateCwIcon}
        disabled={off}
        onClick={() => piece && edit(keep(rotatePiece(piece, 90)), `Rotate ${piece.name} +90°`)}
        testId="rail-rotate-right"
      />
      <RailAction
        label="Flip horizontally"
        icon={FlipHorizontal2Icon}
        disabled={off}
        onClick={() =>
          piece && edit(keep(mirrorPiece(piece, 'vertical')), `Flip ${piece.name} horizontally`)
        }
        testId="rail-mirror-h"
      />
      <RailAction
        label="Flip vertically"
        icon={FlipVertical2Icon}
        disabled={off}
        onClick={() =>
          piece && edit(keep(mirrorPiece(piece, 'horizontal')), `Flip ${piece.name} vertically`)
        }
        testId="rail-mirror-v"
      />
    </>
  );
}

/** The line under the category bar: what the tool does, plus its options. */
export function OptionsStrip({ children }: { children?: ReactNode }) {
  const { tool, category } = usePatternUi();
  const hint =
    category === 'arrange'
      ? 'Lay the pieces out tightly within a fabric width (grain kept straight), or tidy them in rows by garment part. One undo step.'
      : TOOLS[tool].hint;
  return (
    <div
      className="flex min-h-8 items-center gap-2 border-b bg-muted/40 px-3 py-1 text-[12px]"
      data-testid="tool-options"
    >
      <span className="shrink-0 font-medium">
        {category === 'arrange' ? 'Arrange' : TOOLS[tool].label}
      </span>
      {/* One line (full hint on hover): switching tools must not move the canvas. */}
      <span className="min-w-0 flex-1 truncate text-muted-foreground" title={hint}>
        {hint}
      </span>
      {children ? (
        <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
          {children}
        </div>
      ) : null}
    </div>
  );
}

// ── arrange ──────────────────────────────────────────────────────────────────

export function useArrange(pieces: readonly PatternPiece[], fabricCm: number) {
  const editMany = useEditPieces();
  const packed = useMemo(
    () =>
      packCanvas(
        pieces.map((p) => withCopiesFootprint(p)),
        { widthMm: fabricCm * 10, gapMm: 20 },
      ),
    [pieces, fabricCm],
  );
  const pack = () => {
    const moved = pieces
      .map((p) => ({ p, at: packed.positions.get(p.pieceId)! }))
      .filter(({ p, at }) => !p.canvas || p.canvas.x !== at.x || p.canvas.y !== at.y)
      .map(({ p, at }) => ({ ...p, canvas: at }));
    editMany(moved, `Pack pieces on ${fabricCm} cm fabric`);
  };
  const tidy = () => {
    const fresh = layoutCanvas(
      pieces.map(({ canvas: _c, ...rest }) => withCopiesFootprint(rest as PatternPiece)),
    );
    editMany(
      pieces.map((p) => ({ ...p, canvas: fresh.get(p.pieceId)! })),
      'Tidy layout',
    );
  };
  return { pack, tidy, packed };
}

export function ArrangeOptions({
  fabricCm,
  onFabric,
  usedMm,
  unit,
  onPack,
  onTidy,
  canEdit,
}: {
  fabricCm: number;
  onFabric: (cm: number) => void;
  usedMm: number;
  unit: Unit;
  onPack: () => void;
  onTidy: () => void;
  canEdit: boolean;
}) {
  const [text, setText] = useState(String(fabricCm));
  return (
    <>
      <label className="flex items-center gap-1">
        Fabric width
        <input
          className="h-6 w-16 rounded border px-1 text-right"
          inputMode="decimal"
          aria-label="Fabric width (cm)"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            const v = Number(text.replace(',', '.'));
            if (v >= 30 && v <= 400) onFabric(v);
            else setText(String(fabricCm));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          data-testid="fabric-width"
        />
        cm
      </label>
      <span className="text-muted-foreground" data-testid="pack-length">
        needs {fmt(usedMm, unit)} {unit} of length
      </span>
      <Button
        size="sm"
        className="h-6 gap-1 px-2 text-xs"
        disabled={!canEdit}
        onClick={onPack}
        data-testid="arrange-pack"
      >
        <PackageIcon /> Pack on fabric
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="h-6 gap-1 px-2 text-xs"
        disabled={!canEdit}
        onClick={onTidy}
        title="Lay every piece out again: by garment, big pieces first, with room to read (one undo step)"
        data-testid="arrange-tidy"
      >
        <LayoutGridIcon /> Tidy layout
      </Button>
    </>
  );
}

// ── view & output ────────────────────────────────────────────────────────────

export function ViewOptions({
  settings,
  onSettings,
  onDxf,
  refOpen,
  onRef,
  hasRef,
  sizes,
  nested,
  onNested,
  flatOpen,
  onFlat,
}: {
  /** Garment flat panel (ADR-065). */
  flatOpen?: boolean;
  onFlat?: () => void;
  /** Sizes of the pattern's size standard and the ones drawn on top (ADR-072). */
  sizes?: { all: string[]; base: string };
  nested?: string[] | null;
  onNested?: (v: string[] | null) => void;
  settings: CadSettings;
  onSettings: (s: CadSettings) => void;
  onDxf: () => void;
  refOpen: boolean;
  onRef: () => void;
  hasRef: boolean;
}) {
  const toggles: [SettingKey, string, string, typeof Grid3x3Icon][] = [
    ['showGrid', 'Grid', 'Show the grid', Grid3x3Icon],
    ['showAllowance', 'Seam allowance', 'Show the seam allowance', SquareDashedIcon],
    ['showCopies', 'Mirror images', 'Show the mirror image of pieces cut twice', CopyIcon],
  ];
  const button = (on: boolean) =>
    cn(
      'flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[12px] shadow-xs transition-colors',
      choice(on),
    );
  return (
    <div
      className="flex flex-wrap items-center gap-1.5 border-l pl-1.5"
      role="group"
      aria-label="What the canvas shows"
      data-testid="view-options"
    >
      {toggles.map(([k, label, title, Icon]) => {
        // `showCopies` is on unless switched off (older saved settings lack it).
        const on = k === 'showCopies' ? settings[k] !== false : !!settings[k];
        return (
          <button
            key={k}
            type="button"
            className={button(on)}
            title={title}
            aria-pressed={on}
            onClick={() => onSettings({ ...settings, [k]: !on })}
            data-testid={`toggle-${k}`}
          >
            <Icon className="size-3.5" aria-hidden /> {label}
          </button>
        );
      })}
      {sizes && onNested ? (
        <>
          <button
            type="button"
            className={button(!!nested)}
            aria-pressed={!!nested}
            onClick={() => onNested(nested ? null : sizes.all.filter((s) => s !== sizes.base))}
            title="Draw every size on top of the pattern (graded)"
            data-testid="toggle-all-sizes"
          >
            <LayersIcon className="size-3.5" aria-hidden /> All sizes
          </button>
          {nested ? (
            <span className="flex flex-wrap gap-0.5" role="group" aria-label="Sizes shown">
              {sizes.all.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={s === sizes.base}
                  aria-pressed={s === sizes.base || nested.includes(s)}
                  onClick={() =>
                    onNested(nested.includes(s) ? nested.filter((x) => x !== s) : [...nested, s])
                  }
                  className={cn(
                    'flex h-6 items-center gap-1 rounded px-1.5 text-[11px]',
                    s === sizes.base
                      ? cn('font-semibold', LOCKED_CLASS)
                      : choice(nested.includes(s)),
                  )}
                  title={
                    s === sizes.base ? 'Always shown: the patterns are drawn in it' : undefined
                  }
                  data-testid={`nested-size-${s}`}
                >
                  {s === sizes.base ? <LockIcon className="size-3" aria-hidden /> : null}
                  {s}
                </button>
              ))}
            </span>
          ) : null}
        </>
      ) : null}
      {onFlat ? (
        <button
          type="button"
          className={button(!!flatOpen)}
          aria-pressed={!!flatOpen}
          onClick={onFlat}
          title="Front and back flat of the garment, drawn live from the pieces"
          data-testid="flat-toggle"
        >
          <ShirtIcon className="size-3.5" aria-hidden /> Garment flat
        </button>
      ) : null}
      <button
        type="button"
        className={button(false)}
        onClick={onDxf}
        title="Download a DXF for pattern CAD software and plotters"
        data-testid="export-dxf"
      >
        <DownloadIcon className="size-3.5" aria-hidden /> DXF
      </button>
      {hasRef ? (
        <button
          type="button"
          className={button(false)}
          onClick={onRef}
          title="The sketch and preview look beside the canvas"
          data-testid="toggle-reference"
        >
          <ImageIcon className="size-3.5" aria-hidden /> {refOpen ? 'Hide' : 'Show'} sketch
        </button>
      ) : null}
    </div>
  );
}

// ── size by measurement ──────────────────────────────────────────────────────

/**
 * Size by measurement (ADR-062): the selected piece's width or length is reached by changing the
 * measurement that drives it (suggested in order of effect), then every piece is redrafted.
 */
export function FitOptions({
  spec,
  piece,
  unit,
  canEdit,
}: {
  spec: PatternSpec;
  piece: PatternPiece | null;
  unit: Unit;
  canEdit: boolean;
}) {
  const redraft = useRedraft();
  const [dim, setDim] = useState<PieceDim>('width');
  const [leverId, setLeverId] = useState<string>('');
  const [target, setTarget] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const template = piece?.draft?.template ?? null;
  const levers = useMemo(
    () => (template ? suggestLevers(spec, template, dim) : []),
    [spec, template, dim],
  );
  if (!piece) return <span className="text-muted-foreground">Select a piece first.</span>;
  if (!template)
    return (
      <span className="text-muted-foreground">
        This piece was not drafted from measurements — use Scale instead.
      </span>
    );
  const b = pieceBounds(piece);
  const current = dim === 'width' ? b.width : b.height;
  const lever: Lever | undefined =
    levers.find((l) => l.lever.id === leverId)?.lever ?? levers[0]?.lever;
  const apply = () => {
    const mm = parseLength(target, unit);
    if (!lever || mm === null) return;
    const r = solveLever(spec, lever, template, dim, mm);
    if (!r) return;
    redraft(
      r.spec,
      `Size ${piece.name} ${dim} to ${fmt(mm, unit)} ${unit} via ${lever.label}`,
      piece.source === 'user',
    );
    setResult(
      `${lever.label}: ${fmt(lever.value, unit)} → ${fmt(r.value, unit)} ${unit}; ${piece.name} ${dim} now ${fmt(r.achieved, unit)} ${unit}` +
        (Math.abs(r.achieved - mm) > 1 ? ' (closest possible)' : ''),
    );
    setTarget('');
  };
  return (
    <>
      <select
        className="h-6 rounded border px-1"
        aria-label="Dimension"
        value={dim}
        onChange={(e) => setDim(e.target.value as PieceDim)}
        data-testid="fit-dimension"
      >
        <option value="width">Width</option>
        <option value="height">Length</option>
      </select>
      <span className="tabular-nums">
        now {fmt(current, unit)} {unit} →
      </span>
      <input
        className="h-6 w-20 rounded border px-1 text-right"
        inputMode="decimal"
        aria-label="Target size"
        placeholder={fmt(current, unit)}
        value={target}
        onChange={(e) => setTarget(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') apply();
        }}
        data-testid="fit-target"
      />
      {unit} by changing
      <select
        className="h-6 max-w-56 rounded border px-1"
        aria-label="Measurement to change"
        value={lever?.id ?? ''}
        onChange={(e) => setLeverId(e.target.value)}
        data-testid="fit-lever"
      >
        {levers.map(({ lever: l, rate }) => (
          <option key={l.id} value={l.id}>
            {l.label} ({fmt(l.value, unit)} {unit}, ×{Math.abs(rate).toFixed(2)})
          </option>
        ))}
      </select>
      <Button
        size="sm"
        className="h-6 px-2 text-xs"
        disabled={!canEdit || !lever || !target}
        onClick={apply}
        data-testid="fit-apply"
      >
        Redraft
      </Button>
      {result ? (
        <span className="text-muted-foreground" data-testid="fit-result">
          {result}
        </span>
      ) : null}
    </>
  );
}

export type { CadTool };

/**
 * Actual Size Print (ADR-073, renamed by R9): real size, cut into sheets (A4 to A0, or a custom size) with an assembly map; choose
 * the pieces, the paper and the orientation; empty sheets are left out.
 */
export function PrintDialog({
  pieces,
  garmentPieces,
  garmentName,
  selected,
  title,
  onClose,
  onCalibrate,
}: {
  pieces: readonly PatternPiece[];
  garmentPieces: readonly PatternPiece[] | null;
  garmentName: string | null;
  selected: PatternPiece | null;
  title: string;
  onClose: () => void;
  onCalibrate: () => void;
}) {
  const [which, setWhich] = useState<'garment' | 'all' | 'selected'>(
    garmentPieces ? 'garment' : 'all',
  );
  const [size, setSize] = useState<PrintPaper | 'custom'>('a4');
  // A sheet of one's own (a plotter's roll, a large printer), as typed.
  const [own, setOwn] = useState({ w: '90', h: '120', unit: 'cm' as 'cm' | 'in' });
  const mm = (v: string) => Number(v.replace(',', '.')) * (own.unit === 'cm' ? 10 : 25.4);
  const w = mm(own.w);
  const h = mm(own.h);
  const fits = (n: number) =>
    Number.isFinite(n) && n >= CUSTOM_PAPER_MM.min && n <= CUSTOM_PAPER_MM.max;
  const valid = size !== 'custom' || (fits(w) && fits(h));
  const paper = useMemo(() => (size === 'custom' ? { w, h } : size), [size, w, h]);
  const [orientation, setOrientation] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [skipBlank, setSkipBlank] = useState(true);
  // V3 (ADR-120): mirror images and opened fold pieces are printed unless switched off.
  const [copies, setCopies] = useState(true);
  const list = printablePieces(
    which === 'selected' && selected
      ? [selected]
      : which === 'garment' && garmentPieces
        ? garmentPieces
        : pieces,
    copies,
  );
  const plan = useMemo(
    () => (list.length && valid ? printPlan(list, { paper, orientation, skipBlank }) : null),
    [list, valid, paper, orientation, skipBlank],
  );
  const print = () => {
    const win = window.open('', '_blank');
    if (!win) return;
    win.document.open();
    win.document.write(
      tiledPrintHtml(list, { paper, orientation, skipBlank, title }).replace(
        '</body>',
        '<script>window.onload=()=>setTimeout(()=>window.print(),300)</' + 'script></body>',
      ),
    );
    win.document.close();
    onClose();
  };
  const radio = <T extends string>(
    v: T,
    cur: T,
    set: (v: T) => void,
    label: string,
    testId?: string,
  ) => (
    <label className="flex items-center gap-1.5">
      <input type="radio" checked={v === cur} onChange={() => set(v)} data-testid={testId} />
      {label}
    </label>
  );
  return (
    <div
      className="absolute top-2 left-1/2 z-30 flex w-[min(400px,calc(100%-32px))] -translate-x-1/2 flex-col gap-2 rounded-lg border bg-background p-3 text-[12px] shadow-lg"
      role="dialog"
      aria-label="Actual Size Print"
      data-testid="print-dialog"
    >
      <div className="flex items-center gap-2 font-medium">
        <PrinterIcon className="size-3.5" /> Actual Size Print
      </div>
      <fieldset className="flex flex-wrap gap-3">
        <legend className="mb-1 text-[11px] text-muted-foreground">Pieces</legend>
        {garmentPieces
          ? radio('garment', which, setWhich, `${garmentName} (${garmentPieces.length})`)
          : null}
        {radio('all', which, setWhich, `All pieces (${pieces.length})`, 'print-all')}
        {selected
          ? radio('selected', which, setWhich, `Only ${selected.name}`, 'print-selected')
          : null}
      </fieldset>
      <fieldset className="flex flex-wrap gap-3">
        <legend className="mb-1 text-[11px] text-muted-foreground">Paper</legend>
        <div className="flex w-full flex-wrap items-center gap-2">
          <select
            className="h-7 rounded border bg-background px-1"
            value={size}
            onChange={(e) => setSize(e.target.value as PrintPaper | 'custom')}
            aria-label="Paper size"
            data-testid="print-paper"
          >
            {(Object.keys(PRINT_PAPERS) as PrintPaper[]).map((k) => (
              <option key={k} value={k}>
                {PRINT_PAPERS[k].label} ({Math.round(PRINT_PAPERS[k].w)} ×{' '}
                {Math.round(PRINT_PAPERS[k].h)} mm)
              </option>
            ))}
            <option value="custom">Custom size…</option>
          </select>
          {size === 'custom' ? (
            <>
              {(['w', 'h'] as const).map((k) => (
                <label key={k} className="flex items-center gap-1">
                  {k === 'w' ? 'Width' : 'Height'}
                  <Input
                    className="h-7 w-16 px-1.5 text-right text-[12px]"
                    inputMode="decimal"
                    value={own[k]}
                    onChange={(e) => setOwn({ ...own, [k]: e.target.value })}
                    onKeyDown={(e) => e.stopPropagation()}
                    data-testid={`print-custom-${k}`}
                  />
                </label>
              ))}
              <select
                className="h-7 rounded border bg-background px-1"
                value={own.unit}
                onChange={(e) => {
                  const unit = e.target.value as 'cm' | 'in';
                  const k = unit === own.unit ? 1 : unit === 'in' ? 1 / 2.54 : 2.54;
                  const to = (v: string) => {
                    const n = Number(v.replace(',', '.'));
                    return v.trim() && Number.isFinite(n) ? String(Math.round(n * k * 10) / 10) : v;
                  };
                  setOwn({ w: to(own.w), h: to(own.h), unit });
                }}
                aria-label="Unit"
              >
                <option value="cm">cm</option>
                <option value="in">inch</option>
              </select>
            </>
          ) : null}
        </div>
        {valid ? null : (
          <p role="alert" className="w-full text-destructive">
            Enter a width and a height from {CUSTOM_PAPER_MM.min / 10} cm to{' '}
            {CUSTOM_PAPER_MM.max / 10} cm.
          </p>
        )}
        {radio('auto', orientation, setOrientation, 'Fewest sheets')}
        {radio('portrait', orientation, setOrientation, 'Portrait')}
        {radio('landscape', orientation, setOrientation, 'Landscape')}
      </fieldset>
      <label className="flex items-center gap-1.5">
        <input
          type="checkbox"
          checked={skipBlank}
          onChange={(e) => setSkipBlank(e.target.checked)}
        />
        Leave out empty sheets
      </label>
      <label className="flex items-center gap-1.5">
        <input
          type="checkbox"
          checked={copies}
          onChange={(e) => setCopies(e.target.checked)}
          data-testid="print-copies"
        />
        Include mirror images (other side) and opened fold pieces
      </label>
      {plan ? (
        <p className="rounded-md bg-muted px-2 py-1.5" data-testid="print-summary">
          <strong>
            {plan.sheets.length} sheet{plan.sheets.length === 1 ? '' : 's'}
          </strong>{' '}
          of {plan.paperLabel} ({plan.orientation}, {plan.rows} × {plan.cols} grid
          {plan.blank ? `, ${plan.blank} empty left out` : ''})
          {plan.sheets.length > 1 ? ' + an assembly map' : ''}. Choose the same paper in the
          printer’s window, print at 100 % (“actual size”) and check the 10 cm square on sheet A1.
        </p>
      ) : null}
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          className="h-7 text-xs"
          onClick={print}
          disabled={!plan}
          data-testid="print-go"
        >
          <PrinterIcon /> Print
        </Button>
        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={onClose}>
          Cancel
        </Button>
        <button
          type="button"
          className="ml-auto text-[11px] text-muted-foreground underline"
          onClick={() => {
            onClose();
            onCalibrate();
          }}
          data-testid="calibrate"
        >
          Screen true size…
        </button>
      </div>
    </div>
  );
}

/**
 * Pattern overview (A4), owner request R1: every piece scaled down on 1–3 sheets at one round
 * scale, with names, cut quantities, sizes and seam lengths readable when printed.
 */
export function OverviewDialog({
  pieces,
  garmentPieces,
  garmentName,
  title,
  subtitle,
  trims,
  onClose,
}: {
  pieces: readonly PatternPiece[];
  garmentPieces: readonly PatternPiece[] | null;
  garmentName: string | null;
  title: string;
  subtitle: string;
  trims: readonly Trim[];
  onClose: () => void;
}) {
  const [which, setWhich] = useState<'garment' | 'all'>(garmentPieces ? 'garment' : 'all');
  const [paper, setPaper] = useState<'a4' | 'letter'>('a4');
  const [showAllowance, setShowAllowance] = useState(true);
  // V3 (ADR-120): mirror images and opened fold pieces are printed unless switched off.
  const [copies, setCopies] = useState(true);
  const list = printablePieces(
    which === 'garment' && garmentPieces ? garmentPieces : pieces,
    copies,
  );
  const plan = useMemo(
    () => (list.length ? overviewPlan(list, { paper, showAllowance }) : null),
    [list, paper, showAllowance],
  );
  const heading = `${title}${which === 'garment' && garmentName ? ` — ${garmentName}` : ''} · pattern overview`;
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.open();
    w.document.write(
      overviewPrintHtml(list, { paper, showAllowance, title: heading, subtitle, trims }).replace(
        '</body>',
        '<script>window.onload=()=>setTimeout(()=>window.print(),300)</' + 'script></body>',
      ),
    );
    w.document.close();
    onClose();
  };
  const radio = <T extends string>(v: T, cur: T, set: (v: T) => void, label: string) => (
    <label className="flex items-center gap-1.5">
      <input type="radio" checked={v === cur} onChange={() => set(v)} />
      {label}
    </label>
  );
  return (
    <div
      className="absolute top-2 left-1/2 z-30 flex w-[min(400px,calc(100%-32px))] -translate-x-1/2 flex-col gap-2 rounded-lg border bg-background p-3 text-[12px] shadow-lg"
      role="dialog"
      aria-label="Pattern overview (A4)"
      data-testid="overview-dialog"
    >
      <div className="flex items-center gap-2 font-medium">
        <PrinterIcon className="size-3.5" /> Pattern overview (A4)
      </div>
      <fieldset className="flex flex-wrap gap-3">
        <legend className="mb-1 text-[11px] text-muted-foreground">Pieces</legend>
        {garmentPieces
          ? radio('garment', which, setWhich, `${garmentName} (${garmentPieces.length})`)
          : null}
        {radio('all', which, setWhich, `All pieces (${pieces.length})`)}
      </fieldset>
      <fieldset className="flex flex-wrap gap-3">
        <legend className="mb-1 text-[11px] text-muted-foreground">Paper</legend>
        {radio('a4', paper, setPaper, 'A4')}
        {radio('letter', paper, setPaper, 'Letter')}
      </fieldset>
      <label className="flex items-center gap-1.5">
        <input
          type="checkbox"
          checked={showAllowance}
          onChange={(e) => setShowAllowance(e.target.checked)}
        />
        Show the cutting line (seam allowance included)
      </label>
      <label className="flex items-center gap-1.5">
        <input
          type="checkbox"
          checked={copies}
          onChange={(e) => setCopies(e.target.checked)}
          data-testid="overview-copies"
        />
        Include mirror images (other side) and opened fold pieces
      </label>
      {plan ? (
        <p className="rounded-md bg-muted px-2 py-1.5" data-testid="overview-summary">
          <strong>
            {plan.sheets.length} sheet{plan.sheets.length === 1 ? '' : 's'}
          </strong>{' '}
          of {paper === 'a4' ? 'A4' : 'Letter'} ({plan.orientation}) at scale{' '}
          <strong>{plan.scaleLabel}</strong>. Each piece shows its name, how many to cut, its size
          and seam lengths; a 10 cm bar lets you measure the print.
        </p>
      ) : null}
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          className="h-7 text-xs"
          onClick={print}
          disabled={!list.length}
          data-testid="overview-go"
        >
          <PrinterIcon /> Print
        </Button>
        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
