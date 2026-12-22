'use client';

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

import { studioApi } from './api';
import { WizardStart } from './design-wizard';
import { useSizeChoice } from './size-choice';

/**
 * From a prompt (ADR-124): the garment described in words is drawn as a line sketch, which is then
 * read like an uploaded one. The step-by-step wizard (no AI) is still here, below.
 */
export function PromptStart({ projectId }: { projectId: string }) {
  const { active, can } = useOrganization();
  const router = useRouter();
  const size = useSizeChoice((s) => s.choice);
  const [prompt, setPrompt] = useState('');
  const [garment, setGarment] = useState('auto');
  const [provider, setProvider] = useState('');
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
          inputs: [],
          notes: prompt.trim(),
          audience: size.audience,
          ...(size.sizeSystem === 'intl' ? { size: size.size } : {}),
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
            Say what matters: the shape, length, neckline, sleeves, closure and pockets. AI fills in
            the rest, and you can change everything afterwards.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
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
          <SparklesIcon /> {start.isPending ? 'Starting…' : 'Next: Make the line sketch'}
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
