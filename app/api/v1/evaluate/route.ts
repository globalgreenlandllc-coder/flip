import { auth } from "@clerk/nextjs/server";
import { createEvaluateHandler } from "@/lib/api/evaluate";
import { demoProviders } from "@/lib/data";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { limitsFromEnv } from "@/lib/usage/limits";
import { prismaUsageStore } from "@/lib/usage/prisma-store";
import { numbersOf } from "@/lib/numbers/store";
import { prices } from "@/lib/pricing/prisma-price-db";

/** POST /api/v1/evaluate. What it accepts and does is in lib/api/evaluate.ts; this file plugs in the real session, database and data. */
export const POST = createEvaluateHandler({
  userId: async () => (await auth()).userId,
  usage: prismaUsageStore,
  limits: () => limitsFromEnv(),
  now: () => new Date(),
  // The numbers-only route takes no address and spends no paid data request. Where no data provider is connected it
  // runs on the demo's house; where one is, on the person's own numbers and nothing made up (lib/api/evaluate.ts).
  providers: demoProviders,
  // The person's own lender, closing and holding numbers ("My numbers"), or the typical ones.
  numbers: (userId) => numbersOf(userId),
  realData: () => rentcastFromEnv() !== null,
  // A renovation nobody typed is the price list's repair for a house in that condition.
  prices: () => prices.current(),
});
