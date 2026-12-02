import { marketFromParams } from "./listing-market";
import { dedupePhotos, parsePastedListing, type ListingInfo } from "./fetch-listing";
import { hostOf } from "./house";
import { saneFact } from "./listing-facts";
import type { FinderRepair } from "@/lib/engine/types";

/**
 * What the analyzer form can be pre-filled with: from the "flip it" bookmark
 * or the extension's button on a listing page (both hand over the link, the
 * photo links and the first of the page's text in the query string).
 */
export interface Prefill {
  listingUrl?: string;
  photos: string[];
  price?: number;
  beds?: number;
  baths?: number;
  sqft?: number;
  address?: string;
  /** The page as far as it was handed over, read like any other: its facts with their sources. */
  listing: ListingInfo;
  /**
   * From the deal finder: the repair its search expected (repair=light|medium|heavy). Where the home's photos cannot be
   * had, the analysis runs on it (lib/finder/no-photos.ts). Absent: anything else, or a finder link that did not send one.
   */
  repair?: FinderRepair;
  /**
   * From the deal finder: the profit its search asked for (target=45000), the setup's own. The analysis of that home is
   * held to it, as its first look was. Absent: no finder link, or one that sent none (the person's own target then).
   */
  target?: number;
}

const isHttp = (u: string) => /^https?:\/\/\S+$/i.test(u);
/** The button sends 2,000 characters; a query string is not the place for more. */
const MAX_TEXT_CHARS = 4_000;

/** Query string from the bookmark: listing, photos (comma-separated), text (page text), price. From the deal finder: from=finder, address, price, beds, baths, sqft, repair, target. */
export function prefillFromParams(params: Record<string, string | string[] | undefined>, now: Date = new Date()): Prefill | null {
  const one = (k: string) => {
    const v = params[k];
    return Array.isArray(v) ? v[0] : v;
  };
  if (one("from") === "finder") return fromFinder(one, now);
  const given = one("listing");
  const listingUrl = given && given.length <= 2_000 && isHttp(given) ? given : undefined;
  const photos = dedupePhotos((one("photos") ?? "").split(/[,\n\s]+/).map((s) => s.trim()).filter(isHttp)).slice(0, 30);
  const read = parsePastedListing("", (one("text") ?? "").slice(0, MAX_TEXT_CHARS), listingUrl);
  // A price handed over beside the text is the page's own, read by whoever handed it over: it
  // is the listing's price here, in the line and in the facts alike.
  const handed = saneFact("price", { value: Number(one("price")), source: "text" });
  const price = handed ? (handed.value as number) : read.price;
  if (!listingUrl && !photos.length && !price) return null;
  const facts = handed ? { ...read.facts, price: handed } : read.facts;
  const listing: ListingInfo = { ...read, url: listingUrl ?? "", host: listingUrl ? hostOf(listingUrl) : "", fetched: true, price, facts, photos, read: { at: now.toISOString(), via: "button" } };
  return { listingUrl, photos, price, beds: read.beds, baths: read.baths, sqft: read.sqft, address: read.address, listing };
}

/**
 * A home handed over by the deal finder: its address and asking price, and
 * the size and rooms its RentCast listing gives, each held to what a listing
 * fact may be (saneFact). No link and no photos: the server looks for the
 * photos by the address (lib/api/analyze.ts), or the person adds them. The
 * rest (year, lot) the analysis reads from the house's own public record.
 */
function fromFinder(one: (k: string) => string | undefined, now: Date): Prefill | null {
  const address = saneFact("address", { value: (one("address") ?? "").replace(/\s+/g, " ").trim().slice(0, 300), source: "data" });
  const price = saneFact("price", { value: Number(one("price")), source: "data" });
  if (!address || !price) return null;
  const number = (key: "beds" | "baths" | "sqft") => saneFact(key, { value: Number(one(key)), source: "data" }) ?? undefined;
  const [beds, baths, sqft] = [number("beds"), number("baths"), number("sqft")];
  const facts = { address, price, ...(beds ? { beds } : {}), ...(baths ? { baths } : {}), ...(sqft ? { sqft } : {}) };
  const listing: ListingInfo = {
    url: "",
    host: "",
    fetched: true,
    address: address.value as string,
    price: price.value as number,
    beds: beds?.value as number | undefined,
    baths: baths?.value as number | undefined,
    sqft: sqft?.value as number | undefined,
    photos: [],
    facts,
    read: { at: now.toISOString(), via: "finder" },
    // Its zip code's market, as the search read it (lib/listing/listing-market.ts): held to its shape, or none.
    ...((market) => (market ? { market } : {}))(marketFromParams(one)),
  };
  const repair = one("repair");
  // The profit the search asked for: a whole number within what a search may ask (lib/api/deals.ts readSearch), or none.
  const asked = one("target");
  const target = asked !== undefined && /^\d{4,7}$/.test(asked) && Number(asked) >= 1_000 && Number(asked) <= 5_000_000 ? Number(asked) : undefined;
  return { photos: [], price: listing.price, beds: listing.beds, baths: listing.baths, sqft: listing.sqft, address: listing.address, listing, ...(repair === "light" || repair === "medium" || repair === "heavy" ? { repair } : {}), ...(target ? { target } : {}) };
}
