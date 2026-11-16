'use client';

import {
  type PartSurfaceInput,
  type PatternAudience,
  type PatternSpec,
  patternSpecSchema,
} from '@ai-designer/garment-model';
import {
  designGarments,
  draftPattern,
  draftToState,
  effectsLabel,
  flatPainter,
  garmentFlats,
  libraryParts,
  overlapFor,
  type PartInfo,
  partEffects,
  partPreview,
  partStyles,
  piecesOfGarment,
  sizesFor,
  withPartStyle,
  withSurface,
} from '@ai-designer/pattern-model';
import { useMutation } from '@tanstack/react-query';
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type ReactNode, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';
import { newIdempotencyKey } from '@/features/designs/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { Thumb } from '@/features/patterns/cad/part-library';
import { FlatSvg } from '@/features/patterns/flat/flat-view';
import { fabricUrlFor, SurfaceEditor } from '@/features/patterns/surface/surface-editor';
import { cn } from '@/lib/utils';

import { studioApi } from './api';
import { BLOCKS, blockSpec } from './block-start';

/**
 * Design wizard (ADR-079): a garment from scratch without AI, one question at a time — who it is
 * for, what garment (or set), then each part (collar, sleeves, cuffs, pockets…) with its styles
 * drawn, then colours, prints and fabrics, then a review. The garment flat beside it is drafted
 * from the patterns on every choice. Used from New design and, prefilled, inside the editor.
 */

const WHO: { value: PatternAudience; label: string; hint: string }[] = [
  { value: 'women', label: 'Woman', hint: 'Women’s sizes' },
  { value: 'men', label: 'Man', hint: 'Men’s sizes' },
  { value: 'girls', label: 'Girl', hint: 'Children’s sizes' },
  { value: 'boys', label: 'Boy', hint: 'Children’s sizes' },
];

const CATEGORIES: { key: string; label: string; blocks: string[][] }[] = [
  { key: 'top', label: 'Top', blocks: [['shirt'], ['tshirt'], ['blouse']] },
  { key: 'bottom', label: 'Bottom', blocks: [['trousers'], ['shorts'], ['skirt']] },
  { key: 'dress', label: 'Dress', blocks: [['dress']] },
  { key: 'outer', label: 'Jacket & outerwear', blocks: [['blazer'], ['hoodie']] },
  { key: 'onepiece', label: 'One-piece', blocks: [['jumpsuit'], ['dungarees']] },
  {
    key: 'set',
    label: 'Set',
    blocks: [
      ['shirt', 'trousers'],
      ['tshirt', 'shorts'],
      ['blouse', 'skirt'],
      ['shirt', 'blazer', 'trousers'],
    ],
  },
];

const labelOf = (keys: readonly string[]) =>
  keys.map((k) => BLOCKS.find((b) => b.key === k)?.label ?? k).join(' + ');

type Step =
  | { kind: 'who' }
  | { kind: 'garment' }
  | { kind: 'part'; part: PartInfo; garmentName: string | null }
  | { kind: 'colours' }
  | { kind: 'review' };

const stepTitle = (s: Step) =>
  s.kind === 'who'
    ? 'Who'
    : s.kind === 'garment'
      ? 'Garment'
      : s.kind === 'part'
        ? s.part.title
        : s.kind === 'colours'
          ? 'Colours'
          : 'Review';

/** The middle size of an audience (a sensible default). */
const middleSize = (a: PatternAudience) => {
  const sizes = sizesFor(a);
  return sizes[Math.floor(sizes.length / 2)] ?? sizes[0]!;
};

/** Which blocks a spec was started from (best guess, for the garment step of a prefilled spec). */
function blocksOf(spec: PatternSpec): string[] {
  const s = spec.style as Record<string, unknown>;
  const pick = (family: string, style: Record<string, unknown>) =>
    BLOCKS.find(
      (b) =>
        b.family === family &&
        Object.entries(b.style).every(([k, v]) =>
          ['topType', 'jacketType', 'length'].includes(k) ? style[k] === v : true,
        ),
    )?.key ?? BLOCKS.find((b) => b.family === family)?.key;
  return [
    pick(spec.family, s),
    ...spec.garments.map((g) => pick(g.family, g.style as Record<string, unknown>)),
  ].filter((x): x is string => !!x);
}

