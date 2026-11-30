-- The renovation price list (2026-11-30): the owner's own price for a job, on top of the researched values that ship
-- in code (lib/engine/prices.ts), and every change made to it. Two new tables; nothing existing is altered or dropped,
-- so the tables may exist before the code that reads them is live.

-- CreateTable
CREATE TABLE "RenovationPrice" (
    "rowId" TEXT NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "low" DOUBLE PRECISION NOT NULL,
    "high" DOUBLE PRECISION NOT NULL,
    "labor" DOUBLE PRECISION NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedBy" TEXT NOT NULL,

    CONSTRAINT "RenovationPrice_pkey" PRIMARY KEY ("rowId")
);

-- CreateTable
CREATE TABLE "RenovationPriceChange" (
    "id" SERIAL NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rowId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT,
    "before" TEXT NOT NULL,
    "after" TEXT NOT NULL,

    CONSTRAINT "RenovationPriceChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RenovationPriceChange_rowId_createdAt_idx" ON "RenovationPriceChange"("rowId", "createdAt");
