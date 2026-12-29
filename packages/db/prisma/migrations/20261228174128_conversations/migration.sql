-- AlterTable
ALTER TABLE "pattern_edits" ADD COLUMN     "answer" JSONB,
ADD COLUMN     "conversation_id" UUID;

-- CreateIndex
CREATE INDEX "pattern_edits_design_id_conversation_id_created_at_idx" ON "pattern_edits"("design_id", "conversation_id", "created_at");
