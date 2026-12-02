/**
 * The public renovation estimator's arithmetic (/renovation-cost-estimator, 2026-12-02): a house's living area and
 * bathrooms, and for each part of it a level of work the visitor chooses (leave it, a cosmetic refresh, a full
 * replacement), priced from RenoFlip's own price list by the price list's own function (lib/engine/prices.ts
 * priceHouse): the same sizing rules, the same prices, ranges, labor shares and marks of confidence a full analysis
 * prices its plan from.
 *
 * What a full analysis adds is the one thing left to the visitor here: which level each part needs. There an AI reads
 * it from the listing's photos; here the visitor says. The three starting points (light, medium, heavy) are the repairs
 * Quick numbers and the deal finder assume when nobody has read the photos (REPAIR_RECIPES), not a reading of any house.
 *
 * Nothing here is a quote, and the words that go with it never call it one (lib/pricing/words.ts).
 *
 * Pure: no React, no network, no database. The list in force is handed in.
 */
import { REPAIR_RECIPES, priceHouse, type PriceConfidence, type PriceLevel, type PriceList, type PriceListStamp, type Quantities } from "../engine/prices";
import type { CategoryKey } from "../engine/renovation";
import type { Condition } from "../engine/types";

/** What a visitor may choose for a part of the house. */
export type Scope = "leave" | PriceLevel;
export const SCOPES: Scope[] = ["leave", "refresh", "replace"];

/** The parts of a house, in the order a plan lists them. */
export const PARTS: CategoryKey[] = ["kitchen", "baths", "flooring", "paint", "exterior", "landscaping", "windows", "roof", "electrical", "plumbing", "hvac", "basement"];
export const PART_WORDS: Record<CategoryKey, string> = {
  kitchen: "Kitchen",
  baths: "Bathrooms",
  flooring: "Floors",
  paint: "Interior paint",
  exterior: "Exterior",
  landscaping: "Yard",
  windows: "Windows",
  roof: "Roof",
  electrical: "Electrical",
  plumbing: "Plumbing",
  hvac: "Heating",
  basement: "Basement",
};

export type Scopes = Record<CategoryKey, Scope>;

/** The three starting points, each one of the price list's repair recipes. */
export const PRESETS: { id: "light" | "medium" | "heavy"; name: string; condition: Condition }[] = [
  { id: "light", name: "Light", condition: "average" },
  { id: "medium", name: "Medium", condition: "dated" },
  { id: "heavy", name: "Heavy", condition: "distressed" },
];
export type PresetId = (typeof PRESETS)[number]["id"];

/** A starting point's level for every part: the recipe's jobs, and "leave" for a part it does not touch. */
export function presetScopes(id: PresetId): Scopes {
  const recipe = REPAIR_RECIPES[PRESETS.find((p) => p.id === id)!.condition];
  const out = Object.fromEntries(PARTS.map((k) => [k, "leave"])) as Scopes;
  for (const [key, level] of recipe.jobs) out[key] = level;
  return out;
}

/** What a starting point is, in the price list's own words. */
export const presetWords = (id: PresetId): string => REPAIR_RECIPES[PRESETS.find((p) => p.id === id)!.condition].words;

/** Which starting point the chosen levels are, if any. */
export function presetOf(scopes: Scopes): PresetId | null {
  return PRESETS.find((p) => PARTS.every((k) => presetScopes(p.id)[k] === scopes[k]))?.id ?? null;
}

export const HOUSE_BOUNDS = { sqft: { min: 300, max: 10_000 }, baths: { min: 1, max: 10 } } as const;
/** The house the estimator opens on: the size the price list's own examples use. */
export const START_HOUSE = { sqft: 1_800, baths: 2 } as const;

