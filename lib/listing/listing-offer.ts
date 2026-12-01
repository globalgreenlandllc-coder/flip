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
 *   - A home opened from Find deals carries its zip code's market as that search read it (lib/listing/listing-market.ts),
 *     sealed by the server and no more than MARKET_DAYS old: its days against the other homes for sale there (the
 *     search's own count; a page's days are another count on another day), where sold prices there are going, its
 *     listing periods (RentCast's, over the year before this listing, where the page's history does not speak for the
 *     whole year and found fewer, and has no pending sales of its own to count them twice) and its sale type.
 *     `fromSearch` says which were used. Without it, where sold prices nearby are going is said as not known, with
 *     where to see it.
 *
 * Pure.
 */
import type { OfferSignals, ZipMarketSignals } from "../engine/offer-advice";
import type { ListingInfo } from "./fetch-listing";
import { historyCovers, historySignals, historyState, lastAsking } from "./price-history";
import { marketFresh } from "./listing-market";

/**
 * `notFor`: what the listing is instead of for sale, and where that was read (its status line, or its price history's
 * last entry). `fromSearch`: what of Find deals' market was used, in a few words each, and the search's day: the panel
 * says so (empty: none).
 */
export type ListingOffer = { signals: OfferSignals; fromSearch: { at: string; used: string[] } | null; fromZip: { zip: string; month: string } | null } | { notFor: string; from: "status" | "history" };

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

/** Whether the listing is still for sale, as far as its status line or its price history's last entry say (listingOffer's `notFor`). */
export function forSale(listing: ListingInfo): boolean {
  const status = listing.facts?.status;
  if (status && !status.loose && typeof status.value === "string" && NOT_FOR_SALE.test(status.value)) return false;
  const state = listing.history ? historyState(listing.history) : null;
  return !(state === "pending" || state === "sold" || state === "off");
}

export function listingOffer(input: { listing: ListingInfo; maxOffer: number | null; value: { arv: number; repair: number } | null; asOf: string; /** The zip code's market statistics (lib/data/zip-stats.ts). */ zipMarket?: ZipMarketSignals | null }): ListingOffer | null {
  const { listing } = input;
  const asking = listing.price;
  if (typeof asking !== "number" || !(asking > 0)) return null;
  const status = listing.facts?.status;
  if (status && !status.loose && typeof status.value === "string" && NOT_FOR_SALE.test(status.value)) return { notFor: status.value.toLowerCase(), from: "status" };
  // No status line to say so: the price history's last entry (under contract, sold, taken off the market).
  const state = listing.history ? historyState(listing.history) : null;
  if (state === "pending" || state === "sold" || state === "off") return { notFor: state === "pending" ? "under contract" : state === "sold" ? "sold" : "off the market", from: "history" };
  // Find deals' market, only within MARKET_DAYS of its search (the server keeps it only with its seal: analyze.ts).
  const market = listing.market && marketFresh(listing.market, input.asOf) ? listing.market : undefined;
  const dom = listing.facts?.daysOnMarket;
  const pageDays = dom && !dom.loose && typeof dom.value === "number" && Number.isFinite(dom.value) && dom.value >= 0 ? Math.round(dom.value) : null;
  // Days against the zip code's other homes only in the search's own count, on its day (a page's "days on Zillow" is
  // another count on another day); without it, the page's days, against no other homes.
  const searchDays = market?.daysOnMarket ?? null;
  const days = searchDays ?? pageDays;
  const areaDays = searchDays !== null ? (market?.areaDays ?? null) : null;
  const h = listing.history ? historySignals(listing.history, input.asOf) : null;
  // Listings pulled and listed again: the page's, over the past year, where its history speaks for the whole year or has
  // pending sales of its own (RentCast's periods would count those again); else the search's, over the year before this
  // listing, where it found more.
  const pageWhole = !!listing.history && historyCovers(listing.history, input.asOf);
  const useSearch = market?.relisted != null && !(h && h.pendings > 0) && !(pageWhole && h) && market.relisted > (h?.relisted ?? -1);
  const relisted = useSearch ? market!.relisted : h ? h.relisted : null;
  const trend = market?.trend && market.zip ? { zip: market.zip, ...market.trend } : null;
  const listingType = saleType(listing, input.asOf) ?? market?.listingType ?? null;
  // The zip code's statistics, where the analysis read them, are what the days are weighed against (the search's own
  // homes then are not); the home's days are the search's own count where it has one, else the page's. A judgement: a
  // page's "days on Zillow" is another count (it can start again on a relisting, and keeps running through a contract
  // that fell through), close enough to weigh against a month's middle.
  const zipDays = !!input.zipMarket?.days && days !== null;
  const used = [
    ...(!zipDays && areaDays ? ["its days against the other homes for sale in its zip code"] : searchDays !== null ? ["its days on the market"] : []),
    ...(trend ? ["sold prices in its zip code"] : []),
    ...(useSearch ? ["its listing record"] : []),
    // Its sale type only where it changes what is said (long days are the usual thing there).
    ...(!saleType(listing, input.asOf) && (market?.listingType === "New Construction" || market?.listingType === "Short Sale") ? ["its sale type"] : []),
  ];
  const newest = listing.history ? lastAsking(listing.history) : null;
  const current = newest !== null && Math.abs(newest - asking) <= asking * 0.01;
  const cuts = h?.cuts && current && h.cuts.from > asking ? h.cuts : null;
  return {
    signals: {
      asking,
      maxOffer: input.maxOffer,
      daysOnMarket: days,
      listingType,
      areaDays,
      relisted,
      relistedSpan: useSearch ? "before-listing" : "past-year",
      pendings: h ? h.pendings : null,
      cuts,
      value: input.value && input.value.arv > 0 ? input.value : null,
      trend,
      // Why the trend is not known: the search's own reason where it gave one; else it is Find deals' to show.
      trendMissing: market?.trend && !market.zip ? "zip" : (market?.trendMissing ?? "elsewhere"),
      zipMarket: input.zipMarket ?? null,
    },
    fromSearch: market && used.length ? { at: market.at, used } : null,
    fromZip: input.zipMarket ? { zip: input.zipMarket.zip, month: input.zipMarket.month } : null,
  };
}
