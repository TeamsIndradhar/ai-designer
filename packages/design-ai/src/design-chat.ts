import type { AiImageInput, AiProvider } from '@ai-designer/ai';
import { z } from 'zod';

import { type PromptTurn } from './starts.js';
import { WEARER_MODEL, type Wearer } from './wearer.js';

/**
 * The conversation while a garment is designed from prompts (ADR-132): the AI sees the picture and
 * what was said, answers in words, and says whether a new picture is wanted and what it should change.
 * The picture itself is drawn afterwards by the image model.
 */
export const DESIGN_CHAT_SYSTEM =
  'You are a garment designer talking with someone who is designing a garment with you, picture by ' +
  'picture, before its pattern is made. Answer in a friendly, brief way (one to four sentences, plain ' +
  'text, no headings, no asterisks). Give advice when asked: fabrics, colours, fit, details. Never ' +
  'claim a fabric or a measurement as a fact of the picture; you only see a drawing. Answer in the ' +
  'language the person writes in.';

export const designChatSchema = z.object({
  reply: z.string().max(3000).default(''),
  /** A new picture is wanted. */
  draw: z.boolean().default(false),
  /** What to change, understandable without the conversation. */
  change: z.string().max(1000).default(''),
  /** Set only when the message says who should wear it. */
  wearer: z.enum(['women', 'men', 'girls', 'boys']).nullable().default(null).catch(null),
});
export type DesignChatAnswer = z.infer<typeof designChatSchema>;

const SHAPE = `{
  "reply": "Done as a relaxed fit; the shoulder now drops a little. Shall I add a chest pocket?",
  "draw": true,
  "change": "Make the fit relaxed with a dropped shoulder.",
  "wearer": null
}`;

export function designChatPrompt(input: {
  /** Earlier messages, oldest first. */
  chat: readonly PromptTurn[];
  message: string;
  /** The picture it is about, 1-based, as the person sees it numbered. */
  version: number | null;
  audience?: string | null;
  garmentHint?: string | null;
}): string {
  const said = input.chat
    .slice(-20)
    .map((t) =>
      [
        `Person: ${t.prompt}`,
        t.reply ? `You: ${t.reply}` : null,
        t.version !== null ? `(Version ${t.version + 1} was drawn.)` : null,
      ]
        .filter(Boolean)
        .join('\n'),
    );
  const person = WEARER_MODEL[input.audience as Wearer];
  return [
    said.length ? `The conversation so far:\n${said.join('\n\n')}` : null,
    input.garmentHint ? `The garment: ${input.garmentHint}.` : null,
    person ? `It is worn by ${person}.` : null,
    input.version
      ? `The attached picture is version ${input.version}; the message is about it.`
      : null,
    `The designer writes now: “${input.message.trim()}”`,
    'If the message asks for something about the picture to be different, or agrees to a change you offered, set "draw" to true and write the change in "change": complete in itself, with every detail the person gave and nothing they did not ask for. The program draws it and shows it under your answer, so say what you changed. If it is a question, a remark or a request for advice, set "draw" to false, leave "change" empty and only answer.',
    'Set "wearer" only when the message says who should wear the garment.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function designChat(
  input: Parameters<typeof designChatPrompt>[0],
  picture: AiImageInput | null,
  deps: { provider: AiProvider },
): Promise<DesignChatAnswer> {
  const res = await deps.provider.generateStructured({
    task: 'design_chat',
    system: DESIGN_CHAT_SYSTEM,
    prompt: designChatPrompt(input),
    images: picture ? [picture] : [],
    schema: designChatSchema,
    shapeHint: SHAPE,
    temperature: 0.4,
  });
  const a = designChatSchema.parse(res.data);
  // Asked to draw without saying what: the person's own words are the change.
  return { ...a, change: a.change.trim() || (a.draw ? input.message.trim() : '') };
}
