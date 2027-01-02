'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { DownloadIcon, PrinterIcon } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import { documentParts, onlyParts, pageList } from './techpack-parts';

/**
 * Choose what to print of a tech pack (ADR-131): by kind of information (cover, size chart, bill of
 * materials…), or by page number of the finished PDF. The stored document and its PDF never change.
 */
export function PrintPartsDialog({
  html,
  pdf,
  fileName,
  onPrint,
  onClose,
}: {
  html: string;
  /** Reads the finished PDF; null while there is none. */
  pdf: (() => Promise<ArrayBuffer>) | null;
  fileName: string;
  onPrint: (html: string) => void;
  onClose: () => void;
}) {
  const parts = useMemo(() => documentParts(html), [html]);
  const [on, setOn] = useState<ReadonlySet<number>>(() => new Set(parts.map((p) => p.index)));
  const [text, setText] = useState('');
  const file = useQuery({
    queryKey: ['techpack-pdf', fileName],
    queryFn: async () => {
      const { PDFDocument } = await import('pdf-lib');
      const bytes = await pdf!();
      return { bytes, pages: (await PDFDocument.load(bytes)).getPageCount() };
    },
    enabled: !!pdf,
    gcTime: 0,
    staleTime: Infinity,
  });
  const pages = file.data ? pageList(text, file.data.pages) : null;
  const download = useMutation({
    mutationFn: async (numbers: number[]) => {
      const { PDFDocument } = await import('pdf-lib');
      const from = await PDFDocument.load(file.data!.bytes);
      const out = await PDFDocument.create();
      for (const page of await out.copyPages(
        from,
        numbers.map((n) => n - 1),
      ))
        out.addPage(page);
      const bytes = await out.save();
      const url = URL.createObjectURL(
        new Blob([bytes.slice().buffer], { type: 'application/pdf' }),
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = `${fileName}-pages-${text.replace(/\s+/g, '').replaceAll(',', '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    },
  });
  const toggle = (i: number) =>
    setOn((s) => {
      const next = new Set(s);
      if (!next.delete(i)) next.add(i);
      return next;
    });
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="flex max-h-[90vh] flex-col sm:max-w-lg"
        data-testid="print-parts-dialog"
      >
        <DialogHeader>
          <DialogTitle>Print as per requirement</DialogTitle>
          <DialogDescription>
            Print or share only a part of the tech pack. The tech pack itself stays complete.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pr-1 text-[13px]">
          <section className="flex flex-col gap-2" aria-label="By information">
            <div className="flex items-center gap-2">
              <h3 className="font-semibold">By information</h3>
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto h-7 text-xs"
                onClick={() => setOn(new Set(parts.map((p) => p.index)))}
              >
                All
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => setOn(new Set())}
                data-testid="parts-none"
              >
                None
              </Button>
            </div>
            <ul className="flex flex-col gap-1">
              {parts.map((p) => (
                <li key={p.index}>
                  <label className="flex items-center gap-2 rounded px-1 py-0.5 hover:bg-accent">
                    <input
                      type="checkbox"
                      checked={on.has(p.index)}
                      onChange={() => toggle(p.index)}
                      data-testid="part-choice"
                    />
                    {p.title}
                  </label>
                </li>
              ))}
            </ul>
            <Button
              size="sm"
              className="self-start"
              disabled={!on.size}
              onClick={() => onPrint(onlyParts(html, on))}
              data-testid="print-chosen-parts"
            >
              <PrinterIcon aria-hidden /> Print / save {on.size} of {parts.length} as PDF
            </Button>
          </section>
          <section className="flex flex-col gap-2 border-t pt-4" aria-label="By page number">
            <h3 className="font-semibold">By page number</h3>
            {!pdf ? (
              <p className="text-muted-foreground">Available once the PDF is ready.</p>
            ) : file.isError ? (
              <p role="alert" className="text-destructive">
                The PDF could not be read. Choose by information instead.
              </p>
            ) : !file.data ? (
              <p className="animate-pulse text-muted-foreground">Counting the pages…</p>
            ) : (
              <>
                <Label htmlFor="print-pages">
                  Pages (the PDF has {file.data.pages}), for example 1-2, 4
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="print-pages"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    aria-invalid={!!text.trim() && !pages}
                    className="h-9 max-w-48"
                    data-testid="page-numbers"
                  />
                  <Button
                    size="sm"
                    className="h-9"
                    disabled={!pages || download.isPending}
                    onClick={() => pages && download.mutate(pages)}
                    data-testid="download-chosen-pages"
                  >
                    <DownloadIcon aria-hidden /> Download{' '}
                    {pages ? `${pages.length} page${pages.length === 1 ? '' : 's'}` : 'the pages'}
                  </Button>
                </div>
                {text.trim() && !pages ? (
                  <p className="text-[12px] text-destructive">
                    Enter page numbers from 1 to {file.data.pages}.
                  </p>
                ) : null}
                {download.isError ? (
                  <p role="alert" className="text-[12px] text-destructive">
                    The pages could not be saved. Try again.
                  </p>
                ) : null}
              </>
            )}
          </section>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
