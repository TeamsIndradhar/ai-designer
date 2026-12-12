'use client';

import type { AnalysisConfig } from '@ai-designer/contracts';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';

/**
 * Configuration at the start (owner request 2026-12-01): the designer says what kind of design it
 * is before the AI reads it — simple or specialized, one piece or separate garments, which part of
 * the body, stitched or draped, layered — and gives their own instructions. A one-piece design is
 * then never split into a top and a skirt.
 */

export const DEFAULT_CONFIG: AnalysisConfig = {
  complexity: 'auto',
  pieces: 'auto',
  coverage: 'auto',
  construction: 'auto',
  layers: 'auto',
  prompt: '',
};

type Key = Exclude<keyof AnalysisConfig, 'prompt'>;
const GROUPS: { key: Key; label: string; help: string; options: [string, string][] }[] = [
  {
    key: 'complexity',
    label: 'Kind of design',
    help: 'Simple: everyday garments (faster, fewer AI calls). Specialized: runway, couture, competition, draped or unconventional.',
    options: [
      ['auto', 'Let AI decide'],
      ['simple', 'Simple'],
      ['specialized', 'Specialized'],
    ],
  },
  {
    key: 'pieces',
    label: 'Pieces',
    help: 'One piece: a single garment, even if it looks like a separate top and skirt. Separate garments: a set worn together.',
    options: [
      ['auto', 'Let AI decide'],
      ['one_piece', 'One piece'],
      ['separates', 'Separate garments'],
    ],
  },
  {
    key: 'coverage',
    label: 'Body coverage',
    help: 'Which part of the body the design covers.',
    options: [
      ['auto', 'Let AI decide'],
      ['upper', 'Upper body'],
      ['lower', 'Lower body'],
      ['full', 'Full body'],
    ],
  },
  {
    key: 'construction',
    label: 'Construction',
    help: 'Stitched: cut and sewn. Draped: unstitched cloth wrapped and pleated (saree, toga).',
    options: [
      ['auto', 'Let AI decide'],
      ['stitched', 'Stitched'],
      ['draped', 'Draped'],
      ['mixed', 'Mixed'],
    ],
  },
  {
    key: 'layers',
    label: 'Layers',
    help: 'Overlays, capes, tulle layers…',
    options: [
      ['auto', 'Let AI decide'],
      ['single', 'Single layer'],
      ['layered', 'Layered'],
    ],
  },
];

export function DesignConfigPanel({
  value,
  onChange,
}: {
  value: AnalysisConfig;
  onChange: (next: AnalysisConfig) => void;
}) {
  return (
    <div className="flex flex-col gap-4" data-testid="design-config">
      {GROUPS.map((g) => (
        <div key={g.key} className="flex flex-col gap-1.5">
          <Label>{g.label}</Label>
          <div
            className="flex flex-wrap gap-1.5"
            role="radiogroup"
            aria-label={g.label}
            data-testid={`config-${g.key}`}
          >
            {g.options.map(([v, label]) => (
              <Button
                key={v}
                type="button"
                size="sm"
                role="radio"
                aria-checked={value[g.key] === v}
                variant={value[g.key] === v ? 'default' : 'outline'}
                className="h-8 text-xs"
                onClick={() => onChange({ ...value, [g.key]: v })}
              >
                {label}
              </Button>
            ))}
          </div>
          <p className="text-[12px] text-muted-foreground">{g.help}</p>
        </div>
      ))}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="config-prompt">Designer instructions</Label>
        <textarea
          id="config-prompt"
          value={value.prompt}
          onChange={(e) => onChange({ ...value, prompt: e.target.value.slice(0, 2000) })}
          rows={5}
          placeholder="e.g. One-piece western dress: the contrast waistband is part of the dress, not a separate skirt. Take the neckline and the sleeve shape from the photo; ignore the belt. Bodice fitted with princess seams, skirt flared to the knee."
          className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-testid="config-prompt"
        />
        <p className="text-[12px] text-muted-foreground">
          What to take from the reference and how the design should be. The AI follows these first.
          {value.prompt ? ` ${value.prompt.length} / 2000` : ''}
        </p>
      </div>
    </div>
  );
}

/** Only what was set (an all-default configuration is not sent). */
export function configToSend(c: AnalysisConfig): AnalysisConfig | undefined {
  const set = (Object.keys(DEFAULT_CONFIG) as (keyof AnalysisConfig)[]).some(
    (k) => c[k] !== DEFAULT_CONFIG[k],
  );
  return set ? { ...c, prompt: c.prompt.trim() } : undefined;
}
