/**
 * What RenoFlip says about where a renovation's costs come from (2026-11-30). One place, so the plan, the advisor, the
 * export, the admin page and the landing page say the same thing, and a later change of wording is one edit.
 *
 * No sentence here may call a typical price a quote, or say more than the list knows.
 */
import { AREA_TIME_ZONE } from "@/lib/area";
import { PRICE_REGION, type PriceListStamp } from "@/lib/engine/prices";

/** The day a list last changed, as the area's own clock has it: "November 30, 2026". */
export function listDay(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "an unknown day" : d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: AREA_TIME_ZONE });
}

/** Costs priced before the price list (a deal saved before 2026-11-30): what they were, said as it was. */
export const OLD_COSTS_NOTE = "Costs are placeholder contractor rates for the Seattle area, not quotes for this house.";

/**
 * Where the costs of a plan come from. `stamp`: the list the plan was priced from (RenovationBasis.priceList); absent
 * for a plan priced before the list.
 */
export function costsNote(stamp: PriceListStamp | null | undefined): string {
  if (!stamp) return OLD_COSTS_NOTE;
  const elsewhere = stamp.area ? ` ${areaWords(stamp.area)}` : stamp.inRegion === false ? ` This house is outside that area: adjust the costs in the plan.` : "";
  return `Costs are ${pricesWords(stamp)} from RenoFlip's price list (updated ${listDay(stamp.updatedAt)}), not a quote for this house. Set your own in the plan or in My numbers.${elsewhere}`;
}

/** Where a house outside Seattle–Tacoma was priced for: "Priced for Ohio: the list's prices × 0.78 (area cost factor, <source>)." */
export function areaWords(area: NonNullable<PriceListStamp["area"]>): string {
  return `Priced for ${area.name}: the list's prices × ${area.multiplier.toFixed(2)} (${area.name}'s area cost factor against Seattle's, ${area.source}).`;
}

/** "typical Seattle–Tacoma prices", or "typical Seattle–Tacoma prices × 1.15" when the admin has set a region factor. */
export function pricesWords(stamp: Pick<PriceListStamp, "region" | "factor">): string {
  return `typical ${stamp.region} prices${Math.abs(stamp.factor - 1) > 1e-9 ? ` × ${stamp.factor.toFixed(2)}` : ""}`;
}

/** The same, for a place with no result beside it (the landing page, the README). */
export const COSTS_IN_GENERAL = `typical ${PRICE_REGION} prices from RenoFlip's price list, not a quote for the house`;

/** A price the list itself is unsure of. */
export const CONFIDENCE_WORDS = { good: "Sourced", rough: "Rough", guess: "A guess" } as const;

/** What the crew discount does, on a plan priced from the list and on one priced before it. */
export const CREW_HINT = { listed: "Comes off the labor part of each cost you did not type", before: "Lowers the costs you did not type" } as const;

/**
 * Above the optional jobs. Nothing here says the house needs any of them: the jobs a house's age makes common are put
 * apart by RenoFlip's own rule of thumb (lib/engine/prices.ts commonBefore), and said to be that.
 */
export const ADDONS_TITLE = "Jobs photos cannot show";
export const ADDONS_NOTE = "None is in the budget unless you add it; each is a typical price, and whether this house needs it is for you to check.";
export const ADDONS_COMMON_TITLE = "Common for houses of this age";
export const ADDONS_COMMON_NOTE = "By the year it was built: RenoFlip's rule of thumb; check.";
export const ADDONS_OTHER_TITLE = "Other jobs you can add";
/** Beside the reserve, when jobs were added: the reserve is for what photos cannot show, and they are that work already. */
export const OUTSIDE_RESERVE = "the jobs you added are outside it: they are that unseen work already";
