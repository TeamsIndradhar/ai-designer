-- AlterTable
ALTER TABLE "design_operations" ADD COLUMN "client_meta" JSONB;

-- CreateTable
CREATE TABLE "working_copy_checkpoints" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "design_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "auto" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL,
    "state" JSONB NOT NULL,
    "schema_version" TEXT NOT NULL,
    "semantic_hash" TEXT NOT NULL,
    "working_copy_version" INTEGER NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "working_copy_checkpoints_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "working_copy_checkpoints_organization_id_design_id_created__idx" ON "working_copy_checkpoints"("organization_id", "design_id", "created_at");

-- AddForeignKey
ALTER TABLE "working_copy_checkpoints" ADD CONSTRAINT "working_copy_checkpoints_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "working_copy_checkpoints" ADD CONSTRAINT "working_copy_checkpoints_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
