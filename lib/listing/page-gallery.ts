/**
 * The home's whole photo gallery, from the data a listing page ships with (2026-11-29).
 *
 * Zillow puts every photo of the home in the page's data (`<script id="__NEXT_DATA__">`, and on its older pages
 * `<script id="hdpApolloPreloadedData">`), in a cache of answers (`gdpClientCache`, `apiCache`): each answer about a
 * home carries its `property`, with the home's `zpid` and its photos, and the page itself shows only the first few
 * as <img>. Read from the tags alone, a listing with 13 photos gave 5.
 *
 * Only the home the page is about is taken: the one whose zpid is the link's (".../12345678_zpid/"), or, where the
 * link names none, the page's own. A link that names one home and a page whose data says it is another gives nothing
 * here, and so does a page that names no home at all: the cache holds other homes too (nearby homes, homes for you),
 * and their photos are never this home's.
 *
 * For each photo, the largest JPEG no wider than GALLERY_MAX_WIDTH, from the uncropped list when the page has one
 * (Zillow's other list is cropped to a fixed shape, which cuts the edges off a room). A photo offered only wider than
 * that comes in its narrowest size; one with no JPEG at all, by its plain link when that is a JPEG.
 *
 * The page is whatever a pasted link serves: everything here is bounded (the size of the data, how far into it the
 * cache is looked for, how many photos) and done once. Pure and bundled for the browser too.
 */
import { lowerForSearch, scanTags } from "./html";

/** Widest photo taken: what the analysis sends the photo reading and the pictures draw from. */
export const GALLERY_MAX_WIDTH = 1536;
/**
 * A gallery with fewer photos than this is thin (the second review of 2026-11-29): only a thin gallery that is also
 * shorter than the page's own photos is put with them (fetch-listing.ts withGallery). A gallery of this many or more is
 * the answer alone, whatever the page shows: a Zillow page's tags carry the nearby homes' card photos too, and those
 * must never follow the home's own. The one number for the app's reader and the button's (zillow-gallery-script.ts).
 */
export const THIN_GALLERY = 5;
/** More photos than any listing has; the reader keeps fewer still (MAX_LISTING_PHOTOS). */
const MAX_GALLERY = 60;
/** Zillow's page data runs to a few hundred kilobytes; more than this is not a listing page's. */
const MAX_DATA_CHARS = 2_500_000;
const MAX_CACHE_CHARS = 2_000_000;
/** How much of the data is walked looking for the cache, and how deep. */
const MAX_NODES = 5_000;
const MAX_DEPTH = 8;
/** Answers in one cache looked at. */
const MAX_ANSWERS = 100;
/** The page-data scripts, as their ids read lower-cased. */
const DATA_IDS = ["__next_data__", "hdpapollopreloadeddata"];
const CACHE_KEYS = new Set(["gdpClientCache", "apiCache"]);
/** Where a home's photos are, the uncropped lists first. */
const PHOTO_LISTS = ["originalPhotos", "responsivePhotosOriginalRatio", "responsivePhotos", "hugePhotos", "photos"];

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** A zpid as a string of digits, or null. */
function zpidOf(v: unknown): string | null {
  if (typeof v === "number" && Number.isSafeInteger(v) && v > 0) return String(v);
  if (typeof v === "string" && /^\d{1,15}$/.test(v) && Number(v) > 0) return String(Number(v));
  return null;
}

/** The home a Zillow link names: ".../12345678_zpid/". */
export function zpidFromUrl(url: string): string | null {
  let path = "";
  try {
    path = new URL(url).pathname;
  } catch {
    return null;
  }
  const m = path.match(/\/(\d{1,15})_zpid(?:\/|$)/);
  return m ? zpidOf(m[1]) : null;
}

/** The bodies of the page's data scripts, parsed; those that are not JSON, or are larger than any page's, left out. */
function pageData(html: string): unknown[] {
  const lower = lowerForSearch(html);
  if (!DATA_IDS.some((id) => lower.includes(id))) return [];
  const out: unknown[] = [];
  for (const tag of scanTags(html, ["script"])) {
    const id = (tag.attrs.get("id") ?? "").toLowerCase();
    if (!DATA_IDS.includes(id)) continue;
    const close = lower.indexOf("</script", tag.end);
    if (close < 0) break;
    if (close - tag.end > MAX_DATA_CHARS) continue;
    try {
      out.push(JSON.parse(html.slice(tag.end, close)));
    } catch {
      /* not JSON */
    }
    if (out.length >= DATA_IDS.length) break;
  }
  return out;
}

