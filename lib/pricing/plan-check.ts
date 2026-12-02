/**
 * A saved deal's renovation plan, as the server prices a Deal Studio scenario from it (2026-11-30, the review of the
 * rebase). The plan comes back from the browser with the deal, so nothing in it is taken on trust:
 *  - its basis is held to bounds: every number finite and in range, the house's size and bathrooms sane, the deal's
 *    costs on a line between 0 and 1, the needs known words, the left-out lines the outside's;
 *  - a plan priced from the price list is priced again here from the list it names (`list`: the list at that version,
 *    lib/pricing/store.ts priceListAt; the researched list, in code, for version 0). Its line prices and its optional
 *    jobs are the server's, whatever was sent.
 * The advisor's own check (lib/engine/advisor.ts advisorBase) then holds the analysis' scope, item by item, to the
 * deal's renovation and resale. Pure: the list is passed in.
 */
import { DEFAULT_RENOVATION_COSTS, type CategoryKey, type RenovationBasis, type RenovationPlan } from "@/lib/engine/renovation";
import { FACTOR_BOUNDS, RESEARCHED_LIST, SHARED_OUTSIDE, priceHouse, type PriceList } from "@/lib/engine/prices";
import { areaByCode } from "@/lib/engine/states";

const KEYS = Object.keys(DEFAULT_RENOVATION_COSTS) as CategoryKey[];
const NEEDS = ["none", "refresh", "replace", "unknown"];
/** The most any money figure of a basis can be (a resale, a value, a ceiling). */
const MAX_MONEY = 1_000_000_000;

const fin = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const within = (n: unknown, min: number, max: number) => fin(n) && n >= min && n <= max;

/** Whether a basis is in bounds (its prices aside: those are priced again, never read). */
export function basisInBounds(b: unknown): b is RenovationBasis {
  if (!b || typeof b !== "object") return false;
  const x = b as Record<string, unknown>;
  if (!within(x.arvPoint, 0, MAX_MONEY) || !within(x.asIsValue, 0, MAX_MONEY) || !within(x.uplift, 0, MAX_MONEY)) return false;
  if (x.cap !== null && !within(x.cap, 0, MAX_MONEY)) return false;
  // The house's size and bathrooms: what every per-sq-ft, per-window or per-bathroom price is multiplied by.
  if (!within(x.sqft, 1, 100_000)) return false;
  if (x.baths !== null && x.baths !== undefined && !within(x.baths, 0, 50)) return false;
  const needs = x.needs as Record<string, unknown> | null;
  if (!needs || typeof needs !== "object" || Object.entries(needs).some(([k, v]) => !KEYS.includes(k as CategoryKey) || !NEEDS.includes(v as string))) return false;
  if (x.dealCosts !== undefined) {
    const d = x.dealCosts as Record<string, unknown> | null;
    if (!d || !within(d.reserve, 0, 1) || !within(d.sellPct, 0, 1) || !within(d.financeOnRehab, 0, 1)) return false;
  }
  if (x.shared !== undefined && (!Array.isArray(x.shared) || x.shared.some((k) => !SHARED_OUTSIDE.includes(k as CategoryKey)))) return false;
  if (x.advice !== undefined && x.advice !== "photos") return false;
  if (x.prices !== undefined || x.priceList !== undefined || x.addons !== undefined) {
    const s = x.priceList as Record<string, unknown> | null | undefined;
    if (!s || !Number.isInteger(s.version) || (s.version as number) < 0 || !within(s.factor, FACTOR_BOUNDS.min, FACTOR_BOUNDS.max)) return false;
  }
  return true;
}

export type CheckedPlan = { ok: true; plan: RenovationPlan | null | undefined } | { ok: false; why: "bounds" | "list" };

/**
 * The plan to price a scenario from: held to bounds, and where it was priced from the list, priced again from `list`
 * (which must be the list at the version the plan names; the researched list stands in for version 0 when none is
 * given). A plan with no basis (saved before the advisor) is passed on as it is: the advisor has nothing to price it by.
 */
export function planForPricing(plan: RenovationPlan | null | undefined, opts: { list?: PriceList | null; yearBuilt?: number | null } = {}): CheckedPlan {
  if (!plan || !plan.basis) return { ok: true, plan };
  if (!Array.isArray(plan.items) || !basisInBounds(plan.basis)) return { ok: false, why: "bounds" };
  const basis = plan.basis;
  if (!basis.priceList) {
    // Priced from the old ranges in code: nothing a browser sent can price it. Prices or jobs sent with it are dropped.
    const { prices: _p, addons: _a, ...rest } = basis;
    void _p;
    void _a;
    return { ok: true, plan: { ...plan, basis: rest } };
  }
  const version = basis.priceList.version;
  const list = opts.list ?? (version === 0 ? RESEARCHED_LIST : null);
  if (!list || list.version !== version) return { ok: false, why: "list" };
  // The area it was priced for, by the code it names, as RenoFlip's table has it (never a factor a browser sent).
  const area = areaByCode(basis.priceList.area?.code);
  const priced = priceHouse(list, { sqft: basis.sqft, baths: basis.baths, yearBuilt: opts.yearBuilt ?? null }, null, { shared: !!basis.shared?.length, area });
  const { area: _sentArea, ...stamp } = basis.priceList;
  void _sentArea;
  const again: RenovationBasis = { ...basis, prices: priced.prices, addons: priced.addons, priceList: { ...stamp, factor: list.factor, updatedAt: list.updatedAt, region: priced.list.region, ...(area ? { area } : {}) } };
  return { ok: true, plan: { ...plan, basis: again } };
}