export function DesignWizard({
  initial,
  finishLabel,
  busy,
  error,
  askName = true,
  onFinish,
  onCancel,
}: {
  /** Prefill (inside the editor): the design's current spec; starts at its first part. */
  initial?: PatternSpec | null;
  finishLabel: string;
  busy?: boolean;
  error?: string | null;
  askName?: boolean;
  onFinish: (spec: PatternSpec, name: string) => void;
  onCancel?: () => void;
}) {
  const { active } = useOrganization();
  const fabricUrl = useMemo(() => fabricUrlFor(active.id), [active.id]);
  const [spec, setSpec] = useState<PatternSpec>(() =>
    initial
      ? patternSpecSchema.parse(initial)
      : patternSpecSchema.parse(blockSpec(['shirt'], 'women', middleSize('women'))),
  );
  const [blocks, setBlocks] = useState<string[]>(() => (initial ? blocksOf(initial) : ['shirt']));
  const [name, setName] = useState('');
  const garments = useMemo(() => designGarments(spec), [spec]);

  const steps: Step[] = [
    { kind: 'who' },
    { kind: 'garment' },
    ...garments.flatMap((g) =>
      libraryParts(spec, g.key).map((part): Step => ({
        kind: 'part',
        part,
        garmentName: garments.length > 1 ? g.name : null,
      })),
    ),
    { kind: 'colours' },
    { kind: 'review' },
  ];
  const [at, setAt] = useState(initial ? 2 : 0);
  const i = Math.min(at, steps.length - 1);
  const step = steps[i]!;

  // The pieces drafted from the spec (the live flat and the review).
  const pieces = useMemo(() => {
    try {
      return draftToState(null, draftPattern(spec)).patternPieces;
    } catch {
      return null;
    }
  }, [spec]);

  const chooseBlocks = (keys: string[]) => {
    setBlocks(keys);
    const next = patternSpecSchema.parse(blockSpec(keys, spec.audience, spec.size));
    // Keep the colours of the main garment.
    setSpec(spec.surface?.main ? { ...next, surface: { main: spec.surface.main } } : next);
  };
  // Keeps the style picked so far.
  const chooseWho = (audience: PatternAudience, size: string) =>
    setSpec(patternSpecSchema.parse({ ...spec, audience, size }));

  return (
    <div className="flex flex-col gap-4" data-testid="design-wizard">
      <ol className="flex flex-wrap items-center gap-1 text-[11px]" aria-label="Wizard steps">
        {steps.map((s, j) => (
          <li key={j}>
            <button
              type="button"
              onClick={() => setAt(j)}
              aria-current={j === i ? 'step' : undefined}
              className={cn(
                'rounded-full border px-2 py-0.5',
                j === i
                  ? 'border-primary bg-primary text-primary-foreground'
                  : j < i
                    ? 'border-primary/40 text-primary'
                    : 'text-muted-foreground hover:bg-accent',
              )}
              data-testid="wizard-step"
            >
              {j < i ? '✓ ' : `${j + 1}. `}
              {stepTitle(s)}
            </button>
          </li>
        ))}
      </ol>
      <div className="grid gap-4 lg:grid-cols-[1fr_260px]">
        <div className="flex min-w-0 flex-col gap-3">
          {step.kind === 'who' ? (
            <WhoStep spec={spec} onChange={chooseWho} />
          ) : step.kind === 'garment' ? (
            <GarmentStep blocks={blocks} onChange={chooseBlocks} prefilled={!!initial} />
          ) : step.kind === 'part' ? (
            <PartStep
              key={`${step.part.garment}-${step.part.id}`}
              spec={spec}
              part={step.part}
              garmentName={step.garmentName}
              onChange={setSpec}
            />
          ) : step.kind === 'colours' ? (
            <ColoursStep spec={spec} onChange={setSpec} />
          ) : (
            <Section
              title="Review"
              hint="The patterns are drafted from these choices; everything stays editable in the pattern editor."
            >
              {askName ? (
                <div className="flex max-w-sm flex-col gap-1.5">
                  <Label htmlFor="wizard-name">Design name</Label>
                  <Input
                    id="wizard-name"
                    value={name}
                    placeholder={labelOf(blocks)}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={120}
                    data-testid="wizard-name"
                  />
                </div>
              ) : null}
              <p className="text-[12px] text-muted-foreground" data-testid="wizard-summary">
                {labelOf(blocks)} for{' '}
                {WHO.find((w) => w.value === spec.audience)?.label.toLowerCase()}, size {spec.size}{' '}
                · {pieces ? `${pieces.length} pattern pieces` : 'cannot be drafted'}
              </p>
            </Section>
          )}
          {error ? (
            <p role="alert" className="text-[12px] text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex items-center gap-2">
            {onCancel ? (
              <Button variant="ghost" onClick={onCancel}>
                Cancel
              </Button>
            ) : null}
            <Button
              variant="outline"
              onClick={() => setAt(i - 1)}
              disabled={i === 0}
              data-testid="wizard-back"
            >
              <ChevronLeftIcon className="size-4" /> Back
            </Button>
            {step.kind === 'review' ? (
              <Button
                onClick={() => onFinish(spec, name.trim() || labelOf(blocks))}
                disabled={busy || !pieces}
                data-testid="wizard-finish"
              >
                {busy ? 'Drafting…' : finishLabel}
              </Button>
            ) : (
              <>
                <Button onClick={() => setAt(i + 1)} data-testid="wizard-next">
                  Next <ChevronRightIcon className="size-4" />
                </Button>
                {step.kind === 'part' ? (
                  <button
                    type="button"
                    className="text-[12px] text-muted-foreground underline-offset-2 hover:underline"
                    onClick={() => setAt(steps.findIndex((s) => s.kind === 'colours'))}
                    data-testid="wizard-skip"
                  >
                    Keep the rest as it is
                  </button>
                ) : null}
              </>
            )}
          </div>
        </div>
        <WizardFlat spec={spec} pieces={pieces} fabricUrl={fabricUrl} />
      </div>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="text-[12px] text-muted-foreground">{hint}</p>
      </div>
      {children}
    </section>
  );
}

function Tile({
  on,
  onClick,
  children,
  testId,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'flex flex-col items-start gap-0.5 rounded-lg border p-3 text-left transition-colors',
        on ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:bg-accent',
      )}
      data-testid={testId}
    >
      {children}
    </button>
  );
}

