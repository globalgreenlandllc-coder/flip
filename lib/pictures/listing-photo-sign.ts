/**
 * The signature that lets one person's browser have a listing photo fetched through RenoFlip
 * (/api/v1/pictures/listing-photo): an HMAC-SHA256 of the person's account id and the photo's address, under a random
 * key the server keeps (lib/pictures/listing-photo-store.ts). It is made only for photos an analysis of that person's
 * read (or a saved deal of theirs keeps), so the address fetches those and nothing else, and only for them.
 *
 * Pure: the key is passed in. Server only (node:crypto).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { cleanPhotoSources, MAX_PHOTO_URL, SIG_PATTERN, type PhotoKind, type PhotoSource } from "./listing-photo";

/**
 * `kind`: a room view's signature (as it always was) or a card's cover's (2026-12-01), signed over a different text so
 * neither can stand in for the other.
 */
export function signPhotoUrl(key: string, userId: string, url: string, kind: PhotoKind = "room"): string {
  // The account and the address are joined with a character neither can hold, so no pair can be read as another. A
  // cover's text starts with a word and a character no account id holds, so it is never a room's.
  const text = kind === "cover" ? `cover\u0001${userId}\u0000${url}` : `${userId}\u0000${url}`;
  return createHmac("sha256", key).update(text).digest("base64url").slice(0, 32);
}

/** Whether `sig` is this person's signature for this address, of this kind. */
export function photoUrlSigned(key: string, userId: string, url: string, sig: string, kind: PhotoKind = "room"): boolean {
  if (!userId || !url || url.length > MAX_PHOTO_URL || !SIG_PATTERN.test(sig)) return false;
  const want = Buffer.from(signPhotoUrl(key, userId, url, kind));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** The sources with this person's signature on each photo at a known web address (an upload has none to sign). */
export function withSignatures(key: string, userId: string, sources: PhotoSource[]): PhotoSource[] {
  return sources.map((s) => (s.from === "upload" ? s : s.url ? { from: s.from, url: s.url, sig: signPhotoUrl(key, userId, s.url) } : { from: s.from, url: "" }));
}

/**
 * The sources a saved deal may keep, from what the browser sent: each in its place (cleanPhotoSources), a photo's
 * address only when the signature beside it is this person's for it under one of `keys` (that is, an analysis of theirs
 * read it), otherwise the place is kept with no address. The signatures themselves are not kept. With no key, no
 * address is kept. Undefined when nothing was sent.
 */
export function verifiedPhotoSources(keys: string[], userId: string, value: unknown): PhotoSource[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const raw: unknown[] = value.slice(0, 16);
  return cleanPhotoSources(raw)!.map((s, i): PhotoSource => {
    if (s.from === "upload" || !s.url) return s;
    const sig = (raw[i] as { sig?: unknown } | null)?.sig;
    return typeof sig === "string" && keys.some((k) => photoUrlSigned(k, userId, s.url, sig)) ? s : { from: s.from, url: "" };
  });
}
