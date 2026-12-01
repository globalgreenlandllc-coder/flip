-- Where an account first came from (2026-12-01): the campaign and the site of the visit an account was made on, kept
-- as one fact per account (lib/visits/signup-source.ts), for Admin → Sign-ups. One new table; nothing existing is
-- altered or dropped, so the table may exist before the code that reads it is live.

-- CreateTable
CREATE TABLE "SignupSource" (
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "how" TEXT NOT NULL,
    "platform" TEXT,
    "label" TEXT,
    "ad" BOOLEAN NOT NULL DEFAULT false,
    "utmSource" TEXT,
    "utmMedium" TEXT,
    "utmCampaign" TEXT,
    "utmContent" TEXT,
    "clickFrom" TEXT,
    "adClick" BOOLEAN NOT NULL DEFAULT false,
    "referrer" TEXT,
    "landingPath" TEXT,
    "firstSeenAt" TIMESTAMP(3),

    CONSTRAINT "SignupSource_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "SignupSource_createdAt_idx" ON "SignupSource"("createdAt");
