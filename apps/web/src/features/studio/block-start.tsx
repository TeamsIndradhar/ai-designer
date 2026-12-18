'use client';

import type { PatternAudience, PatternSpecInput } from '@ai-designer/garment-model';
import { draftPattern, draftToState, sizesFor } from '@ai-designer/pattern-model';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';
import { newIdempotencyKey } from '@/features/designs/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { PatternPreview } from '@/features/patterns/cad/pattern-preview';
import { cn } from '@/lib/utils';

import { studioApi } from './api';
import { useSizeChoice, withSizeChoice } from './size-choice';

/**
 * Start from garment blocks (ADR-073): no sketch and no AI. Pick the garment — or a set such as a
 * three-piece suit — the wearer and the size; the drafting engine drafts standard blocks, and the
 * pattern editor's part library changes collars, sleeves, pockets… from there.
 */

type Block = { key: string; label: string; family: string; style: Record<string, unknown> };

export const BLOCKS: Block[] = [
  {
    key: 'shirt',
    label: 'Shirt',
    family: 'top',
    style: {
      topType: 'shirt',
      collar: 'shirt',
      closure: 'front_buttons',
      sleeve: 'long',
      cuff: 'shirt',
    },
  },
  {
    key: 'tshirt',
    label: 'T-shirt',
    family: 'top',
    style: { topType: 'tshirt', neckline: 'crew', sleeve: 'short' },
  },
  { key: 'blouse', label: 'Blouse', family: 'top', style: { topType: 'blouse' } },
  { key: 'dress', label: 'Dress', family: 'dress', style: {} },
  { key: 'skirt', label: 'Skirt', family: 'skirt', style: {} },
  {
    key: 'trousers',
    label: 'Trousers',
    family: 'trousers',
    style: { length: 'full', beltLoops: 5 },
  },
  { key: 'shorts', label: 'Shorts', family: 'trousers', style: { length: 'shorts' } },
  {
    key: 'blazer',
    label: 'Blazer',
    family: 'jacket',
    style: {
      jacketType: 'blazer',
      collar: 'notched',
      closure: 'front_buttons',
      sleeve: 'long',
      lining: true,
    },
  },
  // G7 (ADR-104): men's tailoring.
  {
    key: 'waistcoat',
    label: 'Waistcoat',
    family: 'jacket',
    style: {
      jacketType: 'waistcoat',
      collar: 'none',
      neckline: 'v_neck',
      sleeve: 'none',
      cuff: 'none',
      closure: 'front_buttons',
      lining: true,
      pockets: 'welt',
      pocketCount: 2,
      hemShape: 'pointed',
      fit: 'fitted',
      buttons: 5,
    },
  },
  {
    key: 'overcoat',
    label: 'Overcoat',
    family: 'jacket',
    style: {
      jacketType: 'overcoat',
      collar: 'notched',
      closure: 'front_buttons',
      lining: true,
      cuff: 'none',
      sleeve: 'long',
      sleeveStyle: 'two_piece',
      hemShape: 'straight',
      pockets: 'welt',
      pocketCount: 2,
    },
  },
  {
    key: 'hoodie',
    label: 'Hoodie',
    family: 'jacket',
    style: { jacketType: 'hoodie', hood: true, sleeve: 'long', ribbing: true },
  },
  { key: 'jumpsuit', label: 'Jumpsuit', family: 'jumpsuit', style: {} },
  { key: 'dungarees', label: 'Dungarees', family: 'dungarees', style: {} },
];

const SETS: { label: string; blocks: string[] }[] = [
  { label: 'Shirt + trousers', blocks: ['shirt', 'trousers'] },
  { label: 'Three-piece suit (shirt, blazer, trousers)', blocks: ['shirt', 'blazer', 'trousers'] },
  {
    label: 'Suit with waistcoat (blazer, waistcoat, trousers)',
    blocks: ['blazer', 'waistcoat', 'trousers'],
  },
  { label: 'Top + shorts', blocks: ['tshirt', 'shorts'] },
  { label: 'Blouse + skirt', blocks: ['blouse', 'skirt'] },
];

/** The spec for chosen blocks: the first garment is the main one, the others set garments. */
export function blockSpec(
  keys: readonly string[],
  audience: PatternAudience,
  size: string,
): PatternSpecInput {
  const blocks = keys.map((k) => BLOCKS.find((b) => b.key === k)!).filter(Boolean);
  const [main, ...rest] = blocks;
  const used = new Set<string>();
  return {
    family: main!.family as 'top',
    audience,
    size,
    style: main!.style,
    garments: rest.map((b) => {
      let key = b.key === 'blazer' ? 'jacket' : b.key;
      while (used.has(key)) key = `${key}_2`;
      used.add(key);
      return { key, family: b.family as 'top', style: b.style };
    }),
  } as PatternSpecInput;
}

