import { FakeProvider } from '@ai-designer/ai';
import { materialSchema, patternSpecSchema } from '@ai-designer/garment-model';
import { draftPattern, patternDesignState } from '@ai-designer/pattern-model';
import { describe, expect, it } from 'vitest';

import {
  type ConversationTurn,
  conversationPrompt,
  converse,
  toConversationReply,
  transcript,
} from './conversation.js';
import { fakeResponders } from './fake-responders.js';

const spec = patternSpecSchema.parse({
  family: 'top',
  audience: 'women',
  size: 'M',
  style: { sleeve: 'short' },
});
const state = {
  ...patternDesignState(draftPattern(spec), { createdFrom: 'user' }),
  materials: [
    materialSchema.parse({
      id: 'mtl_btn123def456',
      type: 'button',
      name: 'Shell button',
      quantity: 8,
      price: 98765.43,
      currency: 'INR',
      supplier: 'Secret Supplier',
    }),
  ],
};
const provider = new FakeProvider(fakeResponders);
const ask = (message: string, earlier: ConversationTurn[] = [], pieceIds: string[] = []) =>
  converse({ state, message, pieceIds, earlier, canDraw: true }, [], { provider });
const turn = (t: Partial<ConversationTurn>): ConversationTurn => ({
  note: 'x',
  text: 'y',
  proposal: null,
  decision: null,
  pictures: [],
  ...t,
});

describe('the conversation with the AI (ADR-131)', () => {
  it('answers a question in words, linked to pieces, without changing the pattern', async () => {
    const r = await ask('How wide is the bust?');
    expect(r.text).toMatch(/Bust .* cm/);
    expect(r.proposal).toBeNull();
    expect(r.picture).toBeNull();
    expect(state.patternPieces!.map((p) => p.pieceId)).toContain(r.pieceIds[0]);
  });

  it('proposes a change when asked for one, and a picture when asked for one', async () => {
    const change = await ask('I want long sleeves');
    expect(change.proposal?.styleChanges[0]).toMatchObject({ key: 'sleeve', value: 'long' });
    expect(change.text).not.toBe('');
    const picture = await ask('Show me this in navy');
    expect(picture.proposal).toBeNull();
    expect(picture.picture?.prompt).toContain('navy');
  });

  it('tells the AI what was said, proposed and decided before', async () => {
    const first = await ask('I want long sleeves');
    const said = (decision: ConversationTurn['decision']) =>
      transcript([
        turn({ note: 'I want long sleeves', text: first.text, proposal: first.proposal, decision }),
        turn({ note: 'Show it in navy', pictures: ['Navy version'] }),
      ]);
    expect(said('applied')).toContain('accepted it');
    expect(said('discarded')).toContain('discarded it');
    expect(said(null)).toContain('Not accepted so far');
    expect(said(null)).toContain('Navy version');
    expect(said(null).indexOf('long sleeves')).toBeLessThan(said(null).indexOf('in navy'));
  });

  it('keeps the newest messages of a long conversation', () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      turn({ note: `message ${i} ${'a'.repeat(400)}` }),
    );
    const t = transcript(many, 3000);
    expect(t.length).toBeLessThan(3300);
    expect(t).toContain('message 59 ');
    expect(t).not.toContain('message 0 ');
  });

  it('never sends prices or suppliers to a model', () => {
    const p = conversationPrompt({
      state,
      message: 'What do I need?',
      pieceIds: [],
      earlier: [],
      canDraw: true,
    });
    expect(p).toContain('Shell button');
    expect(p).not.toContain('98765');
    expect(p).not.toContain('Secret Supplier');
  });

  it('an unusable change becomes words, unknown pieces are dropped, no picture without a model', () => {
    const r = toConversationReply(
      { state, canDraw: false },
      {
        reply: 'Done.',
        aboutPieces: ['pat_nothere00'],
        style: [{ garment: 'main', key: 'sparkles', value: true }],
        picture: { prompt: 'a dress' },
      },
    );
    expect(r.proposal).toBeNull();
    expect(r.text).toContain('sparkles');
    expect(r.pieceIds).toEqual([]);
    expect(r.picture).toBeNull();
  });
});
