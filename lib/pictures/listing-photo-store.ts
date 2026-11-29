/**
 * What the listing-photo address keeps in the database, in the providers' answer table (model DataCache), each under
 * its own name as the visits' day key and the pictures' pause are (no schema change):
 *
 *   pictures:listing-photo-key            the random key the signatures are made with (lib/pictures/listing-photo-sign.ts)
 *   pictures:listing-photos:<user>:<hour> how many listing photos the person had fetched that hour (the cap)
 *
 * The key is made by the first request that needs it and shared by every copy of the server; it does not expire.
 * Deleting its row makes a new one, after which the photos of results already open show again only after a reload of a
 * saved deal (a new result can be run again).
 */
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";

const PROVIDER = "pictures";
const KEY_NAME = "pictures:listing-photo-key";
const NEVER = new Date("2100-01-01T00:00:00.000Z");
const HOUR_MS = 3_600_000;

let cached: string | null = null;

export async function listingPhotoKey(now = new Date()): Promise<string> {
  if (cached) return cached;
  let row = await db.dataCache.findUnique({ where: { key: KEY_NAME }, select: { payload: true } });
  if (!row) {
    try {
      row = await db.dataCache.create({ data: { key: KEY_NAME, provider: PROVIDER, fetchedAt: now, expiresAt: NEVER, payload: randomBytes(32).toString("hex") }, select: { payload: true } });
    } catch {
      // Another copy of the server made it at the same moment.
      row = await db.dataCache.findUnique({ where: { key: KEY_NAME }, select: { payload: true } });
    }
  }
  if (!row || !/^[0-9a-f]{64}$/.test(row.payload)) throw new Error("the listing photo key could not be made");
  cached = row.payload;
  return cached;
}

/**
 * Counts one more listing photo for the person this hour and says how many that makes. The count is changed only if it
 * is still what was read (so two requests at once are both counted); after a few lost races the request is counted as
 * allowed rather than turned away, and the next one counts again.
 */
export async function countListingPhoto(userId: string, now = new Date()): Promise<number> {
  const hour = new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS);
  const key = `pictures:listing-photos:${userId}:${hour.toISOString().slice(0, 13)}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await db.dataCache.findUnique({ where: { key }, select: { payload: true } });
    if (!row) {
      try {
        await db.dataCache.create({ data: { key, provider: PROVIDER, fetchedAt: now, expiresAt: new Date(hour.getTime() + 2 * HOUR_MS), payload: "1" } });
        return 1;
      } catch {
        continue;
      }
    }
    const next = (Number.parseInt(row.payload, 10) || 0) + 1;
    const changed = await db.dataCache.updateMany({ where: { key, payload: row.payload }, data: { payload: String(next) } });
    if (changed.count === 1) return next;
  }
  return 0;
}
