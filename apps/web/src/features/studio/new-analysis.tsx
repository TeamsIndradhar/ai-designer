'use client';

import type { Asset, LibraryItemKind } from '@ai-designer/contracts';
import type { PatternAudience } from '@ai-designer/garment-model';
import { sizesFor } from '@ai-designer/pattern-model';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeftIcon, ImagesIcon, SparklesIcon, Trash2Icon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { PageHeader } from '@/components/shell/page-header';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';
import { assetsApi } from '@/features/assets/api';
import { AssetThumbnail } from '@/features/assets/asset-thumbnail';
import { UploadDropzone } from '@/features/assets/upload-dropzone';
import { newIdempotencyKey } from '@/features/designs/api';
import { NewDesignDialog } from '@/features/designs/new-design-dialog';
import { nameFromFile, useSaveToLibrary } from '@/features/media-library/api';
import { LibraryPickerDialog } from '@/features/media-library/library-picker';
import { useOrganization } from '@/features/organizations/organization-provider';
import { GARMENT_TYPE_OPTIONS } from '@/features/patterns/options';
import { queryKeys } from '@/lib/query/keys';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { studioApi } from './api';
import { LibraryStart } from './library-start';
import { PromptStart } from './prompt-start';
import { SizeStep, useSizeChoice } from './size-choice';

type Role = 'auto' | 'sketch' | 'reference' | 'pattern' | 'fabric';

export const ROLE_OPTIONS: { value: Role; label: string }[] = [
  { value: 'auto', label: 'Let AI decide' },
  { value: 'sketch', label: 'Sketch / drawing' },
  { value: 'reference', label: 'Garment photo' },
  { value: 'pattern', label: 'Pattern pieces' },
  { value: 'fabric', label: 'Fabric swatch' },
];

/** A first guess at the role from the file name; the user can change it. */
export function guessRole(fileName: string | null): Role {
  const n = (fileName ?? '').toLowerCase();
  if (/fabric|swatch|textile|cloth|material/.test(n)) return 'fabric';
  if (/pattern|block|pieces/.test(n)) return 'pattern';
  if (/sketch|drawing|draft|flat/.test(n)) return 'sketch';
  if (/photo|reference|ref|img|image/.test(n)) return 'reference';
  return 'auto';
}

const START_MODES = [
  {
    key: 'sketch',
    title: 'From a sketch',
    text: 'Upload a drawing of the garment. AI reads the style; we draft the flat patterns with real dimensions.',
  },
  {
    key: 'photo',
    title: 'From a garment photo',
    text: 'A photo or design — worn by a model or on its own. AI turns it into a line sketch first.',
  },
  {
    key: 'fabric',
    title: 'From a fabric',
    text: 'Upload a fabric. AI suggests garments that suit it, then designs and sketches the one you pick.',
  },
  {
    key: 'library',
    title: 'From saved pattern library',
    text: 'See the finished outfit of a saved garment and start from its exact patterns. No AI call.',
  },
  {
    key: 'prompt',
    title: 'From a prompt',
    text: 'Describe the garment, then keep changing it with more prompts until it is right.',
  },
  {
    key: 'blank',
    title: 'From blank canvas',
    text: 'Start with an empty canvas.',
  },
] as const;

const SKETCH_GARMENTS = [
  { value: 'auto', label: 'Let AI decide' },
  { value: 'set: top and bottom', label: 'Set: top + bottom (co-ord)' },
  ...GARMENT_TYPE_OPTIONS,
];
const SKETCH_AUDIENCES = [
  { value: 'auto', label: 'Let AI decide' },
  { value: 'women', label: 'Women' },
  { value: 'men', label: 'Men' },
  { value: 'girls', label: 'Girls' },
  { value: 'boys', label: 'Boys' },
];

type StartMode = 'sketch' | 'photo' | 'fabric';

/** Where the uploads of a start are kept, and picked from (ADR-125). */
const LIBRARY: Record<StartMode, { kind: LibraryItemKind; name: string; pick: LibraryItemKind[] }> =
  {
    sketch: { kind: 'sketch', name: 'photo library', pick: ['sketch', 'garment_photo'] },
    photo: { kind: 'garment_photo', name: 'garment photo library', pick: ['garment_photo'] },
    fabric: { kind: 'fabric', name: 'fabric library', pick: ['fabric'] },
  };

/** What each starting point asks for (ADR-058, ADR-066). */
const MODE_TEXT: Record<
  StartMode,
  {
    upload: string;
    hint: string;
    max: number;
    first: string;
    button: string;
    role: 'sketch' | 'reference' | 'fabric';
  }
