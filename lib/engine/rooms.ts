/**
 * Deal Studio's room-by-room views (2026-11-28): which lines of the renovation plan belong to a room the photo reading
 * named, which photos show it (the person's own or the listing's), and the order the rooms are shown in (the outside first, then the
 * kitchen and the baths, as the owner's design does).
 *
 * A line can belong to more than one view (the whole exterior is one line; flooring and paint are one line for the
 * whole house): it is the same line, and changing it in one view changes it everywhere, which the views say.
 *
 * Areas, not only rooms (2026-11-30, the owner: "it puts the hardwood on dirt, so it needs to recognize what area is it
 * and what's the common to replace it"). A yard read as "other" was taken for a room inside, so the house's floors and
 * paint were its work, and its picture laid a floor on the soil. Now each area has a kind that says inside or outside
 * (lib/vision/schema.ts ROOM_KINDS), the outside areas have only the outside's lines, an area of no known kind has
 * none, and an older reading's "other" areas are told apart by their names (areaKind).
 *
 * Only which lines an area shows and draws changes here: the plan's lines and their prices are the whole house's, read
 * from the photos as a whole (lib/engine/renovation.ts), and no area kind moves a dollar.
 *
 * Pure: no React, no network.
 */
import type { CategoryKey } from "./renovation";
import { listingPhotoPath, type PhotoFrom, type PhotoSource } from "../pictures/listing-photo";
import { ROOM_KINDS } from "../vision/schema";

export type RoomKind = (typeof ROOM_KINDS)[number];

/**
 * The plan's lines an area of this kind is about, its own first.
 *
 * Outside: the house's walls (exterior) take the outside's four lines. A deck, patio or porch takes the exterior line
 * (the house's walls, trim and doors seen from it, and the deck washed with them: the exterior line's own power-wash and
 * paint) and the landscaping around it; nothing prices a new deck, so none is drawn. A yard, a driveway or a path takes
 * the landscaping line only. Inside, a room takes its own line, then the whole house's floors and paint (roomLines).
 * A garage, and an area of no known kind ("other"), take none: no work is drawn there, only staging.
 */
