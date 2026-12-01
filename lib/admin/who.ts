/**
 * Is this account an admin's? For the places that give the people who run the site something a visitor does not get:
 * a month of analyses that is not the free plan's (lib/usage/limits.ts limitsFor) and no share of their own in the
 * sold-price lookups (lib/data/rentcast-for.ts). The admins are the verified addresses in FLIP_ADMIN_EMAILS
 * (access.ts); their accounts are asked of the sign-in service at most every ten minutes, one asking however many ask
 * at once, and never for longer than three seconds (lib/admin/admin-ids.ts, lib/visits/keep.ts adminIds). When it
 * cannot be asked, or does not answer in time, the answer is "no": an admin is then treated as anyone else for a
 * minute, and nobody else is ever treated as an admin. So this never holds an analysis up for long, and never fails it.
 */
/** Loaded when first asked: lib/visits/keep.ts brings the sign-in service and the database with it. */
const fromSignIn = async () => (await import("@/lib/visits/keep")).adminIds();

/**
 * The last list of admins that was read, even when it cannot be read just now; null before the first. Only for whose
 * pool a sold-price lookup is written down under (lib/data/rentcast-for.ts).
 */
export async function lastKnownAdminIdSet(): Promise<Set<string> | null> {
  try {
    return (await import("@/lib/visits/keep")).lastKnownAdminIds();
  } catch {
    return null;
  }
}

/** The admins' accounts, or null when they cannot be read just now (then nobody is treated as an admin). */
export async function adminIdSet(ids: () => Promise<Set<string> | null> = fromSignIn): Promise<Set<string> | null> {
  try {
    return await ids();
  } catch (err) {
    console.error("[admin] the admins could not be read", err instanceof Error ? err.name : err);
    return null;
  }
}

export async function isAdminId(userId: string | null | undefined, ids: () => Promise<Set<string> | null> = fromSignIn): Promise<boolean> {
  if (!userId) return false;
  try {
    return (await ids())?.has(userId) ?? false;
  } catch (err) {
    console.error("[admin] the admins could not be read", err instanceof Error ? err.name : err);
    return false;
  }
}
