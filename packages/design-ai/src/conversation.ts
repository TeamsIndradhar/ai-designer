import type { AiImageInput, AiProvider } from '@ai-designer/ai';
import {
  garmentsOf,
  type GarmentDesignState,
  type PatternPiece,
  type PatternSpec,
} from '@ai-designer/garment-model';
import { z } from 'zod';

import { wearer } from './look.js';
import {
  patternEditResultSchema,
  type PatternEditProposal,
  pieceData,
  styleVocabulary,
  toPatternEditProposal,
} from './pattern-edit.js';
import { patternDescription, patternSection } from './techpack-pattern.js';
import { fabricMarkers, materialsBom } from './techpack-v2.js';

/**
 * The conversation with the AI in the editor (ADR-131): the designer writes, the AI answers knowing
 * what was said before. An answer is always in words; it may also propose a pattern change (previewed
 * and accepted like any other, never applied by itself) or ask for one picture to be drawn. Pure: the
 * worker supplies the provider, the earlier messages and the pictures.
 */

export interface ConversationTurn {
  /** What the designer wrote. */
  note: string;
  /** What the AI answered. */
  text: string;
  proposal: PatternEditProposal | null;
  decision: 'applied' | 'discarded' | null;
  /** Titles of the pictures it drew. */
  pictures: string[];
}

export const CONVERSATION_SYSTEM =
  'You are an experienced garment designer and pattern maker, talking with a designer who is ' +
  'working on a garment in a pattern CAD program. Hold a normal conversation: answer questions ' +
  'about the garment, its fit, fabrics, construction, measurements and production; give advice; ' +
  'ask one short question back when the request can be read in clearly different ways. Remember ' +
  'what was said before. Facts about this garment come only from the data given; when a value is ' +
  'not there, say so instead of making one up. You can also change the pattern or have a picture ' +
  'drawn, but only when the designer asks for that. Measurements in the data are in millimetres ' +
  'in each piece’s own coordinates (x to the right, y down); talk to the designer in centimetres. ' +
  'Answer in the language the designer writes in.';

export const conversationResultSchema = patternEditResultSchema.extend({
  /** The answer in words. */
  reply: z.string().max(6000).default(''),
  /** Pieces the answer is about. */
  aboutPieces: z.array(z.string().max(80)).max(30).default([]),
  /** A picture the designer asked for. */
  picture: z
    .object({
      title: z.string().max(120).default('Picture'),
      /** What to draw, complete in itself. */
      prompt: z.string().min(1).max(3000),
      kind: z.enum(['photo', 'sketch']).default('photo'),
      /** It changes the last picture of the conversation. */
      changesLast: z.boolean().default(false),
    })
    .nullable()
    .default(null),
});
export type ConversationResult = z.infer<typeof conversationResultSchema>;

export const CONVERSATION_SHAPE = `{
  "reply": "The sleeve is 60.5 cm long, so it ends at the wrist. For three-quarter sleeves I would shorten it to about 42 cm.",
  "aboutPieces": ["pat_…"],
  "summary": "",
  "style": [],
  "pieces": [],
  "warnings": [],
  "picture": null
}
With a pattern change: "style": [{ "garment": "main", "key": "sleeve", "value": "long" }], or "pieces": [{ "pieceId": "pat_…", "points": [{ "x": 0, "y": 0, "edge": "neckline" }, …], "why": "…" }]; "summary" says the change in one sentence.
With a picture: "picture": { "title": "Navy version, front", "prompt": "…", "kind": "photo", "changesLast": false }`;

const words = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** The conversation so far, oldest first; the newest messages are kept when it is long. */
export function transcript(turns: readonly ConversationTurn[], max = 9000): string {
  const out: string[] = [];
  let left = max;
  for (const t of [...turns].reverse()) {
    const p = t.proposal;
    const changes = p
      ? p.styleChanges.length
        ? p.styleChanges.map((c) => c.label).join(', ')
        : p.pieces.map((x) => `new outline of ${x.name}`).join(', ')
      : '';
    const block = [
      `Designer: ${words(t.note, 1500)}`,
      `You: ${words(t.text || '(no answer)', 2000)}`,
      changes
        ? `(You proposed: ${changes}. ${
            t.decision === 'applied'
              ? 'The designer accepted it; the data below already has it.'
              : t.decision === 'discarded'
                ? 'The designer discarded it.'
                : 'Not accepted so far; the data below does not have it.'
          })`
        : null,
      t.pictures.length ? `(You had a picture drawn: ${t.pictures.join(', ')}.)` : null,
    ]
      .filter(Boolean)
      .join('\n');
    if (block.length > left && out.length) break;
    out.unshift(block);
    left -= block.length;
  }
  return out.join('\n\n');
}

