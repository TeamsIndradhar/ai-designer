'use client';

import type { DesignBrief } from '@ai-designer/design-ai';

import { KIND_LABELS, TREATMENT_LABELS } from '@/features/studio/design-reading-review';

import { useEditor } from '../store-context';

/**
 * Brief tab (doc 14): the design reading kept with the design — the look, its concept and intent,
 * every element (how it is made, where it sits, what it is made of, and whether it was drafted, is a
 * free-form piece or a note), the designer's answers and what is still open. Read-only here; the
 * reading is reviewed before the design is created.
 */
export function BriefPanel() {
  const brief = useEditor((s) => s.display.metadata?.['brief']) as
    (DesignBrief & { pieces?: Record<string, string> }) | undefined;
  const pieceNames = useEditor((s) => s.display.patternPieces);
  if (!brief?.reading)
    return (
      <p className="p-3 text-[12px] text-muted-foreground" data-testid="brief-panel">
        No design brief — this design was not started from an AI reading.
      </p>
    );
  const r = brief.reading;
  const nameOf = (key: string) => r.elements.find((e) => e.key === key)?.name ?? key;
  const open = r.questions.filter((q) => !brief.answers?.[q.key]);
  const answered = r.questions.filter((q) => brief.answers?.[q.key]);
  return (
    <div
      className="flex h-full min-h-0 flex-col gap-3 overflow-auto p-3 text-[12px]"
      data-testid="brief-panel"
    >
      <div>
        <div className="text-sm font-semibold">{r.look.label}</div>
        <div className="text-muted-foreground">
          {[
            r.look.silhouette,
            r.look.symmetry === 'asymmetric' ? 'asymmetric' : '',
            r.look.occasion,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      </div>
      {r.look.concept ? <p data-testid="brief-concept">{r.look.concept}</p> : null}
      {r.intent.length ? (
        <ul className="flex list-disc flex-col gap-0.5 pl-4">
          {r.intent.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      ) : null}
      <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        Elements
      </h3>
      <ol className="flex flex-col gap-1.5">
        {r.elements.map((e) => (
          <li
            key={e.key}
            className="flex flex-col gap-0.5 rounded-md border p-2"
            data-testid="brief-element"
            data-kind={e.kind}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium">{e.name}</span>
              <span className="rounded border px-1 text-[10px]">{KIND_LABELS[e.kind]}</span>
              <span className="rounded bg-muted px-1 text-[10px]">
                {TREATMENT_LABELS[brief.treatments?.[e.key] ?? 'note']}
              </span>
              <span className="ml-auto text-[10px] text-muted-foreground">layer {e.layer}</span>
            </div>
            {e.type ? <span className="text-muted-foreground">{e.type}</span> : null}
            {brief.pieces?.[e.key] &&
            pieceNames?.some((p) => p.pieceId === brief.pieces![e.key]) ? (
              <span className="text-[11px] text-primary" data-testid="brief-element-piece">
                Piece: {pieceNames.find((p) => p.pieceId === brief.pieces![e.key])!.name}
                {e.kind === 'draped_textile'
                  ? ' (flat length, drape instructions on the piece)'
                  : ''}
              </span>
            ) : null}
            {e.placement ? <span>{e.placement}</span> : null}
            {e.relations.length ? (
              <span className="text-muted-foreground">
                {e.relations
                  .map((x) => `${x.kind.replaceAll('_', ' ')} ${nameOf(x.target)}`)
                  .join(' · ')}
              </span>
            ) : null}
            {e.techniques.length ? <span>{e.techniques.join(' · ')}</span> : null}
            {e.material.description ? (
              <span className="text-muted-foreground">{e.material.description}</span>
            ) : null}
            {Object.keys(e.measurementsMm).length ? (
              <span className="text-muted-foreground">
                {Object.entries(e.measurementsMm)
                  .map(([k, v]) => `${k.replaceAll('_', ' ')} ≈ ${(v / 10).toFixed(0)} cm`)
                  .join(' · ')}
              </span>
            ) : null}
          </li>
        ))}
      </ol>
      {answered.length ? (
        <>
          <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Answers
          </h3>
          <ul className="flex flex-col gap-0.5">
            {answered.map((q) => (
              <li key={q.key}>
                {q.question} — <strong>{brief.answers[q.key]}</strong>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {open.length ? (
        <>
          <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Open questions
          </h3>
          <ul className="flex list-disc flex-col gap-0.5 pl-4" data-testid="brief-open-questions">
            {open.map((q) => (
              <li key={q.key}>{q.question}</li>
            ))}
          </ul>
        </>
      ) : null}
      {r.missing.length ? (
        <p className="text-muted-foreground">Still needed: {r.missing.join(' · ')}</p>
      ) : null}
    </div>
  );
}
