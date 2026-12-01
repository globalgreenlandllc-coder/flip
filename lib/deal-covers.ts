/**
 * The picture on a deal's card in My deals (2026-12-01, the design's cards): the deal's kept cover address
 * (Deal.coverUrl: the first listing photo its analysis read, from the server-checked photo sources when it was saved,
 * lib/api/save-deal.ts), shown through RenoFlip's photo address with this person's cover signature on it
 * (lib/pictures/listing-photo-sign.ts kind "cover": its own hourly cap, kept by their browser for a day). A deal with no
 * listing photo (an upload, Quick numbers, a deal saved before photo sources were kept) has none: its card keeps the
 * quiet panel.
 *
 * Server only. Nothing is read out of a payload: the address comes from its own column, and is checked again here.
 */
import { firstWebPhoto } from "./deal-cover-photo";
import { listingPhotoPath } from "./pictures/listing-photo";
import { signPhotoUrl } from "./pictures/listing-photo-sign";
import { listingPhotoKey } from "./pictures/listing-photo-store";

/** Each deal's cover, by id, from the person's own deal rows: RenoFlip's cover address, signed for them. Deals with none are left out. */
export async function dealCovers(userId: string, rows: { id: string; coverUrl: string | null }[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const found = rows.map((r) => ({ id: r.id, url: firstWebPhoto([{ from: "listing", url: r.coverUrl }]) })).filter((r): r is { id: string; url: string } => r.url !== null);
  if (found.length === 0) return out;
  try {
    const key = await listingPhotoKey();
    for (const r of found) out.set(r.id, listingPhotoPath(r.url, signPhotoUrl(key, userId, r.url, "cover"), "cover"));
  } catch (err) {
    // Cards without pictures are still the deals: the list is shown either way.
    console.error("[deals] the cards' photos could not be signed", err instanceof Error ? err.name : err);
  }
  return out;
}
