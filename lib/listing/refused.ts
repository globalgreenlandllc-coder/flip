/**
 * A listing link its site would not let RenoFlip's server read (2026-12-05). The first real sign-ups pasted Zillow,
 * Homes.com and Redfin links, were told to install the browser button or copy the page, and left without a result;
 * the owner: "users will never set it up". So the run no longer ends there: the link says which house it is, the
 * for-sale records give its price, size and rooms (lib/data/for-sale.ts), and the person is asked one thing, how much
 * work the house needs. The analysis then runs on that choice, as it does for a home from Find deals whose photos
 * could not be had (lib/finder/no-photos.ts), and says no photos were read.
 *
 * Pure: the home as the analysis takes it, and what the form needs to go on.
 */
import { saneFact } from "./listing-facts";
import type { ListingInfo } from "./fetch-listing";

/** What the for-sale records gave of the home (lib/data/rentcast.ts ListingRecord, the part used here). */
export interface ForSaleFound {
  address: string;
  price: number;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
}

/**
 * The home as the analysis takes it: the link kept (so the result says where it started from), the address, and what
 * the for-sale records gave, each held to what a listing fact may be. No photos. `record` null: the records had no
 * listing at that address, and the form asks for the price. `known`: what the person's own browser had read of the
 * page (without photos), which is kept and comes before the records: it is the listing's own.
 */
export function refusedHome(o: { url: string; host: string; address: string; record: ForSaleFound | null; now: Date; known?: ListingInfo | null }): ListingInfo {
  const known = o.known ?? null;
  // Which house: the records' own writing of the address first. It is the same home (lib/data/for-sale.ts isThatHome),
  // it has the ZIP code a link may lack, and it says where the street ends and the city begins, which a link's words
  // run together. Then what the person's browser read; then the link's words.
  const said = (o.record?.address ?? known?.address ?? o.address).replace(/\s+/g, " ").trim().slice(0, 300);
  const address = said ? saneFact("address", { value: said, source: "data" }) : null;
  const number = (key: "price" | "beds" | "baths" | "sqft", value: number | null | undefined) => (typeof value === "number" ? (saneFact(key, { value, source: "data" }) ?? undefined) : undefined);
  const [price, beds, baths, sqft] = [number("price", o.record?.price), number("beds", o.record?.beds), number("baths", o.record?.baths), number("sqft", o.record?.sqft)];
  const found = { ...(address ? { address } : {}), ...(price ? { price } : {}), ...(beds ? { beds } : {}), ...(baths ? { baths } : {}), ...(sqft ? { sqft } : {}) };
  return {
    ...(known ?? {}),
    url: o.url,
    host: o.host,
    fetched: false,
    note: `${o.host} would not let RenoFlip read this page.`,
    ...(address ? { address: address.value as string } : {}),
    ...(known?.price ?? price?.value ? { price: (known?.price ?? price?.value) as number } : {}),
    ...(known?.beds ?? beds?.value ? { beds: (known?.beds ?? beds?.value) as number } : {}),
    ...(known?.baths ?? baths?.value ? { baths: (known?.baths ?? baths?.value) as number } : {}),
    ...(known?.sqft ?? sqft?.value ? { sqft: (known?.sqft ?? sqft?.value) as number } : {}),
    photos: [],
    // What the page itself said (read by the person's browser) stands over what the records say; the address is the
    // records' own where they had the home (above).
    facts: { ...found, ...(known?.facts ?? {}), ...(o.record && address ? { address } : {}) },
    read: { at: o.now.toISOString(), via: "records", ...(known?.read ? { with: [known.read.via, ...(known.read.with ?? [])].filter((v, i, all) => v !== "records" && all.indexOf(v) === i) } : {}) },
  };
}

/**
 * Is this a whole address: a street, then a state and its ZIP code at the end? The house's records and the sold prices
 * near it are looked up by it. A Homes.com link gives no ZIP code; where the for-sale records did not have the home
 * either, the form asks the person to finish the address. (A ZIP code alone, or a city with one, is not a house.)
 */
export const wholeAddress = (address: string | null | undefined): boolean => /^\s*\S+\s+\S.*[\s,]+[A-Za-z]{2}[\s,]+\d{5}(?:-\d{4})?\s*$/.test(address ?? "");

/** A typed address in one form: "…, ST 12345", however the person put the commas before the state. */
export const tidyAddress = (address: string): string =>
  address.replace(/\s+/g, " ").trim().replace(/[\s,]+([A-Za-z]{2})[\s,]+(\d{5}(?:-\d{4})?)$/, (_all, state: string, zip: string) => `, ${state.toUpperCase()} ${zip}`);

/**
 * Is this address written the same way as that one: the same words and the same commas, whatever the case and the
 * spacing? Used to tell whether a home's listing was already looked for by this very address (lib/api/analyze.ts).
 * The commas count: a listing's page is found by the street, the city, the state and the ZIP code each in its place
 * (lib/listing/resolve.ts), so "12 Oak Ave Tacoma, WA 98402", which does not say where the street ends, is another
 * writing than "12 Oak Ave, Tacoma, WA 98402", and so is the address without its ZIP code.
 */
export const sameWriting = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const written = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/\s+/g, " ").replace(/\s*,\s*/g, ", ").trim();
  return written(a) !== "" && written(a) === written(b);
};

/** Is this a home found in the records after its site refused the link? */
export const isRefusedHome = (listing: Pick<ListingInfo, "read"> | null | undefined): boolean => listing?.read?.via === "records";

/** Why no photos were read for it, as the result says it. */
export const refusedWhy = (host: string): string => `${host || "The listing site"} would not let RenoFlip read the listing's page, so no photos were read.`;
