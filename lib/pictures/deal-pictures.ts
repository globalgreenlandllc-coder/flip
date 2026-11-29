import { db } from "@/lib/db";
import { cleanPictureRefs, type PictureRef } from "@/lib/api/pictures";
import type { DealPayload } from "@/lib/deals";
import { pictureKeys, pictureStorage } from "./storage";

const MAX_PAYLOAD_CHARS = 900_000;

/** Add a picture to one of the person's own saved deals (its payload's `pictures`; no schema change). */
export async function attachPictureToDeal(userId: string, dealId: string, ref: PictureRef): Promise<boolean> {
  const deal = await db.deal.findFirst({ where: { id: dealId, userId }, select: { id: true, payload: true } });
  if (!deal) return false;
  let payload: DealPayload;
  try {
    payload = JSON.parse(deal.payload) as DealPayload;
  } catch {
    return false;
  }
  const pictures = cleanPictureRefs([...(payload.pictures ?? []), ref].slice(-60));
  const stored = JSON.stringify({ ...payload, pictures });
  if (stored.length > MAX_PAYLOAD_CHARS) return false;
  const res = await db.deal.updateMany({ where: { id: deal.id, userId }, data: { payload: stored } });
  return res.count === 1;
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
