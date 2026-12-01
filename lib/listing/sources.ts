/**
 * Admin → Listing sources (2026-11-30, step 1 of the owner's "Test, then add"): which listing sites, besides Estately,
 * RenoFlip's own server could read a home's listing from, found by its address, when Zillow, Redfin, Realtor.com and
 * Trulia turn the server away. This file is the pure part: the sites and how each one is looked through, the address
 * as typed, robots.txt, a block page, and what a site's answer means. lib/listing/sources-check.ts asks the sites.
 *
 * Nothing here is used by an analysis yet (step 2 adds the sites that work after Estately, in resolve.ts).
 *
 * Only these fixed hosts are ever asked, and only along paths their robots.txt does not disallow for every reader
 * ("User-agent: *"): a link found on a site's page is followed only when it is on that same site. The research the
 * sites and their link shapes come from: ~/Developer/flip-stand/listing-backups-research-2026-11-30.md (a plain page
 * reader, not RenoFlip's server; the list pages marked `unverified` were not seen there, and this check is how the
 * owner finds out).
 *
 * No network of its own and no React. It takes Estately's links from resolve.ts, a server module, so the page in the
 * browser imports lib/listing/source-words.ts (the words and the row), never this file.
 */
import { houseKey } from "./address";
import { estatelyCandidates } from "./resolve";

/** A home to look for, as the admin typed it, read once. */
export interface SourceHome {
  /** "2422 126th Ave NE, Bellevue, WA 98005" */
  address: string;
  /** "2422 126th Ave NE" */
  streetLine: string;
  city: string;
  /** Two letters, upper case. */
  st: string;
  zip: string;
  /** The listing's MLS number, when given (RentCast's listing record carries it: ListingRecord.mlsNumber). */
  mls: string | null;
  /** The asking price, when given: a page at a price far from it may be an older listing (same-home.ts). */
  price: number | null;
}

