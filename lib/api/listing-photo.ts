/**
 * GET /api/v1/pictures/listing-photo?u=<photo address>&s=<signature> (2026-11-29): a photo an analysis read from the
 * listing (or from a photo link given with it), fetched from where it is when the person's room view asks, and handed
 * to their browser from RenoFlip's own address. Their browser can then draw it on a page canvas and send it to the
 * picture service the way an upload is sent (components/report/room-pictures.tsx), which a photo on another site's
 * address would not allow.
 *
 * In order: who is asking (signed in); the signature, which must be this person's for this address
 * (lib/pictures/listing-photo-sign.ts: made only for the photos their own analyses read, so nothing else can be fetched
 * through here, and not for anyone else); the hourly cap, counted before the fetch and failing closed (a count that
 * cannot be made turns the photo away); the fetch, through the same safe fetch as the analysis' (public internet
 * only, one deadline, at most LISTING_PHOTO_MAX_BYTES so the answer stays under the host's 4.5 MB response limit) and
 * only an image by its own first bytes. Nothing is kept: the answer is marked not to be stored. Everything outside is
 * passed in (deps), so tests run it with stand-ins.
 *
 * A deal's card in My deals asks for its cover the same way with `k=cover` (2026-12-01): a cover's own signature (made
 * only for the deal's kept cover address, lib/deal-covers.ts), counted on its own hourly cap so a long list of cards
 * never turns away the room views' photos, and kept by the person's own browser for a day (the address is signed for
 * them alone; nothing between may keep it).
 */
import { checkUrl, UnsafeUrlError } from "../net/safe-fetch";
import { MAX_PHOTO_URL, type PhotoKind } from "../pictures/listing-photo";
import { photoUrlSigned } from "../pictures/listing-photo-sign";

/** Listing photos one person can have fetched in an hour: a room view shows one at a time, so this is far above use. */
export const LISTING_PHOTOS_PER_HOUR = 300;
/** Cards' photos one person can have fetched in an hour: a My deals list of many deals, opened a few times. */
export const COVER_PHOTOS_PER_HOUR = 600;
/**
 * The largest photo handed back: under the 4.5 MB a Vercel function may answer with. (The analysis itself reads photos
 * up to 4.5 MB, lib/vision/fetch-photo.ts; a listing photo between the two is read but not shown. Listing sites serve
 * their photos far smaller.)
 */
export const LISTING_PHOTO_MAX_BYTES = 4_000_000;

export interface ListingPhotoDeps {
  userId(): Promise<string | null>;
  now(): Date;
  /** The signatures' key (lib/pictures/listing-photo-store.ts); `fresh`: as the database has it now. */
  key(fresh?: boolean): Promise<string>;
  /** Counts this fetch for the person this hour (on the kind's own count), at once and atomically; the count it makes. Throws when it cannot. */
  count(userId: string, now: Date, kind: PhotoKind): Promise<number>;
  /** Fetches the photo, at most LISTING_PHOTO_MAX_BYTES; null when there is none to give. */
  fetchPhoto(url: string): Promise<{ bytes: Uint8Array; mediaType: string } | null>;
  /** Deletes the hourly counts that are over; run after the answer (`later`), once an hour per person at most. */
  sweep?(now: Date): Promise<unknown>;
  later?(task: () => Promise<unknown>): void;
}

const json = (body: unknown, status: number, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });

export function createListingPhotoHandler(deps: ListingPhotoDeps) {
  return async function GET(req: Request): Promise<Response> {
    const userId = await deps.userId();
    if (!userId) return json({ error: "Sign in to see listing photos." }, 401);
    const params = new URL(req.url).searchParams;
    const url = params.get("u") ?? "";
    const sig = params.get("s") ?? "";
    const kind: PhotoKind = params.get("k") === "cover" ? "cover" : "room";
    if (!url || url.length > MAX_PHOTO_URL || !sig) return json({ error: "That photo address could not be read." }, 400);

    let key: string;
    try {
      key = await deps.key();
    } catch (err) {
      console.error("[listing-photo] no key", err instanceof Error ? err.name : err);
      return json({ error: "Listing photos cannot be shown just now. Try again in a minute." }, 503);
    }
    if (!photoUrlSigned(key, userId, url, sig, kind)) {
      // The key may have been made again since this copy of the server read it: once more, as the database has it.
      const fresh = await deps.key(true).catch(() => null);
      if (!fresh || fresh === key || !photoUrlSigned(fresh, userId, url, sig, kind)) return json({ error: "This photo is not one of your analyses'." }, 403);
    }
    try {
      checkUrl(url);
    } catch (err) {
      if (err instanceof UnsafeUrlError) return json({ error: "That photo address cannot be read." }, 400);
      throw err;
    }

    const now = deps.now();
    let used: number;
    try {
      used = await deps.count(userId, now, kind);
    } catch (err) {
      // Not counted, not fetched: the cap is not given up when the count cannot be made.
      console.error("[listing-photo] not counted", err instanceof Error ? err.name : err);
      return json({ error: "Listing photos cannot be shown just now. Try again in a minute." }, 503);
    }
    // The person's first photo of the hour clears away the hourly counts that are over, after the answer.
    if (used === 1 && deps.sweep && deps.later) {
      const sweep = deps.sweep;
      deps.later(() => sweep(now).catch((err) => console.error("[listing-photo] the old counts were not cleared", err instanceof Error ? err.name : err)));
    }
    if (used > (kind === "cover" ? COVER_PHOTOS_PER_HOUR : LISTING_PHOTOS_PER_HOUR)) {
      const next = Math.ceil(now.getTime() / 3_600_000) * 3_600_000;
      return json({ error: "You have opened a great many listing photos this hour. Try again at the top of the hour." }, 429, { "retry-after": String(Math.max(1, Math.round((next - now.getTime()) / 1000))) });
    }

    const photo = await deps.fetchPhoto(url);
    if (!photo) return json({ error: "The listing's site did not give this photo just now: it may have taken it down, or the photo is too large to show here. You can add your own photo of the room instead." }, 502);
    return new Response(Buffer.from(photo.bytes), {
      status: 200,
      headers: {
        "content-type": photo.mediaType,
        // The photo is the listing's: a room's is shown to this person now and not stored by the browser or anything
        // between; a card's cover may be kept by this person's browser for a day (never by anything between).
        "cache-control": kind === "cover" ? "private, max-age=86400" : "private, no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
      },
    });
  };
}
