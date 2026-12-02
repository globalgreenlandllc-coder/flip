import { marketOfHome, marketParams, type ListingMarket } from "@/lib/listing/listing-market";
import type { ListingContact } from "@/lib/listing/contact";
import type { Heat } from "@/lib/engine/heat";
import type { RepairLevel } from "@/lib/engine/screen";
import { zillowSearchUrl } from "@/lib/finder/zillow-link";
import type { Standing } from "@/lib/engine/deal-line";
import { offerAdvice, type OfferAdvice } from "@/lib/engine/offer-advice";
import type { FoundHome } from "@/lib/data/deal-finder";
import type { ScreenResult } from "@/lib/engine/screen";

/** A home for sale as the map and the list show it. */
export interface MapHome {
  /** The profit its search asked for: goes with its "Full analysis" link (the audit of 2026-12-02, RF-01). */
  target?: number;
  id: string;
  address: string;
  lat: number;
  lng: number;
  price: number;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  listingType: string | null;
  heat: Heat;
  profit: number | null;
  /** Where it stands at the asking price, by the one rule (lib/engine/deal-line.ts screenStanding). Null: not valued. */
  standing: Standing | null;
  maxOffer: number | null;
  /** Where to open, and why (lib/engine/offer-advice.ts); null when the home could not be valued or no price reaches the target. */
  offer?: OfferAdvice | null;
  /** Its zip code's market as the search read it, for its full analysis' link. */
  market?: ListingMarket;
  /** Who listed it (lib/listing/contact.ts). */
  agent?: ListingContact | null;
  office?: ListingContact | null;
  /** What similar homes sold for around it, how sure, and from how many sales. */
  /** `low`, `careful`: the low end of what similar homes sold for, and whether the first look is worked from it (weak comparable sales). */
  value: { point: number; low?: number; careful?: boolean; confidence: string; sales: number } | null;
  /** Why its comparable sales are weak, in a few words each (lib/engine/heat.ts screenLowWords): said where it is "Check the comps". */
  weak?: string[];
  why?: string;
}

/** When something was read, as the person's own clock says it: "Dec 2, 9:14 AM". */
export const readWhen = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

export const HEAT_WORDS: Record<Heat, string> = {
  hot: "Hot",
  check: "Check the comps",
  warm: "Warm",
  cold: "No profit",
  unknown: "Can't value",
};

/** The home on Zillow, found by its address: a link the person follows in their own browser. */
export function zillowHref(address: string): string {
  return zillowSearchUrl(address);
}

/**
 * The full analysis of the home: the address, asking price, size and rooms filled in (lib/listing/prefill.ts,
 * from=finder), the photos looked for on the server by the address. Nothing in the link starts it; the click's
 * note does (lib/finder/hand-off.ts). `repair`: the search's repair, what the analysis is worked on where no photo of the
 * home can be had (lib/finder/no-photos.ts). `target`: the profit the search (the setup) asked for: the analysis is held
 * to it too, never to another figure (the audit of 2026-12-02, RF-01: a $45,000 setup opened an analysis on $60,000).
 */
export function analyzeHref(home: Pick<MapHome, "address" | "price" | "beds" | "baths" | "sqft">, repair?: RepairLevel, market?: ListingMarket, target?: number): string {
  const params = new URLSearchParams({ from: "finder", address: home.address, price: String(Math.round(home.price)) });
  if (home.beds !== null) params.set("beds", String(home.beds));
  if (home.baths !== null) params.set("baths", String(home.baths));
  if (home.sqft !== null) params.set("sqft", String(home.sqft));
  if (repair) params.set("repair", repair);
  if (typeof target === "number" && Number.isFinite(target) && target > 0) params.set("target", String(Math.round(target)));
  // Its zip code's market as this search read it, for where to open in its full analysis (lib/listing/listing-market.ts).
  if (market) for (const [k, v] of Object.entries(marketParams(market))) params.set(k, v);
  return `/app/analyze?${params.toString()}`;
}

/**
 * A home's market as Find deals read it on `at`, the search's day, with the server's seal on it, to carry into its full
 * analysis; none without the seal (the analysis would drop it: lib/listing/market-seal.ts).
 */
export function listingMarketOf(home: Pick<FoundHome, "listing" | "market" | "marketSeal">, at: string): ListingMarket | undefined {
  const market = home.marketSeal ? marketOfHome(home.listing, home.market, at) : undefined;
  return market ? { ...market, seal: home.marketSeal } : undefined;
}

/**
 * Where to open on a home, from its market (what the search read: lib/data/market-signals.ts) and the "Most to pay" of
 * the screen shown (the closer look's, once checked). Null when it could not be valued, or no price reaches the target.
 */
export function adviceFor(home: Pick<FoundHome, "listing" | "market">, screen: Pick<ScreenResult, "maxOffer" | "arv" | "rehab">): OfferAdvice | null {
  if (!home.market || screen.maxOffer === null) return null;
  return offerAdvice({
    asking: home.listing.price,
    maxOffer: screen.maxOffer,
    daysOnMarket: home.listing.daysOnMarket,
    listingType: home.listing.listingType,
    ...home.market,
    // The value and the repair the page shows beside it (the closer look's, once checked).
    value: screen.arv ? { arv: screen.arv.point, repair: screen.rehab.likely } : null,
  });
}
