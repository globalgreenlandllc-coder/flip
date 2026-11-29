import { db } from "@/lib/db";

/**
 * When the picture service refuses for billing or quota, every next call would be refused the same way (and could
 * start charging the moment credit is added at a rate nobody chose). So pictures stop for everyone for an hour, kept in
 * the providers' answer table (model DataCache) under its own name so every copy of the server sees it. An admin can
 * see it on the admin page; deleting the row (or the hour passing) lets pictures run again.
 */
const KEY = "pictures:paused";
const PROVIDER = "pictures";
export const PAUSE_MS = 60 * 60_000;

export async function picturesPausedUntil(now: Date): Promise<Date | null> {
  const row = await db.dataCache.findUnique({ where: { key: KEY }, select: { expiresAt: true } });
  return row && row.expiresAt > now ? row.expiresAt : null;
}

export async function pausePictures(now: Date, reason: string): Promise<void> {
  const data = { provider: PROVIDER, fetchedAt: now, expiresAt: new Date(now.getTime() + PAUSE_MS), payload: JSON.stringify({ reason: reason.slice(0, 300) }) };
  await db.dataCache.upsert({ where: { key: KEY }, create: { key: KEY, ...data }, update: data });
}
