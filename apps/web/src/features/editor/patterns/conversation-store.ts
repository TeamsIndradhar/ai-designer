import { create } from 'zustand';

/**
 * The AI conversation beside the canvas (ADR-131): open or not, which conversation each design shows,
 * and a message typed in the bar that the panel sends once it is open.
 */
export const useConversationUi = create<{
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Design id → the conversation chosen in it (absent: the latest one). */
  current: Record<string, string>;
  choose: (designId: string, conversationId: string) => void;
  outbox: string | null;
  setOutbox: (text: string | null) => void;
}>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  current: {},
  choose: (designId, conversationId) =>
    set((s) => ({ current: { ...s.current, [designId]: conversationId } })),
  outbox: null,
  setOutbox: (outbox) => set({ outbox }),
}));
