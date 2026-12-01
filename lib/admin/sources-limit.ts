/**
 * Admin → Listing sources asks a dozen outside sites for each check, so an admin has CHECKS_PER_HOUR checks in each
 * clock hour (UTC) (2026-11-30). Each check takes one of the hour's numbered slots, a row of its own in the data cache
 * that already holds RentCast's answers (key admin:listing-sources:v2:<admin>:<hour>:<n>, gone after the hour), made
 * with "create, or fail if it is there": the database decides who gets a slot, so checks sent at once never get more
 * than CHECKS_PER_HOUR between them. No database change. A slot that cannot be taken for any other reason stops the
 * check (fails closed): a site is never asked more than the limit says because the database was busy.
 */
export const CHECKS_PER_HOUR = 10;
const HOUR_MS = 60 * 60_000;
const PROVIDER = "admin";

export interface SlotStore {
  /** Makes the row under `key`; false when one is there already. Anything else throws. */
  claim(entry: { key: string; provider: string; payload: string; fetchedAt: Date; expiresAt: Date }): Promise<boolean>;
}

export type LimitAnswer = { ok: true; left: number } | { ok: false; why: string };

export const slotKey = (userId: string, hour: number, n: number) => `admin:listing-sources:v2:${userId}:${hour}:${n}`;

/** Takes one check from the admin's hour, or says why not. */
export async function takeSourcesCheck(store: SlotStore, userId: string, now: Date): Promise<LimitAnswer> {
  const hour = Math.floor(now.getTime() / HOUR_MS);
  const ends = (hour + 1) * HOUR_MS;
  for (let n = 1; n <= CHECKS_PER_HOUR; n++) {
    let taken: boolean;
    try {
      taken = await store.claim({ key: slotKey(userId, hour, n), provider: PROVIDER, payload: "1", fetchedAt: now, expiresAt: new Date(ends + 60_000) });
    } catch (err) {
      console.error("[sources] the check count could not be kept", err instanceof Error ? err.name : err);
      return { ok: false, why: "RenoFlip could not count your checks just now. Try again in a minute." };
    }
    if (taken) return { ok: true, left: CHECKS_PER_HOUR - n };
  }
  const minutes = Math.max(1, Math.ceil((ends - now.getTime()) / 60_000));
  return { ok: false, why: `${CHECKS_PER_HOUR} checks an hour: the next one opens in ${minutes} minute${minutes === 1 ? "" : "s"}, at the top of the hour.` };
}
