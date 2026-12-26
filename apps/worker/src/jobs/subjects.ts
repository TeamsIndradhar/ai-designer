import type { PrismaClient } from '@ai-designer/db';

/**
 * Ends the feature record a job works for when the job ends without its handler doing so (ADR-089):
 * access revoked before the start, or the worker died and the job ran out of attempts. Only a
 * record still `queued` / `running` is changed. (The worker is the AI runtime and already writes
 * these records — documented deviation of ADR-056.)
 */
export async function endSubject(
  prisma: PrismaClient,
  job: { subjectType: string | null; subjectId: string | null },
  status: 'failed' | 'cancelled',
  error: { message: string; kind: string },
): Promise<void> {
  if (!job.subjectType || !job.subjectId) return;
  const where = { id: job.subjectId, status: { in: ['queued', 'running'] } };
  const data = { status, stage: null, error, completedAt: new Date() };
  switch (job.subjectType) {
    case 'pattern_edit':
      await prisma.patternEdit.updateMany({ where, data });
      break;
    case 'design_analysis':
      await prisma.designAnalysis.updateMany({ where, data });
      break;
    case 'design_look':
      await prisma.designLook.updateMany({ where, data });
      break;
    case 'tech_pack': {
      await prisma.techPack.updateMany({ where, data });
      // The look this tech pack was going to draw for its cover (ADR-130) will not be drawn.
      const row = await prisma.techPack.findUnique({
        where: { id: job.subjectId },
        select: { options: true },
      });
      const cover = (
        row?.options as { cover?: { lookId?: string; assetId?: string | null } } | null
      )?.cover;
      if (cover?.lookId && !cover.assetId)
        await prisma.designLook.updateMany({ where: { ...where, id: cover.lookId }, data });
      break;
    }
  }
}
