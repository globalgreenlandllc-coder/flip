import type { FinderRepair, NoPhotos } from "./types";

/**
 * A result's no-photos mark (Report.noPhotos, NoSalesBase.noPhotos) as it is kept, read and shown (2026-11-30). The mark
 * is what keeps a deal finder home worked on a repair choice from ever being a GO (gate.ts NO_PHOTOS), so a mark that is
 * there is never dropped, whatever shape it came in (a saved deal is the browser's copy): one that names one of the
 * finder's three repairs is kept as it is; any other (`true`, a word the finder never sends, an object without a repair)
 * is kept as a mark, with the repair its house's condition stands for (screen.ts REPAIR_CONDITION, read backwards), or
 * medium where that says nothing. Absent (undefined or null): no mark. Pure, imports nothing but types.
 */

export const isFinderRepair = (v: unknown): v is FinderRepair => v === "light" || v === "medium" || v === "heavy";

/** The repair each finder condition stands for: screen.ts REPAIR_CONDITION read backwards (no-photos-mark.test checks it). */
export const REPAIR_OF_CONDITION: Record<string, FinderRepair> = { average: "light", dated: "medium", distressed: "heavy" };

/** The mark as it may be kept: one of the three repairs, or none when there is no mark at all. */
export function keptNoPhotos(mark: unknown, condition?: unknown): NoPhotos | undefined {
  if (mark === undefined || mark === null) return undefined;
  const repair = typeof mark === "object" ? (mark as { repair?: unknown }).repair : undefined;
  if (isFinderRepair(repair)) return { repair };
  return { repair: typeof condition === "string" && Object.hasOwn(REPAIR_OF_CONDITION, condition) ? REPAIR_OF_CONDITION[condition] : "medium" };
}
