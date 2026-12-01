/**
 * Admin → Listing sources asks a dozen outside sites for each check, so an admin has CHECKS_PER_HOUR checks an hour
 * (2026-11-30). The count is kept in the data cache that already holds RentCast's answers (one row per admin, gone after
 * an hour), not in a table of its own: no database change. A count that cannot be read or written stops the check
 * (fails closed): a site is never asked more than the limit says because the database was busy.
 */
export const CHECKS_PER_HOUR = 10;
const HOUR_MS = 60 * 60_000;
const PROVIDER = "admin";

export interface LimitStore {
  cacheGet(key: string, at: Date): Promise<{ payload: string; fetchedAt: Date } | null>;
  cachePut(entry: { key: string; provider: string; payload: string; fetchedAt: Date; expiresAt: Date }): Promise<void>;
}

export type LimitAnswer = { ok: true; left: number } | { ok: false; why: string };

const keyFor = (userId: string) => `admin:listing-sources:v1:${userId}`;

/** Takes one check from the admin's hour, or says why not. */
export async function takeSourcesCheck(store: LimitStore, userId: string, now: Date): Promise<LimitAnswer> {
  const key = keyFor(userId);
  let times: number[] = [];
  try {
    const kept = await store.cacheGet(key, now);
    if (kept) {
      const parsed = JSON.parse(kept.payload) as unknown;
      if (Array.isArray(parsed)) times = parsed.filter((t): t is number => typeof t === "number" && Number.isFinite(t));
    }
  } catch (err) {
    console.error("[sources] the check count could not be read", err instanceof Error ? err.name : err);
    return { ok: false, why: "RenoFlip could not count your checks just now. Try again in a minute." };
  }
  const recent = times.filter((t) => t > now.getTime() - HOUR_MS && t <= now.getTime());
  if (recent.length >= CHECKS_PER_HOUR) {
    const opens = new Date(Math.min(...recent) + HOUR_MS);
    const minutes = Math.max(1, Math.ceil((opens.getTime() - now.getTime()) / 60_000));
    return { ok: false, why: `${CHECKS_PER_HOUR} checks an hour: the next one opens in ${minutes} minute${minutes === 1 ? "" : "s"}.` };
  }
  recent.push(now.getTime());
  try {
    await store.cachePut({ key, provider: PROVIDER, payload: JSON.stringify(recent), fetchedAt: now, expiresAt: new Date(now.getTime() + HOUR_MS) });
  } catch (err) {
    console.error("[sources] the check count could not be written", err instanceof Error ? err.name : err);
    return { ok: false, why: "RenoFlip could not count your checks just now. Try again in a minute." };
  }
  return { ok: true, left: CHECKS_PER_HOUR - recent.length };
}
