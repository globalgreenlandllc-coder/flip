-- Payments and plan settings (2026-11-30). Additive only: ten new tables, nothing altered or dropped, so the
-- tables may exist before the code that uses them is live (a branch's preview build applies migrations).

-- CreateTable
CREATE TABLE "PlanSetting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedBy" TEXT NOT NULL,

    CONSTRAINT "PlanSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "PlanSettingChange" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "key" TEXT NOT NULL,
    "oldValue" TEXT NOT NULL,
    "newValue" TEXT NOT NULL,
    "byUserId" TEXT NOT NULL,
    "byName" TEXT,

    CONSTRAINT "PlanSettingChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingCustomer" (
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "stripeCustomerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingCustomer_pkey" PRIMARY KEY ("userId","mode")
);

-- CreateTable
CREATE TABLE "BillingPrice" (
    "id" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "stripeProductId" TEXT NOT NULL,
    "stripePriceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "stripeSubscriptionId" TEXT NOT NULL,
    "stripeCustomerId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "stripePriceId" TEXT,
    "priceCents" INTEGER,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "revokedAt" TIMESTAMP(3),
    "revokedFor" TEXT,
    "paymentFailedAt" TIMESTAMP(3),
    "duplicateOf" TEXT,
    "stripeCreatedAt" TIMESTAMP(3) NOT NULL,
    "paidPeriodStart" TIMESTAMP(3),
    "paidThrough" TIMESTAMP(3),
    "eventAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingPurchase" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "credits" INTEGER NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,
    "amountCents" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "stripeSessionId" TEXT NOT NULL,
    "stripePaymentIntentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "BillingPurchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingCreditUse" (
    "runId" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "returned" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "BillingCreditUse_pkey" PRIMARY KEY ("runId")
);

-- CreateTable
CREATE TABLE "BillingEvent" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "stripeCreated" TIMESTAMP(3) NOT NULL,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outcome" TEXT NOT NULL,

    CONSTRAINT "BillingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingTask" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "stripeSubscriptionId" TEXT,
    "paymentIntent" TEXT,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "nextTryAt" TIMESTAMP(3),
    "gaveUpAt" TIMESTAMP(3),
    "doneAt" TIMESTAMP(3),
    "openKey" TEXT,

    CONSTRAINT "BillingTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingDispute" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "stripeDisputeId" TEXT NOT NULL,
    "paymentIntent" TEXT,
    "what" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "clearedAt" TIMESTAMP(3),
    "clearedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingDispute_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlanSettingChange_at_idx" ON "PlanSettingChange"("at");

-- CreateIndex
CREATE UNIQUE INDEX "BillingCustomer_stripeCustomerId_key" ON "BillingCustomer"("stripeCustomerId");

-- CreateIndex
CREATE UNIQUE INDEX "BillingPrice_stripePriceId_key" ON "BillingPrice"("stripePriceId");

-- CreateIndex
CREATE UNIQUE INDEX "BillingPrice_mode_kind_amountCents_key" ON "BillingPrice"("mode", "kind", "amountCents");

-- CreateIndex
CREATE UNIQUE INDEX "BillingSubscription_stripeSubscriptionId_key" ON "BillingSubscription"("stripeSubscriptionId");

-- CreateIndex
CREATE INDEX "BillingSubscription_userId_mode_idx" ON "BillingSubscription"("userId", "mode");

-- CreateIndex
CREATE INDEX "BillingSubscription_stripeCustomerId_idx" ON "BillingSubscription"("stripeCustomerId");

-- CreateIndex
CREATE UNIQUE INDEX "BillingPurchase_stripeSessionId_key" ON "BillingPurchase"("stripeSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "BillingPurchase_stripePaymentIntentId_key" ON "BillingPurchase"("stripePaymentIntentId");

-- CreateIndex
CREATE INDEX "BillingPurchase_userId_mode_status_idx" ON "BillingPurchase"("userId", "mode", "status");

-- CreateIndex
CREATE INDEX "BillingCreditUse_userId_at_idx" ON "BillingCreditUse"("userId", "at");

-- CreateIndex
CREATE INDEX "BillingCreditUse_purchaseId_idx" ON "BillingCreditUse"("purchaseId");

-- CreateIndex
CREATE INDEX "BillingEvent_processedAt_idx" ON "BillingEvent"("processedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BillingTask_openKey_key" ON "BillingTask"("openKey");

-- CreateIndex
CREATE INDEX "BillingTask_mode_doneAt_idx" ON "BillingTask"("mode", "doneAt");

-- CreateIndex
CREATE INDEX "BillingTask_doneAt_kind_idx" ON "BillingTask"("doneAt", "kind");

-- CreateIndex
CREATE INDEX "BillingTask_userId_idx" ON "BillingTask"("userId");

-- CreateIndex
CREATE INDEX "BillingTask_paymentIntent_idx" ON "BillingTask"("paymentIntent");

-- CreateIndex
CREATE UNIQUE INDEX "BillingDispute_stripeDisputeId_key" ON "BillingDispute"("stripeDisputeId");

-- CreateIndex
CREATE INDEX "BillingDispute_userId_mode_idx" ON "BillingDispute"("userId", "mode");

-- CreateIndex
CREATE INDEX "BillingDispute_mode_clearedAt_idx" ON "BillingDispute"("mode", "clearedAt");

