import { auth } from "@clerk/nextjs/server";
import { createAnalyzeHandler } from "@/lib/api/analyze";
import { createHouseData } from "@/lib/data/house-data";
import { prismaDataStore } from "@/lib/data/prisma-data-store";
import { fetchListing } from "@/lib/listing/read-listing";
import { resolveByAddress } from "@/lib/listing/resolve";
import { limitsFor, limitsFromEnv } from "@/lib/usage/limits";
import { isAdminId } from "@/lib/admin/who";
import { rentcastFor } from "@/lib/data/rentcast-for";
import { prismaUsageStore } from "@/lib/usage/prisma-store";
import { analyzePhotos } from "@/lib/vision/analyze-photos";
import { fetchPhotos } from "@/lib/vision/fetch-photo";
import { resultSealKey } from "@/lib/api/result-seal-store";
import { listingPhotoKey } from "@/lib/pictures/listing-photo-store";
import { numbersOf } from "@/lib/numbers/store";
import { prices } from "@/lib/pricing/prisma-price-db";

export const maxDuration = 120;

/** POST /api/v1/analyze. What it accepts and does is in lib/api/analyze.ts; this file plugs in the real session, database, network, data provider and AI. */
export const POST = createAnalyzeHandler({
  userId: async () => (await auth()).userId,
  usage: prismaUsageStore,
  // The free plan's month for everyone, an admin's own for the people who run the site.
  limits: async (userId) => limitsFor(limitsFromEnv(), await isAdminId(userId)),
  now: () => new Date(),
  // Real sold prices when RENTCAST_API_KEY is set on the project, the demo's made-up ones when it is not. Each person
  // has a share of the lookups; an admin is bounded by the whole budget only.
  houseData: createHouseData({ rentcast: (userId) => rentcastFor(userId), store: prismaDataStore, now: () => new Date() }),
  fetchListing: (url) => fetchListing(url),
  resolveByAddress,
  fetchPhotos,
  readPhotos: analyzePhotos,
  // Each listing photo read is signed for the person, so their room views can show it and have it pictured.
  photoKey: () => listingPhotoKey(),
  // The person's own lender, closing and holding numbers ("My numbers"), or the typical ones.
  numbers: (userId) => numbersOf(userId),
  sealKey: () => resultSealKey(),
  // The renovation is priced from the price list as the owner has it now (Admin → Renovation prices).
  prices: () => prices.current(),
});
