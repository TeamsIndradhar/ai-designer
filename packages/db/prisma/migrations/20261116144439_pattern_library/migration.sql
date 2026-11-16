-- CreateTable
CREATE TABLE "pattern_library_items" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "display_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "owner_scope" TEXT NOT NULL,
    "owner_user_id" UUID,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "family" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "part_id" TEXT,
    "facets" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "search_text" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_design_id" UUID,
    "content_hash" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "preview" JSONB NOT NULL DEFAULT '[]',
    "usage_count" INTEGER NOT NULL DEFAULT 0,
    "last_used_at" TIMESTAMPTZ(6),
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pattern_library_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pattern_library_items_organization_id_status_kind_family_idx" ON "pattern_library_items"("organization_id", "status", "kind", "family");

-- CreateIndex
CREATE INDEX "pattern_library_items_organization_id_content_hash_idx" ON "pattern_library_items"("organization_id", "content_hash");

-- CreateIndex
CREATE INDEX "pattern_library_items_facets_idx" ON "pattern_library_items" USING GIN ("facets");

-- CreateIndex
CREATE UNIQUE INDEX "pattern_library_items_organization_id_display_id_key" ON "pattern_library_items"("organization_id", "display_id");

-- AddForeignKey
ALTER TABLE "pattern_library_items" ADD CONSTRAINT "pattern_library_items_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
