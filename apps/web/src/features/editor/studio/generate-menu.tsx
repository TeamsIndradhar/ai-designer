'use client';

import { type TechPackKind } from '@ai-designer/contracts';
import { neededMaterials } from '@ai-designer/design-ai';
import { type MaterialType, patternSpecSchema } from '@ai-designer/garment-model';
import { SIZE_SYSTEM_LABELS, sizesFor } from '@ai-designer/pattern-model';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckIcon,
  ChevronDownIcon,
  FileTextIcon,
  ImageUpIcon,
  Loader2Icon,
  RulerIcon,
  ScissorsIcon,
  ShirtIcon,
  SparklesIcon,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';
import { useUpload } from '@/features/assets/use-upload';
import { newIdempotencyKey } from '@/features/designs/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { studioApi } from '@/features/studio/api';
import { toApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query/keys';
import { cn } from '@/lib/utils';

import { LookDialog } from '../looks/look-button';
import { TechPackSettings } from '../patterns/configuration-panel';
import { newMaterial, useMaterials } from '../patterns/materials-panel';
import { useSetMaterials } from '../patterns/pattern-ui';
import { useRevisionsApi } from '../revisions/use-revisions';
import { selectHasUnsavedWork } from '../store';
import { useEditor, useEditorStore } from '../store-context';

import { useQuickLook, useQuickTechPack } from './quick-generate';

/**
 * Generate menu (owner request R7, ADR-098): Preview look · Tech pack · Body measurements ·
 * Garment details & sewing instructions. The tech pack is build-only: it uses the design's own
 * size standard and base size (more sizes can be added, never another standard), the tech pack's
 * look on the cover, the materials for the bill of materials — and asks for the materials that
 * are still missing (add them now, or skip them: "to be specified").
 */

const rev = (n: number | undefined) => (n ? `R${String(n).padStart(3, '0')}` : '—');

const TITLES: Record<TechPackKind, string> = {
  techpack: 'Generate tech pack',
  body: 'Body measurements',
  details: 'Garment details & sewing instructions',
};

export function GenerateMenu() {
  const { can } = useOrganization();
  const [open, setOpen] = useState<TechPackKind | 'look' | null>(null);
  // V8 (ADR-120): "tech pack with / without cost" first asks: Global configuration or set up now.
  const [choose, setChoose] = useState<null | { withCost: boolean }>(null);
  const quickLook = useQuickLook();
  const quickTechPack = useQuickTechPack();
  const quickTechPackNoCost = useQuickTechPack('techpack', false);
  const quickBody = useQuickTechPack('body');
  const quickDetails = useQuickTechPack('details');
  const busy =
    quickLook.isPending ||
    quickTechPack.isPending ||
    quickTechPackNoCost.isPending ||
    quickBody.isPending ||
    quickDetails.isPending;
  const quickError =
    quickLook.error ??
    quickTechPack.error ??
    quickTechPackNoCost.error ??
    quickBody.error ??
    quickDetails.error;
  if (!can('design.generate')) return null;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" className="h-7 gap-1 px-2 text-xs" data-testid="generate-menu">
            <SparklesIcon aria-hidden /> Generate <ChevronDownIcon aria-hidden className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {/* One click, with the saved configuration (owner request S5). */}
          <DropdownMenuItem
            disabled={busy}
            onSelect={() => quickLook.mutate()}
            data-testid="menu-quick-look"
          >
            <ShirtIcon aria-hidden /> Generate preview look
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={busy}
            onSelect={() => setChoose({ withCost: true })}
            data-testid="menu-quick-techpack"
          >
            <FileTextIcon aria-hidden /> Generate tech pack with cost
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={busy}
            onSelect={() => setChoose({ withCost: false })}
            data-testid="menu-quick-techpack-nocost"
          >
            <FileTextIcon aria-hidden /> Generate tech pack without cost
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={busy}
            onSelect={() => quickBody.mutate()}
            data-testid="menu-quick-body"
          >
            <RulerIcon aria-hidden /> Generate body measurements
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={busy}
            onSelect={() => quickDetails.mutate()}
            data-testid="menu-quick-details"
          >
            <ScissorsIcon aria-hidden /> Generate garment details
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setOpen('look')} data-testid="generate-look">
            <ShirtIcon aria-hidden /> Preview look with options…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setOpen('techpack')} data-testid="techpack-button">
            <FileTextIcon aria-hidden /> Tech pack with options…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setOpen('body')} data-testid="generate-body">
            <RulerIcon aria-hidden /> Body measurements…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setOpen('details')} data-testid="generate-details">
            <ScissorsIcon aria-hidden /> Garment details &amp; sewing instructions…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {quickError ? (
        <span role="alert" className="text-[11px] text-destructive" data-testid="quick-error">
          {toApiError(quickError).message}
        </span>
      ) : null}
      {choose ? (
        <TechPackChoiceDialog
          withCost={choose.withCost}
          busy={busy}
          onGenerate={() => {
            (choose.withCost ? quickTechPack : quickTechPackNoCost).mutate();
            setChoose(null);
          }}
          onClose={() => setChoose(null)}
        />
      ) : null}
      {open === 'look' ? <LookDialog onClose={() => setOpen(null)} /> : null}
      {open && open !== 'look' ? (
        <GenerateDialog kind={open} onClose={() => setOpen(null)} onLook={() => setOpen('look')} />
      ) : null}
    </>
  );
}

