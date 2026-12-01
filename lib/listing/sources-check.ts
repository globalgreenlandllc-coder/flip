/**
 * Admin → Listing sources: asks each candidate site (lib/listing/sources.ts SOURCE_SITES) for one home, from this
 * server, one site after another, and says what each answered. Step 1 of the owner's "Test, then add" (2026-11-30):
 * nothing an analysis does changes; nothing is kept (no cache, no database).
 *
 * The limits, each site: its robots.txt once (5 s), then at most two pages (10 s each) and MAX_REQUESTS requests in
 * all, redirects counted. Every address asked, the first and each hop of a redirect alike, is checked here before it is
 * asked: https, the site's own host, no port of its own (sources.ts onSite), and a path its robots.txt does not
 * disallow for every reader. So the fetch never follows a redirect by itself (redirect "manual"): a hop to another
 * site, to plain http or to a disallowed path ends that site's try, said in a word. The whole check: 45 s; a site not
 * reached by then is said to be so. The fetch is passed in: the app's safe fetch (public internet only, size cap), a
 * stand-in in tests.
 */
import type { SafeFetchOptions, SafeResponse } from "../net/safe-fetch";
import { parseFetchedListing } from "./fetch-listing";
import { notThisHome } from "./same-home";
import { SOURCE_SITES, linkIsThisStreet, listingLinks, looksBlocked, onSite, robotsAllows, robotsRules, type RobotsRule, type SourceHome, type SourceRow, type SourceSite } from "./sources";

export type SourceFetch = (url: string, options?: SafeFetchOptions) => Promise<SafeResponse>;

export const CHECK_MS = 45_000;
export const PAGE_MS = 10_000;
export const ROBOTS_MS = 5_000;
/** Pages read for one site: a list page and a listing. */
export const MAX_PAGES = 2;
/** Requests to one site besides its robots.txt, each hop of a redirect counted. */
export const MAX_REQUESTS = 4;
/** Hops followed for one page, or for robots.txt. */
export const MAX_HOPS = 2;
const MAX_PAGE_BYTES = 4_000_000;
const MAX_ROBOTS_BYTES = 500_000;
// The same reader the app's listing reads use (lib/listing/read-listing.ts).
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36";

export interface CheckDeps {
  fetch: SourceFetch;
  now?: () => number;
  /** The sites asked: all of them unless a test says otherwise. */
  sites?: SourceSite[];
  totalMs?: number;
}

type Robots = { ok: true; rules: RobotsRule[] } | { ok: false; why: string };
type Miss = { verdict: SourceRow["verdict"]; why: string };

const isRedirect = (res: SafeResponse) => res.status >= 300 && res.status < 400;
const kind = (err: unknown) => (err instanceof Error && err.name === "TimeoutError" ? "took too long to answer" : "could not be reached");
/** Where an address that is not on the site points, in a few words. */
function elsewhere(raw: string | undefined): string {
  if (!raw) return "an address it did not give whole";
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return `a plain ${u.protocol.replace(":", "")} address`;
    if (u.port) return `another port (${u.port})`;
    return u.hostname;
  } catch {
    return "an address it did not give whole";
  }
}

export async function checkSources(home: SourceHome, deps: CheckDeps): Promise<SourceRow[]> {
  const now = deps.now ?? (() => Date.now());
  const began = now();
  const total = deps.totalMs ?? CHECK_MS;
  const left = () => total - (now() - began);
  const rows: SourceRow[] = [];
  for (const site of deps.sites ?? SOURCE_SITES) {
    const start = now();
    const row: SourceRow = { id: site.id, label: site.label, host: site.host, method: site.method, verdict: "failed", why: "", tried: null, status: null, photos: 0, pageAddress: null, requests: 0, ms: 0 };
    rows.push(row);
    const done = (verdict: SourceRow["verdict"], why: string) => {
      row.verdict = verdict;
      row.why = why;
      row.ms = Math.max(0, Math.round(now() - start));
    };
    if (site.find.kind === "none") {
      done("no-way", site.find.why);
      continue;
    }
    if (site.find.kind === "mls" && !home.mls) {
      done("needs-mls", "Its links are made from the MLS number: add it to the form");
      continue;
    }
    if (left() < 2_000) {
      done("out-of-time", "The check's 45 seconds ran out before this site");
      continue;
    }
    try {
      await trySite(site, home, row, deps.fetch, left, done);
    } catch (err) {
      console.error("[sources] a site's try failed", site.id, err instanceof Error ? err.name : err);
      done("failed", "It could not be read");
    }
  }
  return rows;
}

