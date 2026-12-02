/**
 * A person's Find deals setups in the database: one row a person (FinderSetups), the document as JSON text. Read and
 * written only by the person's own id, which every caller takes from the session and never from the request.
 *
 * Reading never fails the page: with the database out of reach, or a document that cannot be read, the person gets the
 * starting setups for that visit (and the log says so).
 */
import { db } from "@/lib/db";
import { defaultSetups, setupsFromStored, type FinderSetups } from "./setups";

export interface SetupsStore {
  read(userId: string): Promise<string | null>;
  write(userId: string, data: string): Promise<void>;
}

export const prismaSetups: SetupsStore = {
  async read(userId) {
    const row = await db.finderSetups.findUnique({ where: { userId }, select: { data: true } });
    return row?.data ?? null;
  },
  async write(userId, data) {
    await db.finderSetups.upsert({ where: { userId }, create: { userId, data }, update: { data } });
  },
};

/** The person's setups, or the starting ones on their own target. Signed out: the starting ones. */
export async function setupsOf(userId: string | null | undefined, target: number, store: SetupsStore = prismaSetups): Promise<{ setups: FinderSetups; saved: boolean }> {
  if (!userId) return { setups: defaultSetups(target), saved: false };
  try {
    return setupsFromStored(await store.read(userId), target);
  } catch (err) {
    console.error("[finder] the setups could not be read; the starting ones are used for this visit", err instanceof Error ? err.name : err);
    return { setups: defaultSetups(target), saved: false };
  }
}

export async function saveSetups(userId: string, setups: FinderSetups, store: SetupsStore = prismaSetups): Promise<void> {
  await store.write(userId, JSON.stringify(setups));
}
