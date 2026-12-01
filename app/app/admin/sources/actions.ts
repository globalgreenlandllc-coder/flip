"use server";

import { currentUser } from "@clerk/nextjs/server";
import { adminEmails, isAdmin } from "@/lib/admin/access";
import { takeSourcesCheck, type SlotStore } from "@/lib/admin/sources-limit";
import { db } from "@/lib/db";
import { safeFetch } from "@/lib/net/safe-fetch";
import { checkSources } from "@/lib/listing/sources-check";
import { sourceHome } from "@/lib/listing/sources";
import type { SourceRow } from "@/lib/listing/source-words";

/**
 * Admin → Listing sources: one check of the candidate listing sites for one home (lib/listing/sources-check.ts). Who is
 * asking is checked as the admin page checks it (lib/admin/access.ts); anyone else is told there is nothing here. Then
 * the form is read again (nothing the browser sent reaches a web address unchecked), then the admin's hourly count
 * (lib/admin/sources-limit.ts), then the sites, one after another, in at most 45 seconds.
 *
 * A result, not a throw: the message of an error thrown from a server action never reaches the browser.
 */
/** The hour's slots in the data cache: a row made, or the database's own "it is there already" (P2002, its unique key). */
const slots: SlotStore = {
  async claim(entry) {
    try {
      await db.dataCache.create({ data: entry });
      return true;
    } catch (err) {
      if ((err as { code?: unknown } | null)?.code === "P2002") return false;
      throw err;
    }
  },
};

export type SourcesAnswer = { ok: true; rows: SourceRow[]; left: number; at: string } | { ok: false; error: string };

export async function checkListingSources(input: unknown): Promise<SourcesAnswer> {
  const user = await currentUser().catch(() => null);
  if (!user || !isAdmin(user, adminEmails())) return { ok: false, error: "Not found." };
  const given = (input ?? {}) as { address?: unknown; mls?: unknown; price?: unknown };
  const home = sourceHome(given);
  if ("error" in home) return { ok: false, error: home.error };
  const now = new Date();
  const limit = await takeSourcesCheck(slots, user.id, now);
  if (!limit.ok) return { ok: false, error: limit.why };
  try {
    const rows = await checkSources(home, { fetch: safeFetch });
    return { ok: true, rows, left: limit.left, at: now.toISOString() };
  } catch (err) {
    console.error("[sources] the check failed", err instanceof Error ? err.name : err);
    return { ok: false, error: "The check could not be finished just now. Try again in a minute." };
  }
}
