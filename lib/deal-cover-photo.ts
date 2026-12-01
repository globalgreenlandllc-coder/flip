/**
 * Which photo is a deal's cover in My deals: the first listing photo (or photo link) at a web address among the photo
 * sources the server kept when the deal was saved (lib/api/save-deal.ts keeps it in Deal.coverUrl; the migration
 * 20261202020000_deal_stages filled it for older deals by the same rule; lib/deal-covers.ts signs it). Pure.
 */
import { cleanPhotoSources } from "./pictures/listing-photo";

/** The first photo at a web address among a deal's kept sources, or null. */
export function firstWebPhoto(sources: unknown): string | null {
  const clean = cleanPhotoSources(sources) ?? [];
  for (const s of clean) if (s.from !== "upload" && s.url) return s.url;
  return null;
}
