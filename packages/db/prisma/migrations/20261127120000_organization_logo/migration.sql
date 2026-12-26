-- AlterTable
ALTER TABLE "organizations" ADD COLUMN "logo_asset_id" UUID;

-- CreateIndex
CREATE INDEX "organizations_logo_asset_id_idx" ON "organizations"("logo_asset_id");

-- AddForeignKey
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_logo_asset_id_fkey" FOREIGN KEY ("logo_asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
