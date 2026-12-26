import { describe, expect, it, vi } from 'vitest';

import type { MessagesApi } from './api';
import { createMessagesStore, REPLACED } from './messages-store';

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const fakeApi = (): MessagesApi & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    list: vi.fn(async () => ({ items: [] })),
    create: vi.fn(async (b) => void calls.push(`create:${b.topic}`)),
    update: vi.fn(async (_id, b) => void calls.push(`update:${b.state}`)),
    history: vi.fn(async (d) => void calls.push(`history:${d}`)),
  };
};

describe('editor messages store (R3)', () => {
  it('posts, replaces, answers and follows undo / redo; writes go out in order', async () => {
    const api = fakeApi();
    const store = createMessagesStore(api, { userId: null, newId: id });
    const s = () => store.getState();
    const q1 = s().post({
      kind: 'question',
      topic: 'follow_up',
      text: 'a',
      pieceIds: ['p1'],
      cause: 'c1',
    });
    const q2 = s().post({
      kind: 'question',
      topic: 'follow_up',
      text: 'b',
      pieceIds: ['p1', 'p2'],
      cause: 'c2',
      replaces: { topic: 'follow_up', pieceIds: ['p1', 'p2'] },
    });
    const get = (x: string) => s().items.find((m) => m.id === x)!;
    expect(get(q1)).toMatchObject({ state: 'withdrawn', answer: REPLACED });
    s().answer(q2, 'Updated', 'c3');
    expect(get(q2).state).toBe('answered');
    // Undo the answer → the question is open again; undo its cause → withdrawn.
    s().history('undo', ['c3']);
    expect(get(q2).state).toBe('open');
    s().history('undo', ['c2']);
    expect(get(q2).state).toBe('withdrawn');
    // Redo brings it back, never the replaced one.
    s().history('redo', ['c2', 'c1']);
    expect(get(q2).state).toBe('open');
    expect(get(q1).state).toBe('withdrawn');
    s().history('redo', ['c3']);
    expect(get(q2).state).toBe('answered');
    s().post({ kind: 'info', topic: 'editor', text: 'note' });
    s().dismissNotes();
    expect(s().items.filter((m) => m.state === 'open')).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 0));
    expect(api.calls.slice(0, 4)).toEqual([
      'create:follow_up',
      'create:follow_up',
      'update:answered',
      'history:undo',
    ]);
  });
});
