-- AlterTable
ALTER TABLE "jobs" ADD COLUMN     "design_id" UUID,
ADD COLUMN     "subject_id" UUID,
ADD COLUMN     "subject_type" TEXT;

-- Backfill from the payloads of AI jobs (ADR-089).
UPDATE "jobs" SET "subject_type" = 'pattern_edit', "subject_id" = ("payload"->>'editId')::uuid WHERE "kind" = 'pattern.edit' AND "payload" ? 'editId';
UPDATE "jobs" SET "subject_type" = 'design_analysis', "subject_id" = ("payload"->>'analysisId')::uuid WHERE "kind" = 'design.analysis' AND "payload" ? 'analysisId';
UPDATE "jobs" SET "subject_type" = 'design_look', "subject_id" = ("payload"->>'lookId')::uuid WHERE "kind" = 'look.generate' AND "payload" ? 'lookId';
UPDATE "jobs" SET "subject_type" = 'tech_pack', "subject_id" = ("payload"->>'techPackId')::uuid WHERE "kind" = 'techpack.generate' AND "payload" ? 'techPackId';
UPDATE "jobs" j SET "design_id" = e."design_id" FROM "pattern_edits" e WHERE j."subject_type" = 'pattern_edit' AND e."id" = j."subject_id";
UPDATE "jobs" j SET "design_id" = l."design_id" FROM "design_looks" l WHERE j."subject_type" = 'design_look' AND l."id" = j."subject_id";
UPDATE "jobs" j SET "design_id" = t."design_id" FROM "tech_packs" t WHERE j."subject_type" = 'tech_pack' AND t."id" = j."subject_id";

-- CreateIndex
CREATE INDEX "jobs_organization_id_design_id_created_at_idx" ON "jobs"("organization_id", "design_id", "created_at");

-- CreateIndex
CREATE INDEX "jobs_subject_type_subject_id_idx" ON "jobs"("subject_type", "subject_id");