/** The home the page's data says it is about, when it says: Next's page props, the query, or the data's own field. */
function pageZpid(data: unknown): string | null {
  if (!isObject(data)) return null;
  const props = isObject(data.props) ? data.props : null;
  const pageProps = props && isObject(props.pageProps) ? props.pageProps : null;
  const component = pageProps && isObject(pageProps.componentProps) ? pageProps.componentProps : null;
  const query = isObject(data.query) ? data.query : null;
  return zpidOf(component?.zpid) ?? zpidOf(query?.zpid) ?? zpidOf(data.zpid);
}

/** Every cache of answers in the data (parsed when it is a string), looked for a bounded way in. */
function caches(data: unknown): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  let nodes = 0;
  const walk = (node: unknown, depth: number) => {
    if (depth > MAX_DEPTH || nodes > MAX_NODES || out.length >= 4) return;
    nodes++;
    if (Array.isArray(node)) {
      for (const v of node.slice(0, 50)) walk(v, depth + 1);
      return;
    }
    if (!isObject(node)) return;
    for (const [key, value] of Object.entries(node)) {
      if (CACHE_KEYS.has(key)) {
        let cache: unknown = value;
        if (typeof value === "string") {
          if (value.length > MAX_CACHE_CHARS) continue;
          try {
            cache = JSON.parse(value);
          } catch {
            continue;
          }
        }
        if (isObject(cache)) out.push(cache);
        continue;
      }
      if (value && typeof value === "object") walk(value, depth + 1);
    }
  };
  walk(data, 0);
  return out;
}

/** One photo's link: the largest JPEG no wider than the most taken, else the narrowest, else its plain JPEG link. */
function photoLink(entry: unknown): string | null {
  if (typeof entry === "string") return entry;
  if (!isObject(entry)) return null;
  const sources = isObject(entry.mixedSources) ? entry.mixedSources : null;
  const jpegs = (Array.isArray(sources?.jpeg) ? sources.jpeg : [])
    .slice(0, 40)
    .filter((s): s is { url: string; width: number } => isObject(s) && typeof s.url === "string" && typeof s.width === "number" && Number.isFinite(s.width) && s.width > 0);
  const fits = jpegs.filter((s) => s.width <= GALLERY_MAX_WIDTH).sort((a, b) => b.width - a.width);
  if (fits.length) return fits[0].url;
  const wider = jpegs.sort((a, b) => a.width - b.width);
  if (wider.length) return wider[0].url;
  const plain = typeof entry.url === "string" ? entry.url : null;
  return plain && /\.jpe?g(?:$|[?#])/i.test(plain) ? plain : null;
}

/** A home's photos, from the first of its lists that has any. */
function homePhotos(property: Record<string, unknown>): string[] {
  for (const list of PHOTO_LISTS) {
    const entries = property[list];
    if (!Array.isArray(entries) || entries.length === 0) continue;
    const links = entries.slice(0, MAX_GALLERY).map(photoLink).filter((u): u is string => !!u);
    if (links.length) return links;
  }
  return [];
}

/**
 * The answers about the home the page is about, in the page's order: each answer's `property` whose zpid is that
 * home's (the link's, or where the link names none, the page's own). [] when the link names one home and the page's
 * data another, or the page names none. Also read for the home's price history (price-history.ts).
 * `pageUrl`: the listing's link as it was asked for (a pasted page's, when there is one).
 */
export function subjectProperties(html: string, pageUrl: string): Record<string, unknown>[] {
  const fromLink = zpidFromUrl(pageUrl);
  const out: Record<string, unknown>[] = [];
  for (const data of pageData(html)) {
    const own = pageZpid(data);
    // The link names one home and the page's data another: neither is taken for the other.
    if (fromLink && own && fromLink !== own) continue;
    const subject = fromLink ?? own;
    if (!subject) continue;
    for (const cache of caches(data)) {
      for (const answer of Object.values(cache).slice(0, MAX_ANSWERS)) {
        if (!isObject(answer)) continue;
        const property = isObject(answer.property) ? answer.property : null;
        if (property && zpidOf(property.zpid) === subject) out.push(property);
      }
    }
  }
  return out;
}

/**
 * The gallery of the home the page is about, in the page's order, or [] when the page's data gives none for it.
 * `pageUrl`: the listing's link as it was asked for (a pasted page's, when there is one).
 */
export function pageGallery(html: string, pageUrl: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const property of subjectProperties(html, pageUrl)) {
    for (const link of homePhotos(property)) {
      if (seen.has(link) || out.length >= MAX_GALLERY) continue;
      seen.add(link);
      out.push(link);
    }
  }
  return out;
}
