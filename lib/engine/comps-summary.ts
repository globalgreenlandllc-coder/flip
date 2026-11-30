/**
 * The comparable sales in a few lines, for the top of a result (2026-11-30, the owner: "dont see comps that use to be
 * there for user to see"): how many sold homes the resale rests on, how near and how recent, what they sold for, and
 * the three nearest. Everything is read off the result's own comps (ArvEstimate.comps, the same ones the comps tab
 * lists): nothing is searched or worked out again.
 *
 * Pure: no React, no network.
 */
import type { ArvEstimate, CompResult } from "./types";
import { lowConfidenceWhy } from "./gate";

export interface CompsFacts {
  /** How many sold homes the resale value was drawn from. */
  count: number;
  /** How far and how far back the search went that found them. */
  radiusMiles: number;
  months: number;
  /** The newest sale among them (YYYY-MM-DD). */
  newest: string;
  /** The lowest and the highest price they sold for (as sold, not adjusted). */
  soldLow: number;
  soldHigh: number;
  /** The nearest three (fewer when there are fewer), nearest first; equally near, the more recent first. */
  closest: CompResult[];
  /** Real sold homes (each has an address and a date to look up); false for the demo's made-up ones. */
  real: boolean;
  confidence: ArvEstimate["confidence"];
  /** Why the confidence is LOW, in words; empty when it is not, or when the result does not say. */
  lowWhy: string[];
}

export const CLOSEST_SHOWN = 3;

/** The comps of a result as its summary says them, or null when it has none (a result with no sold prices behind it). */
export function compsFacts(arv: ArvEstimate): CompsFacts | null {
  const comps = arv.comps ?? [];
  if (comps.length === 0) return null;
  const closest = [...comps].sort((a, b) => a.distanceMiles - b.distanceMiles || a.monthsAgo - b.monthsAgo || (a.sale.id < b.sale.id ? -1 : 1)).slice(0, CLOSEST_SHOWN);
  const prices = comps.map((c) => c.sale.price);
  return {
    count: comps.length,
    radiusMiles: arv.criteriaUsed.radiusMiles,
    months: arv.criteriaUsed.months,
    newest: comps.reduce((newest, c) => (c.sale.saleDate > newest ? c.sale.saleDate : newest), comps[0].sale.saleDate),
    soldLow: Math.min(...prices),
    soldHigh: Math.max(...prices),
    closest,
    real: comps.some((c) => c.sale.address),
    confidence: arv.confidence,
    lowWhy: arv.confidence === "LOW" ? lowConfidenceWhy(arv) : [],
  };
}

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const monthYear = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** One sentence: how many, how near, how recent, and what they sold for. */
export function compsSentence(f: CompsFacts): string {
  const homes = f.count === 1 ? "1 sold home" : `${f.count} sold homes`;
  const range = f.count === 1 ? `it sold for ${usd(f.soldLow)}` : f.soldLow === f.soldHigh ? `each sold for ${usd(f.soldLow)}` : `they sold for ${usd(f.soldLow)} to ${usd(f.soldHigh)}`;
  return `The resale value rests on ${homes} like this one within ${f.radiusMiles} mile${f.radiusMiles === 1 ? "" : "s"}, sold in the last ${f.months} months (the newest in ${monthYear(f.newest)}); ${range}, before adjusting for what differs from this house.`;
}
