-- AlterTable
ALTER TABLE "size_charts" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'chart',
ADD COLUMN     "notes" TEXT;

-- CreateIndex
CREATE INDEX "size_charts_organization_id_kind_idx" ON "size_charts"("organization_id", "kind");
