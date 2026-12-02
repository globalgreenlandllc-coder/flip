-- Check homes as an allowance (2026-12-02, the owner's package for the monthly plan and for every open ZIP code): which
-- homes of an open ZIP code were looked at closer. Nothing existing is changed.

-- CreateTable
CREATE TABLE "BillingZipCheck" (
    "id" TEXT NOT NULL,
    "passId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "zip" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BillingZipCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BillingZipCheck_passId_listingId_key" ON "BillingZipCheck"("passId", "listingId");

-- CreateIndex
CREATE INDEX "BillingZipCheck_userId_zip_idx" ON "BillingZipCheck"("userId", "zip");
