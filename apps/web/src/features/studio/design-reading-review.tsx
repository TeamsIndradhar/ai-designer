'use client';

import {
  type DesignBrief,
  ElementKinds,
  type ElementKind,
  type ElementTreatment,
  type ReadingElement,
} from '@ai-designer/design-ai';

import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { SimpleSelect } from '@/components/ui/select';
import { cn } from '@/lib/utils';

/**
 * Review of the design reading (doc 14, part 2): the look and its intent, every element as a tree
 * from the body outwards (kind, layer, relations, techniques, materials), what to do with each
 * element (draft it with the pattern engine, keep it as a free-form piece, or as a note), and the
 * questions the AI could not answer from the images. Everything is kept with the design as its
 * brief. Nothing opens as a pop-up.
 */

export const KIND_LABELS: Record<ElementKind, string> = {
  constructed_garment: 'Sewn garment',
  draped_textile: 'Draped textile',
  panel_or_overlay: 'Panel / overlay',
  structure: 'Structure',
  attachment: 'Attachment',
  surface: 'Surface work',
};

export const TREATMENT_LABELS: Record<ElementTreatment, string> = {
  draft: 'Draft as a pattern',
  free_form: 'Free-form piece',
  note: 'Keep as a note',
};

export function DesignReadingReview({
  brief,
  onChange,
}: {
  brief: DesignBrief;
  onChange: (next: DesignBrief) => void;
}) {
  const r = brief.reading;
  const setElement = (key: string, patch: Partial<ReadingElement>) =>
    onChange({
      ...brief,
      reading: {
        ...r,
        elements: r.elements.map((e) => (e.key === key ? { ...e, ...patch } : e)),
      },
    });
  const nameOf = (key: string) => r.elements.find((e) => e.key === key)?.name ?? key;
  return (
    <section
      className="flex flex-col gap-3 rounded-lg border p-3 text-[12px]"
      aria-label="Design reading"
      data-testid="design-reading"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Design reading</h2>
        {r.look.symmetry === 'asymmetric' ? <Badge variant="outline">asymmetric</Badge> : null}
        {r.look.occasion ? <Badge variant="outline">{r.look.occasion}</Badge> : null}
        <span className="text-muted-foreground">
          confidence {Math.round(r.look.confidence * 100)}%
        </span>
      </div>
      {r.look.silhouette ? (
        <p>
          <span className="text-muted-foreground">Silhouette:</span> {r.look.silhouette}
        </p>
      ) : null}
      <label className="flex flex-col gap-1">
        <span className="text-muted-foreground">Concept — the idea the design must keep</span>
        <textarea
          className="min-h-14 rounded-md border bg-background px-2 py-1.5"
          defaultValue={r.look.concept}
          onBlur={(e) =>
            e.target.value !== r.look.concept &&
            onChange({ ...brief, reading: { ...r, look: { ...r.look, concept: e.target.value } } })
          }
          data-testid="reading-concept"
        />
      </label>
      {r.intent.length ? (
        <ul className="flex list-disc flex-col gap-0.5 pl-4" data-testid="reading-intent">
          {r.intent.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      ) : null}

      <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        Elements, from the body outwards
      </h3>
      <ol className="flex flex-col gap-2" data-testid="reading-elements">
        {r.elements.map((e) => (
          <li
            key={e.key}
            className={cn('flex flex-col gap-1.5 rounded-md border p-2', e.parentKey && 'ml-5')}
            data-testid="reading-element"
            data-kind={e.kind}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] text-muted-foreground">layer {e.layer}</span>
              <Input
                className="h-7 w-44 text-[12px]"
                defaultValue={e.name}
                aria-label="Element name"
                onBlur={(ev) =>
                  ev.target.value.trim() &&
                  ev.target.value !== e.name &&
                  setElement(e.key, { name: ev.target.value.trim() })
                }
              />
              <SimpleSelect
                value={e.kind}
                onValueChange={(v) => setElement(e.key, { kind: v as ElementKind })}
                options={ElementKinds.map((k) => ({ value: k, label: KIND_LABELS[k] }))}
                className="h-7 w-40 text-[12px]"
                aria-label={`Kind of ${e.name}`}
                data-testid="reading-element-kind"
              />
              <SimpleSelect
                value={brief.treatments[e.key] ?? 'note'}
                onValueChange={(v) =>
                  onChange({
                    ...brief,
                    treatments: { ...brief.treatments, [e.key]: v as ElementTreatment },
                  })
                }
                options={(Object.keys(TREATMENT_LABELS) as ElementTreatment[]).map((t) => ({
                  value: t,
                  label: TREATMENT_LABELS[t],
                  disabled: t === 'draft' && !e.engineType,
                }))}
                className="h-7 w-44 text-[12px]"
                aria-label={`What to do with ${e.name}`}
                data-testid="reading-element-treatment"
              />
              <span className="text-muted-foreground">{Math.round(e.confidence * 100)}%</span>
            </div>
            <p>
              {e.type ? <span className="font-medium">{e.type}. </span> : null}
              {e.description}
            </p>
            {e.engineType ? (
              <p className="text-muted-foreground">
                Nearest pattern block: {e.engineType.replaceAll('_', ' ')} (
                {Math.round(e.engineFit * 100)}% match)
              </p>
            ) : null}
            {e.placement ? (
              <p>
                <span className="text-muted-foreground">Placement:</span> {e.placement}
              </p>
            ) : null}
            {e.relations.length ? (
              <p>
                {e.relations
                  .map(
                    (x) =>
                      `${x.kind.replaceAll('_', ' ')} ${nameOf(x.target)}${x.note ? ` (${x.note})` : ''}`,
                  )
                  .join(' · ')}
              </p>
            ) : null}
            {e.techniques.length ? (
              <p>
                <span className="text-muted-foreground">Techniques:</span>{' '}
                {e.techniques.join(' · ')}
              </p>
            ) : null}
            {e.material.description || e.material.weight !== 'unknown' ? (
              <p className="flex items-center gap-1.5">
                {e.material.color ? (
                  <span
                    className="inline-block size-3 rounded-sm border"
                    style={{ background: e.material.color }}
                    aria-hidden
                  />
                ) : null}
                <span className="text-muted-foreground">Material:</span>
                {[
                  e.material.description,
                  ...(['weight', 'drape', 'sheen', 'transparency'] as const)
                    .map((k) => e.material[k])
                    .filter((v) => v !== 'unknown'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ) : null}
            {Object.keys(e.measurementsMm).length ? (
              <p className="text-muted-foreground">
                Estimates:{' '}
                {Object.entries(e.measurementsMm)
                  .map(([k, v]) => `${k.replaceAll('_', ' ')} ${(v / 10).toFixed(0)} cm`)
                  .join(' · ')}
              </p>
            ) : null}
            {e.details.length ? <p>{e.details.join(' · ')}</p> : null}
            {e.hidden.length ? (
              <p className="text-status-needs-review">Not visible: {e.hidden.join(' · ')}</p>
            ) : null}
          </li>
        ))}
      </ol>
      <p className="text-[11px] text-muted-foreground">
        Elements to draft become pattern pieces (their options are below). Free-form elements become
        editable pieces of their own: a draped textile as a flat length with its drape instructions,
        anything else traced from the design (check them). Notes stay in the brief.
      </p>

      {r.questions.length ? (
        <>
          <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Questions
          </h3>
          <ul className="flex flex-col gap-2" data-testid="reading-questions">
            {r.questions.map((q) => (
              <li key={q.key} className="flex flex-col gap-1">
                <span>
                  {q.question}
                  {q.elementKey ? (
                    <span className="text-muted-foreground"> — {nameOf(q.elementKey)}</span>
                  ) : null}
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {q.options.map((o) => (
                    <button
                      key={o}
                      type="button"
                      className={cn(
                        'rounded border px-2 py-0.5',
                        brief.answers[q.key] === o
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'hover:bg-accent',
                      )}
                      onClick={() =>
                        onChange({ ...brief, answers: { ...brief.answers, [q.key]: o } })
                      }
                    >
                      {o}
                    </button>
                  ))}
                  <Input
                    className="h-7 min-w-40 flex-1 text-[12px]"
                    placeholder="Your answer"
                    defaultValue={
                      q.options.includes(brief.answers[q.key] ?? '') ? '' : brief.answers[q.key]
                    }
                    onBlur={(ev) =>
                      ev.target.value.trim() &&
                      onChange({
                        ...brief,
                        answers: { ...brief.answers, [q.key]: ev.target.value.trim() },
                      })
                    }
                    data-testid={`reading-answer-${q.key}`}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {r.missing.length ? (
        <p className="text-muted-foreground">
          Still needed for production: {r.missing.join(' · ')}
        </p>
      ) : null}
    </section>
  );
}
