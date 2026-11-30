/**
 * The key results on real sold prices are sealed with (lib/api/result-seal.ts), kept in the providers' answer table
 * (model DataCache) under its own name, as the listing photos' key is (lib/pictures/listing-photo-store.ts; no schema
 * change):
 *
 *   deals:result-seal-key   a random key, made by the first request that needs it and shared by every copy of the
 *                           server; it does not expire.
 *
 * Each copy holds it for ten minutes at most, and the save action reads it again at once when a seal does not check
 * out with the one it holds, so a key row deleted (and made again) is taken up everywhere within ten minutes.
 */
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";

const PROVIDER = "deals";
const KEY_NAME = "deals:result-seal-key";
const NEVER = new Date("2100-01-01T00:00:00.000Z");
const KEY_FOR_MS = 10 * 60_000;

let cached: { key: string; at: number } | null = null;

/** The seal's key. `fresh`: read it from the database, not from what this copy of the server holds. */
export async function resultSealKey(opts: { fresh?: boolean; now?: Date } = {}): Promise<string> {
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
  if (!row || !/^[0-9a-f]{64}$/.test(row.payload)) throw new Error("the result seal key could not be made");
  cached = { key: row.payload, at: now.getTime() };
  return row.payload;
}
