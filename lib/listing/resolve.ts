import { addressFromUrl, type ListingInfo } from "./fetch-listing";
import { fetchListingPage } from "./read-listing";
import { estatelyPage } from "./estately-page";
import { sameAddress } from "./address";

/**
 * When a portal blocks the server (Zillow, Redfin, Realtor, Trulia), find the
 * same MLS listing on a site that serves it. Estately keys its listing pages
 * by address, so the pasted link's address is enough.
 */

const ABBREV: [RegExp, string][] = [
  [/\bstreet\b/g, "st"], [/\bavenue\b/g, "ave"], [/\bcourt\b/g, "ct"], [/\bdrive\b/g, "dr"], [/\broad\b/g, "rd"],
  [/\blane\b/g, "ln"], [/\bplace\b/g, "pl"], [/\bboulevard\b/g, "blvd"], [/\bcircle\b/g, "cir"], [/\bterrace\b/g, "ter"],
  [/\bhighway\b/g, "hwy"], [/\bparkway\b/g, "pkwy"], [/\btrail\b/g, "trl"], [/\bway\b/g, "way"],
];
const EXPAND: [RegExp, string][] = ABBREV.map(([re, short]) => [new RegExp(`\\b${short}\\b`, "g"), re.source.replace(/\\b/g, "")]);

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/**
 * A city's name written the other way: the for-sale records write "Saint Petersburg" where Estately's links say
 * "st-petersburg" (seen 2026-12-08: all three homes tried there were missed for it).
 */
const CITY_WORDS: [RegExp, string][] = [
  [/\bsaint\b/g, "st"], [/\bst\b/g, "saint"], [/\bmount\b/g, "mt"], [/\bmt\b/g, "mount"], [/\bfort\b/g, "ft"], [/\bft\b/g, "fort"],
];
/** The links tried for one address: each is one request, and a link that is not there answers at once. */
export const MAX_CANDIDATES = 6;

/**
 * "8208 243rd Street Ct E, Graham, WA 98338" -> candidate Estately URLs, most likely first: the street as written,
 * with its kind shortened, with its kind in full; then the same with the city's name written the other way.
 */
export function estatelyCandidates(address: string): string[] {
  const m = address.match(/^\s*(.+?),\s*([^,]+?),\s*([A-Z]{2})\s*(\d{5})\s*$/i);
  if (!m) return [];
  const [, street, city, st, zip] = m;
  const streets = new Set<string>();
  const base = street.toLowerCase();
  streets.add(base);
  streets.add(ABBREV.reduce((acc, [re, short]) => acc.replace(re, short), base));
  streets.add(EXPAND.reduce((acc, [re, long]) => acc.replace(re, long), base));
  const cities = new Set<string>([city.toLowerCase().replace(/\./g, "")]);
  for (const [re, other] of CITY_WORDS) cities.add(city.toLowerCase().replace(/\./g, "").replace(re, other));
  const out = new Set<string>();
  for (const c of cities) for (const v of streets) out.add(`https://www.estately.com/listings/info/${slug(v)}-${slug(c)}-${st.toLowerCase()}-${zip}`);
  return [...out].slice(0, MAX_CANDIDATES);
}

export interface ResolvedListing extends ListingInfo {
  /** `current`: the page's own data says it is the listing the home is for sale under now; `status`: in its own word. */
  readFrom: { host: string; url: string; reason: string; current?: boolean; status?: string };
}

/** One page asked for: the listing read from it, and the page itself when one came (lib/listing/read-listing.ts). */
export type PageReader = (url: string, timeoutMs: number) => Promise<{ info: ListingInfo; html: string | null }>;

/** How long one page may take to answer. */
const PAGE_MS = 10_000;
/** How long all the pages of one look may take together: no page is asked for once it has passed. */
export const RESOLVE_MS = 14_000;