async function trySite(site: SourceSite, home: SourceHome, row: SourceRow, fetch: SourceFetch, left: () => number, done: (v: SourceRow["verdict"], why: string) => void) {
  const robots = await readRobots(site.host, fetch, left);
  if (!robots.ok) return done("robots", robots.why);
  let pages = 0;

  /** One page of this site, its redirects followed here, each hop checked; or why not. The row keeps the last address asked. */
  const page = async (first: string): Promise<{ url: string; html: string } | Miss> => {
    if (pages >= MAX_PAGES) return { verdict: "failed", why: "Two pages were read without finding the listing" };
    pages++;
    let current = first;
    for (let hop = 0; ; hop++) {
      const url = onSite(current, site.host);
      if (!url) return { verdict: "failed", why: hop ? `It sent the reader to another site (${elsewhere(current)}), so it was not followed` : "A link led off the site, so it was not followed" };
      row.tried = url.toString();
      if (!robotsAllows(robots.rules, `${url.pathname}${url.search}`)) return { verdict: "robots", why: hop ? `It sent the reader to ${url.pathname}, which its robots.txt asks readers not to open` : `Its robots.txt asks readers not to open ${url.pathname}` };
      if (row.requests >= MAX_REQUESTS) return { verdict: "failed", why: `${MAX_REQUESTS} requests were made without finding the listing` };
      if (left() < 2_000) return { verdict: "out-of-time", why: "The check's 45 seconds ran out" };
      row.requests++;
      let res: SafeResponse;
      try {
        res = await fetch(url.toString(), { headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml" }, timeoutMs: Math.min(PAGE_MS, left()), maxBytes: MAX_PAGE_BYTES, redirect: "manual" });
      } catch (err) {
        return { verdict: "failed", why: `It ${kind(err)}` };
      }
      row.status = res.status;
      if (isRedirect(res)) {
        if (!res.location) return { verdict: "failed", why: `It answered ${res.status} without saying where to` };
        if (hop >= MAX_HOPS) return { verdict: "failed", why: "It redirected too many times" };
        current = res.location;
        continue;
      }
      const html = res.body.toString("utf8");
      if (looksBlocked(res.status, html)) return { verdict: "blocked", why: res.status === 200 ? "It showed a check page instead of the listing" : `It turned the server away (${res.status})` };
      if (res.status === 404 || res.status === 410) return { verdict: "not-found", why: `There is no such page there (${res.status})` };
      if (!res.ok) return { verdict: "failed", why: `It answered ${res.status}` };
      return { url: url.toString(), html };
    }
  };

  /** A page that should be the listing: is it this home's, with photos? */
  const judge = (url: string, html: string) => {
    const info = parseFetchedListing(url, html);
    row.photos = info.photos.length;
    row.pageAddress = info.address ?? null;
    if (!info.fetched) return done("blocked", "It showed a check page instead of the listing");
    const other = notThisHome({ address: home.address, price: home.price ?? undefined }, info);
    if (other) return done("not-this-home", `The page found is not this home: ${other}`);
    if (info.photos.length === 0) return done("no-photos", "The listing was found, but no photos could be read from its page");
    done("works", `The listing was read: ${info.photos.length} photo${info.photos.length === 1 ? "" : "s"}`);
  };

  const find = site.find;
  if (find.kind === "none") return done("no-way", find.why);
  if (find.kind === "direct") {
    let last: Miss = { verdict: "not-found", why: "No page for this address" };
    for (const url of find.urls(home).slice(0, 2)) {
      const got = await page(url);
      if ("html" in got) return judge(got.url, got.html);
      last = got;
      // Only a page that is not there is worth a second spelling of the address.
      if (got.verdict !== "not-found") break;
    }
    return done(last.verdict, last.why);
  }
  if (find.kind === "mls") {
    const got = await page(find.url(home, home.mls!));
    return "html" in got ? judge(got.url, got.html) : done(got.verdict, got.why);
  }
  // A list page, then the listing whose link names this street.
  const list = await page(find.list(home));
  if (!("html" in list)) return done(list.verdict, find.verified || list.verdict !== "not-found" ? list.why : `${list.why}: RenoFlip's guess at its list page's address was wrong`);
  const links = listingLinks(list.html, list.url, site.host, find.detail);
  const mine = links.find((l) => linkIsThisStreet(l.street, home));
  if (!mine) return done("not-found", links.length ? `Its list for ${home.zip} has ${links.length} listing link${links.length === 1 ? "" : "s"}, none for this street` : `Its list page for ${home.zip} has no listing links RenoFlip can read`);
  const detail = await page(mine.url);
  return "html" in detail ? judge(detail.url, detail.html) : done(detail.verdict, detail.why);
}

/**
 * The site's robots.txt rules for every reader. Its redirects are followed here, on the same site only (https, its host,
 * no port): one that leads anywhere else makes it unreadable. Not there (4xx): no rules. Unreadable (5xx, 429, no
 * answer, another site): stop.
 */
async function readRobots(host: string, fetch: SourceFetch, left: () => number): Promise<Robots> {
  let current = `https://${host}/robots.txt`;
  for (let hop = 0; ; hop++) {
    if (left() < 2_000) return { ok: false, why: "The check's 45 seconds ran out" };
    const url = onSite(current, host);
    if (!url) return { ok: false, why: `Its robots.txt sent the reader to another site (${elsewhere(current)}), so it could not be read and nothing else was asked` };
    let res: SafeResponse;
    try {
      res = await fetch(url.toString(), { headers: { "user-agent": UA, accept: "text/plain" }, timeoutMs: Math.min(ROBOTS_MS, left()), maxBytes: MAX_ROBOTS_BYTES, redirect: "manual" });
    } catch (err) {
      return { ok: false, why: `Its robots.txt ${kind(err)}, so nothing else was asked` };
    }
    if (isRedirect(res)) {
      if (!res.location || hop >= MAX_HOPS) return { ok: false, why: `Its robots.txt could not be read (${res.status}), so nothing else was asked` };
      current = res.location;
      continue;
    }
    if (res.ok) return { ok: true, rules: robotsRules(res.body.toString("utf8")) };
    if (res.status >= 400 && res.status < 500 && res.status !== 429) return { ok: true, rules: [] };
    return { ok: false, why: `Its robots.txt could not be read (${res.status}), so nothing else was asked` };
  }
}