> = {
  sketch: {
    upload: 'Step 3 — Your sketch',
    hint: 'PNG, JPEG or WebP · the front view, plus up to 3 more views',
    max: 4,
    first: 'Main sketch',
    button: 'Next: Read the sketch',
    role: 'sketch',
  },
  photo: {
    upload: 'Step 3 — Your garment photo or design',
    hint: 'PNG, JPEG or WebP · a model wearing it, a product photo or a design; up to 3 more views',
    max: 4,
    first: 'Main photo',
    button: 'Next: Make the line sketch',
    role: 'reference',
  },
  fabric: {
    upload: 'Step 3 — Your fabric',
    hint: 'PNG, JPEG or WebP · a flat, well-lit photo of the fabric; up to 2 more photos',
    max: 3,
    first: 'Fabric',
    button: 'Next: Suggest garments',
    role: 'fabric',
  },
};

/**
 * "New design with AI" (ADR-058, ADR-066): the user first chooses how to start. Every start ends in
 * a line sketch → AI reads the garment → the pattern engine drafts editable flat patterns. A photo
 * is first redrawn as a line sketch; a fabric first gets garment suggestions (picked on the next
 * page), whose design and line sketch are then drawn.
 */
export function NewAnalysisPage({ projectId }: { projectId: string }) {
  const { active, can } = useOrganization();
  const router = useRouter();
  const [mode, setMode] = useState<StartMode>('sketch');
  const text = MODE_TEXT[mode];
  const [sketches, setSketches] = useState<Asset[]>([]);
  const [garment, setGarment] = useState('auto');
  // V7 (ADR-120): the wearer and size come from step 1 (the AI reads the rest).
  const sizeChoice = useSizeChoice((s) => s.choice);
  const [audience, setAudience] = useState<string>(sizeChoice.audience);
  const [size, setSize] = useState(sizeChoice.sizeSystem === 'intl' ? sizeChoice.size : 'auto');
  useEffect(() => {
    setAudience(sizeChoice.audience);
    setSize(sizeChoice.sizeSystem === 'intl' ? sizeChoice.size : 'auto');
  }, [sizeChoice]);
  // ADR-129: keep an upload in the library? Asked for each upload and saved only on Yes; library
  // picks are not asked.
  const [keep, setKeep] = useState<Record<string, 'saved' | 'no' | 'library'>>({});
  const [picking, setPicking] = useState(false);
  const saveToLibrary = useSaveToLibrary();
  const canSave = can('artifact.create');
  const saveUpload = (a: Asset) => {
    setKeep((k) => ({ ...k, [a.id]: 'saved' }));
    return saveToLibrary.mutateAsync(
      {
        kind: LIBRARY[mode].kind,
        name: nameFromFile(a.fileName, text.first),
        assetId: a.id,
        ...(mode === 'fabric' ? { data: { type: 'fabric', assetIds: [a.id] } } : {}),
      },
      { onError: () => setKeep(({ [a.id]: _failed, ...rest }) => rest) },
    );
  };
  const addFromLibrary = async (assetId: string | null) => {
    setPicking(false);
    if (!assetId || sketches.some((a) => a.id === assetId)) return;
    const asset = await assetsApi.get(active.id, assetId);
    setKeep((k) => ({ ...k, [assetId]: 'library' }));
    setSketches((list) => [...list, asset]);
  };
  const [notes, setNotes] = useState('');
  const [provider, setProvider] = useState('');
  const [blankOpen, setBlankOpen] = useState(false);
  const [alt, setAlt] = useState<null | 'library' | 'prompt'>(null);
  const other = alt !== null;
  const key = useRef(newIdempotencyKey());

  const status = useQuery({
    queryKey: queryKeys.org(active.id).aiStatus(),
    queryFn: ({ signal }) => studioApi.aiStatus(active.id, signal),
  });
  const configured = (status.data?.providers ?? []).filter((p) => p.configured);
  const chosen = provider || status.data?.defaultProvider || '';
  const sizes = audience === 'auto' ? [] : sizesFor(audience as PatternAudience);

  const analyze = useMutation({
    mutationFn: () =>
      studioApi.createAnalysis(
        active.id,
        projectId,
        {
          mode,
          inputs: sketches.map((a) => ({ assetId: a.id, role: text.role })),
          ...(garment !== 'auto' && mode !== 'fabric' ? { garmentHint: garment } : {}),
          ...(audience !== 'auto' ? { audience: audience as 'women' } : {}),
          ...(size !== 'auto' && audience !== 'auto' && mode !== 'fabric' ? { size } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          ...(chosen ? { provider: chosen as 'gemini' | 'openai' | 'fake' } : {}),
        },
        key.current,
      ),
    onSuccess: (analysis) => {
      key.current = newIdempotencyKey();
      router.push(`/projects/${projectId}/analyses/${analysis.id}`);
    },
  });

  const canRun = can('design.generate');
  return (
    <div className="flex flex-col">
      <PageHeader
        title="New design"
        description="Choose the body measurement, then how to start: a sketch, a photo, a fabric, a saved pattern, a prompt or a blank canvas. Every way ends in flat patterns with real dimensions to edit."
        actions={
          <Button variant="ghost" size="sm" asChild>
            <Link href={`/projects/${projectId}`}>
              <ArrowLeftIcon /> Back to project
            </Link>
          </Button>
        }
      />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
        <SizeStep projectId={projectId} />
        <h2 className="-mb-3 text-sm font-semibold">Step 2 — How do you want to start?</h2>
        <section
          aria-label="How do you want to start?"
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
          data-testid="start-modes"
        >
          {START_MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => {
                if (m.key === 'blank') return setBlankOpen(true);
                if (m.key === 'library' || m.key === 'prompt') return setAlt(m.key);
                setAlt(null);
                if (m.key !== mode) setSketches([]);
                setMode(m.key);
              }}
              aria-pressed={other ? m.key === alt : m.key === mode}
              className={cn(
                'flex flex-col gap-1 rounded-lg border p-3 text-left',
                (other ? m.key === alt : m.key === mode) && 'border-primary ring-2 ring-primary/30',
              )}
              data-testid={`start-${m.key}`}
            >
              <span className="text-sm font-semibold">{m.title}</span>
              <span className="text-[12px] text-muted-foreground">{m.text}</span>
            </button>
          ))}
        </section>
        {alt === 'library' ? <LibraryStart projectId={projectId} /> : null}
        {alt === 'prompt' ? <PromptStart projectId={projectId} /> : null}
        <div className={cn('grid gap-6 lg:grid-cols-[1fr_320px]', other && 'hidden')}>
          <section className="flex flex-col gap-4" aria-label="Upload">
            <h2 className="text-sm font-semibold">{text.upload}</h2>
            <UploadDropzone
              orgId={active.id}
              assetType="source_image"
              projectId={projectId}
              hint={text.hint}
              disabled={sketches.length >= text.max}
              onSettled={(asset) => {
                if (asset.status !== 'ready') return;
                setSketches((list) =>
                  list.some((a) => a.id === asset.id) ? list : [...list, asset],
                );
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              disabled={sketches.length >= text.max}
              onClick={() => setPicking(true)}
              data-testid="pick-from-library"
            >
              <ImagesIcon /> Choose from your {LIBRARY[mode].name}
            </Button>
            {sketches.length ? (
              <ul className="grid gap-3 sm:grid-cols-2" aria-label="Uploads">
                {sketches.map((a, i) => (
                  <li
                    key={a.id}
                    className="flex flex-wrap items-center gap-3 rounded-lg border p-2"
                    data-testid="analysis-input"
                  >
                    <AssetThumbnail orgId={active.id} asset={a} className="size-16" />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[13px] font-medium">
                        {a.fileName ?? a.displayId}
                      </span>
                      <span className="text-[12px] text-muted-foreground">
                        {i === 0
                          ? text.first
                          : mode === 'fabric'
                            ? `Photo ${i + 1}`
                            : `View ${i + 1}`}
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${a.fileName ?? 'image'}`}
                      onClick={() => setSketches((list) => list.filter((x) => x.id !== a.id))}
                    >
                      <Trash2Icon />
                    </Button>
                    {canSave && keep[a.id] !== 'library' ? (
                      <div
                        className="flex w-full flex-wrap items-center gap-1.5 border-t pt-2 text-[12px] whitespace-nowrap"
                        role="group"
                        aria-label={`Do you want to save it in the ${LIBRARY[mode].name}?`}
                        data-testid="save-to-library"
                      >
                        <span className="w-full whitespace-normal">
                          {keep[a.id] === 'saved'
                            ? `Saved in the ${LIBRARY[mode].name}`
                            : `Do you want to save it in the ${LIBRARY[mode].name}?`}
                        </span>
                        {keep[a.id] === 'saved' ? null : (
                          <>
                            <button
                              type="button"
                              aria-pressed={false}
                              className={cn('h-7 rounded-md px-3', choice(false))}
                              onClick={() => void saveUpload(a).catch(() => undefined)}
                              data-testid="save-to-library-yes"
                            >
                              Yes
                            </button>
                            <button
                              type="button"
                              aria-pressed={keep[a.id] === 'no'}
                              className={cn('h-7 rounded-md px-3', choice(keep[a.id] === 'no'))}
                              onClick={() => setKeep((k) => ({ ...k, [a.id]: 'no' }))}
                              data-testid="save-to-library-no"
                            >
                              No
                            </button>
                          </>
                        )}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
          <section className="flex flex-col gap-4" aria-label="About the garment">
            <h2 className="text-sm font-semibold">
              {mode === 'fabric' ? 'Who is it for?' : 'A little context (optional)'}
            </h2>
            {mode === 'fabric' ? (
              <div
                className="flex flex-wrap gap-1.5"
                role="radiogroup"
                aria-label="Who is it for"
                data-testid="fabric-audience"
              >
                {SKETCH_AUDIENCES.map((o) => (
                  <Button
                    key={o.value}
                    type="button"
                    size="sm"
                    role="radio"
                    aria-checked={audience === o.value}
                    variant={audience === o.value ? 'default' : 'outline'}
                    className="h-8 text-xs"
                    onClick={() => setAudience(o.value)}
                    data-testid={`fabric-for-${o.value}`}
                  >
                    {o.value === 'auto' ? 'Let AI decide' : o.label}
                  </Button>
                ))}
                <p className="w-full text-[12px] text-muted-foreground">
                  {audience === 'auto'
                    ? 'AI decides who this fabric suits best and suggests garments for them.'
                    : `AI suggests garments for ${SKETCH_AUDIENCES.find((o) => o.value === audience)?.label.toLowerCase()} that suit this fabric.`}
                </p>
              </div>
            ) : null}
            <div className={cn('flex flex-col gap-1.5', mode === 'fabric' && 'hidden')}>
              <Label htmlFor="garment-hint">Garment</Label>
              <SimpleSelect
                id="garment-hint"
                value={garment}
                onValueChange={setGarment}
                options={SKETCH_GARMENTS}
              />
            </div>
            <div className={cn('grid grid-cols-2 gap-2', mode === 'fabric' && 'hidden')}>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="audience">For</Label>
                <SimpleSelect
                  id="audience"
                  value={audience}
                  onValueChange={(v) => {
                    setAudience(v);
                    setSize('auto');
                  }}
                  options={SKETCH_AUDIENCES}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="size">Size</Label>
                <SimpleSelect
                  id="size"
                  value={size}
                  onValueChange={setSize}
                  disabled={audience === 'auto'}
                  options={[
                    {
                      value: 'auto',
                      label: audience === 'auto' ? 'After the reading' : 'Standard',
                    },
                    ...sizes.map((s) => ({ value: s, label: s })),
                  ]}
                />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="notes">Custom prompt</Label>
              <textarea
                id="notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value.slice(0, 1000))}
                rows={3}
                placeholder={
                  mode === 'fabric'
                    ? 'e.g. summer party, school uniform, relaxed fit'
                    : 'e.g. make it knee length with a back zip and a lined bodice'
                }
                aria-describedby="notes-help"
                className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <p id="notes-help" className="text-[12px] text-muted-foreground">
                Instructions for the AI, in your own words. They win over what the image shows.
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="provider">AI provider</Label>
              <SimpleSelect
                id="provider"
                value={chosen}
                onValueChange={setProvider}
                options={configured.map((p) => ({
                  value: p.name,
                  label:
                    p.name === 'fake'
                      ? 'Demo (offline, no real AI)'
                      : `${p.name === 'gemini' ? 'Google Gemini' : 'OpenAI'} · ${p.models.text}`,
                }))}
                placeholder={status.isPending ? 'Loading…' : 'No provider configured'}
              />
              {status.data ? (
                <p className="text-[12px] text-muted-foreground">
                  {status.data.usedToday} of {status.data.dailyLimit} AI requests used today.
                </p>
              ) : null}
            </div>
            <Button
              onClick={() => analyze.mutate()}
              disabled={!canRun || !sketches.length || !chosen || analyze.isPending}
              data-testid="analyze-button"
            >
              <SparklesIcon /> {analyze.isPending ? 'Starting…' : text.button}
            </Button>
            {analyze.isError ? (
              <p role="alert" className="text-[13px] text-destructive">
                {analyze.error.message}
              </p>
            ) : null}
            {!canRun ? (
              <p className="text-[13px] text-muted-foreground">Your role cannot run AI analysis.</p>
            ) : null}
          </section>
        </div>
      </div>
      {picking ? (
        <LibraryPickerDialog
          title={`Your ${LIBRARY[mode].name}`}
          description="Pick a saved picture to start from."
          kinds={LIBRARY[mode].pick}
          empty="Nothing saved yet — upload a picture and keep it for next time."
          onPick={(i) => void addFromLibrary(i.assetId)}
          onClose={() => setPicking(false)}
        />
      ) : null}
      <NewDesignDialog blank projectId={projectId} open={blankOpen} onOpenChange={setBlankOpen} />
    </div>
  );
}
