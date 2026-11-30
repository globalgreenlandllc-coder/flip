/**
 * A person's numbers in the database: one row a person (PersonNumbers), the document as JSON text. Read and written
 * only by the person's own id, which every caller takes from the session and never from the request.
 *
 * Reading never fails a page or an analysis: with the database out of reach, or a document that cannot be read, the
 * person gets the typical numbers for that request (and the log says so).
 */
import { db } from "@/lib/db";
import type { MoneyTerms } from "@/lib/engine/money";
import { TYPICAL_NUMBERS, personFromStored, type PersonNumbers } from "./terms";

export interface NumbersStore {
  read(userId: string): Promise<string | null>;
  write(userId: string, data: string): Promise<void>;
  remove(userId: string): Promise<void>;
}

export const prismaNumbers: NumbersStore = {
  async read(userId) {
    const row = await db.personNumbers.findUnique({ where: { userId }, select: { data: true } });
    return row?.data ?? null;
  },
  async write(userId, data) {
    await db.personNumbers.upsert({ where: { userId }, create: { userId, data }, update: { data } });
  },
  async remove(userId) {
    await db.personNumbers.deleteMany({ where: { userId } });
  },
};

/** The person's numbers, or the typical ones. Signed out: the typical ones. */
export async function numbersOf(userId: string | null | undefined, store: NumbersStore = prismaNumbers): Promise<PersonNumbers> {
  if (!userId) return TYPICAL_NUMBERS;
  try {
    return personFromStored(await store.read(userId));
  } catch (err) {
    console.error("[numbers] could not be read; the typical numbers are used for this request", err instanceof Error ? err.name : err);
    return TYPICAL_NUMBERS;
  }
}

export async function saveNumbers(userId: string, money: MoneyTerms, store: NumbersStore = prismaNumbers): Promise<void> {
  await store.write(userId, JSON.stringify(money));
}

export async function forgetNumbers(userId: string, store: NumbersStore = prismaNumbers): Promise<void> {
  await store.remove(userId);
}
