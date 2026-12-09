/**
 * What an Estately listing page says about itself in the data it ships with (2026-12-08).
 *
 * Zillow, Redfin, Realtor.com and Homes.com turn RenoFlip's server away, so a listing is read on Estately, found by its
 * address (lib/listing/resolve.ts). Read from its tags alone, a page gave 7 of a listing's 35 photos, and nothing that
 * says whether the listing is the one the home is for sale under NOW. Both are in the page's own data, one JSON
 * `<script data-component-name="ListingsInfoPage">`:
 *
 * - `pageData.allImages`: every photo, each in several widths.
 * - `pageData.property.status` and `.soldDate`: "Active", "Pending", "Sold"…
 * - `pageData.property.duplicateMlses`: the other listings of the same address. A home bought, renovated and put up
 *   for sale again has two pages; the address alone leads to the first, the SOLD one, with the photos from before the
 *   work, and that page names the second. (Seen on real homes on 2026-12-08: of 12 homes for sale, one's page was its
 *   sale of nine months before at two thirds of the price, and its listing now was the page it named.)
 *
 * The page is whatever a web address served: everything here is bounded and checked for its kind, a photo is taken
 * only from Estately's own photo host, and a page whose data is not there or not in this shape gives null (the caller
 * then reads the page as it did before). Pure.
 */
import { GALLERY_MAX_WIDTH } from "./page-gallery";

const HOSTS = new Set(["estately.com", "www.estately.com"]);
const PHOTO_HOST = "images.estately.net";
/** The page's data runs to some tens of kilobytes; more than this is not a listing page's. */
const MAX_DATA_CHARS = 1_500_000;
/** The script's opening tag is a few attributes long. */
const MAX_TAG_CHARS = 600;
/** More photos than any listing has; the reader keeps fewer still (fetch-listing.ts MAX_LISTING_PHOTOS). */
const MAX_PHOTOS = 60;
/** The other listings of the address that are looked at. */
export const MAX_OTHER_PAGES = 3;
const PAGE_PATH = /^\/listings\/info\/[a-z0-9-]{3,160}$/;

export interface EstatelyPage {
  /** The listing's photos in the page's order, each in its widest size no wider than GALLERY_MAX_WIDTH. */
  photos: string[];
  /** The listing's status in the page's own word ("Active", "Sold"), or null. */
  status: string | null;
  /**
   * Is this the listing the home is for sale under now? false: the page says it was sold, or is off the market.
   * true: it says it is for sale (active, or pending / under contract / coming soon: still the home's listing now).
   * null: it does not say, in words known here; such a page is not taken (lib/listing/resolve.ts).
   */
  current: boolean | null;
  /** The asking price (the sold price, on a sold listing), when the data gives one. */
  price: number | null;
  /**
   * The home's address as the listing gives it, "12 Oak Avenue N, St Fixture, WA 98000", when the data has all of
   * it. The page's own word for which house it is: read from the page's text instead, an address can be a nearby
   * home's, shown beside the listing.
   */
  address: string | null;
  /** The other listings of the same address, as paths on Estately ("/listings/info/…--1"), in the page's order. */
  others: string[];
}

/** Is this web address a page of Estately's own site? */
export function isEstately(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && HOSTS.has(u.hostname.toLowerCase()) && !u.port;
  } catch {
    return false;
  }
}

// The words a listing's status is given in. "Not for sale" wherever the word stands ("Temporarily Off Market"); a
// rental is never a home's sale listing.
const NOT_FOR_SALE = /\b(sold|closed|off[ -]?market|expired|cancel\w*|withdrawn|removed|delisted|inactive|hold|rented|leased|for rent|rental)\b/i;
const FOR_SALE = /^(active|for sale|new|back on market|price change)\b|\b(pending|contingent|under contract|coming soon)\b/i;
/** The status says the home can be bought today, with no offer taken on it: what "for sale" means said plainly. */
const PLAINLY_FOR_SALE = /^(active|for sale|new|back on market|price change)\b(?!.*\b(pending|contingent|contract)\b)/i;

/** Is this status word one that says, plainly, the home is for sale (not pending, not under contract, not coming soon)? */
export const plainlyForSale = (status: string | null | undefined): boolean => PLAINLY_FOR_SALE.test((status ?? "").trim());

const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** A photo's link on Estately's photo host, or null. */
function photoLink(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 400) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname.toLowerCase() === PHOTO_HOST && !u.port && /\.(jpe?g|webp|png)$/i.test(u.pathname) ? u.toString() : null;
  } catch {
    return null;
  }
}

