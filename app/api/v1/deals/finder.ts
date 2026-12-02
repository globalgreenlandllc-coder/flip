import { createDealFinder } from "@/lib/data/deal-finder";
import { createHouseData } from "@/lib/data/house-data";
import { rentcastForPerson } from "@/lib/billing/me";
import { prismaDataStore } from "@/lib/data/prisma-data-store";
import { numbersOf } from "@/lib/numbers/store";
import { prices } from "@/lib/pricing/prisma-price-db";

/**
 * The deal finder as this deployment runs it: RentCast when RENTCAST_API_KEY is set, the database for its budget and
 * kept answers. Each person has a share of the lookups; the admins test with a pool of their own (rentcast-for.ts).
 */
export const dealFinder = createDealFinder({
  rentcast: (userId) => rentcastForPerson(userId),
  store: prismaDataStore,
  now: () => new Date(),
  houseData: createHouseData({ rentcast: (userId) => rentcastForPerson(userId), store: prismaDataStore, now: () => new Date() }),
  // Each home is screened with the person's own lender, closing and holding numbers ("My numbers"), or the typical ones.
  numbers: (userId) => numbersOf(userId),
  // A light, medium or heavy repair is the price list's own jobs, priced for each home (lib/engine/prices.ts REPAIR_RECIPES).
  prices: () => prices.current(),
  // Each zip code's market statistics, for where to open (lib/data/zip-stats.ts): one lookup a zip code a week.
  marketStats: true,
});
