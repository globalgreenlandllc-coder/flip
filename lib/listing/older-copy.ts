/**
 * What the top of a result says when the listing was read from another site's copy of it (2026-11-29).
 *
 * A portal that turns RenoFlip's server away (Zillow, Redfin, Realtor.com, Trulia) is read through the same MLS
 * listing on Estately, found by its address. That copy can be older than the portal's: the first real Zillow listing
 * read this way came through with 1 photo at $545,000 while Zillow showed 13 photos at $525,000, and every room but
 * the front was budgeted unseen. So the result says, before its numbers, which copy it was built on and what that copy
 * held, and how to read the portal's own page instead (the browser button on that page).
 *
 * Nothing here says what the portal shows now: RenoFlip could not read it. Pure: the words, for the view and its tests.
 */
import type { ListingInfo } from "./fetch-listing";
import { plainlyForSale } from "./estately-page";

/** Under this many photos, the copy is said to be thin: most rooms were budgeted without being seen. */
export const FEW_PHOTOS = 5;

const SITE_NAMES: Record<string, string> = {
  "zillow.com": "Zillow",
  "redfin.com": "Redfin",
  "realtor.com": "Realtor.com",
  "trulia.com": "Trulia",
  "estately.com": "Estately",
};

/** A site's name as people say it ("Zillow"), or its address when it is not one of the sites RenoFlip knows. */
export function siteName(host: string): string {
  const bare = host.toLowerCase().replace(/^www\./, "");
  return SITE_NAMES[bare] ?? (bare || "the listing site");
}

const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const photosWord = (n: number) => `${n} photo${n === 1 ? "" : "s"}`;

export interface OlderCopyWords {
  /** The line that leads the note. */
  heading: string;
  /** What happened and what the copy held. */
  body: string;
  /** What to do for the portal's own page. */
  next: string;
  /** Where the copy's asking price was used: what to do if it is out of date (said where the price can be changed). */
  priceHint: string | null;
  /** Thin: fewer than FEW_PHOTOS photos (known only for listings read since the copy's photos were counted). */
  few: boolean;
  /**
   * The copy's own data says it is the listing the home is for sale under now (2026-12-08, lib/listing/estately-page.ts):
   * nothing about it may be out of date, so the note only says where the listing was read, and does not send the
   * person to the browser button for something better.
   */
  current: boolean;
}

/**
 * The note for a listing read from another site's copy, or null when it was read from its own page. `priceUsed`: the
 * asking price the analysis worked with. The copy's price is said as the copy's; it is called the price the analysis
 * used only when it is that price (the person may have typed another, or their browser read another).
 */