function WhoStep({
  spec,
  onChange,
}: {
  spec: PatternSpec;
  onChange: (audience: PatternAudience, size: string) => void;
}) {
  const sizes = sizesFor(spec.audience);
  return (
    <Section title="Who is it for?" hint="The wearer sets the body measurements and the sizes.">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {WHO.map((w) => (
          <Tile
            key={w.value}
            on={spec.audience === w.value}
            onClick={() => onChange(w.value, middleSize(w.value))}
            testId={`wizard-who-${w.value}`}
          >
            <span className="text-sm font-medium">{w.label}</span>
            <span className="text-[11px] text-muted-foreground">{w.hint}</span>
          </Tile>
        ))}
      </div>
      <div className="flex max-w-48 flex-col gap-1.5">
        <Label htmlFor="wizard-size">Size</Label>
        <SimpleSelect
          id="wizard-size"
          value={sizes.includes(spec.size) ? spec.size : middleSize(spec.audience)}
          onValueChange={(v) => onChange(spec.audience, v)}
          options={sizes.map((s) => ({ value: s, label: s }))}
        />
      </div>
    </Section>
  );
}

function GarmentStep({
  blocks,
  onChange,
  prefilled,
}: {
  blocks: string[];
  onChange: (keys: string[]) => void;
  prefilled: boolean;
}) {
  const current = blocks.join('+');
  const [cat, setCat] = useState(
    () =>
      CATEGORIES.find((c) => c.blocks.some((b) => b.join('+') === current))?.key ??
      (blocks.length > 1 ? 'set' : 'top'),
  );
  const category = CATEGORIES.find((c) => c.key === cat)!;
  return (
    <Section
      title="What are you making?"
      hint={
        prefilled
          ? 'Changing the garment starts it again from the standard block (colours stay).'
          : 'Pick the kind of garment, then which one.'
      }
    >
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kind of garment">
        {CATEGORIES.map((c) => (
          <button
            key={c.key}
            type="button"
            aria-pressed={c.key === cat}
            onClick={() => setCat(c.key)}
            className={cn(
              'rounded-full border px-3 py-1 text-[12px]',
              c.key === cat
                ? 'border-primary bg-primary/10 font-medium text-primary'
                : 'hover:bg-accent',
            )}
            data-testid={`wizard-category-${c.key}`}
          >
            {c.label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {category.blocks.map((keys) => (
          <Tile
            key={keys.join('+')}
            on={keys.join('+') === current}
            onClick={() => onChange(keys)}
            testId={`wizard-garment-${keys.join('-')}`}
          >
            <span className="text-sm font-medium">{labelOf(keys)}</span>
            {keys.length > 1 ? (
              <span className="text-[11px] text-muted-foreground">{keys.length} garments</span>
            ) : null}
          </Tile>
        ))}
      </div>
    </Section>
  );
}

function PartStep({
  spec,
  part,
  garmentName,
  onChange,
}: {
  spec: PatternSpec;
  part: PartInfo;
  garmentName: string | null;
  onChange: (spec: PatternSpec) => void;
}) {
  const groups = useMemo(() => partStyles(spec, part), [spec, part]);
  const [g, setG] = useState(0);
  const group = groups[g] ?? groups[0]!;
  return (
    <Section
      title={`${garmentName ? `${garmentName} — ` : ''}${part.title}`}
      hint="Each style is drafted; the flat on the right follows."
    >
      {groups.length > 1 ? (
        <div className="flex flex-wrap gap-1" role="tablist">
          {groups.map((x, j) => (
            <button
              key={x.key}
              type="button"
              role="tab"
              aria-selected={x.key === group.key}
              onClick={() => setG(j)}
              className={cn(
                'rounded px-2 py-0.5 text-[12px]',
                x.key === group.key ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
              )}
            >
              {x.label}
            </button>
          ))}
        </div>
      ) : null}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {group.options.map((o) => (
          <PartOption
            key={String(o.value)}
            spec={spec}
            part={part}
            groupKey={group.key}
            value={o.value}
            label={o.label}
            current={o.value === group.current}
            onPick={() => onChange(withPartStyle(spec, part.garment, group.key, o.value))}
          />
        ))}
      </div>
    </Section>
  );
}

function PartOption({
  spec,
  part,
  groupKey,
  value,
  label,
  current,
  onPick,
}: {
  spec: PatternSpec;
  part: PartInfo;
  groupKey: string;
  value: string | boolean | number;
  label: string;
  current: boolean;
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
      disabled={current || unavailable}
      aria-pressed={current}
      title={note || undefined}
      className={cn(
        'flex flex-col items-stretch gap-0.5 rounded-md border p-1.5 text-left disabled:cursor-default',
        current ? 'border-violet-500 bg-violet-50 dark:bg-violet-950/40' : 'hover:bg-accent',
        unavailable && 'opacity-40',
      )}
      data-testid="wizard-option"
    >
      <Thumb outlines={outlines} />
      <span className="flex items-center gap-1 text-[12px] leading-tight font-medium">
        {current ? <CheckIcon className="size-3 text-violet-600" aria-hidden /> : null}
        {label}
      </span>
    </button>
  );
}

function ColoursStep({
  spec,
  onChange,
}: {
  spec: PatternSpec;
  onChange: (spec: PatternSpec) => void;
}) {
  const { active } = useOrganization();
  const garments = designGarments(spec);
  const [gk, setGk] = useState(garments[0]?.key ?? 'main');
  const garment = garments.some((g) => g.key === gk) ? gk : (garments[0]?.key ?? 'main');
  const parts = libraryParts(spec, garment);
  const [target, setTarget] = useState<string | null>(null);
  const part = parts.find((p) => p.id === target) ?? null;
  const surface = spec.surface?.[garment];
  const set = (next: PartSurfaceInput | null) =>
    onChange(withSurface(spec, garment, part?.id ?? null, next));
  return (
    <Section
      title="Colours, prints and fabric"
      hint="One colour or print for the whole garment, and other colours for single parts — a white collar, striped cuffs. Attach a fabric picture to use it on the flat and in the images."
    >
      {garments.length > 1 ? (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Garment">
          {garments.map((g) => (
            <button
              key={g.key}
              type="button"
              aria-pressed={g.key === garment}
              onClick={() => {
                setGk(g.key);
                setTarget(null);
              }}
              className={cn(
                'rounded-md border px-2 py-0.5 text-[12px]',
                g.key === garment ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
              )}
            >
              {g.name}
            </button>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-1" role="group" aria-label="Part">
        {[{ id: null as string | null, title: 'Whole garment' }, ...parts].map((p) => (
          <button
            key={p.id ?? 'all'}
            type="button"
            aria-pressed={p.id === (part?.id ?? null)}
            onClick={() => setTarget(p.id)}
            className={cn(
              'rounded-full border px-2.5 py-0.5 text-[12px]',
              p.id === (part?.id ?? null)
                ? 'border-primary bg-primary/10 font-medium text-primary'
                : 'hover:bg-accent',
              p.id && surface?.parts[p.id] && 'border-amber-500',
            )}
            data-testid={`wizard-colour-${p.id ?? 'garment'}`}
          >
            {p.title}
          </button>
        ))}
      </div>
      <div className="max-w-sm rounded-md border p-2">
        <SurfaceEditor
          key={`${garment}-${part?.id ?? 'all'}`}
          orgId={active.id}
          scope={part ? part.title.toLowerCase() : 'whole garment'}
          value={(part ? surface?.parts[part.id] : surface?.base) ?? null}
          {...(part ? { inherited: surface?.base ?? null } : {})}
          onChange={set}
        />
      </div>
    </Section>
  );
}

function WizardFlat({
  spec,
  pieces,
  fabricUrl,
}: {
  spec: PatternSpec;
  pieces: ReturnType<typeof draftToState>['patternPieces'] | null;
  fabricUrl: (id: string) => string | null;
}) {
  const flats = useMemo(() => {
    if (!pieces) return [];
    const garments = designGarments(spec);
    return garments.map((g) => {
      const own = garments.length > 1 ? piecesOfGarment(pieces, garments, g.key) : pieces;
      let f: ReturnType<typeof garmentFlats> | null;
      try {
        f = garmentFlats(own, { overlap: overlapFor(spec.audience) });
      } catch {
        f = null;
      }
      return { key: g.key, name: g.name, f, paint: flatPainter(spec.surface?.[g.key], fabricUrl) };
    });
  }, [spec, pieces, fabricUrl]);
  return (
    <aside
      className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-2"
      aria-label="Garment flat"
      data-testid="wizard-flat"
    >
      {flats.map((g) =>
        g.f ? (
          <div key={g.key} className="flex flex-col gap-1">
            {flats.length > 1 ? (
              <span className="text-[11px] font-semibold text-muted-foreground">{g.name}</span>
            ) : null}
            <div className="grid grid-cols-2 gap-1">
              {(['front', 'back'] as const).map((v) => (
                <div key={v} className="rounded border bg-white">
                  {g.f![v].shapes.length ? <FlatSvg drawing={g.f![v]} paint={g.paint} /> : null}
                </div>
              ))}
            </div>
          </div>
        ) : null,
      )}
      <p className="text-[11px] text-muted-foreground">Drawn from the drafted patterns — no AI.</p>
    </aside>
  );
}

/** New design → Design wizard: creates the design with the drafted patterns. */
export function WizardStart({ projectId }: { projectId: string }) {
  const { active, can } = useOrganization();
  const router = useRouter();
  const key = useRef(newIdempotencyKey());
  const create = useMutation({
    mutationFn: ({ spec, name }: { spec: PatternSpec; name: string }) =>
      studioApi.createBlockDesign(
        active.id,
        projectId,
        { name, patternSpec: spec as unknown as Record<string, unknown> },
        key.current,
      ),
    onSuccess: (out) => router.push(`/projects/${projectId}/designs/${out.design.id}`),
  });
  return (
    <section
      className="flex flex-col gap-4 rounded-lg border p-4"
      aria-label="Design wizard"
      data-testid="wizard-start"
    >
      <DesignWizard
        finishLabel={can('design.create') ? 'Create the design' : 'Not allowed'}
        busy={create.isPending || !can('design.create')}
        error={create.isError ? create.error.message : null}
        onFinish={(spec, name) => create.mutate({ spec, name })}
      />
    </section>
  );
}