export function BlockStart({ projectId }: { projectId: string }) {
  const { active, can } = useOrganization();
  const router = useRouter();
  const [chosen, setChosen] = useState<string[]>(['shirt']);
  // V7 (ADR-120): starts from the size chosen in step 1.
  const sizeChoice = useSizeChoice((s) => s.choice);
  const [audience, setAudience] = useState<PatternAudience>(sizeChoice.audience);
  const sizes = sizesFor(audience);
  const [size, setSize] = useState<string>(sizeChoice.sizeSystem === 'intl' ? sizeChoice.size : '');
  const sz = sizes.includes(size) ? size : (sizes[Math.floor(sizes.length / 2)] ?? sizes[0]!);
  const [name, setName] = useState('');
  const key = useRef(newIdempotencyKey());
  const spec = useMemo(
    () =>
      chosen.length
        ? sizeChoice.sizeSystem !== 'intl' && sizeChoice.audience === audience
          ? withSizeChoice(blockSpec(chosen, audience, sz), sizeChoice)
          : blockSpec(chosen, audience, sz)
        : null,
    [chosen, audience, sz, sizeChoice],
  );
  const preview = useMemo(() => {
    if (!spec) return null;
    try {
      return draftToState(null, draftPattern(spec)).patternPieces;
    } catch {
      return null;
    }
  }, [spec]);
  const label = chosen.map((k) => BLOCKS.find((b) => b.key === k)?.label).join(' + ');
  const create = useMutation({
    mutationFn: () =>
      studioApi.createBlockDesign(
        active.id,
        projectId,
        { name: name.trim() || label, patternSpec: spec as unknown as Record<string, unknown> },
        key.current,
      ),
    onSuccess: (out) => router.push(`/projects/${projectId}/designs/${out.design.id}`),
  });
  const toggle = (k: string) =>
    setChosen((c) => (c.includes(k) ? c.filter((x) => x !== k) : c.length >= 4 ? c : [...c, k]));
  return (
    <section
      className="flex flex-col gap-4 rounded-lg border p-4"
      aria-label="Garment blocks"
      data-testid="block-start"
    >
      <div>
        <h2 className="text-sm font-semibold">Garments</h2>
        <p className="text-[12px] text-muted-foreground">
          Pick one garment, or several for a set (each gets its own tab in the editor). No sketch
          and no AI: standard blocks are drafted for the wearer and size; then change collars,
          sleeves, pockets and more from the part library in the editor.
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Garments">
        {BLOCKS.map((b) => (
          <button
            key={b.key}
            type="button"
            aria-pressed={chosen.includes(b.key)}
            onClick={() => toggle(b.key)}
            className={cn(
              'rounded-full border px-3 py-1 text-[12px]',
              chosen.includes(b.key)
                ? 'border-primary bg-primary/10 font-medium text-primary'
                : 'hover:bg-accent',
            )}
            data-testid={`block-${b.key}`}
          >
            {chosen.includes(b.key) ? `${chosen.indexOf(b.key) + 1}. ` : ''}
            {b.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
        <span className="text-muted-foreground">Sets:</span>
        {SETS.map((s) => (
          <button
            key={s.label}
            type="button"
            onClick={() => setChosen(s.blocks)}
            className="rounded-md border px-2 py-0.5 hover:bg-accent"
            data-testid="block-set"
          >
            {s.label}
          </button>
        ))}
      </div>
      {chosen.length > 3 ? (
        <p role="alert" className="text-[12px] text-destructive">
          A set has at most 3 garments.
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="block-for">For</Label>
          <SimpleSelect
            id="block-for"
            value={audience}
            onValueChange={(v) => setAudience(v as PatternAudience)}
            options={[
              { value: 'women', label: 'Women' },
              { value: 'men', label: 'Men' },
              { value: 'girls', label: 'Girls' },
              { value: 'boys', label: 'Boys' },
            ]}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="block-size">Size</Label>
          <SimpleSelect
            id="block-size"
            value={sz}
            onValueChange={setSize}
            options={sizes.map((s) => ({ value: s, label: s }))}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="block-name">Design name</Label>
          <Input
            id="block-name"
            value={name}
            placeholder={label}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
          />
        </div>
      </div>
      {preview ? (
        <div className="rounded-md border bg-white p-2" data-testid="block-preview">
          <div className="mb-1 text-[12px] text-muted-foreground">
            {preview.length} pattern pieces
          </div>
          <div className="h-56">
            <PatternPreview pieces={preview} unit="cm" />
          </div>
        </div>
      ) : null}
      {create.isError ? (
        <p role="alert" className="text-[12px] text-destructive">
          {create.error.message}
        </p>
      ) : null}
      <div>
        <Button
          onClick={() => create.mutate()}
          disabled={!spec || chosen.length > 3 || !can('design.create') || create.isPending}
          data-testid="block-create"
        >
          {create.isPending ? 'Drafting…' : 'Draft the patterns'}
        </Button>
      </div>
    </section>
  );
}
