import { UnsafeUrlError, safeFetch } from "@/lib/net/safe-fetch";
import { addressFromUrl, parseListingHtml, type ListingInfo } from "./fetch-listing";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36";
const MAX_HTML_BYTES = 4_000_000;

/**
 * Read a listing page from a pasted link, on the server. Zillow, Redfin and
 * Realtor.com block this most of the time; when that happens we say so and
 * the person brings the photos another way. The link is whatever was pasted,
 * so it goes through safeFetch: public internet only, a size cap, a deadline.
 * Server only (safeFetch uses node:http); the parsing lives in fetch-listing.ts.
 *
 * `html`: the page as it came, for a caller that reads more of it than a listing's facts (lib/listing/resolve.ts:
 * whether an Estately page is the home's listing now); null when no page was read.
 */
export async function fetchListingPage(url: string, timeoutMs = 8000): Promise<{ info: ListingInfo; html: string | null }> {
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    /* not a web address: safeFetch refuses it below */
  }
  // Which house it is, from the link; or, for a short link (redf.in/…) that led to the site's own page before the site
  // turned the server away, from that page's address.
  const miss = (note: string, landed?: string): { info: ListingInfo; html: null } => ({ info: { url, host, fetched: false, note, address: addressFromUrl(url) ?? (landed ? addressFromUrl(landed) : undefined), photos: [] }, html: null });
  try {
    const res = await safeFetch(url, { headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml" }, timeoutMs, maxBytes: MAX_HTML_BYTES });
    if (!res.ok) return miss(`${host} returned ${res.status}. Upload the listing photos instead.`, res.url);
    const html = res.body.toString("utf8");
    return { info: { ...parseListingHtml(url, html), read: { at: new Date().toISOString(), via: "server" } }, html };
  } catch (err) {
    if (err instanceof UnsafeUrlError) return miss("That link cannot be read from here. Upload the listing photos instead.");
    const why = err instanceof Error && err.name === "TimeoutError" ? "timed out" : "could not be reached";
    return miss(`${host} ${why}. Upload the listing photos instead.`);
  }
}

/** The listing alone, for a caller that has no use for the page itself. */
export async function fetchListing(url: string, timeoutMs = 8000): Promise<ListingInfo> {
  return (await fetchListingPage(url, timeoutMs)).info;
}