/**
 * Try the alternates; the first page with photos for the same zip wins. Its address is the page's own, or none when
 * the page does not say it: what an address the page does not give means is the caller's to decide.
 *
 * Never an EARLIER listing of the address (2026-12-08). A home bought, renovated and put up for sale again has two
 * pages on Estately, and the address alone leads to the first: the sold one, with the photos from before the work
 * (this is how the owner's first real Zillow listing came through as 1 photo at another price on 2026-11-29). A page
 * whose own data says it was sold or is off the market (lib/listing/estately-page.ts) is not the answer; the listing
 * the home is for sale under now is looked for among the pages it names, and when none of them is one, nothing is
 * found.
 *
 * Only a listing's own page, for this house, that says it is the listing now (2026-12-08): the page must carry its
 * data; the data must say which house it is, and that must be this one (the same number, street and zip code); and
 * its status must be one known to mean the home's listing now (a word not known here is not taken, and is written to
 * the log). Asked for a home it does not have, Estately has answered with another kind of page under the same link,
 * whose photos and address were a nearby home's.
 */
export function createResolver(deps: { fetchPage: PageReader; now?: () => number }) {
  const now = deps.now ?? (() => Date.now());
  return async function resolveByAddress(address: string, blockedHost: string): Promise<ResolvedListing | null> {
    const zip = address.match(/(\d{5})\s*$/)?.[1];
    const began = now();
    const left = () => RESOLVE_MS - (now() - began);
    const asked = new Set<string>();
    /** The page at this web address, when it is a listing's page for this zip code: the listing, and what its data says of itself. */
    const read = async (url: string) => {
      if (asked.has(url) || left() <= 0) return null;
      asked.add(url);
      const { info, html } = await deps.fetchPage(url, Math.min(PAGE_MS, left()));
      if (!info.fetched) return null;
      if (zip && !(info.title ?? "").includes(zip) && !(info.address ?? "").includes(zip)) return null;
      // A listing's page carries its own data. A page without it is another kind of page (the area's, shown where a
      // listing is gone), and its photos are other homes'.
      const data = html ? estatelyPage(html) : null;
      if (!data) return null;
      // Which house it is: the data's own word, and only that. An address read off the page's text can be a nearby
      // home's, so a page whose data does not give its address whole is not taken; nor is one for another number,
      // another zip code, or another street at the same number.
      if (!data.address || sameAddress(address, data.address) !== "same") return null;
      // Its photos: the data's own, never topped up from the page's tags (a listing with few photos is followed, on
      // its page, by other listings' cards).
      const own = new Set(data.photos);
      const facts = { ...info.facts, address: { value: data.address, source: "data" as const } };
      return { info: { ...info, address: data.address, facts, ...(data.price ? { price: data.price } : {}), photos: info.photos.filter((u) => own.has(u)) }, data };
    };
    /** A page is the answer only when its data says it is the home's listing now, and it has photos. */
    const answer = (page: NonNullable<Awaited<ReturnType<typeof read>>>, url: string): ResolvedListing | null => {
      if (page.data.current === null) console.warn("[resolve] a listing page whose status is not one known here was not taken", { status: page.data.status });
      return page.data.current === true && page.info.photos.length > 0 ? found(page.info, url, page.data.status) : null;
    };
    const found = (info: ListingInfo, url: string, status: string | null): ResolvedListing => ({
      ...info,
      readFrom: { host: "estately.com", url, reason: `${blockedHost} blocked the server, so the same MLS listing was read from Estately.`, current: true, ...(status ? { status } : {}) },
    });
    for (const url of estatelyCandidates(address)) {
      const page = await read(url);
      if (!page) continue;
      if (page.data.current === false) {
        for (const path of page.data.others) {
          const otherUrl = `https://www.estately.com${path}`;
          const other = await read(otherUrl);
          const now = other ? answer(other, otherUrl) : null;
          if (now) return now;
        }
        // The address written another way may be the listing now (two agents, two ways to write a street).
        continue;
      }
      const now = answer(page, url);
      if (now) return now;
    }
    return null;
  };
}

/** The look as the app makes it: pages read by RenoFlip's own server. */
export const resolveByAddress = createResolver({ fetchPage: fetchListingPage });

/** Address for a blocked link: from the page if we got one, else from the URL. */
export function addressForBlocked(listing: ListingInfo): string | undefined {
  return listing.address ?? addressFromUrl(listing.url);
}
