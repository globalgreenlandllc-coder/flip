import { addressFromUrl, parseFetchedListing, type ListingInfo } from "@/lib/listing/fetch-listing";
import { scanTags } from "@/lib/listing/html";
import { sameAddress } from "@/lib/listing/address";
import { notThisHome } from "@/lib/listing/same-home";
import { zpidFromUrl } from "@/lib/listing/page-gallery";
import { zillowSearchUrl } from "./zillow-link";

export { zillowSearchUrl };

/**
 * A deal finder home's Zillow page, read through the person's own browser (2026-11-30, the owner's "Full analysis
 * never stops": "when click to full analyze should automatically go this link to analyse with no extra step to
 * paste"). Zillow turns RenoFlip's server away but serves the person's browser, and the RenoFlip browser button
 * (extension/background.js) fetches a page there for the app. The finder knows only the home's address, so:
 *
 *   1. Zillow's own search for the address (zillowSearchUrl). For one address it usually opens the home's own page:
 *      a page whose canonical link is a home's (".../homedetails/…/<zpid>_zpid/"), read for that home alone.
 *   2. Otherwise it is a search page: the home's link is looked for among the links it holds, by the address the link
 *      itself spells (".../homedetails/4803-College-Ave-Everett-WA-98203/…"), and that page is read through the
 *      browser in turn.
 *
 * Either page is used only when it says itself that it is this home, at about this price (lib/listing/same-home.ts,
 * the same rule as a page found on Estately by the server), and has photos. Everything is bounded by one budget of
 * time (READ_BUDGET_MS in all); what does not come in time, or does not check out, is said in a short reason, and the
 * analysis goes on without it (the server's own search, then the repair choice). Nothing here costs an analysis.
 */

/** The whole read, both pages: past this the analysis goes on without it. */
export const READ_BUDGET_MS = 15_000;
/** Links on a search page looked at. */
const MAX_LINKS = 200;