export function olderCopyWords(listing: Pick<ListingInfo, "host" | "readFrom" | "read"> | null | undefined, priceUsed?: number | null): OlderCopyWords | null {
  const from = listing?.readFrom;
  if (!from) return null;
  const copy = siteName(from.host);
  const n = typeof from.photos === "number" && from.photos >= 0 ? from.photos : null;
  const few = n !== null && n < FEW_PHOTOS;
  const unseen = few ? ` With ${n === 0 ? "no photos" : `only ${photosWord(n)}`}, the rooms the photos do not show are budgeted without being seen.` : "";
  const button = `RenoFlip's browser button ("Analyze in RenoFlip" from the extension, or the "Send to RenoFlip" bookmark)`;
  // ---- The copy's own data says it is the listing the home is for sale under now (2026-12-08) ----
  // Said as what was so when it was read ("showed", never "shows": a saved deal is opened weeks later), with the
  // status in the copy's own word where it is not plainly for sale ("as pending"), and with the photos that were
  // READ, not the ones the page gave: some may not have come.
  if (from.current) {
    const read = typeof from.read === "number" && from.read >= 0 ? from.read : n;
    const thin = read !== null && read > 0 && read < FEW_PHOTOS;
    const state = !from.status || plainlyForSale(from.status) ? "for sale" : `as ${from.status.toLowerCase()}`;
    const unseenRead = thin ? ` With only ${photosWord(read!)} read, the rooms the photos do not show are budgeted without being seen.` : "";
    const more = thin ? "If you have more photos of the home, add them and run it again." : "";
    if (listing?.read?.via === "finder") {
      return {
        heading: thin ? `Only ${photosWord(read!)} of this listing could be read` : `The photos were read on ${copy}`,
        body: `The deal finder gives no photos, so they were read on ${copy}, found by the home's address${read ? `: ${photosWord(read)}` : ""}. ${copy} showed this listing ${state} when RenoFlip read it.${unseenRead}`,
        next: more,
        priceHint: null,
        few: thin,
        current: true,
      };
    }
    const site = siteName(listing?.host ?? "");
    const price = typeof from.price === "number" && from.price > 0 ? from.price : null;
    const used = typeof priceUsed === "number" && priceUsed > 0 ? Math.round(priceUsed) : null;
    const held = [read ? `${photosWord(read)} read` : null, price !== null ? `an asking price of ${dollars(price)}${used === null || used === Math.round(price) ? "" : ` (this analysis used ${dollars(used)})`}` : null].filter(Boolean);
    return {
      heading: thin ? `Read on ${copy}, where only ${photosWord(read!)} could be read` : `Read on ${copy}: ${site} would not let RenoFlip read its page`,
      body: `${site} would not let RenoFlip read its page, so the same listing was read on ${copy}, found by the home's address. ${copy} showed it ${state} when RenoFlip read it${held.length ? `, with ${held.join(" and ")}` : ""}.${read === 0 ? " None of its photos could be fetched: only the photos you added were read." : ""}${unseenRead}`,
      next: more,
      priceHint: "If the asking price has changed, change Your purchase price below.",
      few: thin,
      current: true,
    };
  }

  if (listing?.read?.via === "finder") {
    // The deal finder's own record gave the price (RentCast); only the photos came from the copy.
    return {
      heading: few ? `${copy}'s copy of this listing had only ${photosWord(n!)}` : `The photos came from ${copy}'s copy of the listing`,
      body: `The deal finder gives no photos, so they were read from ${copy}'s copy of the listing, found by its address${n !== null ? `: ${photosWord(n)}` : ""}. ${copy}'s copy can be older than the listing on Zillow or Redfin.${unseen}`,
      next: `For the listing's own photos, open it on Zillow and press ${button} there.`,
      priceHint: null,
      few,
      current: false,
    };
  }

  const site = siteName(listing?.host ?? "");
  const price = typeof from.price === "number" && from.price > 0 ? from.price : null;
  const used = typeof priceUsed === "number" && priceUsed > 0 ? Math.round(priceUsed) : null;
  // What the copy said of its price, and whether the analysis worked with it.
  const priceTail = price === null ? "" : used === null ? "" : used === Math.round(price) ? ", the asking price this analysis used" : `; this analysis used ${dollars(used)} as the asking price`;
  const held =
    n !== null && price !== null
      ? ` ${copy}'s copy had ${photosWord(n)} and asked ${dollars(price)}${priceTail}.`
      : n !== null
        ? ` ${copy}'s copy had ${photosWord(n)}.`
        : price !== null
          ? ` ${copy}'s copy asked ${dollars(price)}${priceTail}.`
          : "";
  return {
    heading: few ? `Read from ${copy}'s copy, which had only ${photosWord(n!)}: ${site} turned RenoFlip's server away` : `Read from ${copy}'s copy of the listing, not ${site}'s own page`,
    body: `${site} turned RenoFlip's server away, so this was read from ${copy}'s copy of the same MLS listing.${held} ${copy}'s copy can be older than ${site}'s, so its photos and price may not be the listing's latest.${unseen}`,
    next: `To read ${site}'s own page, with all its photos, open the listing on ${site} and press ${button} there.`,
    priceHint: "If the asking price has changed, change Your purchase price below.",
    few,
    current: false,
  };
}
