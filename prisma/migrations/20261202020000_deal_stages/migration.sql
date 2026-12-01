-- Deal stages (2026-12-01, the design's My deals): where each saved deal is, moved by hand, with the optional facts
-- entered at each move and their history; and the card's photo, kept in its own column. Additive only: five columns on
-- "Deal" (the two NOT NULL ones with a constant default: no rewrite on Postgres 11+), one new table and two indexes,
-- then the photo column filled for the deals already saved. Nothing existing is altered or dropped.

-- AlterTable
ALTER TABLE "Deal" ADD COLUMN     "stage" TEXT NOT NULL DEFAULT 'saved',
ADD COLUMN     "stageChangedAt" TIMESTAMP(3),
ADD COLUMN     "stageFacts" TEXT,
ADD COLUMN     "stageVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "coverUrl" TEXT;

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

-- Backfill "coverUrl" for the deals already saved, as lib/api/save-deal.ts sets it from now on: the first photo at a
-- web address (a listing photo or a photo link) in the payload's TOP-LEVEL "photoSources", which the server wrote
-- itself when the deal was saved (each address checked against the signature an analysis of the person's gave it).
-- Never a "photoSources" found anywhere else in the payload (the browser's own keys, inside "listing" and the like).
-- A payload the database cannot read as JSON (an escaped NUL or half an emoji, which jsonb refuses) is passed over:
-- that deal keeps no photo, and nothing else is stopped. The same rules as the reader (lib/deal-cover-photo.ts): an
-- http or https address of at most 2,000 characters.
DO $$
DECLARE
  d RECORD;
  sources JSONB;
  cover TEXT;
BEGIN
  FOR d IN SELECT "id", "payload" FROM "Deal" WHERE "payload" LIKE '%"photoSources"%' LOOP
    BEGIN
      sources := d."payload"::jsonb -> 'photoSources';
    EXCEPTION WHEN others THEN
      sources := NULL;
    END;
    IF sources IS NOT NULL AND jsonb_typeof(sources) = 'array' THEN
      SELECT e.value ->> 'url' INTO cover
      FROM jsonb_array_elements(sources) WITH ORDINALITY AS e(value, n)
      WHERE jsonb_typeof(e.value) = 'object'
        AND e.value ->> 'from' IN ('listing', 'link')
        AND jsonb_typeof(e.value -> 'url') = 'string'
        AND (e.value ->> 'url') ~* '^https?://[^[:space:]]+$'
        AND length(e.value ->> 'url') <= 2000
      ORDER BY e.n
      LIMIT 1;
      IF cover IS NOT NULL THEN
        UPDATE "Deal" SET "coverUrl" = cover WHERE "id" = d."id";
      END IF;
    END IF;
  END LOOP;
END $$;
