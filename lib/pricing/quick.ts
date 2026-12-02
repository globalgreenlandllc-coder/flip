/**
 * Quick numbers' renovation for a house nobody's photos were read for (2026-11-30): the price list's jobs for its
 * condition (lib/engine/prices.ts REPAIR_RECIPES), as dollars per sq ft the engine reads, with the share of each that
 * is labor (what a crew moves), and the stamp of the list it was priced from. One place for the route
 * (lib/api/evaluate.ts) and the page's first render (app/app/quick/page.tsx), so the two never disagree.
 */
import { DEFAULT_MARKET_CONFIG } from "@/lib/engine/defaults";
import type { MarketConfig, PropertyFacts, Report } from "@/lib/engine/types";
import { priceHouse, rehabLaborFor, rehabPerSqftFor, sharedOutside, type PriceList } from "@/lib/engine/prices";
import { areaFor } from "@/lib/engine/states";

export function quickPricing(list: PriceList, subject: PropertyFacts, home: { propertyType?: string; hoaMonthly?: number; address?: string } = {}): { config: MarketConfig; stamp: NonNullable<Report["rehabPrices"]> } {
  // A condo's outside, and a townhouse's that pays an association, is the association's: left out, as in the analysis.
  const shared = sharedOutside({ types: [home.propertyType], hoaMonthly: home.hoaMonthly, address: home.address });
  // The area it is priced for, outside Seattle–Tacoma, by its ZIP code (none until RenoFlip has the area's factor).
  const zip = /^\d{5}$/.test(subject.submarket) ? subject.submarket : null;
  const area = areaFor({ zip });
  const config = { ...DEFAULT_MARKET_CONFIG, rehabPerSqft: rehabPerSqftFor(list, subject, { shared, area }), rehabLabor: rehabLaborFor(list, subject, { shared, area }) };
  const stamp = { ...priceHouse(list, subject, zip, { area }).list, ...(shared ? { shared: true as const } : {}) };
  return { config, stamp };
}
