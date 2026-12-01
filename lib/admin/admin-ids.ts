/**
 * The admins' accounts, asked of the sign-in service and remembered. The asking stands in front of every analysis and
 * every deal-finder call (lib/admin/who.ts), and of each counted visit (lib/visits/keep.ts), so it is bounded three
 * ways (the review of 2026-11-29):
 *
 *   - an answer is kept ten minutes; "could not be asked" is kept one, so a service that is down is not asked again
 *     on every request;
 *   - whoever asks while an answer is on its way waits for that one asking: a burst of requests is one lookup;
 *   - nobody waits for the sign-in service longer than three seconds. Past that the people waiting are told "could
 *     not be asked", and the asking itself is left to finish: if it then succeeds, its answer is kept for those who ask
 *     next, so a service that is merely slow all afternoon (3.5 seconds, say) does not leave the owner on the free plan
 *     all afternoon. A late failure changes nothing.
 *
 * "Could not be asked" is null, and it means nobody is known to be an admin: an admin is then treated as anyone else,
 * never anyone else as an admin.
 *
 * `lastKnown()` is the last list that was read, whenever (null before the first): for the one thing that must not
 * change with a minute of "could not be asked", whose pool a sold-price lookup is written down under
 * (lib/data/rentcast-for.ts). Nothing else is given more by it.
 *
 * Pure: the asking itself is handed in (the app's is in lib/visits/keep.ts), so this can be tested without the service.
 */
import { kind, within } from "@/lib/data/asker";

export interface AdminIdsOptions {
  knownForMs?: number;
  unknownForMs?: number;
  /** How long anyone waits for one asking. */
  timeoutMs?: number;
  now?: () => number;
}

export const ADMIN_LOOKUP_MS = 3_000;

export type RememberedAdminIds = (() => Promise<Set<string> | null>) & { lastKnown: () => Set<string> | null };

export function rememberedAdminIds(read: () => Promise<Set<string>>, o: AdminIdsOptions = {}): RememberedAdminIds {
  const knownFor = o.knownForMs ?? 10 * 60_000;
  const unknownFor = o.unknownForMs ?? 60_000;
  const timeout = o.timeoutMs ?? ADMIN_LOOKUP_MS;
  const now = o.now ?? Date.now;
  /** What is remembered, and which asking said it (askings are numbered in the order they were started). */
  let known: { at: number; ids: Set<string> | null; asking: number } | null = null;
  let waiting: Promise<Set<string> | null> | null = null;
  let started = 0;
  /** The newest list read, and which asking read it. */
  let lastGood: { ids: Set<string>; asking: number } | null = null;
  /** An answer (not a "could not be asked") that is still within its ten minutes. */
  const freshAnswer = () => (known !== null && known.ids !== null && now() - known.at < knownFor ? known.ids : null);
  const ask = () => {
    if (known && now() - known.at < (known.ids ? knownFor : unknownFor)) return Promise.resolve(known.ids);
    if (waiting) return waiting;
    const mine = ++started;
    // Started inside a promise, so an asking that throws at once is an asking that failed.
    const reading = Promise.resolve().then(read);
    // The answer itself, whenever it comes, in time or late: kept, unless a later asking has already answered. A
    // failure is never kept from here (a late one changes nothing; one in time is dealt with below).
    reading.then(
      (ids) => {
        if (!known || known.ids === null || known.asking <= mine) known = { at: now(), ids, asking: mine };
        if (!lastGood || lastGood.asking <= mine) lastGood = { ids, asking: mine };
      },
      () => {},
    );
    waiting = within(reading, timeout, () => new Error("the sign-in service did not answer in time"))
      .then(
        (ids): Set<string> | null => ids,
        (err) => {
          console.error("[admin] the admins could not be read", kind(err));
          // "Could not be asked", for a minute: unless an answer has come in the meantime (an earlier asking's, late).
          const answered = freshAnswer();
          if (!answered) known = { at: now(), ids: null, asking: mine };
          return answered;
        },
      )
      .then((ids) => {
        waiting = null;
        return ids;
      });
    return waiting;
  };
  return Object.assign(ask, { lastKnown: () => lastGood?.ids ?? null });
}
