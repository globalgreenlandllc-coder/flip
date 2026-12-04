import { clerkClient } from "@clerk/nextjs/server";

/** Who an account is, as the sign-in service has it now. RenoFlip's own database keeps no name and no email address. */
export interface Person {
  name: string | null;
  firstName: string | null;
  email: string | null;
}

/** The sign-in service answers for at most this many accounts a call. */
const PER_CALL = 100;

/**
 * The names and addresses of these accounts, for an admin page to say who is who (Admin → Messages, Admin → Money).
 * Null when the sign-in service could not be asked: the page then says the names are missing, and shows the rest.
 * An account the service no longer has is simply not in the answer.
 */
export async function peopleOf(ids: readonly string[]): Promise<Map<string, Person> | null> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  try {
    const client = await clerkClient();
    const out = new Map<string, Person>();
    for (let i = 0; i < unique.length; i += PER_CALL) {
      const res = await client.users.getUserList({ userId: unique.slice(i, i + PER_CALL), limit: PER_CALL });
      for (const u of res.data) out.set(u.id, { name: [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username || null, firstName: u.firstName ?? null, email: u.primaryEmailAddress?.emailAddress ?? u.emailAddresses[0]?.emailAddress ?? null });
    }
    return out;
  } catch (err) {
    console.error("[admin] could not read who these accounts are", err instanceof Error ? err.name : err);
    return null;
  }
}
