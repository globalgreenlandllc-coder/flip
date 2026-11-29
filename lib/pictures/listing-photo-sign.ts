/**
 * The signature that lets one person's browser have a listing photo fetched through RenoFlip
 * (/api/v1/pictures/listing-photo): an HMAC-SHA256 of the person's account id and the photo's address, under a random
 * key the server keeps (lib/pictures/listing-photo-store.ts). It is made only for photos an analysis of that person's
 * read (or a saved deal of theirs keeps), so the address fetches those and nothing else, and only for them.
 *
 * Pure: the key is passed in. Server only (node:crypto).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { MAX_PHOTO_URL, SIG_PATTERN, type PhotoSource } from "./listing-photo";

export function signPhotoUrl(key: string, userId: string, url: string): string {
  // The account and the address are joined with a character neither can hold, so no pair can be read as another.
  return createHmac("sha256", key).update(`${userId}\u0000${url}`).digest("base64url").slice(0, 32);
}

/** Whether `sig` is this person's signature for this address. */
export function photoUrlSigned(key: string, userId: string, url: string, sig: string): boolean {
  if (!userId || !url || url.length > MAX_PHOTO_URL || !SIG_PATTERN.test(sig)) return false;
  const want = Buffer.from(signPhotoUrl(key, userId, url));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** The sources with this person's signature on each photo at a known web address (an upload has none to sign). */
export function withSignatures(key: string, userId: string, sources: PhotoSource[]): PhotoSource[] {
  return sources.map((s) => (s.from === "upload" ? s : s.url ? { from: s.from, url: s.url, sig: signPhotoUrl(key, userId, s.url) } : { from: s.from, url: "" }));
}
