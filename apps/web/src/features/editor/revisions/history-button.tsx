'use client';

import { HistoryIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';

import { TopLabel } from '../components/top-label';
import { useEditor } from '../store-context';

import { HistoryPanel } from './history-panel';

/** History in the top bar (owner request 2026-12-22): save points and revisions, in a side sheet. */
export function HistoryButton() {
  const inspecting = useEditor((s) => !!s.inspect);
  const [open, setOpen] = useState(false);
  // Viewing or comparing a revision takes over the workspace: get out of its way.
  useEffect(() => {
    if (inspecting) setOpen(false);
  }, [inspecting]);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          className="h-7 gap-1 px-2 text-xs"
          aria-label="History"
          title="History: save points and revisions"
          data-testid="history-button"
        >
          <HistoryIcon aria-hidden /> <TopLabel>History</TopLabel>
        </Button>
      </SheetTrigger>
      <SheetContent className="w-[min(26rem,100vw)] overflow-y-auto" aria-describedby={undefined}>
        <SheetHeader>
          <SheetTitle>History</SheetTitle>
        </SheetHeader>
        <HistoryPanel />
      </SheetContent>
    </Sheet>
  );
}
