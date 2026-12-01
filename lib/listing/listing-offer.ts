/**
 * Where to open, for a full analysis (2026-12-01): the signals a listing page gives (lib/engine/offer-advice.ts), read
 * off the listing the analysis kept.
 *
 *   - The asking price is the listing's own, never a price the person typed to analyse (the review of 2026-12-01: "Price
 *     cut twice, from $610,000 to $540,000" of a home asking $565,000).
 *   - A listing the page says is under contract, sold or off the market has no opening offer: `notFor` says which, from
 *     its status line, or where it has none, its price history's last entry (a contract with nothing after it but a
 *     price agreed in escrow, a sale, a removal).
 *   - Days on the market from the page's own line ("12 days on Zillow"), never a loose reading; not counted for new
 *     construction or a short sale (the page's detail lines say so, or it was built this year or last), where long days
 *     are the usual thing, as in Find deals.
 *   - Pending sales that fell through, listings pulled and listed again, and price cuts from its price history
 *     (lib/listing/price-history.ts), over the year before the analysis. A cut is said "from $X to" the asking price
 *     only where the history's newest price is that asking price (within 1%): an older history is not put beside a
 *     newer price.
 *   - `value`: the resale and the repair the result shows, given only where the resale comes from sold prices (the
 *     caller's to say): "what similar homes sold for" is never the person's own figure.
 *   - Where sold prices nearby are going is read by Find deals for a whole zip code, not here, and is said as not known.
 *
 * Pure.
 */
import type { OfferSignals } from "../engine/offer-advice";
import type { ListingInfo } from "./fetch-listing";
import { historySignals, historyState, lastAsking } from "./price-history";

/** `notFor`: what the listing is instead of for sale, and where that was read (its status line, or its price history's last entry). */
export type ListingOffer = { signals: OfferSignals } | { notFor: string; from: "status" | "history" };

const NOT_FOR_SALE = /\b(?:pending|contingent|under contract|sold|closed|off market)\b/i;

/** "New Construction" or "Short Sale" where the page's detail lines say so, or the house was built this year or last. */
function saleType(listing: ListingInfo, asOf: string): string | null {
  for (const d of listing.details ?? []) {
    const line = `${d.label}: ${d.value}`;
    if (/\bshort sale\b/i.test(d.value) && !/^\s*(?:no|none|not)\b/i.test(d.value)) return "Short Sale";
    if (/new construction/i.test(line) && !/^\s*(?:no|none|false)\b/i.test(d.value)) return "New Construction";
  }
  const year = listing.facts?.yearBuilt;
  const now = Number(asOf.slice(0, 4));
  if (year && !year.loose && typeof year.value === "number" && Number.isFinite(now) && year.value >= now - 1) return "New Construction";
  return null;
}

export function listingOffer(input: { listing: ListingInfo; maxOffer: number | null; value: { arv: number; repair: number } | null; asOf: string }): ListingOffer | null {
  const { listing } = input;
  const asking = listing.price;
  if (typeof asking !== "number" || !(asking > 0)) return null;
  const status = listing.facts?.status;
  if (status && !status.loose && typeof status.value === "string" && NOT_FOR_SALE.test(status.value)) return { notFor: status.value.toLowerCase(), from: "status" };
  // No status line to say so: the price history's last entry (under contract, sold, taken off the market).
  const state = listing.history ? historyState(listing.history) : null;
  if (state === "pending" || state === "sold" || state === "off") return { notFor: state === "pending" ? "under contract" : state === "sold" ? "sold" : "off the market", from: "history" };
  const dom = listing.facts?.daysOnMarket;
  const days = dom && !dom.loose && typeof dom.value === "number" && Number.isFinite(dom.value) && dom.value >= 0 ? Math.round(dom.value) : null;
  const h = listing.history ? historySignals(listing.history, input.asOf) : null;
  const newest = listing.history ? lastAsking(listing.history) : null;
  const current = newest !== null && Math.abs(newest - asking) <= asking * 0.01;
  const cuts = h?.cuts && current && h.cuts.from > asking ? h.cuts : null;
  return {
    signals: {
      asking,
      maxOffer: input.maxOffer,
      daysOnMarket: days,
      listingType: saleType(listing, input.asOf),
      areaDays: null,
      relisted: h ? h.relisted : null,
      relistedSpan: "past-year",
      pendings: h ? h.pendings : null,
      cuts,
      value: input.value && input.value.arv > 0 ? input.value : null,
      trend: null,
      trendMissing: "elsewhere",
    },
  };
}