const HOME_PATH = /\/homedetails\/[A-Za-z0-9%._~'-]+\/\d{1,15}_zpid\/?/;

/** A home's page link, as a whole https link on www.zillow.com, or null when the text is not one. */
function homeLink(raw: string): string | null {
  const path = raw.match(HOME_PATH)?.[0];
  if (!path) return null;
  return `https://www.zillow.com${path.endsWith("/") ? path : `${path}/`}`;
}

/** The page's own canonical link, when it is a home's page: the home the page is about. */
export function canonicalHome(html: string): string | null {
  for (const tag of scanTags(html.slice(0, 400_000), ["link", "meta"], 400)) {
    const rel = (tag.attrs.get("rel") ?? "").toLowerCase();
    const property = (tag.attrs.get("property") ?? "").toLowerCase();
    const href = rel === "canonical" ? tag.attrs.get("href") : property === "og:url" ? tag.attrs.get("content") : undefined;
    const link = href ? homeLink(href) : null;
    if (link) return link;
  }
  return null;
}

/**
 * The links to homes' pages a search page holds (in its tags and in its data, where they are written with escaped
 * slashes), each once, in the order they come.
 */
export function homeLinks(html: string): string[] {
  const text = html.slice(0, 4_000_000).replace(/\\u002[Ff]/g, "/").replace(/\\\//g, "/");
  const out: string[] = [];
  const re = new RegExp(HOME_PATH.source, "g");
  for (let m = re.exec(text); m && out.length < MAX_LINKS; m = re.exec(text)) {
    const link = homeLink(m[0]);
    if (link && !out.includes(link)) out.push(link);
  }
  return out;
}

/** Home pages tried from one search page, at most: near twins (units, the same number on N and S) are few. */
export const MAX_TRIES = 3;

/**
 * The links among a search page's that spell this home's address (its number, the first word of its street, its zip),
 * the likeliest first: those whose address also passes the rest of the same-home rule (the unit, the directions, the
 * street type: same-home.ts) before those that do not, each group in the page's order. A link's address is read from
 * the link itself, which is not always cut where its city begins, so none is left out on the rest of the rule alone:
 * each page tried is checked again on its own address.
 */
export function linksForHome(html: string, address: string): string[] {
  const spelled = homeLinks(html).filter((link) => sameAddress(address, addressFromUrl(link)) === "same");
  const close = spelled.filter((link) => notThisHome({ address }, { address: addressFromUrl(link) }) === null);
  return [...close, ...spelled.filter((link) => !close.includes(link))];
}

/** The likeliest of them, or null. */
export function linkForHome(html: string, address: string): string | null {
  return linksForHome(html, address)[0] ?? null;
}

export type ZillowRead = { listing: ListingInfo } | { why: string };

/** What the browser button gave for a page: its HTML, or nothing. */
export type PageFetch = (url: string, timeoutMs: number) => Promise<{ ok: boolean; html?: string } | null>;

/** A home's page as read: used when it is this home's, with photos; else why not. */
function asHome(link: string, html: string, home: { address: string; price?: number }, now: Date): ZillowRead {
  const page = parseFetchedListing(link, html);
  if (!page.fetched) return { why: "Zillow showed your browser a check page instead of the listing" };
  const why = notThisHome(home, page);
  if (why) return { why: `the page Zillow showed is not this home: ${why}` };
  if (page.photos.length === 0) return { why: "the home's page on Zillow showed no photos" };
  return { listing: { ...page, url: link, read: { at: now.toISOString(), via: "browser" } } };
}

/**
 * Read a deal finder home's Zillow page through the person's browser: its photos, its price and its facts, as a
 * listing the analysis form takes (lib/listing/form.ts browserRead). `fetchPage` is the browser button
 * (lib/listing/extension.ts fetchViaExtension); `clock` gives the time in milliseconds.
 */
export async function readZillowByAddress(home: { address: string; price?: number }, fetchPage: PageFetch, opts: { budgetMs?: number; clock?: () => number } = {}): Promise<ZillowRead> {
  const clock = opts.clock ?? Date.now;
  const began = clock();
  const budget = opts.budgetMs ?? READ_BUDGET_MS;
  const left = () => budget - (clock() - began);
  /** A page's HTML, or why there is none: no answer in time (or none at all), or Zillow turned the browser away. */
  const read = async (url: string): Promise<string | { why: string }> => {
    const late = { why: "Zillow did not answer your browser in time" };
    const ms = left();
    if (ms < 500) return late;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((done) => {
      timer = setTimeout(() => done(null), ms);
    });
    const answer = await Promise.race([fetchPage(url, ms).catch(() => null), timeout]).finally(() => clearTimeout(timer));
    if (!answer) return late;
    return answer.ok && typeof answer.html === "string" && answer.html.length > 0 ? answer.html : { why: "Zillow turned your browser away" };
  };

  const search = zillowSearchUrl(home.address);
  const first = await read(search);
  if (typeof first !== "string") return first;
  // The search opened the home's own page.
  const own = canonicalHome(first);
  if (own) return asHome(own, first, home, new Date(clock()));
  // A search page: the home's own link among its results, and that page; where near twins match the address, the
  // likeliest first, each page checked on its own address, until one is this home's (MAX_TRIES, within the budget).
  const links = linksForHome(first, home.address).slice(0, MAX_TRIES);
  if (links.length === 0) return { why: "Zillow's search did not show this home" };
  let last: ZillowRead = { why: "Zillow's search did not show this home" };
  for (const link of links) {
    const page = await read(link);
    // No answer, or turned away: the next page would fare no better within what is left of the time.
    if (typeof page !== "string") return page;
    const theirs = canonicalHome(page);
    // A page that says it is another home than the link it was asked for is not used.
    if (theirs && zpidFromUrl(theirs) !== zpidFromUrl(link)) {
      last = { why: "the page Zillow showed is another home's" };
      continue;
    }
    const got = asHome(link, page, home, new Date(clock()));
    if ("listing" in got) return got;
    last = got;
  }
  return last;
}
