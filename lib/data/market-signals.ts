/**
 * What the homes a search has already read say about a home's market, for how low to open (lib/engine/offer-advice.ts;
 * the owner chose "free data first", 2026-12-01: nothing here costs a lookup):
 *
 *   areaDays   how long the other homes for sale in its zip code have been on the market (the search's own listings,
 *              this one left out): the middle of their days, and how many.
 *   relisted   how many times it came off the market and was listed again in the year before this listing (its
 *              listing's history); null when the history was not read (a listing kept from before it was read).
 *   trend      sold prices a square foot in its zip code: the last six months' middle against the six before (ten
 *              sales in each half at least), and whether the change is clear: twice the uncertainty of the two
 *              middles, and 5% at least (the reviews of 2026-12-01: half-year against half-year on a few sales says
 *              "down" or "up" in a flat market more often than not, and a busy zip code's seasons pass a test of
 *              spread alone; the words say the season may be part of it).
 *
 * Pure: no network.
 */
import type { Sale } from "../engine/types";
import { neighborhoodCeiling } from "../engine/ceiling";
import { REAL_SALES_CONFIG } from "../engine/defaults";
import { relistings, type ListingRecord } from "./rentcast";
import { zipSignals, type ZipSignals, type ZipStats } from "./zip-stats";

export interface HomeMarket {
  areaDays: { homes: number; median: number } | null;
  relisted: number | null;
  trend: { zip: string; change: number; sales: number; clear: boolean } | null;
  /** Why the trend is not known: too few sales, or no zip code given. */
  trendMissing?: "few" | "zip";
  /** RentCast's market statistics of its zip code's homes for sale of its type (lib/data/zip-stats.ts); absent: none. */
  zipMarket?: ZipSignals;
  /** The top of what homes its size sold for in its zip code over the year (zipCeiling); absent: too few to say. */
  ceiling?: ZipCeiling;
}

/**
 * The top of the market for a home this size in its zip code (2026-12-01, the owner: "this location with a similar house
 * in good condition renovated can hold maximum price up to …, so at the very beginning the flipper sees his ceiling"):
 * the sold homes the search read there over the year (its type only), those within a quarter of its size, and the top
 * tenth of what they sold for a square foot (lib/engine/ceiling.ts: recency-weighted, prices far from the rest left out
 * first; public records do not say the condition, and the top tenth of every sale is where the renovated ones are),
 * times its size. Null with fewer than ten such sales: the dearest one or two are not a ceiling.
 */
export interface ZipCeiling {
  /** For this home's size, whole dollars. */
  value: number;
  /** The top tenth's price a square foot, to the cent. */
  perSqft: number;
  /** How many sold homes it is drawn from. */
  sales: number;
  /** The sizes they were taken from, in square feet: a quarter either side of the home's. */
  lo: number;
  hi: number;
}

/** A quarter either side of the home's size. */
export const CEILING_BAND = 0.25;

export function zipCeiling(sales: Pick<Sale, "submarket" | "sqft" | "price" | "saleDate" | "condition">[], zip: string, sqft: number, asOf: string): ZipCeiling | null {
  if (!(sqft > 0) || !/^\d{5}$/.test(zip)) return null;
  const lo = Math.round(sqft * (1 - CEILING_BAND));
  const hi = Math.round(sqft * (1 + CEILING_BAND));
  const band = sales.filter((s) => s.submarket === zip && s.sqft >= lo && s.sqft <= hi);
  const top = neighborhoodCeiling({ submarket: zip, sqft }, band, asOf, REAL_SALES_CONFIG);
  if (!top || !Number.isFinite(top.value) || top.value <= 0) return null;
  const perSqft = Math.round(top.pricePerSqft * 100) / 100;
  return { value: Math.round(perSqft * sqft), perSqft, sales: top.sampleSize, lo, hi };
}

export function median(values: number[]): number | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** Each zip code's homes for sale that give their days on the market, by id (each once). */
export function zipDays(listings: ListingRecord[]): Map<string, { id: string; days: number }[]> {
  const by = new Map<string, { id: string; days: number }[]>();
  const seen = new Set<string>();
  for (const l of listings) {
    if (!l.zip || l.daysOnMarket === null || seen.has(l.id)) continue;
    seen.add(l.id);
    const list = by.get(l.zip) ?? [];
    list.push({ id: l.id, days: l.daysOnMarket });
    by.set(l.zip, list);
  }
  return by;
}

