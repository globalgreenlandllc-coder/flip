/**
 * What the listing-photo address keeps in the database, in the providers' answer table (model DataCache), each under
 * its own name as the visits' day key and the pictures' pause are (no schema change):
 *
 *   pictures:listing-photo-key            the random key the signatures are made with (lib/pictures/listing-photo-sign.ts)
 *   pictures:listing-photos:<user>:<hour> how many listing photos the person had fetched that hour (the cap)
 *   pictures:cover-photos:<user>:<hour>   the same for the cards' photos in My deals (their own cap, 2026-12-01)
 *   pictures:asks:<user>:<minute>          how many times the person looked up or added pictures that minute
 *                                          (GET and PUT /api/v1/pictures; the cap is lib/api/pictures.ts')
 *
 * The key is made by the first request that needs it and shared by every copy of the server; it does not expire. Each
 * copy holds it for ten minutes at most, and reads it again at once when a signature does not check out with the one
 * it holds, so a key row deleted (and made again) is taken up everywhere within ten minutes.
 */
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import type { PhotoKind } from "./listing-photo";

const PROVIDER = "pictures";
const KEY_NAME = "pictures:listing-photo-key";
const COUNT_PREFIX = "pictures:listing-photos:";
const COVER_PREFIX = "pictures:cover-photos:";
const NEVER = new Date("2100-01-01T00:00:00.000Z");
const HOUR_MS = 3_600_000;
const KEY_FOR_MS = 10 * 60_000;

let cached: { key: string; at: number } | null = null;

/** The signatures' key. `fresh`: read it from the database, not from what this copy of the server holds. */
export async function listingPhotoKey(opts: { fresh?: boolean; now?: Date } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  if (!opts.fresh && cached && now.getTime() - cached.at < KEY_FOR_MS) return cached.key;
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
  cached = { key: row.payload, at: now.getTime() };
  return row.payload;
}

/**
 * Counts one more listing photo for the person this hour and gives the count it makes, in one statement: the row is
 * made at 1 or its count raised by 1 and read back together, so requests arriving at once are each counted, every
 * one. A failure throws (the caller turns the photo away). The times are written as UTC, as the app's own writes are.
 */
export async function countListingPhoto(userId: string, now = new Date(), kind: PhotoKind = "room"): Promise<number> {
  const hour = new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS);
  return countUp(`${kind === "cover" ? COVER_PREFIX : COUNT_PREFIX}${userId}:${hour.toISOString().slice(0, 13)}`, new Date(hour.getTime() + 2 * HOUR_MS), now);
}

const ASK_PREFIX = "pictures:asks:";
const MINUTE_MS = 60_000;

/** Counts one more look-up or add of pictures (GET / PUT /api/v1/pictures) for the person this minute, as above. */
export async function countPictureAsk(userId: string, now = new Date()): Promise<number> {
  const minute = new Date(Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS);
  return countUp(`${ASK_PREFIX}${userId}:${minute.toISOString().slice(0, 16)}`, new Date(minute.getTime() + 2 * MINUTE_MS), now);
}

/** Deletes the per-minute counts whose time is over (each is kept two minutes). How many went. */
export async function sweepPictureAskCounts(now = new Date()): Promise<number> {
  const gone = await db.dataCache.deleteMany({ where: { key: { startsWith: ASK_PREFIX }, expiresAt: { lt: now } } });
  return gone.count;
}

/** One more under `key`, made at 1 or raised by 1 and read back in one statement. */
async function countUp(key: string, expires: Date, now: Date): Promise<number> {
  const rows = await db.$queryRaw<{ payload: string }[]>`
    INSERT INTO "DataCache" ("key", "provider", "fetchedAt", "expiresAt", "payload")
    VALUES (${key}, ${PROVIDER}, ${now.toISOString()}::timestamp(3), ${expires.toISOString()}::timestamp(3), '1')
    ON CONFLICT ("key") DO UPDATE SET "payload" = ((CASE WHEN "DataCache"."payload" ~ '^[0-9]{1,9}$' THEN "DataCache"."payload"::integer ELSE 0 END) + 1)::text
    RETURNING "payload"`;
  const count = Number.parseInt(rows[0]?.payload ?? "", 10);
  if (!Number.isInteger(count) || count < 1) throw new Error("the count could not be read");
  return count;
}

/** Deletes the hourly counts (rooms' and covers') whose time is over (each is kept two hours). How many went. */
export async function sweepListingPhotoCounts(now = new Date()): Promise<number> {
  const gone = await db.dataCache.deleteMany({ where: { OR: [{ key: { startsWith: COUNT_PREFIX } }, { key: { startsWith: COVER_PREFIX } }], expiresAt: { lt: now } } });
  return gone.count;
}
