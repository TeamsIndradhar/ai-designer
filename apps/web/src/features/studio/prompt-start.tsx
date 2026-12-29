'use client';

import { resolveWearer, type Wearer, type WearerChoice } from '@ai-designer/design-ai';
import { sizesFor } from '@ai-designer/pattern-model';
import { useMutation, useQuery } from '@tanstack/react-query';
import { SparklesIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';
import { newIdempotencyKey } from '@/features/designs/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { GARMENT_TYPE_OPTIONS } from '@/features/patterns/options';
import { queryKeys } from '@/lib/query/keys';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { studioApi } from './api';
import { WizardStart } from './design-wizard';
import { useSizeChoice, useStepWearer } from './size-choice';

const WEARERS: { value: Wearer; label: string }[] = [
  { value: 'women', label: 'Woman' },
  { value: 'men', label: 'Man' },
  { value: 'girls', label: 'Girl' },
  { value: 'boys', label: 'Boy' },
];
const WHY: Record<WearerChoice['why'], string> = {
  picked: '',
  said: 'from your prompt',
  step: 'from step 1',
  garment: 'usual for this garment',
  preset: 'from step 1; say who it is for, or pick here',
};

/**
 * From a prompt (ADR-124, ADR-129): the garment described in words is drawn as a picture or a line
 * sketch; the next page lets the user change it prompt by prompt, and confirming it starts the
 * garment photo or sketch flow. The step-by-step wizard (no AI) is still here, below.
 */
export function PromptStart({ projectId }: { projectId: string }) {
  const { active, can } = useOrganization();
  const router = useRouter();
  const size = useSizeChoice((s) => s.choice);
  const [prompt, setPrompt] = useState('');
  const [output, setOutput] = useState<'image' | 'sketch'>('image');
  const [garment, setGarment] = useState('auto');
  const [provider, setProvider] = useState('');
  // ADR-132: the prompt says who wears it; step 1 only counts when the words leave it open.
  const [picked, setPicked] = useState<Wearer | null>(null);
  const stepChosen = useStepWearer((s) => s.chosen);
  const wearer = resolveWearer({
    prompt,
    garmentHint: garment === 'auto' ? null : garment,
    picked,
    step: size.audience,
    stepChosen,
  });
  const wearerLabel = WEARERS.find((w) => w.value === wearer.wearer)!.label;
  const key = useRef(newIdempotencyKey());
  const status = useQuery({
    queryKey: queryKeys.org(active.id).aiStatus(),
    queryFn: ({ signal }) => studioApi.aiStatus(active.id, signal),
  });
  const configured = (status.data?.providers ?? []).filter((p) => p.configured);
  const chosen = provider || status.data?.defaultProvider || '';
  const start = useMutation({
    mutationFn: () =>
      studioApi.createAnalysis(
        active.id,
        projectId,
        {
          mode: 'prompt',
          promptOutput: output,
          inputs: [],
          notes: prompt.trim(),
          audience: wearer.wearer,
          ...(size.sizeSystem === 'intl' && sizesFor(wearer.wearer).includes(size.size)
            ? { size: size.size }
            : {}),
          ...(garment !== 'auto' ? { garmentHint: garment } : {}),
          ...(chosen ? { provider: chosen as 'gemini' | 'openai' | 'fake' } : {}),
        },
        key.current,
      ),
    meta: { silent: true },
    onSuccess: (a) => {
      key.current = newIdempotencyKey();
      router.push(`/projects/${projectId}/analyses/${a.id}`);
    },
  });
  return (
    <div className="flex flex-col gap-4">
      <section
        className="flex flex-col gap-4 rounded-lg border p-4"
        aria-label="From a prompt"
        data-testid="prompt-start"
      >
        <h2 className="text-sm font-semibold">Step 3 — Describe the garment</h2>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="design-prompt">Your prompt</Label>
          <textarea
            id="design-prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value.slice(0, 1000))}
            rows={5}
            placeholder="e.g. A knee-length A-line dress with a square neck, short puff sleeves, a waist seam, side-seam pockets and a back zip"
            className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <p className="text-[12px] text-muted-foreground">
            Say what matters: the shape, length, neckline, sleeves, closure and pockets. You can
            change the result with more prompts on the next page.
          </p>
        </div>
        <PromptOutputPicker value={output} onChange={setOutput} />
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="prompt-garment">Garment</Label>
            <SimpleSelect
              id="prompt-garment"
              value={garment}
              onValueChange={setGarment}
              options={[{ value: 'auto', label: 'As described' }, ...GARMENT_TYPE_OPTIONS]}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="prompt-wearer">Worn by</Label>
            <SimpleSelect
              id="prompt-wearer"
              value={picked ?? 'auto'}
              onValueChange={(v) => setPicked(v === 'auto' ? null : (v as Wearer))}
              options={[
                { value: 'auto', label: prompt.trim() ? `Automatic: ${wearerLabel}` : 'Automatic' },
                ...WEARERS,
              ]}
              data-testid="prompt-wearer"
            />
            {!picked && prompt.trim() ? (
              <p className="text-[12px] text-muted-foreground" data-testid="prompt-wearer-why">
                {wearerLabel}, {WHY[wearer.why]}
                {wearer.wearer !== size.audience
                  ? `. The patterns are drafted for ${wearer.wearer}, not for ${size.audience} as in step 1.`
                  : ''}
              </p>
            ) : null}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="prompt-provider">AI provider</Label>
            <SimpleSelect
              id="prompt-provider"
              value={chosen}
              onValueChange={setProvider}
              options={configured.map((p) => ({
                value: p.name,
                label:
                  p.name === 'fake'
                    ? 'Demo (offline, no real AI)'
                    : `${p.name === 'gemini' ? 'Google Gemini' : 'OpenAI'} · ${p.models.image}`,
              }))}
              placeholder={status.isPending ? 'Loading…' : 'No provider configured'}
            />
          </div>
        </div>
        {start.isError ? (
          <p role="alert" className="text-[13px] text-destructive">
            {start.error.message}
          </p>
        ) : null}
        <Button
          className="self-start"
          disabled={!prompt.trim() || !chosen || start.isPending || !can('design.generate')}
          onClick={() => start.mutate()}
          data-testid="prompt-go"
        >
          <SparklesIcon />{' '}
          {start.isPending
            ? 'Starting…'
            : output === 'image'
              ? 'Create the garment'
              : 'Create the sketch'}
        </Button>
      </section>
      <details className="rounded-lg border" data-testid="wizard-section">
        <summary className="cursor-pointer px-4 py-3 text-[13px] font-medium">
          Or build it step by step, without AI
        </summary>
        <div className="border-t p-4">
          <WizardStart projectId={projectId} />
        </div>
      </details>
    </div>
  );
}

/** A photo-like picture of the garment, or a line sketch of it. */
export function PromptOutputPicker({
  value,
  onChange,
  disabled,
}: {
  value: 'image' | 'sketch';
  onChange: (v: 'image' | 'sketch') => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Create it as">
      <span className="text-[12px] text-muted-foreground">Create it as</span>
      {(
        [
          ['image', 'A garment image'],
          ['sketch', 'A line sketch'],
        ] as const
      ).map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          disabled={disabled}
          onClick={() => onChange(v)}
          className={cn('h-8 rounded-md px-3 text-[12px] disabled:opacity-50', choice(value === v))}
          data-testid={`prompt-output-${v}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
