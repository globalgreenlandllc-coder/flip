/**
 * Where each photo an analysis read came from (2026-11-29, the owner's "it should upload from listing"): the
 * person's own upload, or a photo at a web address (the listing's own, or a photo link). The photo reading numbers
 * the photos it was sent from 1; `photoSources[k]` is what photo k + 1 was (lib/api/analyze.ts builds the list in
 * that same order). A room's photo can then be shown, and pictured, whichever way it came in.
 *
 * A photo at a web address is shown, and handed to the picture pipeline, through RenoFlip's own address
 * (/api/v1/pictures/listing-photo), which fetches it from the listing's site when asked. It goes there only with a
 * signature the server made for that person and that address (lib/pictures/listing-photo-sign.ts), so the address can
 * fetch only photos one of the person's own analyses read, and nothing else.
 *
 * Kept with a saved deal: the addresses only, never the image (cleanPhotoSources drops the signature too; the deal
 * page signs them again for its owner). Shared by the server and the browser: no Node modules here.
 */

export type PhotoFrom = "own" | "listing" | "link";

export type PhotoSource =
  /** The n-th upload the person sent with the analysis (from 0), as their browser holds it. */
  | { from: "upload"; n: number }
  /**
   * A photo at a web address: the listing page's own ("listing"), or a photo link given with it ("link"). `url` is ""
   * when the address is not known. `sig`: the server's signature for this person, when it gave one; without it the
   * photo is not shown.
   */
  | { from: "listing" | "link"; url: string; sig?: string };

/** The most photos one analysis reads (lib/vision/analyze-photos.ts MAX_PHOTOS). */
const MAX_SOURCES = 16;
export const MAX_PHOTO_URL = 2_000;
/** A signature: 32 characters of base64url (24 bytes of an HMAC-SHA256). */
export const SIG_PATTERN = /^[A-Za-z0-9_-]{32}$/;

export const LISTING_PHOTO_PATH = "/api/v1/pictures/listing-photo";

/**
 * What a listing photo is fetched for: a room view of a result or a deal ("room"), or a deal's card in My deals
 * ("cover", 2026-12-01). Each has its own signature (one cannot be used as the other), its own hourly cap, and its own
 * caching (lib/api/listing-photo.ts), so a long list of cards never uses up the room views' photos.
 */
export type PhotoKind = "room" | "cover";

/** RenoFlip's own address for a signed photo (a cover's says so: `k=cover`). */
export const listingPhotoPath = (url: string, sig: string, kind: PhotoKind = "room") =>
  `${LISTING_PHOTO_PATH}?${new URLSearchParams(kind === "cover" ? { u: url, s: sig, k: "cover" } : { u: url, s: sig })}`;

const webAddress = (v: unknown): v is string => {
  if (typeof v !== "string" || v.length === 0 || v.length > MAX_PHOTO_URL) return false;
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
};

/**
 * The sources as a deal keeps them: each one that reads as a source, in order (an entry that does not read stays in
 * its place, as a photo nothing is shown for, so the numbering still holds), the signatures dropped. Undefined when
 * there is no list: an older result, which says nothing of where its photos came from.
 */
export function cleanPhotoSources(value: unknown): PhotoSource[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.slice(0, MAX_SOURCES).map((v): PhotoSource => {
    const s = v as { from?: unknown; n?: unknown; url?: unknown } | null;
    // A photo at an address that is not known (or does not read as one) keeps its place, with no address to show it from.
    if (s && (s.from === "listing" || s.from === "link")) return { from: s.from, url: webAddress(s.url) ? s.url : "" };
    if (s && s.from === "upload" && Number.isInteger(s.n) && (s.n as number) >= 0 && (s.n as number) < MAX_SOURCES) return { from: "upload", n: s.n as number };
    return { from: "upload", n: -1 };
  });
}

/**
 * The browser read the listing page and put its photos in the form as photo links (lib/listing/form.ts `filled`); the
 * server sees them as links. Those are the listing's own, so they are called that.
 */
export function markListingLinks(sources: PhotoSource[] | undefined, listingLinks: Iterable<string>): PhotoSource[] | undefined {
  if (!sources) return sources;
  const theirs = new Set(listingLinks);
  return sources.map((s) => (s.from === "link" && theirs.has(s.url) ? { ...s, from: "listing" as const } : s));
}
