-- Deal stages (2026-12-01, the design's My deals): where each saved deal is, moved by hand, with the optional facts
-- entered at each move and their history. Additive only: three columns with a default on "Deal" (no rewrite on
-- Postgres 11+), one new table and two indexes. Nothing existing is altered or dropped.

-- AlterTable
ALTER TABLE "Deal" ADD COLUMN     "stage" TEXT NOT NULL DEFAULT 'saved',
ADD COLUMN     "stageChangedAt" TIMESTAMP(3),
ADD COLUMN     "stageFacts" TEXT;

-- CreateTable
CREATE TABLE "DealStageEvent" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "from" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "facts" TEXT,

    CONSTRAINT "DealStageEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DealStageEvent_dealId_at_idx" ON "DealStageEvent"("dealId", "at");

-- CreateIndex
CREATE INDEX "Deal_userId_stage_idx" ON "Deal"("userId", "stage");

-- AddForeignKey
ALTER TABLE "DealStageEvent" ADD CONSTRAINT "DealStageEvent_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

