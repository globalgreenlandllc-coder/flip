-- Why a full analysis gave no result (2026-12-05): a short code kept with the run, for the admins to read on
-- Admin → Users & money. A new column that may be empty. Nothing existing is changed.

-- AlterTable
ALTER TABLE "UsageRun" ADD COLUMN "why" TEXT;