function GenerateDialog({
  kind,
  onClose,
  onLook,
}: {
  kind: TechPackKind;
  onClose: () => void;
  onLook: () => void;
}) {
  const { active } = useOrganization();
  const router = useRouter();
  const store = useEditorStore();
  const queryClient = useQueryClient();
  const revisions = useRevisionsApi();
  const designId = useEditor((s) => s.meta.design.id);
  const head = useEditor((s) => s.meta.headRevision);
  const uncommitted = useEditor((s) => s.server.hasUncommittedChanges || selectHasUnsavedWork(s));
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const display = useEditor((s) => s.display);
  const [commitFirst, setCommitFirst] = useState(true);
  const [commitKey] = useState(() => globalThis.crypto.randomUUID());
  const willCommit = uncommitted && canEdit && commitFirst;
  const key = useRef(newIdempotencyKey());

  // Sizes: the design's standard and base, read-only; extra sizes of the same standard.
  const spec = useMemo(
    () => (display.patternSpec ? patternSpecSchema.parse(display.patternSpec) : null),
    [display.patternSpec],
  );
  const all = spec
    ? sizesFor(
        spec.audience,
        spec.sizeSystem,
        spec.sizeSystem === 'custom' ? (spec.customChart ?? null) : null,
      )
    : [];
  const standard = spec
    ? spec.sizeSystem === 'custom'
      ? (spec.customChart?.name ?? 'Own size chart')
      : SIZE_SYSTEM_LABELS[spec.sizeSystem]
    : '—';
  // Preset from the Configuration tab (owner request).
  const cfg = display.materialChoice;
  const [extra, setExtra] = useState<string[]>(() =>
    (
      cfg?.techpackSizes ??
      Object.entries(cfg?.production ?? {})
        .filter(([, n]) => n > 0)
        .map(([sz]) => sz)
    ).filter((sz) => sz !== display.patternSpec?.size),
  );
  const [cuttingLayout, setCuttingLayout] = useState(cfg?.cuttingLayout !== false);
  const [withCost, setWithCost] = useState(true);

  // Cover: the tech pack's look (R5), or the coloured flat.
  const looks = useQuery({
    queryKey: queryKeys.org(active.id).looks(designId),
    queryFn: ({ signal }) => studioApi.looks(active.id, designId, signal),
    enabled: kind === 'techpack',
  });
  const items = looks.data?.items ?? [];
  const coverLook =
    items.find((l) => l.usedInTechPack && l.status === 'succeeded') ??
    items.find((l) => l.status === 'succeeded') ??
    null;
  const [useFlat, setUseFlat] = useState(cfg?.cover === 'flat');

  // Missing materials: add now, or skip ("to be specified").
  const needed = useMemo(
    () => (kind === 'techpack' ? neededMaterials(display) : []),
    [kind, display],
  );
  const missing = needed.filter((n) => !n.found);
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());
  const open = missing.filter((m) => !skipped.has(m.key));

  const status = useQuery({
    queryKey: queryKeys.org(active.id).aiStatus(),
    queryFn: ({ signal }) => studioApi.aiStatus(active.id, signal),
    enabled: kind === 'details',
  });
  const [provider, setProvider] = useState(cfg?.provider ?? '');
  const chosen = provider || status.data?.defaultProvider || '';
  const configured = (status.data?.providers ?? []).filter((p) => p.configured);

  const generate = useMutation({
    mutationFn: async () => {
      await store.getState().flush();
      if (willCommit && store.getState().server.hasUncommittedChanges) {
        try {
          await revisions.commit(
            {
              expectedVersion: store.getState().server.version,
              summary: `Patterns for the ${kind === 'techpack' ? 'tech pack' : TITLES[kind].toLowerCase()}`,
              allowNoChanges: false,
            },
            commitKey,
          );
        } catch (e) {
          if (toApiError(e).code !== 'NO_CHANGES') throw e;
        }
        await store.getState().reloadFromServer();
        await queryClient.invalidateQueries({
          queryKey: queryKeys.org(active.id).revisions(designId),
        });
      }
      return studioApi.createTechPack(
        active.id,
        designId,
        {
          kind,
          ...(kind !== 'details' ? { extraSizes: extra } : {}),
          cuttingLayout,
          costing: withCost,
          toBeSpecified: [...skipped],
          cover: useFlat || !coverLook ? 'flat' : 'look',
          ...(kind === 'details' && chosen
            ? { provider: chosen as 'gemini' | 'openai' | 'fake' }
            : {}),
        },
        key.current,
      );
    },
    onSuccess: (tp) => router.push(`/techpacks/${tp.id}`),
  });

  const blocked =
    (!head && !willCommit) ||
    generate.isPending ||
    (kind === 'techpack' && open.length > 0) ||
    (kind === 'techpack' && !coverLook && !useFlat) ||
    (kind === 'details' && !chosen);

  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{TITLES[kind]}</DialogTitle>
          <DialogDescription>
            {kind === 'techpack'
              ? 'What is needed to make the garment: cover with the look, size chart of the garment, bill of materials with pictures, patterns and a cutting layout per fabric.'
              : kind === 'body'
                ? 'The body measurements of the sizes, as their own document.'
                : 'Construction order, stitching, finishing and quality points, drafted with AI.'}{' '}
            Revision {rev(willCommit ? (head?.revisionNumber ?? 0) + 1 : head?.revisionNumber)}.
          </DialogDescription>
        </DialogHeader>
        {uncommitted ? (
          <div
            className="flex flex-col gap-2 rounded-md border border-status-needs-review/50 p-2 text-[13px]"
            data-testid="techpack-uncommitted"
          >
            <p>Your latest changes are not in a revision yet.</p>
            {canEdit ? (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={commitFirst}
                  onChange={(e) => setCommitFirst(e.target.checked)}
                  data-testid="techpack-commit-first"
                />
                Commit them as revision {rev((head?.revisionNumber ?? 0) + 1)} first
              </label>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-col gap-3 text-[13px]">
          {kind !== 'details' && spec ? (
            <fieldset
              className="flex flex-col gap-2 rounded-md border p-2.5"
              data-testid="techpack-sizing"
            >
              <legend className="px-1 font-medium">Sizes</legend>
              <p data-testid="techpack-standard">
                {standard} {spec.audience} · base {spec.size}
              </p>
              <div className="flex flex-wrap gap-1" role="group" aria-label="More sizes">
                {all.map((s) => {
                  const base = s === spec.size;
                  const on = base || extra.includes(s);
                  return (
                    <Button
                      key={s}
                      type="button"
                      size="sm"
                      variant={on ? 'default' : 'outline'}
                      aria-pressed={on}
                      disabled={base}
                      className={cn('h-7 gap-1 px-2 text-xs', base && 'disabled:opacity-100')}
                      onClick={() =>
                        setExtra(extra.includes(s) ? extra.filter((x) => x !== s) : [...extra, s])
                      }
                      data-testid={`tp-size-${s}`}
                    >
                      {on ? <CheckIcon aria-hidden /> : null}
                      {s}
                    </Button>
                  );
                })}
              </div>
              <p className="text-[12px] text-muted-foreground" data-testid="tp-size-summary">
                {extra.length
                  ? `Base ${spec.size} plus ${extra.length} more size${extra.length === 1 ? '' : 's'}, graded from it.`
                  : `Base size ${spec.size} only.`}
              </p>
            </fieldset>
          ) : null}

          {kind === 'techpack' ? (
            <>
              <div className="flex flex-col gap-1" data-testid="techpack-cover">
                <span className="font-medium">Cover</span>
                {coverLook ? (
                  <p>
                    The look {coverLook.displayId} (
                    {coverLook.style === 'sketch' ? 'line sketch' : 'on a model'}).
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-muted-foreground">There is no look yet.</span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={onLook}
                      data-testid="tp-make-look"
                    >
                      Make a preview look first
                    </Button>
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={useFlat}
                        onChange={(e) => setUseFlat(e.target.checked)}
                        data-testid="tp-cover-flat"
                      />
                      Use the coloured flat
                    </label>
                  </div>
                )}
              </div>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cuttingLayout}
                  onChange={(e) => setCuttingLayout(e.target.checked)}
                  data-testid="tp-cutting-layout"
                />
                Include the cutting layout (one per fabric)
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={withCost}
                  onChange={(e) => setWithCost(e.target.checked)}
                  data-testid="tp-with-cost"
                />
                Include the costing (rates, unit and production cost)
              </label>
              {missing.length ? (
                <div
                  className="flex flex-col gap-1.5 rounded-md border p-2.5"
                  data-testid="techpack-missing"
                >
                  <span className="font-medium">Missing materials</span>
                  <span className="text-[12px] text-muted-foreground">
                    Add a picture and a name now, or skip — skipped items show as “to be specified”
                    in the bill of materials.
                  </span>
                  {missing.map((m) => (
                    <MissingRow
                      key={m.key}
                      itemKey={m.key}
                      label={m.label}
                      type={m.type}
                      skipped={skipped.has(m.key)}
                      onSkip={(on) => {
                        const next = new Set(skipped);
                        if (on) next.add(m.key);
                        else next.delete(m.key);
                        setSkipped(next);
                      }}
                    />
                  ))}
                </div>
              ) : null}
            </>
          ) : null}

          {kind === 'details' ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tp-provider">AI provider</Label>
              <SimpleSelect
                id="tp-provider"
                value={chosen}
                onValueChange={setProvider}
                options={configured.map((p) => ({
                  value: p.name,
                  label:
                    p.name === 'fake'
                      ? 'Demo (offline, no real AI)'
                      : `${p.name} · ${p.models.text}`,
                }))}
              />
            </div>
          ) : null}
        </div>
        {generate.isError ? (
          <p role="alert" className="text-[13px] text-destructive">
            {generate.error.message}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => generate.mutate()}
            disabled={blocked}
            data-testid="generate-techpack"
          >
            {generate.isPending
              ? 'Starting…'
              : open.length && kind === 'techpack'
                ? `${open.length} missing — add or skip`
                : willCommit
                  ? `Commit ${rev((head?.revisionNumber ?? 0) + 1)} and generate`
                  : `Generate for ${rev(head?.revisionNumber)}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A missing material: add it from a picture and a name, or skip it. */
function MissingRow({
  itemKey,
  label,
  type,
  skipped,
  onSkip,
}: {
  itemKey: string;
  label: string;
  type: MaterialType;
  skipped: boolean;
  onSkip: (on: boolean) => void;
}) {
  const { active } = useOrganization();
  const materials = useMaterials();
  const setMaterials = useSetMaterials();
  const [name, setName] = useState(label);
  const latest = useRef({ materials, name });
  useEffect(() => {
    latest.current = { materials, name };
  });
  const add = (assetIds: string[]) => {
    const m = newMaterial(type, { name: latest.current.name.trim() || label, assetIds });
    setMaterials([...latest.current.materials, m], `Add ${m.name}`);
  };
  const { items, upload } = useUpload(active.id, {
    assetType: type === 'fabric' ? 'fabric_image' : 'source_image',
    onSettled: (asset) => {
      if (asset.status === 'ready') add([asset.id]);
    },
  });
  const uploading = items.some((i) => !['ready', 'rejected', 'failed'].includes(i.phase));
  return (
    <div
      className={cn('flex flex-wrap items-center gap-1.5', skipped && 'opacity-60')}
      data-testid={`tp-missing-${itemKey}`}
    >
      <span className="w-24 shrink-0 font-medium">{label}</span>
      <Input
        className="h-7 w-36 text-[12px]"
        value={name}
        onChange={(e) => setName(e.target.value)}
        disabled={skipped}
        aria-label={`${label} name`}
        data-testid={`tp-missing-name-${itemKey}`}
      />
      <label className="flex cursor-pointer items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] hover:bg-accent">
        {uploading ? (
          <Loader2Icon className="size-3.5 animate-spin" />
        ) : (
          <ImageUpIcon className="size-3.5" />
        )}
        Picture
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          aria-label={`${label} picture`}
          disabled={skipped}
          onChange={(e) => {
            const f = e.target.files;
            if (f?.length) void upload([f[0]!]);
            e.target.value = '';
          }}
          data-testid={`tp-missing-upload-${itemKey}`}
        />
      </label>
      <Button
        size="sm"
        variant="outline"
        className="h-7 px-2 text-xs"
        disabled={skipped}
        onClick={() => add([])}
        data-testid={`tp-add-${itemKey}`}
      >
        Add
      </Button>
      <label className="flex items-center gap-1 text-[12px]">
        <input
          type="checkbox"
          checked={skipped}
          onChange={(e) => onSkip(e.target.checked)}
          data-testid={`tp-skip-${itemKey}`}
        />
        Skip
      </label>
    </div>
  );
}

/**
 * V8 (ADR-120): before a tech pack — use the Global configuration as it is, or set it up now
 * (sizes, cover, cutting layouts, material costs, specifications, quantities). The set-up screen
 * edits the same saved settings, so Global configuration shows what was used.
 */
function TechPackChoiceDialog({
  withCost,
  busy,
  onGenerate,
  onClose,
}: {
  withCost: boolean;
  busy: boolean;
  onGenerate: () => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<'choose' | 'setup'>('choose');
  const display = useEditor((s) => s.display);
  const cfg = display.materialChoice;
  const materials = display.materials ?? [];
  const sizes = cfg?.techpackSizes ?? Object.keys(cfg?.production ?? {});
  const unpriced = materials.filter((m) => m.price === null).length;
  const title = `Tech pack ${withCost ? 'with' : 'without'} cost`;
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className={step === 'setup' ? 'sm:max-w-2xl' : 'sm:max-w-xl'}
        data-testid="techpack-choice"
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {step === 'choose'
              ? 'Use the settings saved in Global configuration, or set them up now.'
              : 'These settings are saved with the design (Global configuration shows the same).'}
          </DialogDescription>
        </DialogHeader>
        {step === 'choose' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2 rounded-md border p-3 text-[12px]">
              <span className="font-semibold">Use Global configuration</span>
              <ul className="flex flex-col gap-0.5 text-muted-foreground">
                <li>Sizes: base{sizes.length ? ` + ${sizes.join(', ')}` : ' only'}</li>
                <li>Cover: {cfg?.cover === 'flat' ? 'the flat' : 'the look'}</li>
                <li>Cutting layouts: {cfg?.cuttingLayout === false ? 'no' : 'yes'}</li>
                {withCost ? (
                  <li>
                    Materials: {materials.length}
                    {unpriced ? ` (${unpriced} without a price)` : ''}
                  </li>
                ) : null}
              </ul>
              <Button
                size="sm"
                className="mt-auto"
                disabled={busy}
                onClick={onGenerate}
                data-testid="techpack-use-config"
              >
                Generate now
              </Button>
            </div>
            <div className="flex flex-col gap-2 rounded-md border p-3 text-[12px]">
              <span className="font-semibold">Set up now</span>
              <p className="text-muted-foreground">
                Choose the sizes, the bill of materials and{withCost ? ' material costs,' : ''} the
                cover and other details before the tech pack is made.
              </p>
              <Button
                size="sm"
                className="mt-auto"
                onClick={() => setStep('setup')}
                data-testid="techpack-setup"
              >
                Set up the tech pack
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex max-h-[60vh] min-w-0 flex-col gap-4 overflow-auto pr-1 text-[12px]">
            <TechPackSettings withCost={withCost} />
          </div>
        )}
        <DialogFooter>
          {step === 'setup' ? (
            <>
              <Button size="sm" onClick={() => setStep('choose')}>
                Back
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={onGenerate}
                data-testid="techpack-setup-generate"
              >
                Generate the tech pack
              </Button>
            </>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
