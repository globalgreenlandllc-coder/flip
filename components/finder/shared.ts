import type { Heat } from "@/lib/engine/heat";
import type { RepairLevel } from "@/lib/engine/screen";
import { zillowSearchUrl } from "@/lib/finder/zillow-link";
import type { Standing } from "@/lib/engine/deal-line";

/** A home for sale as the map and the list show it. */
export interface MapHome {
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
  /** What similar homes sold for around it, how sure, and from how many sales. */
  /** `low`, `careful`: the low end of what similar homes sold for, and whether the first look is worked from it (weak comparable sales). */
  value: { point: number; low?: number; careful?: boolean; confidence: string; sales: number } | null;
  /** Why its comparable sales are weak, in a few words each (lib/engine/heat.ts screenLowWords): said where it is "Check the comps". */
  weak?: string[];
  why?: string;
}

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
 * home can be had (lib/finder/no-photos.ts).
 */
export function analyzeHref(home: Pick<MapHome, "address" | "price" | "beds" | "baths" | "sqft">, repair?: RepairLevel): string {
  const params = new URLSearchParams({ from: "finder", address: home.address, price: String(Math.round(home.price)) });
  if (home.beds !== null) params.set("beds", String(home.beds));
  if (home.baths !== null) params.set("baths", String(home.baths));
  if (home.sqft !== null) params.set("sqft", String(home.sqft));
  if (repair) params.set("repair", repair);
  return `/app/analyze?${params.toString()}`;
}