/** The other homes for sale in a zip code, this one left out: how many, and the middle of their days. */
export function othersDays(all: { id: string; days: number }[] | undefined, own: string): { homes: number; median: number } | null {
  const days = (all ?? []).filter((x) => x.id !== own).map((x) => x.days);
  const m = median(days);
  return m === null ? null : { homes: days.length, median: m };
}

const perSqft = (s: Pick<Sale, "price" | "sqft">) => (s.sqft > 0 ? s.price / s.sqft : NaN);
const DAY_MS = 86_400_000;
const HALF_MIN = 10;

/**
 * The uncertainty of a middle, as a share of it, read off the sorted values themselves (whatever their spread looks
 * like): the 95% range of a middle runs about 1.96·√n/2 places either side of it, and a quarter of that range is one
 * standard error.
 */
function middleSpread(values: number[], middle: number): number {
  const v = [...values].sort((a, b) => a - b);
  const n = v.length;
  const k = Math.ceil((1.96 * Math.sqrt(n)) / 2);
  const lo = v[Math.max(0, Math.floor((n - 1) / 2) - k)];
  const hi = v[Math.min(n - 1, Math.ceil((n - 1) / 2) + k)];
  return (hi - lo) / (2 * 1.96) / middle;
}

/**
 * Sold prices a square foot over the last twelve months (as of `asOf`): the last six months' middle against the six
 * months before, as a fraction (−0.03 is down 3%), and whether that is past their usual ups and downs. Null with fewer
 * than ten sales in either half.
 */
export function trendOf(sales: Pick<Sale, "price" | "sqft" | "saleDate">[], asOf: string): { change: number; sales: number; clear: boolean } | null {
  const now = Date.parse(asOf);
  if (Number.isNaN(now)) return null;
  const recent: number[] = [];
  const before: number[] = [];
  for (const s of sales) {
    const at = Date.parse(s.saleDate);
    const v = perSqft(s);
    if (Number.isNaN(at) || !Number.isFinite(v) || v <= 0) continue;
    const age = (now - at) / DAY_MS;
    if (age < 0 || age > 365) continue;
    (age <= 182 ? recent : before).push(v);
  }
  if (recent.length < HALF_MIN || before.length < HALF_MIN) return null;
  const r = median(recent)!;
  const b = median(before)!;
  // To four places, where it is made: the figure a link carries into a full analysis is this one, not a rounding of it.
  const change = Math.round((r / b - 1) * 10_000) / 10_000;
  const noise = Math.hypot(middleSpread(recent, r), middleSpread(before, b));
  return { change, sales: recent.length + before.length, clear: Math.abs(change) >= Math.max(0.05, 2 * noise) };
}

/**
 * A home's market, from what the search read. `ownSales`: the days its own sales were recorded (the sales read): a
 * listing period that ended shortly before one ended in that sale (a flipper's own purchase, say), not in nothing.
 * A history with no period at all (a real one holds the present listing at least) is not known.
 */
export function homeMarket(input: { listing: ListingRecord; zipDays: Map<string, { id: string; days: number }[]>; trend: { change: number; sales: number; clear: boolean } | null; ownSales?: string[]; zipStats?: ZipStats | null; ceiling?: ZipCeiling | null }): HomeMarket {
  const l = input.listing;
  const zipMarket = zipSignals(input.zipStats, l.propertyType);
  const trend = input.trend && Math.abs(input.trend.change) <= 0.5 ? input.trend : null;
  return {
    areaDays: l.zip ? othersDays(input.zipDays.get(l.zip), l.id) : null,
    // Held to the bounds a full analysis keeps (lib/listing/listing-market.ts cleanMarket), so both say the same: twenty
    // relistings at most, and a half-year swing of more than half is the few sales', not the market's.
    relisted: !l.periods?.length ? null : Math.min(20, relistings(l.periods, l.listedDate, 365, input.ownSales ?? [])),
    trend: trend && l.zip ? { zip: l.zip, ...trend } : null,
    ...(trend === null || !l.zip ? { trendMissing: l.zip ? ("few" as const) : ("zip" as const) } : {}),
    ...(zipMarket ? { zipMarket } : {}),
    ...(input.ceiling ? { ceiling: input.ceiling } : {}),
  };
}
