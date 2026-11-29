/**
 * Pictures made on a result that is never saved are not kept for ever (the review of 2026-11-28): each time a person
 * asks for a new picture, their pictures older than KEEP_UNSAVED_DAYS that none of their saved deals keeps are deleted,
 * with the photos they were made from. No scheduled job is needed; a person who never comes back keeps theirs only
 * until the store's own retention, which the owner sets.
 */
import { KEEP_UNSAVED_DAYS } from "./keep";
import { pictureKeys, validOwner, validPictureId, type PictureStorage } from "./storage";

export { KEEP_UNSAVED_DAYS };
const DAY_MS = 86_400_000;

/** The ids of the person's pictures older than the cut-off that no saved deal keeps; deleted. Returns them. */
export async function cleanupOldPictures(storage: PictureStorage, owner: string, now: Date, keptByDeals: (ids: string[]) => Promise<Set<string>>, days = KEEP_UNSAVED_DAYS): Promise<string[]> {
  if (!validOwner(owner)) return [];
  const files = await storage.list(`pictures/${owner}/`);
  // A picture's age is its newest file's (the picture and its photo are stored together).
  const newest = new Map<string, number>();
  for (const f of files) {
    const id = f.key.split("/")[2];
    if (!validPictureId(id)) continue;
    newest.set(id, Math.max(newest.get(id) ?? 0, f.uploadedAt.getTime()));
  }
  const old = [...newest].filter(([, at]) => now.getTime() - at > days * DAY_MS).map(([id]) => id);
  if (old.length === 0) return [];
  const kept = await keptByDeals(old);
  const gone = old.filter((id) => !kept.has(id));
  if (gone.length) await storage.del(gone.flatMap((id) => pictureKeys(owner, id)));
  return gone;
}
