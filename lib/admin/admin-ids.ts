/**
 * The admins' accounts, asked of the sign-in service and remembered. The asking stands in front of every analysis and
 * every deal-finder call (lib/admin/who.ts), and of each counted visit (lib/visits/keep.ts), so it is bounded three
 * ways (the review of 2026-11-29):
 *
 *   - an answer is kept ten minutes; "could not be asked" is kept one, so a service that is down is not asked again
 *     on every request;
 *   - whoever asks while an answer is on its way waits for that one asking: a burst of requests is one lookup;
 *   - the asking gets three seconds. Past that it counts as "could not be asked": nobody waits longer than that for
 *     the sign-in service, and what it says afterwards is not used.
 *
 * "Could not be asked" is null, and it means nobody is known to be an admin: an admin is then treated as anyone else,
 * never anyone else as an admin.
 *
 * Pure: the asking itself is handed in (the app's is in lib/visits/keep.ts), so this can be tested without the service.
 */
import { kind, within } from "@/lib/data/asker";

export interface AdminIdsOptions {
  knownForMs?: number;
  unknownForMs?: number;
  /** How long one asking may take. */
  timeoutMs?: number;
  now?: () => number;
}

export const ADMIN_LOOKUP_MS = 3_000;

export function rememberedAdminIds(read: () => Promise<Set<string>>, o: AdminIdsOptions = {}): () => Promise<Set<string> | null> {
  const knownFor = o.knownForMs ?? 10 * 60_000;
  const unknownFor = o.unknownForMs ?? 60_000;
  const timeout = o.timeoutMs ?? ADMIN_LOOKUP_MS;
  const now = o.now ?? Date.now;
  let known: { at: number; ids: Set<string> | null } | null = null;
  let asking: Promise<Set<string> | null> | null = null;
  return () => {
    if (known && now() - known.at < (known.ids ? knownFor : unknownFor)) return Promise.resolve(known.ids);
    asking ??= within(
      // Started inside a promise, so an asking that throws at once is an asking that failed.
      Promise.resolve().then(read),
      timeout,
      () => new Error("the sign-in service did not answer in time"),
    )
      .then(
        (ids): Set<string> | null => ids,
        (err) => {
          console.error("[admin] the admins could not be read", kind(err));
          return null;
        },
      )
      .then((ids) => {
        known = { at: now(), ids };
        asking = null;
        return ids;
      });
    return asking;
  };
}
