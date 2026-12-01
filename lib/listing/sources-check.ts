/**
 * Admin → Listing sources: asks each candidate site (lib/listing/sources.ts SOURCE_SITES) for one home, from this
 * server, one site after another, and says what each answered. Step 1 of the owner's "Test, then add" (2026-11-30):
 * nothing an analysis does changes; nothing is kept (no cache, no database).
 *
 * The limits, each site: its robots.txt once (5 s), then at most two page requests (10 s each), never a path its
 * robots.txt disallows for every reader, never a host but its own (a link found on its page is followed only when it is
 * on the same host; a redirect elsewhere ends that site's try). The whole check: 45 s; a site not reached by then is
 * said to be so. The fetch is passed in: the app's safe fetch (public internet only, size cap), a stand-in in tests.
 */
import type { SafeFetchOptions, SafeResponse } from "../net/safe-fetch";
import { parseFetchedListing } from "./fetch-listing";
import { notThisHome } from "./same-home";
import { SOURCE_SITES, linkIsThisStreet, listingLinks, looksBlocked, robotsAllows, robotsRules, type RobotsRule, type SourceHome, type SourceRow, type SourceSite } from "./sources";

export type SourceFetch = (url: string, options?: SafeFetchOptions) => Promise<SafeResponse>;

export const CHECK_MS = 45_000;
export const PAGE_MS = 10_000;
export const ROBOTS_MS = 5_000;
export const MAX_PAGES = 2;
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

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
};
const pathOf = (url: string) => {
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
};
const kind = (err: unknown) => (err instanceof Error && err.name === "TimeoutError" ? "took too long to answer" : "could not be reached");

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

  /** One page of this site, or why not; the row keeps the last address asked and its status. */
  const page = async (url: string): Promise<{ res: SafeResponse; html: string } | { verdict: SourceRow["verdict"]; why: string }> => {
    if (hostOf(url) !== site.host) return { verdict: "failed", why: "A link led off the site, so it was not followed" };
    row.tried = url;
    if (!robotsAllows(robots.rules, pathOf(url))) return { verdict: "robots", why: `Its robots.txt asks readers not to open ${new URL(url).pathname}` };
    if (row.requests >= 2) return { verdict: "failed", why: "Two pages were read without finding the listing" };
    if (left() < 2_000) return { verdict: "out-of-time", why: "The check's 45 seconds ran out" };
    row.requests++;
    let res: SafeResponse;
    try {
      res = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml" }, timeoutMs: Math.min(PAGE_MS, left()), maxBytes: MAX_PAGE_BYTES, maxRedirects: 3 });
    } catch (err) {
      return { verdict: "failed", why: `It ${kind(err)}` };
    }
    row.status = res.status;
    if (hostOf(res.url) !== site.host) return { verdict: "failed", why: `It sent the reader to another site (${hostOf(res.url) || "unknown"})` };
    const html = res.body.toString("utf8");
    if (looksBlocked(res.status, html)) return { verdict: "blocked", why: res.status === 200 ? "It showed a check page instead of the listing" : `It turned the server away (${res.status})` };
    if (res.status === 404 || res.status === 410) return { verdict: "not-found", why: `There is no such page there (${res.status})` };
    if (!res.ok) return { verdict: "failed", why: `It answered ${res.status}` };
    return { res, html };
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
    let last: { verdict: SourceRow["verdict"]; why: string } = { verdict: "not-found", why: "No page for this address" };
    for (const url of find.urls(home).slice(0, 2)) {
      const got = await page(url);
      if ("html" in got) return judge(url, got.html);
      last = got;
      // Only a page that is not there is worth a second spelling of the address.
      if (got.verdict !== "not-found") break;
    }
    return done(last.verdict, last.why);
  }
  if (find.kind === "mls") {
    const url = find.url(home, home.mls!);
    const got = await page(url);
    return "html" in got ? judge(url, got.html) : done(got.verdict, got.why);
  }
  // A list page, then the listing whose link names this street.
  const listUrl = find.list(home);
  const list = await page(listUrl);
  if (!("html" in list)) return done(list.verdict, find.verified || list.verdict !== "not-found" ? list.why : `${list.why}: RenoFlip's guess at its list page's address was wrong`);
  const links = listingLinks(list.html, list.res.url, site.host, find.detail);
  const mine = links.find((l) => linkIsThisStreet(l.street, home));
  if (!mine) return done("not-found", links.length ? `Its list for ${home.zip} has ${links.length} listing link${links.length === 1 ? "" : "s"}, none for this street` : `Its list page for ${home.zip} has no listing links RenoFlip can read`);
  const detail = await page(mine.url);
  return "html" in detail ? judge(mine.url, detail.html) : done(detail.verdict, detail.why);
}

/** The site's robots.txt rules for every reader. Not there (4xx): no rules. Unreadable (5xx, 429, no answer): stop. */
async function readRobots(host: string, fetch: SourceFetch, left: () => number): Promise<Robots> {
  if (left() < 2_000) return { ok: false, why: "The check's 45 seconds ran out" };
  try {
    const res = await fetch(`https://${host}/robots.txt`, { headers: { "user-agent": UA, accept: "text/plain" }, timeoutMs: Math.min(ROBOTS_MS, left()), maxBytes: MAX_ROBOTS_BYTES, maxRedirects: 3 });
    if (res.ok) return { ok: true, rules: robotsRules(res.body.toString("utf8")) };
    if (res.status >= 400 && res.status < 500 && res.status !== 429) return { ok: true, rules: [] };
    return { ok: false, why: `Its robots.txt could not be read (${res.status}), so nothing else was asked` };
  } catch (err) {
    return { ok: false, why: `Its robots.txt ${kind(err)}, so nothing else was asked` };
  }
}
