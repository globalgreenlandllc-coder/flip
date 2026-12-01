-- The new pricing (2026-12-01, the owner's "Use the design's pricing"): no free month any more; the first full
-- analysis is free, once per account. One row per run that took a free analysis.

-- CreateTable
CREATE TABLE "FreeAnalysisUse" (
    "runId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'reserved',
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "FreeAnalysisUse_pkey" PRIMARY KEY ("runId")
);

-- CreateIndex
CREATE INDEX "FreeAnalysisUse_userId_idx" ON "FreeAnalysisUse"("userId");

-- AddForeignKey
ALTER TABLE "FreeAnalysisUse" ADD CONSTRAINT "FreeAnalysisUse_runId_fkey" FOREIGN KEY ("runId") REFERENCES "UsageRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Every account that already had a successful full analysis has used its free one: its first successful run holds it.
INSERT INTO "FreeAnalysisUse" ("runId", "userId", "at", "status", "usedAt")
SELECT DISTINCT ON ("userId") "id", "userId", "createdAt", 'used', "createdAt"
FROM "UsageRun"
WHERE "kind" = 'analyze' AND "status" = 'ok'
ORDER BY "userId", "createdAt" ASC;

-- Saved plan settings that the new pricing replaces, each with a line of history:
--   "free.analyses" (the free month) is no longer a setting;
--   the old prices, where they were saved at exactly the old defaults ($39 a month, $9 a report), give way to the new
--   defaults ($79, $12). A price saved at any other amount was an admin's own choice and stays;
--   what a single analysis gives, where it was saved at anything but 1, is 1 again: a single listing analysis is one.
INSERT INTO "PlanSettingChange" ("id", "at", "key", "oldValue", "newValue", "byUserId", "byName")
SELECT 'pricing-2026-12-01-' || "key", NOW(), "key", "value",
       CASE "key" WHEN 'plan.priceCents' THEN '7900' WHEN 'report.priceCents' THEN '1200' WHEN 'report.analyses' THEN '1' ELSE 'null' END,
       'migration', 'New pricing (2026-12-01)'
FROM "PlanSetting"
WHERE "key" = 'free.analyses'
   OR ("key" = 'plan.priceCents' AND "value" = '3900')
   OR ("key" = 'report.priceCents' AND "value" = '900')
   OR ("key" = 'report.analyses' AND "value" <> '1');

DELETE FROM "PlanSetting"
WHERE "key" = 'free.analyses'
   OR ("key" = 'plan.priceCents' AND "value" = '3900')
   OR ("key" = 'report.priceCents' AND "value" = '900')
   OR ("key" = 'report.analyses' AND "value" <> '1');
