/**
 * The picture on a deal's card in My deals (2026-12-01, the design's cards): the first listing photo the deal's
 * analysis read (its kept photoSources, lib/pictures/listing-photo.ts), shown through RenoFlip's photo address with
 * this person's signature on it (lib/pictures/listing-photo-sign.ts), as the deal page shows its rooms. A deal with no
 * listing photo (an upload, Quick numbers, a deal saved before photo sources were kept) has none: its card keeps the
 * quiet panel.
 *
 * Server only. Only the first photo address of each deal is read out of its payload, in one question (which photo:
 * lib/deal-cover-photo.ts).
 */
import { db } from "./db";
import { firstWebPhoto, parseList } from "./deal-cover-photo";
import { listingPhotoPath } from "./pictures/listing-photo";
import { signPhotoUrl } from "./pictures/listing-photo-sign";
import { listingPhotoKey } from "./pictures/listing-photo-store";

/** Each deal's cover, by id: RenoFlip's signed address for its first listing photo. Deals with none are left out. */
export async function dealCovers(userId: string, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  try {
    // The list as text, not through jsonb: a payload holding a NUL or half an emoji (which jsonb refuses) must not blank
    // every card (lib/usage/progress-store.ts met that). The list is a flat array of small objects: its first "]" ends it.
    // Spaces around the colon are allowed (a payload rewritten by the database has them; JSON.stringify writes none).
    const rows = await db.$queryRaw<{ id: string; sources: string | null }[]>`
      SELECT "id", substring("payload" from '"photoSources"\\s*:\\s*(\\[[^]]*\\])') AS "sources" FROM "Deal" WHERE "userId" = ${userId} AND "id" = ANY(${ids})`;
    const found = rows.map((r) => ({ id: r.id, url: firstWebPhoto(parseList(r.sources)) })).filter((r): r is { id: string; url: string } => r.url !== null);
    if (found.length === 0) return out;
    const key = await listingPhotoKey();
    for (const r of found) out.set(r.id, listingPhotoPath(r.url, signPhotoUrl(key, userId, r.url)));
  } catch (err) {
    // Cards without pictures are still the deals: the list is shown either way.
    console.error("[deals] the cards' photos could not be read", err instanceof Error ? err.name : err);
  }
  return out;
}
