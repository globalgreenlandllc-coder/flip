/**
 * The top price a result says first (components/report/neighborhood.tsx), best evidence first:
 *
 *   "zip"       where Find deals read the zip code's year of sold homes: the top tenth a square foot of those within a
 *               quarter of the home's size, for its size (lib/data/market-signals.ts zipCeiling), carried sealed with
 *               its market;
 *   "near"      else the analysis' own ceiling, from the sold homes near it (lib/engine/ceiling.ts);
 *   "top-sale"  else, with too few for either, the highest of the similar homes that sold near it: said as just that,
 *               one sale, never as a ceiling;
 *   "none"      no sold homes at all.
 *
 * And the resale the deal is worked on, set against it: room above it, at it (within AT_TOP), or over it.
 *
 * Pure.
 */
import type { ArvEstimate } from "./types";

export type TopPrice =
  | { kind: "zip"; value: number; note: string }
  | { kind: "near"; value: number; note: string }
  | { kind: "top-sale"; value: number; note: string }
  | { kind: "none"; note: string };

/** A resale within this share of the top is at it. */
export const AT_TOP = 0.03;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const usd = (n: number) => `${Math.round(n) < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const sqftWords = (n: number) => `${Math.round(n).toLocaleString("en-US")} sq ft`;
const soldWhen = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""} ${iso.slice(0, 4)}`.trim();
const dayWords = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]?.slice(0, 3) ?? ""} ${Number(iso.slice(8, 10))}`.trim();

export function topPrice(x: {
  /** The ceiling Find deals worked out for the home, with the day and zip code of its search. */
  carried?: { at: string; zip: string | null; ceiling?: { value: number; perSqft: number; sales: number; lo: number; hi: number } } | null;
  arv: Pick<ArvEstimate, "ceiling" | "comps">;
  sqft: number;
  /** What the sold homes are, in words ("single-family homes"); null: "homes". */
  label?: string | null;
}): TopPrice {
  const c = x.carried?.ceiling;
  if (c && x.carried) {
    return {
      kind: "zip",
      value: c.value,
      note: `The top tenth of ${c.sales} sold ${x.label ?? "homes"} of ${c.lo.toLocaleString("en-US")}–${sqftWords(c.hi)} in ${x.carried.zip ?? "its zip code"} over the last 12 months: ${usd(c.perSqft)} a sq ft, for ${sqftWords(c.value / c.perSqft)}. From your Find deals search of ${dayWords(x.carried.at)}.`,
    };
  }
  const own = x.arv.ceiling;
  if (own && own.value > 0) {
    return {
      kind: "near",
      value: own.value,
      note: `The top tenth of ${own.sampleSize} ${own.basis === "renovated" ? "renovated homes" : "homes"} that sold near it over the last 12 months: ${usd(own.pricePerSqft)} a sq ft, for ${sqftWords(x.sqft)}.`,
    };
  }
  const comps = x.arv.comps.filter((comp) => comp.sale.price > 0);
  if (comps.length) {
    const top = comps.reduce((a, b) => (b.sale.price > a.sale.price ? b : a));
    return {
      kind: "top-sale",
      value: top.sale.price,
      note: `Too few sold homes of its size near it for a top-of-market figure (it takes 10). The highest of the ${comps.length} similar home${comps.length === 1 ? "" : "s"} that sold near it: ${sqftWords(top.sale.sqft)}, ${top.distanceMiles.toFixed(1)} mi away, sold ${soldWhen(top.sale.saleDate)}.`,
    };
  }
  return { kind: "none", note: "No sold homes near it to set a top price from." };
}

/** The resale the deal is worked on against the top, in one sentence; "" where either is not known. */
export function againstTop(resale: number, top: TopPrice): string {
  if (top.kind === "none" || !(resale > 0) || !(top.value > 0)) return "";
  const gap = top.value - resale;
  if (top.kind === "top-sale") return gap > 0 ? `Your resale estimate, ${usd(resale)}, is ${usd(gap)} under the highest sale.` : `Your resale estimate, ${usd(resale)}, is at or above the highest sale near it.`;
  if (Math.abs(gap) <= top.value * AT_TOP) return `Your resale estimate, ${usd(resale)}, is at the top of the market here: more renovation is not paid back.`;
  return gap > 0
    ? `Your resale estimate, ${usd(resale)}, is ${usd(gap)} under it: the neighborhood pays more for a home this size.`
    : `Your resale estimate, ${usd(resale)}, is ${usd(-gap)} over it: check the comps before counting on it.`;
}
