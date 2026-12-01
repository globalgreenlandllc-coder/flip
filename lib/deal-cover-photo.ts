/**
 * Which photo is a deal's cover in My deals (lib/deal-covers.ts reads and signs it): the first listing photo at a web
 * address among the sources the deal's analysis kept. Pure: no database.
 */
import { cleanPhotoSources } from "./pictures/listing-photo";

/** The kept list as the database gave it (its text), or nothing when it does not read. */
export function parseList(text: string | null | undefined): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The first photo at a web address among a deal's kept sources, or null. */
export function firstWebPhoto(sources: unknown): string | null {
  const clean = cleanPhotoSources(sources) ?? [];
  for (const s of clean) if (s.from !== "upload" && s.url) return s.url;
  return null;
}
