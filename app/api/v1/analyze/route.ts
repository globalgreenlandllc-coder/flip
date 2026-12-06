import { auth } from "@clerk/nextjs/server";
import { createAnalyzeHandler } from "@/lib/api/analyze";
import { createHouseData } from "@/lib/data/house-data";
import { createZipStatsReader } from "@/lib/data/zip-stats";
import { createForSaleReader } from "@/lib/data/for-sale";
import { prismaDataStore } from "@/lib/data/prisma-data-store";
import { fetchListing } from "@/lib/listing/read-listing";
import { resolveByAddress } from "@/lib/listing/resolve";
import { appUsageStore, myPlan } from "@/lib/billing/me";
import { rentcastForPerson } from "@/lib/billing/me";
import { analyzePhotos } from "@/lib/vision/analyze-photos";
import { fetchPhotos } from "@/lib/vision/fetch-photo";
import { resultSealKey } from "@/lib/api/result-seal-store";
import { listingPhotoKey } from "@/lib/pictures/listing-photo-store";
import { numbersOf } from "@/lib/numbers/store";
import { prices } from "@/lib/pricing/prisma-price-db";
import { storeDeal } from "@/lib/api/save-deal";

export const maxDuration = 120;

/** POST /api/v1/analyze. What it accepts and does is in lib/api/analyze.ts; this file plugs in the real session, database, network, data provider and AI. */
export const POST = createAnalyzeHandler({
  userId: async () => (await auth()).userId,
  // The runs, with a person's report credits joined on (lib/billing/usage.ts).
  usage: appUsageStore(),
  // The plan the person is on (lib/billing/allowance.ts): the free plan's month, a subscriber's own billing month, an
  // admin's own month for the people who run the site. The numbers are the settings in force (lib/plans).
  limits: async (userId) => (await myPlan(userId)).usage,
  now: () => new Date(),
  // Real sold prices when RENTCAST_API_KEY is set on the project, the demo's made-up ones when it is not. Each person
  // has a share of the lookups; the admins test with a pool of their own (lib/data/rentcast-for.ts).
  houseData: createHouseData({ rentcast: (userId) => rentcastForPerson(userId), store: prismaDataStore, now: () => new Date() }),
  // The zip code's market statistics for where to open (lib/data/zip-stats.ts): the same settings, store and clock, kept a
  // week and shared with Find deals' searches of the zip code.
  zipStats: createZipStatsReader({ rentcast: (userId) => rentcastForPerson(userId), store: prismaDataStore, now: () => new Date() }),
  // A home's own for-sale record by its address, for a link its site will not let the server read: the same settings,
  // store and clock (one lookup of the person's, kept a day).
  forSale: createForSaleReader({ rentcast: (userId) => rentcastForPerson(userId), store: prismaDataStore, now: () => new Date() }),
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
  // A run on the person's free analysis keeps its report in My deals by itself, the Save button's way (lib/api/save-deal.ts).
  // The deal, the free analysis marked used and the run marked "ok" are written in one transaction (lib/api/deal-row.ts).
  keepFree: (userId, payload, runId) => storeDeal(userId, payload, undefined, { freeRun: runId }),
});
