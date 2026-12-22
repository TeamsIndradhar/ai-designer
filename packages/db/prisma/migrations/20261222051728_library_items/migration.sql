-- CreateTable
CREATE TABLE "library_items" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "asset_id" UUID,
    "data" JSONB NOT NULL DEFAULT '{}',
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "library_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "library_items_organization_id_kind_created_at_idx" ON "library_items"("organization_id", "kind", "created_at");

-- CreateIndex
CREATE INDEX "library_items_organization_id_asset_id_idx" ON "library_items"("organization_id", "asset_id");

-- AddForeignKey
ALTER TABLE "library_items" ADD CONSTRAINT "library_items_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
