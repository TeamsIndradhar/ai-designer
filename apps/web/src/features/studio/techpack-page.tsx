'use client';

import { aiErrorPolicy } from '@ai-designer/contracts';
import { documentHtml, type TechPackDocument } from '@ai-designer/design-ai';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  DownloadIcon,
  ListChecksIcon,
  Loader2Icon,
  PrinterIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { PageHeader } from '@/components/shell/page-header';
import { ErrorState, LoadingState } from '@/components/states/states';
import { Button } from '@/components/ui/button';
import { assetContentUrl } from '@/features/assets/api';
import { designsApi } from '@/features/designs/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { AiRunCalls, AiRunProgress } from '@/features/studio/ai-run';
import { queryKeys } from '@/lib/query/keys';

import { studioApi } from './api';
import { PrintPartsDialog } from './print-parts-dialog';

/**
 * A generated tech pack (Component 3, ADR-056): progress while the worker builds it, then the
 * document itself (the same printable HTML as the PDF, rendered without scripts) and the PDF.
 */
export function TechPackPage({ techPackId }: { techPackId: string }) {
  const { active } = useOrganization();
  const techPack = useQuery({
    queryKey: queryKeys.org(active.id).techPack(techPackId),
    queryFn: ({ signal }) => studioApi.techPack(active.id, techPackId, signal),
    refetchInterval: (q) =>
      q.state.data?.pdfStatus === 'printing'
        ? 1500
        : q.state.data && (q.state.data.status === 'queued' || q.state.data.status === 'running')
          ? 4000
          : false,
  });
  const designId = techPack.data?.designId;
  const design = useQuery({
    queryKey: queryKeys.org(active.id).design(designId ?? ''),
    queryFn: ({ signal }) => designsApi.get(active.id, designId!, signal),
    enabled: !!designId,
  });
  // Same-origin, authorized stream → a real file download with a proper name in every browser.
  const fetchPdf = async (assetId: string) => {
    const res = await fetch(assetContentUrl(active.id, assetId, 'original'), {
      credentials: 'include',
    });
    if (!res.ok) throw new Error(`The PDF could not be downloaded (${res.status})`);
    return res.blob();
  };
  const [choosing, setChoosing] = useState(false);
  const download = useMutation({
    mutationFn: async (assetId: string) => {
      const blob = await fetchPdf(assetId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${techPack.data?.displayId ?? 'tech-pack'}-${techPack.data?.revisionLabel ?? ''}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    },
  });
  const reprint = useMutation({
    mutationFn: () => studioApi.reprintPdf(active.id, techPackId),
    onSuccess: () => void techPack.refetch(),
  });
  /** Browser fallback: the complete document in a print window (Save as PDF). */
  const printInBrowser = (html: string | null) => {
    if (!html) return;
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.open();
    w.document.write(
      html.replace(
        '</body>',
        '<script>window.onload=()=>setTimeout(()=>window.print(),300)</' + 'script></body>',
      ),
    );
    w.document.close();
  };
  const html = useMemo(() => {
    const doc = techPack.data?.document as TechPackDocument | null | undefined;
    if (!doc) return null;
    return documentHtml(
      doc,
      (img) => (img.assetId ? assetContentUrl(active.id, img.assetId, 'preview_1024') : null),
      (id) => assetContentUrl(active.id, id, 'preview_1024'),
    );
  }, [techPack.data?.document, active.id]);

  if (techPack.isPending) return <LoadingState />;
  if (techPack.isError)
    return <ErrorState error={techPack.error} onRetry={() => void techPack.refetch()} />;
  const tp = techPack.data;
  const coverNote = (tp.document as TechPackDocument | null)?.cover?.note ?? null;
  const editor = design.data
    ? `/projects/${design.data.projectId}/designs/${design.data.id}`
    : undefined;

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={`${KIND_TITLES[tp.kind]} · ${design.data?.name ?? tp.displayId}`}
        description={`${tp.displayId} · revision ${tp.revisionLabel} · ${tp.provider}`}
        actions={
          <>
            {editor ? (
              <Button variant="ghost" size="sm" asChild>
                <Link href={editor}>
                  <ArrowLeftIcon /> Back to the design
                </Link>
              </Button>
            ) : null}
            {tp.status === 'succeeded' ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => printInBrowser(html)}
                data-testid="print-browser"
              >
                <PrinterIcon /> Print / Save as PDF
              </Button>
            ) : null}
            {tp.status === 'succeeded' && html ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setChoosing(true)}
                data-testid="choose-pages"
              >
                <ListChecksIcon /> Print as per requirement
              </Button>
            ) : null}
            {tp.pdfStatus === 'ready' && tp.pdfAssetId ? (
              <Button
                size="sm"
                onClick={() => download.mutate(tp.pdfAssetId!)}
                disabled={download.isPending}
                data-testid="download-pdf"
              >
                <DownloadIcon /> {download.isPending ? 'Downloading…' : 'Download PDF'}
              </Button>
            ) : null}
          </>
        }
      />
      {choosing && html ? (
        <PrintPartsDialog
          html={html}
          pdf={
            tp.pdfStatus === 'ready' && tp.pdfAssetId
              ? async () => (await fetchPdf(tp.pdfAssetId!)).arrayBuffer()
              : null
          }
          fileName={`${tp.displayId}-${tp.revisionLabel}`}
          onPrint={printInBrowser}
          onClose={() => setChoosing(false)}
        />
      ) : null}
      {tp.status === 'queued' || tp.status === 'running' ? (
        <div className="mx-auto flex max-w-xl flex-col items-center gap-3 p-10 text-center">
          <Loader2Icon className="size-8 animate-spin text-primary" aria-hidden />
          <p className="text-sm font-medium" role="status" data-testid="techpack-stage">
            {tp.stage ?? 'Working…'}
          </p>
          <p className="text-[13px] text-muted-foreground">
            The tech pack documents revision {tp.revisionLabel} exactly as committed — the design is
            not changed. Missing information is listed, never invented.
          </p>
          <AiRunProgress
            orgId={active.id}
            kind="techpacks"
            onUpdate={() => void techPack.refetch()}
            id={tp.id}
            showStage={false}
            className="w-full text-left text-[12px]"
          />
        </div>
      ) : tp.status === 'failed' || tp.status === 'cancelled' ? (
        <div className="mx-auto flex max-w-xl flex-col items-center gap-3 p-10 text-center">
          <AlertTriangleIcon className="size-8 text-destructive" aria-hidden />
          <p role="alert" className="text-sm">
            {tp.status === 'cancelled' ? 'Stopped.' : (tp.error?.message ?? 'Generation failed.')}
          </p>
          {tp.status === 'failed' && tp.error?.kind ? (
            <p className="text-[13px] text-muted-foreground">
              {aiErrorPolicy(tp.error.kind).advice}
            </p>
          ) : null}
          <div className="w-full text-left text-[12px]">
            <AiRunCalls orgId={active.id} kind="techpacks" id={tp.id} />
          </div>
        </div>
      ) : html ? (
        <div className="flex-1 bg-muted/40 p-4">
          {tp.pdfStatus === 'printing' ? (
            <p
              className="mb-2 flex items-center gap-2 text-[13px]"
              role="status"
              data-testid="pdf-printing"
            >
              <Loader2Icon className="size-4 animate-spin" /> Printing the PDF…
            </p>
          ) : tp.pdfStatus !== 'ready' ? (
            <div
              className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-status-needs-review/50 p-2 text-[13px]"
              data-testid="pdf-failed"
            >
              <span>
                The PDF could not be printed on the server{tp.pdfError ? `: ${tp.pdfError}` : '.'}{' '}
                The document below is complete.
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => reprint.mutate()}
                disabled={reprint.isPending}
              >
                Print the PDF again
              </Button>
            </div>
          ) : null}
          {coverNote ? (
            <p
              className="mb-2 rounded-md border border-status-needs-review/50 p-2 text-[13px]"
              data-testid="cover-note"
            >
              {coverNote}
              {(tp.document as TechPackDocument | null)?.cover?.lookAssetId
                ? ''
                : '. The pattern flat is on the cover instead.'}
            </p>
          ) : null}
          {download.isError ? (
            <p role="alert" className="mb-2 text-[13px] text-destructive">
              {download.error.message}
            </p>
          ) : null}
          <iframe
            title="Tech pack document"
            srcDoc={html}
            sandbox="allow-same-origin"
            className="mx-auto block h-[calc(100vh-10rem)] w-full max-w-[900px] rounded-md border bg-white shadow-sm"
            data-testid="techpack-document"
          />
        </div>
      ) : null}
    </div>
  );
}

/** R7: the three documents of the Generate menu. */
const KIND_TITLES: Record<'techpack' | 'body' | 'details', string> = {
  techpack: 'Tech pack',
  body: 'Body measurements',
  details: 'Garment details',
};
