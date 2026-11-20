-- CreateTable
CREATE TABLE "pattern_edits" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "design_id" UUID NOT NULL,
    "display_id" TEXT NOT NULL,
    "base_version" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "stage" TEXT,
    "provider" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "markups" JSONB NOT NULL DEFAULT '[]',
    "proposal" JSONB,
    "decision" TEXT,
    "job_id" UUID,
    "error" JSONB,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "pattern_edits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pattern_edits_organization_id_design_id_created_at_idx" ON "pattern_edits"("organization_id", "design_id", "created_at");

-- CreateIndex
CREATE INDEX "pattern_edits_design_id_idx" ON "pattern_edits"("design_id");

-- CreateIndex
CREATE UNIQUE INDEX "pattern_edits_organization_id_display_id_key" ON "pattern_edits"("organization_id", "display_id");

-- AddForeignKey
ALTER TABLE "pattern_edits" ADD CONSTRAINT "pattern_edits_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pattern_edits" ADD CONSTRAINT "pattern_edits_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
