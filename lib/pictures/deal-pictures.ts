import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { withPicture, type PictureRef } from "@/lib/api/pictures";
import { changePayload, columnsDiffer, type DealColumnsChange, type PayloadStore } from "@/lib/api/deal-payload";

export type { DealColumnsChange };
import { pictureKeys, pictureStorage } from "./storage";

/**
 * A deal's payload as lib/api/deal-payload.ts changes it: read, and written only if it is still what was read.
 * `columns`: the columns to write with the payload, as the change worked them out (null: the payload alone).
 */
export function dealPayloadStore(userId: string, dealId: string, columns?: () => DealColumnsChange | null): PayloadStore {
  // The columns the row held when it was last read (only read when this store writes columns).
  let held: DealColumnsChange | null = null;
  return {
    read: async () => {
      if (!columns) return (await db.deal.findFirst({ where: { id: dealId, userId }, select: { payload: true } }))?.payload ?? null;
      const row = await db.deal.findFirst({ where: { id: dealId, userId }, select: { payload: true, verdict: true, arv: true, maxOffer: true, profit: true } });
      held = row ? { verdict: row.verdict, arv: row.arv, maxOffer: row.maxOffer, profit: row.profit } : null;
      return row?.payload ?? null;
    },
    ...(columns ? { columnsStale: () => columnsDiffer(columns() ?? null, held) } : {}),
    // One statement: the row is written only where its payload is still the text that was read. The text read is
    // compared by its md5 (Postgres' md5 of the text column is the same hash), so it is not sent back whole.
    swap: async (was, next) => {
      const hash = createHash("md5").update(was, "utf8").digest("hex");
      const c = columns?.() ?? null;
      const n = c
        ? await db.$executeRaw`UPDATE "Deal" SET "payload" = ${next}, "verdict" = ${c.verdict}, "arv" = ${c.arv}, "maxOffer" = ${c.maxOffer}, "profit" = ${c.profit} WHERE "id" = ${dealId} AND "userId" = ${userId} AND md5("payload") = ${hash}`
        : await db.$executeRaw`UPDATE "Deal" SET "payload" = ${next} WHERE "id" = ${dealId} AND "userId" = ${userId} AND md5("payload") = ${hash}`;
      return n === 1;
    },
  };
}

/**
 * Add a picture to one of the person's own saved deals (its payload's `pictures`; no schema change). Two pictures
 * landing at once (the whole-house run draws two at a time) are both kept: each is added to the payload as it stands
 * when it is written (lib/api/deal-payload.ts), never to a copy read before the other's write.
 */
export async function attachPictureToDeal(userId: string, dealId: string, ref: PictureRef): Promise<boolean> {
  return (await changePayload(dealPayloadStore(userId, dealId), (text) => withPicture(text, ref))).result === "changed";
}

/**
 * Delete a deal's pictures with the deal: the picture and the photo it was made from. A picture another of the
 * person's deals also keeps (the same result saved twice) stays for that one.
 */
export async function deletePicturesOf(userId: string, dealId: string, refs: PictureRef[]): Promise<void> {
  const storage = pictureStorage();
  if (!storage || refs.length === 0) return;
  for (const ref of refs) {
    const elsewhere = await db.deal.count({ where: { userId, id: { not: dealId }, payload: { contains: ref.id } } });
    if (elsewhere > 0) continue;
    await storage.del(pictureKeys(userId, ref.id)).catch((err) => console.error("[pictures] could not delete", err instanceof Error ? err.name : err));
  }
}

/** Which of these picture ids one of the person's saved deals keeps. */
export async function picturesKeptByDeals(userId: string, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const deals = await db.deal.findMany({ where: { userId, OR: ids.map((id) => ({ payload: { contains: id } })) }, select: { payload: true } });
  return new Set(ids.filter((id) => deals.some((d) => d.payload.includes(id))));
}