/** One photo out of its sizes: the widest no wider than GALLERY_MAX_WIDTH, or the narrowest when all are wider. */
function oneSize(sizes: unknown): string | null {
  if (!Array.isArray(sizes)) return null;
  let best: { width: number; url: string } | null = null;
  for (const size of sizes.slice(0, 12)) {
    const s = record(size);
    const url = photoLink(s?.url);
    const width = typeof s?.width === "number" && Number.isFinite(s.width) && s.width > 0 ? s.width : null;
    if (!url || width === null) continue;
    const fits = width <= GALLERY_MAX_WIDTH;
    const bestFits = best ? best.width <= GALLERY_MAX_WIDTH : false;
    if (!best || (fits && (!bestFits || width > best.width)) || (!fits && !bestFits && width < best.width)) best = { width, url };
  }
  return best?.url ?? null;
}

/** "$379,900" or 379900 as a number of dollars a home can cost, or null. */
function dollars(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.length < 30 ? Number(v.replace(/[$,\s]/g, "")) : NaN;
  return Number.isFinite(n) && n >= 1_000 && n < 1_000_000_000 ? Math.round(n) : null;
}

/** The page's own data about its listing, or null when the page carries none in the shape known here. */
export function estatelyPage(html: string): EstatelyPage | null {
  // Found by plain search, each step a bounded one: a page is whatever a web address served, and a pattern run over
  // the whole of a hostile one can take minutes.
  const mark = html.indexOf('data-component-name="ListingsInfoPage"');
  if (mark < 0) return null;
  const open = html.lastIndexOf("<script", mark);
  if (open < 0 || mark - open > MAX_TAG_CHARS || html.slice(open, mark).includes(">")) return null;
  const close = html.indexOf(">", mark);
  if (close < 0 || close - mark > MAX_TAG_CHARS) return null;
  const start = close + 1;
  const end = html.indexOf("</script", start);
  if (end < 0 || end - start > MAX_DATA_CHARS) return null;
  let data: Record<string, unknown> | null = null;
  try {
    data = record(record(JSON.parse(html.slice(start, end)))?.pageData);
  } catch {
    return null;
  }
  const property = record(data?.property);
  if (!data || !property) return null;

  const photos: string[] = [];
  const seen = new Set<string>();
  for (const sizes of Array.isArray(data.allImages) ? data.allImages.slice(0, 200) : []) {
    const link = oneSize(sizes);
    if (!link || seen.has(link) || photos.length >= MAX_PHOTOS) continue;
    seen.add(link);
    photos.push(link);
  }

  // The status as a plain word or two: letters and spaces only, so it can be said back as it is.
  const said = typeof property.status === "string" && /^[A-Za-z][A-Za-z -]{0,39}$/.test(property.status.trim()) ? property.status.trim().replace(/\s+/g, " ") : "";
  const sold = typeof property.soldDate === "string" && property.soldDate.trim() !== "";
  const current = sold || property.rental === true || NOT_FOR_SALE.test(said) ? false : FOR_SALE.test(said) ? true : null;

  const others: string[] = [];
  for (const other of Array.isArray(property.duplicateMlses) ? property.duplicateMlses.slice(0, 10) : []) {
    const path = record(other)?.path;
    if (typeof path === "string" && PAGE_PATH.test(path) && !others.includes(path) && others.length < MAX_OTHER_PAGES) others.push(path);
  }

  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.length <= max ? v.replace(/\s+/g, " ").trim() : null);
  const [streetSaid, city, state, zip] = [text(property.address, 120), text(property.city, 60), text(property.state, 2), text(property.zip, 10)];
  // A home on two lots: one board writes "4821 4823 N Orchard Street" where the for-sale records write "4821-4823 N Orchard St".
  // Two numbers in a row, the second a little higher, are that; written with the dash, they are one house number.
  // (Three digits or more each: "5 10 Mile Road" is number 5 on 10 Mile Road.)
  const street = streetSaid?.replace(/^(\d{3,6}) (\d{3,6}) (?=\S)/, (all, a: string, b: string) => (Number(b) > Number(a) && Number(b) - Number(a) <= 20 ? `${a}-${b} ` : all)) ?? null;
  // Some boards write the city in capitals ("ST FIXTURE"): given as a name is written.
  const named = city && city === city.toUpperCase() ? city.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_all, gap: string, letter: string) => gap + letter.toUpperCase()) : city;
  const address = street && named && state && /^[A-Za-z]{2}$/.test(state) && zip && /^\d{5}(-\d{4})?$/.test(zip) && /^[\p{L}\p{N} #.,'/&-]+$/u.test(`${street}${named}`) ? `${street}, ${named}, ${state.toUpperCase()} ${zip.slice(0, 5)}` : null;

  return { photos, status: said || null, current, price: dollars(property.listPrice) ?? dollars(property.price), address, others };
}