export interface EstimateLine {
  key: CategoryKey;
  part: string;
  scope: Scope;
  /** The job's name and what it is, from the price list; absent for a part left as it is. */
  label?: string;
  what?: string;
  /** How it was sized and priced, in the price list's words. */
  how?: string;
  /** The quantity is estimated from the living area (windows, roof, siding, basement). */
  estimated: boolean;
  low: number;
  likely: number;
  high: number;
  /** The share of the cost that is labor. */
  labor: number;
  /**
   * How far the RESEARCHED price can be trusted (a sourced figure, a rough one, a guess). Absent for a part left as it
   * is, and for a price that is no longer the researched one (`corrected`): the mark is the research's, not the
   * correction's.
   */
  confidence?: PriceConfidence;
  /** The price is RenoFlip's own correction of the researched figure, or the list's region factor has moved it. */
  corrected: boolean;
}

export interface Estimate {
  house: { sqft: number; baths: number };
  lines: EstimateLine[];
  low: number;
  likely: number;
  high: number;
  /** The labor in the likely total, in dollars. */
  labor: number;
  /** The likely total for each square foot of living area. */
  perSqft: number;
  quantities: Quantities;
  stamp: PriceListStamp;
}

const held = (n: number, b: { min: number; max: number }) => Math.min(b.max, Math.max(b.min, Number.isFinite(n) ? Math.round(n) : b.min));

/** A house's renovation at the chosen levels, priced from the list handed in. */
export function estimate(list: PriceList, house: { sqft: number; baths: number }, scopes: Scopes): Estimate {
  const h = { sqft: held(house.sqft, HOUSE_BOUNDS.sqft), baths: held(house.baths, HOUSE_BOUNDS.baths) };
  const priced = priceHouse(list, h);
  const lines: EstimateLine[] = PARTS.map((key) => {
    const scope = SCOPES.includes(scopes[key]) ? scopes[key] : "leave";
    if (scope === "leave") return { key, part: PART_WORDS[key], scope, estimated: false, low: 0, likely: 0, high: 0, labor: 0, corrected: false };
    const p = priced.prices[key][scope];
    const row = list.rows.find((r) => r.kind === "line" && r.key === key && r.level === scope);
    // An edited row keeps the researched row's mark (lib/engine/prices.ts priceList), and the factor moves every price:
    // either way the price shown is not the figure the mark was given to.
    const corrected = (row ? list.edited.includes(row.id) : false) || Math.abs(list.factor - 1) > 1e-9;
    return { key, part: PART_WORDS[key], scope, label: row?.label, what: row?.what, how: p.how, estimated: p.estimated, low: p.low, likely: p.likely, high: p.high, labor: p.labor, ...(corrected ? {} : { confidence: p.confidence }), corrected };
  });
  const sum = (f: (l: EstimateLine) => number) => lines.reduce((a, l) => a + f(l), 0);
  const likely = sum((l) => l.likely);
  return { house: h, lines, low: sum((l) => l.low), likely, high: sum((l) => l.high), labor: sum((l) => l.likely * l.labor), perSqft: h.sqft > 0 ? likely / h.sqft : 0, quantities: priced.quantities, stamp: priced.list };
}

/**
 * The jobs photos cannot show, priced for the house: listed beside the estimate, never added to it. A job that is the
 * same work as a part already replaced in the estimate (a new panel is the Electrical line replaced, a repipe the
 * Plumbing line, a new furnace the Heating line: the price list's `sameAs`) is left off the list, so nothing that is
 * in the total is offered again as "not in the total".
 */
export function optionalJobs(list: PriceList, house: { sqft: number; baths: number }, scopes: Scopes): { id: string; label: string; what: string; cost: number; low: number; high: number }[] {
  const h = { sqft: held(house.sqft, HOUSE_BOUNDS.sqft), baths: held(house.baths, HOUSE_BOUNDS.baths) };
  return priceHouse(list, h)
    .addons.filter((a) => !(a.sameAs && scopes[a.sameAs] === "replace"))
    .map((a) => ({ id: a.id, label: a.label, what: a.what, cost: a.cost, low: a.low, high: a.high }));
}
