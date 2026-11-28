/**
 * Deal Studio's room-by-room views (2026-11-28): which lines of the renovation plan belong to a room the photo reading
 * named, which of the person's own photos show it, and the order the rooms are shown in (the outside first, then the
 * kitchen and the baths, as the owner's design does).
 *
 * A line can belong to more than one view (the whole exterior is one line; flooring and paint are one line for the
 * whole house): it is the same line, and changing it in one view changes it everywhere, which the views say.
 *
 * Pure: no React, no network.
 */
import type { CategoryKey } from "./renovation";

export type RoomKind = "kitchen" | "bathroom" | "living" | "dining" | "bedroom" | "basement" | "exterior" | "garage" | "laundry" | "other";

/** The plan's lines a room of this kind is about, its own first. */
const OWN: Record<RoomKind, CategoryKey[]> = {
  exterior: ["exterior", "landscaping", "windows", "roof"],
  kitchen: ["kitchen"],
  bathroom: ["baths"],
  basement: ["basement"],
  living: [],
  dining: [],
  bedroom: [],
  garage: [],
  laundry: [],
  other: [],
};

/** Lines that cover the whole house (or the whole outside), with the words a view says about it. */
export const SHARED_LINE: Partial<Record<CategoryKey, string>> = {
  flooring: "One line for the whole house",
  paint: "One line for the whole house",
  exterior: "One line for the whole outside",
  landscaping: "One line for the whole lot",
  windows: "One line for every window",
  roof: "One line for the whole roof",
  baths: "One line for every bathroom",
};

const INSIDE: RoomKind[] = ["kitchen", "bathroom", "living", "dining", "bedroom", "basement", "laundry", "other"];

/** The lines that are this kind of room's own (not the whole-house flooring and paint). */
export function ownLines(kind: RoomKind): CategoryKey[] {
  return OWN[kind];
}

/** The plan lines a view of this room shows: its own, then (inside the house) flooring and paint. */
export function roomLines(kind: RoomKind): CategoryKey[] {
  return [...OWN[kind], ...(INSIDE.includes(kind) ? (["flooring", "paint"] as CategoryKey[]) : [])];
}

/** "2 of 5 · heavily dated": the photo reading's scale (lib/vision/schema.ts). */
export const CONDITION_WORDS: Record<number, string> = { 1: "gut it", 2: "heavily dated", 3: "dated but functional", 4: "updated", 5: "recently renovated" };

export function conditionWords(condition: number): string {
  const c = Math.min(5, Math.max(1, Math.round(condition)));
  return `${c} of 5 · ${CONDITION_WORDS[c]}`;
}

const RANK: Partial<Record<RoomKind, number>> = { exterior: 0, kitchen: 1, bathroom: 2 };

/** The rooms in the order shown: outside, kitchen, baths, then the rest as the photo reading listed them. */
export function orderRooms<T extends { room: RoomKind }>(rooms: T[]): T[] {
  return rooms
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (RANK[a.r.room] ?? 9) - (RANK[b.r.room] ?? 9) || a.i - b.i)
    .map(({ r }) => r);
}

/**
 * Which of the person's own photos show a room. The photo reading numbers the photos it was sent from 1, the person's
 * uploads first, then the listing's (lib/api/analyze.ts). That numbering matches the uploads shown here only when
 * every upload sent was read; otherwise the photos cannot be matched to rooms, and that is said rather than guessed.
 *
 * A photo the reading tied to this room alone is the room's photo (`shown`). One it also tied to other rooms (an
 * open-plan shot, say) is not called this room's: it comes back in `shared` with the other rooms' labels, so the screen
 * can say whose it is.
 *
 * `previews`: how many of the person's uploads this screen holds; `uploadedRead`: how many uploads the reading took;
 * `others`: the other rooms of the reading, with their photo numbers.
 */
export function roomPhotos(
  photoIndexes: number[],
  previews: number,
  uploadedRead: number | null,
  others: { label: string; photoIndexes: number[] }[] = [],
): { shown: number[]; shared: { index: number; with: string[] }[]; fromListing: number; matched: boolean } {
  const mine = [...new Set(photoIndexes)].filter((i) => Number.isInteger(i) && i >= 1);
  if (previews === 0) return { shown: [], shared: [], fromListing: mine.length, matched: true };
  if (uploadedRead === null || uploadedRead !== previews) return { shown: [], shared: [], fromListing: 0, matched: false };
  const shown: number[] = [];
  const shared: { index: number; with: string[] }[] = [];
  for (const i of mine.filter((n) => n <= previews)) {
    const alsoIn = others.filter((o) => o.photoIndexes.includes(i)).map((o) => o.label);
    if (alsoIn.length === 0) shown.push(i - 1);
    else shared.push({ index: i - 1, with: alsoIn });
  }
  return { shown, shared, fromListing: mine.filter((n) => n > previews).length, matched: true };
}
