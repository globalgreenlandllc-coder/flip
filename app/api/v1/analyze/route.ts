import { auth } from "@clerk/nextjs/server";
import { createAnalyzeHandler } from "@/lib/api/analyze";
import { createHouseData, rentcastFromEnv } from "@/lib/data/house-data";
import { prismaDataStore } from "@/lib/data/prisma-data-store";
import { fetchListing } from "@/lib/listing/read-listing";
import { resolveByAddress } from "@/lib/listing/resolve";
import { limitsFromEnv } from "@/lib/usage/limits";
import { prismaUsageStore } from "@/lib/usage/prisma-store";
import { analyzePhotos } from "@/lib/vision/analyze-photos";
import { fetchPhotos } from "@/lib/vision/fetch-photo";
import { listingPhotoKey } from "@/lib/pictures/listing-photo-store";

export const maxDuration = 120;

/** POST /api/v1/analyze. What it accepts and does is in lib/api/analyze.ts; this file plugs in the real session, database, network, data provider and AI. */
export const POST = createAnalyzeHandler({
  userId: async () => (await auth()).userId,
  usage: prismaUsageStore,
  limits: () => limitsFromEnv(),
  now: () => new Date(),
  // Real sold prices when RENTCAST_API_KEY is set on the project, the demo's made-up ones when it is not.
  houseData: createHouseData({ rentcast: () => rentcastFromEnv(), store: prismaDataStore, now: () => new Date() }),
  fetchListing: (url) => fetchListing(url),
  resolveByAddress,
  fetchPhotos,
  readPhotos: analyzePhotos,
  // Each listing photo read is signed for the person, so their room views can show it and have it pictured.
  photoKey: () => listingPhotoKey(),
});
