/**
 * What the price list does to a house, for the admin page (2026-11-30): a typical house priced at the three approaches
 * a result offers, and at the three repair sizes Quick numbers and the deal finder use. Everything here is worked out
 * by the engine's own functions from the list given; nothing is typed.
 *
 * Pure: the same in the browser (the admin's edit preview) and on the server.
 */
import { DEFAULT_DEAL_TERMS, DEFAULT_MARKET_CONFIG } from "@/lib/engine/defaults";
import { REPAIR_RECIPES, priceHouse, repairFor, type PriceList } from "@/lib/engine/prices";
import { advisedChoices, dealCostsOf, isChoiceLine, renovationBasis, scopePlan, type CategoryKey, type CategoryNeeds, type ScopeChoices } from "@/lib/engine/renovation";
import type { PropertyFacts } from "@/lib/engine/types";

/** The house the preview prices: a dated three-bedroom, two-bathroom house of 1,800 sq ft built in 1975. */
export const REFERENCE_HOUSE: PropertyFacts = { id: "reference", lat: 47.6, lng: -122.3, submarket: "98103", sqft: 1_800, lotSqft: 6_000, beds: 3, baths: 2, yearBuilt: 1975, garage: 1, condition: "dated" };
/** What its comparable sales are taken to say it sells for, renovated: needed only for which jobs the analysis picks. */
export const REFERENCE_RESALE = 700_000;
/** What its photos are taken to show. */
export const REFERENCE_NEEDS: CategoryNeeds = {
  kitchen: "replace", baths: "replace", flooring: "replace", paint: "refresh", exterior: "refresh", landscaping: "refresh",
  windows: "none", roof: "none", electrical: "unknown", plumbing: "unknown", hvac: "unknown", basement: "none",
};
export const REFERENCE_WORDS = "A dated 1,800 sq ft house with 3 bedrooms and 2 bathrooms, built in 1975: the kitchen, both bathrooms and the floors need replacing; the paint, the outside and the yard need a refresh; windows and roof are fine; the wiring, pipes and heating are not in the photos, so each is budgeted as a service.";

export interface ListPreview {
  /** Every part that needs work refreshed; the analysis' plan (the work the photos show); every part replaced. Before the reserve. */
  cosmetic: number;
  ready: number;
  premium: number;
  /** Quick numbers and the deal finder: a light, medium and heavy repair. */
  light: number;
  medium: number;
  heavy: number;
}

export function previewOf(list: PriceList): ListPreview {
  const priced = priceHouse(list, REFERENCE_HOUSE, REFERENCE_HOUSE.submarket);
  const basis = renovationBasis({ subject: REFERENCE_HOUSE, currentCondition: "dated", needs: REFERENCE_NEEDS, arvPoint: REFERENCE_RESALE, ceiling: null, config: DEFAULT_MARKET_CONFIG, priced, dealCosts: dealCostsOf(DEFAULT_DEAL_TERMS) });
  const all = (level: "refresh" | "replace"): ScopeChoices => {
    const out: ScopeChoices = {};
    for (const k of Object.keys(REFERENCE_NEEDS) as CategoryKey[]) {
      const need = REFERENCE_NEEDS[k];
      if (isChoiceLine(k, need)) out[k] = need === "refresh" || need === "replace" ? level : "skip";
    }
    return out;
  };
  return {
    cosmetic: scopePlan(basis, all("refresh"), { mode: "chosen" }).rehab.likely,
    ready: scopePlan(basis, advisedChoices(basis), { mode: "advise" }).rehab.likely,
    premium: scopePlan(basis, all("replace"), { mode: "chosen" }).rehab.likely,
    light: repairFor("average", priced)[1],
    medium: repairFor("dated", priced)[1],
    heavy: repairFor("distressed", priced)[1],
  };
}

export const PREVIEW_LABELS: [keyof ListPreview, string, string][] = [
  ["cosmetic", "Cosmetic", "Every part that needs work, refreshed"],
  ["ready", "Market-ready", "The analysis' plan: the work the photos show"],
  ["premium", "Premium", "Every part that needs work, replaced"],
  ["light", "Light repair", REPAIR_RECIPES.average.words],
  ["medium", "Medium repair", REPAIR_RECIPES.dated.words],
  ["heavy", "Heavy repair", REPAIR_RECIPES.distressed.words],
];
