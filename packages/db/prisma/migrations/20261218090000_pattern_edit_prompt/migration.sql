-- AlterTable
ALTER TABLE "pattern_edits" ADD COLUMN "piece_ids" TEXT[] DEFAULT ARRAY[]::TEXT[];