export interface ConversationInput {
  state: GarmentDesignState;
  /** What the designer writes now. */
  message: string;
  /** Selected pieces (empty: the whole garment). */
  pieceIds: readonly string[];
  earlier: readonly ConversationTurn[];
  /** A picture can be drawn (an image model is available). */
  canDraw: boolean;
}

/** What the garment needs, for questions about materials. Prices are never sent to a model. */
function materialFacts(state: GarmentDesignState, spec: PatternSpec) {
  const chart = spec.sizeSystem === 'custom' ? (spec.customChart ?? null) : null;
  try {
    const layouts = fabricMarkers(state, {
      system: spec.sizeSystem,
      ...(chart ? { customChart: chart } : {}),
      baseSize: spec.size,
      sizes: [spec.size],
    });
    return materialsBom(state, layouts).rows.map((r) => ({
      kind: r.type,
      name: r.name,
      details: r.buyNotes ?? r.notes,
      placement: r.placement,
      forOneGarment: r.perSize[0] ?? '—',
    }));
  } catch {
    return (state.materials ?? []).map((m) => ({ kind: m.type, name: m.name }));
  }
}

export function conversationPrompt(input: ConversationInput): string {
  const { state, pieceIds } = input;
  const pieces = state.patternPieces ?? [];
  const spec = state.patternSpec ?? null;
  const selected = pieces.filter((p) => pieceIds.includes(p.pieceId));
  const inScope: PatternPiece[] = selected.length ? selected : pieces.slice(0, 14);
  const section = patternSection(state);
  const open = input.earlier.findLast((t) => t.proposal)?.proposal ?? null;
  const pending =
    open?.pieces.length && !input.earlier.findLast((t) => t.proposal)!.decision ? open : null;
  const data = {
    size: section?.size,
    bodyMeasurements: section?.body.map((b) => ({ name: b.label, mm: b.valueMm })),
    garmentMeasurements: section?.finished.map((f) => ({ name: f.label, mm: f.valueMm })),
    seamChecks: section?.checks
      .filter((c) => c.status !== 'ok')
      .map((c) => ({ seam: c.label, status: c.status })),
    materials: spec ? materialFacts(state, spec) : [],
    garments: spec
      ? garmentsOf(spec).map((g) => ({ garment: g.key, family: g.family, style: g.style }))
      : [],
    styleOptions: spec ? styleVocabulary() : {},
    pieces: inScope.map(pieceData),
    otherPieces: pieces
      .filter((p) => !inScope.includes(p))
      .map((p) => ({ pieceId: p.pieceId, name: p.name })),
    // "A bit shorter than that" is about the outline proposed last.
    ...(pending
      ? {
          proposedNotAccepted: pending.pieces.map((p) => ({
            pieceId: p.pieceId,
            points: p.path.map((n) => ({ x: n.x, y: n.y, edge: n.seg })),
          })),
        }
      : {}),
  };
  const before = transcript(input.earlier);
  return [
    `Garment: ${patternDescription(state)}`,
    before ? `The conversation so far:\n${before}` : null,
    `The designer writes now: “${input.message.trim()}”`,
    selected.length
      ? `Selected: ${selected.map((p) => `“${p.name}”`).join(', ')}. “This” means these pieces; other pieces change only where a joined seam must follow (say so in warnings).`
      : 'Nothing is selected: it is about the whole garment.',
    'Always answer in "reply": plain text, short paragraphs, lines starting with "- " for a list, no headings and no asterisks. List the ids of the pieces it is about in "aboutPieces" (none when it is about the whole garment).',
    'A question or a request for advice gets words only: leave "style" and "pieces" empty.',
    'When the designer asks for a change to the pattern, also return EITHER style option changes in "style" ([{ "garment": "main", "key": "sleeve", "value": "long" }], only keys and values listed in styleOptions), preferred whenever an option expresses the change, OR, when no option fits, for every piece that must change its WHOLE new outline in "pieces" as points in order (piece mm), each with the seam ("edge") that starts at it (use the seam names given; a new seam may be "style_seam"). Never both. Do not move or scale a piece. The designer sees a preview and accepts or discards it, so say what it would do, not that it is done.',
    input.canDraw
      ? 'Only when the designer asks to see or draw something, fill "picture": a complete description of what to draw (garment, colours, fabric, view), "sketch" for a line drawing, else "photo"; "changesLast" when it alters the last picture of this conversation. The program draws it and shows it under your answer. Otherwise "picture" is null.'
      : 'Pictures cannot be drawn at the moment: when one is asked for, say that no image model is connected. "picture" is null.',
    `<<<DATA\n${JSON.stringify(data)}\nDATA>>>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export interface ConversationReply {
  text: string;
  pieceIds: string[];
  /** Null when nothing about the pattern would change. */
  proposal: PatternEditProposal | null;
  picture: ConversationResult['picture'];
}

/** The AI's answer, checked: known pieces only, a usable pattern change or none. */
export function toConversationReply(
  input: Pick<ConversationInput, 'state' | 'canDraw'>,
  answer: z.input<typeof conversationResultSchema>,
): ConversationReply {
  const result = conversationResultSchema.parse(answer);
  const pieces = input.state.patternPieces ?? [];
  const known = new Set(pieces.map((p) => p.pieceId));
  const asked = result.style.length > 0 || result.pieces.length > 0;
  const checked = asked
    ? toPatternEditProposal(pieces, [], result, input.state.patternSpec ?? null)
    : null;
  const usable = !!checked && (checked.pieces.length > 0 || checked.styleChanges.length > 0);
  // A change that could not be used is said in words instead of an empty proposal.
  const refused = checked && !usable ? checked.warnings : [];
  const text = [result.reply.trim() || result.summary.trim(), ...refused]
    .filter(Boolean)
    .join('\n\n');
  return {
    text: text || (usable || result.picture ? '' : 'I have no answer to that. Please ask again.'),
    pieceIds: [
      ...new Set([
        ...result.aboutPieces.filter((id) => known.has(id)),
        ...(checked?.pieces.map((p) => p.pieceId) ?? []),
      ]),
    ],
    proposal: usable ? checked : null,
    picture: input.canDraw ? result.picture : null,
  };
}

/** What the image model is asked for; the references are the garment's flat and the last picture. */
export function conversationPicturePrompt(
  state: GarmentDesignState,
  picture: NonNullable<ConversationResult['picture']>,
  has: { flat: boolean; last: boolean },
): string {
  return [
    picture.prompt.trim(),
    `The garment it is about: ${patternDescription(state)}`,
    has.flat
      ? 'The reference “garment flat” shows the garment as its pattern is now: keep its shape, proportions and seams, except for what is asked to differ.'
      : null,
    has.last
      ? picture.changesLast
        ? 'The reference “last picture” is the picture to change: keep everything else in it as it is.'
        : 'The reference “last picture” was drawn earlier in this conversation; keep the same garment and style where nothing else is asked.'
      : null,
    picture.kind === 'sketch'
      ? 'Draw it as a clean technical line drawing: black outlines on white, no colour, no person.'
      : `Make it a realistic picture with a plain light background and even light. Unless the description says otherwise, the garment is worn by ${wearer(state)}.`,
    'No text and no logos in the picture.',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function converse(
  input: ConversationInput,
  images: readonly AiImageInput[],
  deps: { provider: AiProvider },
): Promise<ConversationReply> {
  const res = await deps.provider.generateStructured({
    task: 'pattern_edit',
    system: CONVERSATION_SYSTEM,
    prompt: conversationPrompt(input),
    images,
    schema: conversationResultSchema,
    shapeHint: CONVERSATION_SHAPE,
    temperature: 0.4,
  });
  return toConversationReply(input, res.data);
}