const OWN: Record<RoomKind, CategoryKey[]> = {
  exterior: ["exterior", "landscaping", "windows", "roof"],
  deck: ["exterior", "landscaping"],
  yard: ["landscaping"],
  path: ["landscaping"],
  kitchen: ["kitchen"],
  bathroom: ["baths"],
  basement: ["basement"],
  living: [],
  dining: [],
  bedroom: [],
  entry: [],
  office: [],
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

/** The rooms inside the house: the whole house's floors and paint are theirs too. */
const INSIDE: RoomKind[] = ["kitchen", "bathroom", "living", "dining", "bedroom", "basement", "laundry", "entry", "office"];

/** The areas outside the house: a picture of one is drawn by the outside's rules (lib/pictures/prompt.ts). */
const OUTSIDE: RoomKind[] = ["exterior", "yard", "deck", "path"];

export function isOutside(kind: RoomKind): boolean {
  return OUTSIDE.includes(kind);
}

/** The lines that are this kind of room's own (not the whole-house flooring and paint). */
export function ownLines(kind: RoomKind): CategoryKey[] {
  return OWN[kind] ?? [];
}

/** The plan lines a view of this room shows: its own, then (inside the house) flooring and paint. */
export function roomLines(kind: RoomKind): CategoryKey[] {
  return [...ownLines(kind), ...(INSIDE.includes(kind) ? (["flooring", "paint"] as CategoryKey[]) : [])];
}

const KNOWN = new Set<string>(ROOM_KINDS);

/**
 * The words in an area's name that say what it is, by kind. Tried in three tiers, so that the name's strongest word
 * wins: an outside word first ("Front/garage elevation" is the house's outside, not the garage; "Entry walk, boardwalk"
 * is a path, not the entry; "Deck off the kitchen" is the deck), then a room's own name, then the weak outside words
 * ("view", "lot") that a room's name may also carry ("Kitchen with a view").
 */
const OUTSIDE_WORDS: [RoomKind, RegExp][] = [
  ["exterior", /\b(exterior|elevation|facade|façade|front of (the )?(house|home)|rear of (the )?(house|home)|aerial|curb|street view|outside|siding|roof(line)?)\b/],
  ["deck", /\b(deck|patio|porch|balcony|veranda|terrace|pergola|gazebo)\b/],
  ["path", /\b(driveway|walkway|boardwalk|sidewalk|pathway|path|walk(?!-in)|steps)\b/],
  ["yard", /\b(yard|backyard|garden|lawn|landscap\w*|grounds|greenbelt)\b/],
];
const ROOM_WORDS: [RoomKind, RegExp][] = [
  ["kitchen", /\b(kitchen|pantry)\b/],
  ["bathroom", /\b(bath|bathroom|powder|ensuite|en-suite|shower)\b/],
  ["bedroom", /\b(bedroom|nursery|primary suite)\b/],
  ["dining", /\b(dining|breakfast nook)\b/],
  ["basement", /\b(basement|rec room|recreation room)\b/],
  ["garage", /\b(garage|carport)\b/],
  ["laundry", /\b(laundry|utility|mud ?room)\b/],
  ["office", /\b(office|study|den|bonus|loft|flex)\b/],
  ["entry", /\b(foyer|entry|entryway|hall|hallway|stair|stairs|staircase|stairway|landing)\b/],
  ["living", /\b(living|family room|great room|sunroom|sitting room)\b/],
];
const WEAK_OUTSIDE: [RoomKind, RegExp][] = [["yard", /\b(view|lot|woods|trees)\b/]];

/**
 * The kind of an area as RoomKind: the reading's own kind, except "other" (or a kind this build does not know), which
 * is told from the area's name by the fixed word lists above, and stays "other" when no word fits. The name is the
 * photo reading's (AI) text: it only chooses among the fixed kinds and is never quoted into a picture's instruction
 * (lib/pictures/prompt.ts), so nothing written into it can instruct the picture service.
 */
export function areaKind(kind: string | null | undefined, label: string | null | undefined): RoomKind {
  if (kind && kind !== "other" && KNOWN.has(kind)) return kind as RoomKind;
  const name = (label ?? "").toLowerCase().replace(/[^a-z0-9ç\s'-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  for (const tier of [OUTSIDE_WORDS, ROOM_WORDS, WEAK_OUTSIDE]) {
    for (const [k, words] of tier) if (words.test(name)) return k;
  }
  return "other";
}

/** "2 of 5 · heavily dated": the photo reading's scale (lib/vision/schema.ts). */
export const CONDITION_WORDS: Record<number, string> = { 1: "gut it", 2: "heavily dated", 3: "dated but functional", 4: "updated", 5: "recently renovated" };

export function conditionWords(condition: number): string {
  const c = Math.min(5, Math.max(1, Math.round(condition)));
  return `${c} of 5 · ${CONDITION_WORDS[c]}`;
}

/** The outside first (in the reading's own order among them), then the kitchen and the baths, then the rest. */
const RANK: Partial<Record<RoomKind, number>> = { exterior: 0, deck: 0, yard: 0, path: 0, kitchen: 1, bathroom: 2 };

/** The rooms in the order shown: outside, kitchen, baths, then the rest as the photo reading listed them. */
export function orderRooms<T extends { room: RoomKind }>(rooms: T[]): T[] {
  return rooms
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (RANK[a.r.room] ?? 9) - (RANK[b.r.room] ?? 9) || a.i - b.i)
    .map(({ r }) => r);
}

/**
 * One photo of the reading as this screen can show it: whose it is, and the address to show it from (null: this
 * screen cannot show it — an upload a saved deal does not keep, or a listing photo without the server's signature).
 */
export interface PhotoSlot {
  from: PhotoFrom;
  url: string | null;
  /** Names the photo itself, the same on every screen: "upload:<n>" for the n-th upload, or the photo's own address. A picture remembers it (lib/api/pictures.ts photoKey). */
  key: string;
}

/**
 * Every photo the reading was sent, in its own numbering (photo k + 1 is `slots[k]`), as this screen can show it.
 *
 * With the analysis' list of where each photo came from (lib/pictures/listing-photo.ts, 2026-11-29): an upload is the
 * person's own, shown from `previews` (their browser's copies of the uploads sent, in the order sent; a saved deal
 * holds none); a photo at a web address is shown through RenoFlip's own address when the server signed it.
 *
 * Without that list (a result or deal from before it): the uploads come first, so the numbering matches the uploads
 * shown only when every upload sent was read (`uploadedRead`); otherwise nothing can be matched to the rooms
 * (`matched` false), which is said rather than guessed. The photos after the uploads were the listing's, and are not
 * shown.
 */
export function photoSlots(sources: PhotoSource[] | null | undefined, previews: string[], uploadedRead: number | null): { slots: PhotoSlot[]; matched: boolean } {
  if (sources) {
    return {
      matched: true,
      slots: sources.map((s, k): PhotoSlot => (s.from === "upload" ? { from: "own", url: previews[s.n] ?? null, key: `upload:${s.n}` } : { from: s.from, url: s.sig && s.url ? listingPhotoPath(s.url, s.sig) : null, key: s.url || `photo:${k + 1}` })),
    };
  }
  if (previews.length > 0 && uploadedRead !== previews.length) return { slots: [], matched: false };
  return { matched: true, slots: previews.map((url, n): PhotoSlot => ({ from: "own", url, key: `upload:${n}` })) };
}

/**
 * Which photos show a room. A photo the reading tied to this room alone is the room's photo (`shown`). One it also
 * tied to other rooms (an open-plan shot, say) is not called this room's: it comes back in `shared` with the other
 * rooms' labels, so the screen can say whose it is. `hidden`: the room's photos this screen cannot show, by whose they
 * are (a number past the slots counts as the listing's, as photos past the uploads were before the list was kept).
 */
export function roomSlots(
  photoIndexes: number[],
  slots: PhotoSlot[],
  others: { label: string; photoIndexes: number[] }[] = [],
): { shown: (PhotoSlot & { url: string })[]; shared: { slot: PhotoSlot & { url: string }; with: string[] }[]; hidden: { own: number; listing: number } } {
  const mine = [...new Set(photoIndexes)].filter((i) => Number.isInteger(i) && i >= 1);
  const shown: (PhotoSlot & { url: string })[] = [];
  const shared: { slot: PhotoSlot & { url: string }; with: string[] }[] = [];
  const hidden = { own: 0, listing: 0 };
  for (const i of mine) {
    const slot = slots[i - 1];
    if (!slot || !slot.url) {
      if (slot?.from === "own") hidden.own++;
      else hidden.listing++;
      continue;
    }
    const withUrl = { from: slot.from, url: slot.url, key: slot.key };
    const alsoIn = others.filter((o) => o.photoIndexes.includes(i)).map((o) => o.label);
    if (alsoIn.length === 0) shown.push(withUrl);
    else shared.push({ slot: withUrl, with: alsoIn });
  }
  return { shown, shared, hidden };
}
