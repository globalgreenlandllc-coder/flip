-- ZIP-code searches on sale (2026-12-02, the owner: "$15 per zip code"; one ZIP code open for 7 days, the first one
-- free once per account). One row per ZIP code opened to an account: the free one, or one a purchase paid for.
-- Nothing existing is changed: every account starts with its free ZIP code unused.

-- CreateTable
CREATE TABLE "BillingZipPass" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "zip" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "purchaseId" TEXT,
    "freeKey" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "searchedAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingZipPass_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BillingZipPass_freeKey_key" ON "BillingZipPass"("freeKey");

-- CreateIndex
CREATE UNIQUE INDEX "BillingZipPass_purchaseId_zip_key" ON "BillingZipPass"("purchaseId", "zip");

-- CreateIndex
CREATE INDEX "BillingZipPass_userId_until_idx" ON "BillingZipPass"("userId", "until");