export const ADDRESS_MAX = 160;
const ADDRESS_LINE = /^\s*([^,]{3,80}),\s*([A-Za-z][A-Za-z .'-]{1,40}),\s*([A-Za-z]{2})\s+(\d{5})(?:-\d{4})?\s*$/;
const SAFE_TEXT = /^[A-Za-z0-9 #.,'/-]+$/;
const MLS = /^[A-Za-z0-9-]{3,20}$/;

/** The home the form describes, or why it cannot be looked for. Nothing typed reaches a web address unescaped. */
export function sourceHome(input: { address?: unknown; mls?: unknown; price?: unknown }): SourceHome | { error: string } {
  const address = typeof input.address === "string" ? input.address.replace(/\s+/g, " ").trim() : "";
  const example = "Write it as on a listing: 2422 126th Ave NE, Bellevue, WA 98005.";
  if (!address) return { error: `Type the home's address. ${example}` };
  if (address.length > ADDRESS_MAX || !SAFE_TEXT.test(address)) return { error: `That address cannot be looked for. ${example}` };
  const m = address.match(ADDRESS_LINE);
  if (!m || !houseKey(address)) return { error: `The address needs a number and street, the city, the state and the zip code. ${example}` };
  const mlsText = typeof input.mls === "string" ? input.mls.trim() : "";
  if (mlsText && !MLS.test(mlsText)) return { error: "An MLS number is letters, digits and dashes only, as on the listing." };
  const price = typeof input.price === "number" && Number.isFinite(input.price) && input.price > 0 && input.price < 100_000_000 ? Math.round(input.price) : null;
  return { address, streetLine: m[1].trim(), city: m[2].trim(), st: m[3].toUpperCase(), zip: m[4], mls: mlsText || null, price };
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const titleWords = (s: string) => s.trim().split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("-");

/** How a site is looked through for a home. */
export type SourceFind =
  /** The listing's address is its link (Estately): the candidates, most likely first. */
  | { kind: "direct"; urls: (h: SourceHome) => string[] }
  /** A list page of the zip code, whose listing links say the street: the link for this home's street is then read. */
  | { kind: "list"; list: (h: SourceHome) => string; detail: RegExp; verified: boolean }
  /** A link built from the MLS number and the address. */
  | { kind: "mls"; url: (h: SourceHome, mls: string) => string }
  /** No allowed way to find a home there: said, never asked. */
  | { kind: "none"; why: string };

export interface SourceSite {
  id: string;
  label: string;
  /** The only host asked. */
  host: string;
  /** One line for the table: how the home is looked for. */
  method: string;
  find: SourceFind;
}

/**
 * The candidates, Estately first (today's backup, for comparison). `detail` captures the street part of a listing link
 * ("2302-126th-ave-ne"), matched to the home by its number and the first word of its street (address.ts houseKey).
 */
export const SOURCE_SITES: SourceSite[] = [
  {
    id: "estately",
    label: "Estately",
    host: "www.estately.com",
    method: "Its links are the address (today's backup)",
    // Its links end in the five-digit zip code: a ZIP+4 typed in the form is given as its first five.
    find: { kind: "direct", urls: (h) => estatelyCandidates(`${h.streetLine}, ${h.city}, ${h.st} ${h.zip}`).slice(0, 2) },
  },
  {
    id: "century21",
    label: "Century 21",
    host: "www.century21.com",
    method: "Its zip code list, then the listing whose link has this street",
    // Seen: /homes/list/zip/wa/98005 and /homes/detail/wa/bellevue/13607-ne-5th-pl/lid-P008…
    find: { kind: "list", list: (h) => `https://www.century21.com/homes/list/zip/${h.st.toLowerCase()}/${h.zip}`, detail: /\/homes\/detail\/[a-z]{2}\/[a-z0-9-]+\/([a-z0-9-]+)\/lid-[A-Za-z0-9]+/g, verified: true },
  },
  {
    id: "bhgre",
    label: "Better Homes and Gardens",
    host: "www.bhgre.com",
    method: "Its zip code list (same platform as Century 21), then the listing",
    // Seen: /home/detail/wa/bellevue/2302-126th-ave/lid-P008…; the list page's shape is Century 21's, not seen.
    find: { kind: "list", list: (h) => `https://www.bhgre.com/homes/list/zip/${h.st.toLowerCase()}/${h.zip}`, detail: /\/home\/detail\/[a-z]{2}\/[a-z0-9-]+\/([a-z0-9-]+)\/lid-[A-Za-z0-9]+/g, verified: false },
  },
  {
    id: "coldwell",
    label: "Coldwell Banker",
    host: "www.coldwellbankerhomes.com",
    method: "Its city and zip page (its search and autocomplete are off limits), then the listing",
    // Seen: /wa/bellevue/2302-126th-ave-ne/pid_72065913/. robots.txt disallows /autocomplete/, /quicksearch/,
    // /searchresults/getsearchresults/, /propertylisting/, /location/: never asked. The zip page's shape was not seen.
    find: { kind: "list", list: (h) => `https://www.coldwellbankerhomes.com/${h.st.toLowerCase()}/${slug(h.city)}/${h.zip}/`, detail: /\/[a-z]{2}\/[a-z0-9-]+\/([a-z0-9-]+)\/pid_\d+\/?/g, verified: false },
  },
  {
    id: "movoto",
    label: "Movoto",
    host: "www.movoto.com",
    method: "Its city and zip page, then the listing",
    // Seen: /bellevue-wa/2202-102nd-pl-se-bellevue-wa-98004/pid_axou5hlrph. robots.txt disallows /homes/,
    // /for-sale/street-, /street-, /address-: none of them asked. Its /api/dosearch/ is not used (what it takes is
    // not known from its pages). The zip page's shape was not seen.
    find: { kind: "list", list: (h) => `https://www.movoto.com/${slug(h.city)}-${h.st.toLowerCase()}/${h.zip}/`, detail: /\/[a-z0-9-]+-[a-z]{2}\/([a-z0-9-]+)\/pid_[a-z0-9]+\/?/g, verified: false },
  },
  {
    id: "compass",
    label: "Compass",
    host: "www.compass.com",
    method: "Its homes-for-sale page for the zip code, then the listing",
    // Seen: /homedetails/15411-SE-38th-St-Bellevue-WA-98006/1RZ7K0_pid/. robots.txt disallows /api/ and
    // /homes-for-sale/_map/. The list page's shape was not seen.
    find: { kind: "list", list: (h) => `https://www.compass.com/homes-for-sale/${slug(h.city)}-${h.st.toLowerCase()}-${h.zip}/`, detail: /\/homedetails\/([A-Za-z0-9-]+)\/[A-Za-z0-9]+_pid\/?/g, verified: false },
  },
  {
    id: "pnwresidences",
    label: "PNW Residences",
    host: "www.pnwresidences.com",
    method: "A link made from the MLS number and the address",
    // Seen in search results: /property-search/detail/69/2571668/2422-126th-ave-ne-bellevue-wa-98005/
    find: { kind: "mls", url: (h, mls) => `https://www.pnwresidences.com/property-search/detail/69/${encodeURIComponent(mls)}/${slug(`${h.streetLine} ${h.city} ${h.st} ${h.zip}`)}/` },
  },
  {
    id: "everydoor",
    label: "Every Door Real Estate",
    host: "everydoorrealestate.com",
    method: "A link made from the MLS number and the address",
    // Seen in search results: /listing/nwmls/2523001/Bellevue/2302-126th-Avenue-NE/
    find: { kind: "mls", url: (h, mls) => `https://everydoorrealestate.com/listing/nwmls/${encodeURIComponent(mls)}/${titleWords(h.city).replace(/[^A-Za-z-]/g, "")}/${h.streetLine.trim().split(/\s+/).map((w) => w.replace(/[^A-Za-z0-9]/g, "")).filter(Boolean).join("-")}/` },
  },
  {
    id: "homes",
    label: "Homes.com",
    host: "www.homes.com",
    method: "None",
    find: { kind: "none", why: "Its listing links need its own number, found only through its own search; it also answered a plain reader with 403" },
  },
  {
    id: "windermere",
    label: "Windermere",
    host: "www.windermere.com",
    method: "None",
    find: { kind: "none", why: "Its listing links need its own number, found only through its own search; it also answered a plain reader with 403" },
  },
];

/**
 * A web address on the site `host` itself, or null: https, that host exactly, no port of its own, no user name. Every
 * address the check asks (a list page's link, each hop of a redirect) passes this first.
 */
export function onSite(raw: string, host: string, base?: string): URL | null {
  let url: URL;
  try {
    url = base === undefined ? new URL(raw) : new URL(raw, base);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username || url.password || url.hostname.toLowerCase() !== host) return null;
  return url;
}

/** The listing links of a page on `host` (https, its own host, no port), with the street part `detail` captures, in page order, each once. */
export function listingLinks(html: string, pageUrl: string, host: string, detail: RegExp): { url: string; street: string }[] {
  const out: { url: string; street: string }[] = [];
  const seen = new Set<string>();
  // Links in the page's HTML, and in its embedded data (written with escaped slashes).
  const text = html.replace(/\\u002[Ff]/g, "/").replace(/\\\//g, "/");
  for (const m of text.matchAll(/(?:href\s*=\s*["']|["'(\s])((?:https?:\/\/[A-Za-z0-9.-]+)?\/[^"'\s<>()]{3,300})/g)) {
    const url = onSite(m[1].replace(/&amp;/g, "&"), host, pageUrl);
    if (!url) continue;
    const re = new RegExp(detail.source, detail.flags.replace("g", ""));
    const d = url.pathname.match(re);
    if (!d) continue;
    const clean = `${url.origin}${url.pathname}`;
    if (seen.has(clean)) continue;
    seen.add(clean);
    out.push({ url: clean, street: d[1] });
  }
  return out;
}

/** Does a link's street part ("2302-126th-ave-ne", "2202-102nd-pl-se-bellevue-wa-98004") name this home's street? */
export function linkIsThisStreet(street: string, home: SourceHome): boolean {
  const mine = houseKey(home.address);
  if (!mine) return false;
  const words = street.toLowerCase().split("-").filter(Boolean);
  if (words[0] !== mine.number) return false;
  const first = words.slice(1).find((w) => !/^(?:n|s|e|w|ne|nw|se|sw|north|south|east|west)$/.test(w));
  return first === mine.street;
}

/** One rule of robots.txt for every reader. */
export interface RobotsRule {
  allow: boolean;
  pattern: string;
}

const UNRESERVED = /^[A-Za-z0-9\-._~]$/;

/**
 * A path or a rule written one way (RFC 9309 2.2.2): a %XX of an unreserved character (letters, digits, - . _ ~) is the
 * character itself, any other %xx is written in capitals, and a character beyond ASCII is its UTF-8 bytes, %-encoded.
 * So /%7Euser/ is /~user/, /%68omes/ is /homes/, and "/café" is /caf%C3%A9.
 */
export function robotsNormal(s: string): string {
  let out = "";
  for (const ch of s) {
    if (ch.charCodeAt(0) < 0x80) out += ch;
    else for (const b of new TextEncoder().encode(ch)) out += `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out.replace(/%([0-9A-Fa-f]{2})/g, (_, hex: string) => {
    const c = String.fromCharCode(parseInt(hex, 16));
    return UNRESERVED.test(c) ? c : `%${hex.toUpperCase()}`;
  });
}

/** The rules robots.txt gives every reader ("User-agent: *"), in its own order, each written one way (robotsNormal). */
export function robotsRules(text: string): RobotsRule[] {
  const rules: RobotsRule[] = [];
  let agents: string[] = [];
  let inRules = false;
  // Lines end in CRLF, LF or a lone CR.
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const field = m[1].toLowerCase();
    const value = m[2].trim();
    if (field === "user-agent") {
      if (inRules) {
        agents = [];
        inRules = false;
      }
      agents.push(value.toLowerCase());
    } else if (field === "allow" || field === "disallow") {
      inRules = true;
      if (!agents.includes("*")) continue;
      // An empty Disallow allows everything: no rule.
      if (field === "disallow" && value === "") continue;
      if (value) rules.push({ allow: field === "allow", pattern: robotsNormal(value) });
    }
  }
  return rules;
}

function patternMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const re = new RegExp(`^${body.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}${anchored ? "$" : ""}`);
  return re.test(path);
}

/**
 * May every reader ask for this path (with its query)? The longest matching rule decides; an Allow wins a tie; no
 * matching rule allows it (the robots.txt standard, RFC 9309).
 */
export function robotsAllows(rules: RobotsRule[], pathAndQuery: string): boolean {
  const path = robotsNormal(pathAndQuery);
  let best: RobotsRule | null = null;
  for (const rule of rules) {
    if (!patternMatches(rule.pattern, path)) continue;
    if (!best || rule.pattern.length > best.pattern.length || (rule.pattern.length === best.pattern.length && rule.allow && !best.allow)) best = rule;
  }
  return best ? best.allow : true;
}

/** A challenge or "access denied" page, or a status that means the same. */
export function looksBlocked(status: number, html: string): boolean {
  if (status === 401 || status === 403 || status === 429) return true;
  return /px-captcha|_pxCaptcha|captcha-delivery\.com|cf-chl-|challenge-platform|<title>\s*Just a moment|Attention Required! \| Cloudflare|Access Denied|Request unsuccessful\. Incapsula|Pardon Our Interruption|are you a human|press\s*&(?:amp;)?\s*hold/i.test(html);
}

export { VERDICT_WORDS, type SourceRow, type SourceVerdict } from "./source-words";
