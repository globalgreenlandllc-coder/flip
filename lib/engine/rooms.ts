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
 * A garage, a shed or other outbuilding, and an area of no known kind ("other"), take none: no work is drawn there,
 * only staging.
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
  outbuilding: [],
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
const OUTSIDE: RoomKind[] = ["exterior", "yard", "deck", "path", "outbuilding"];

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
 * The nouns an area's name can have at its head, and the kind each says (2026-11-30, after review). An unclear noun says
 * "other" (staged only, never drawn with work): an entry with no foyer, hall or stair in its name may be the door
 * outside or the foyer inside; a view, a lot, the woods or the water is no part of the house.
 */
const NOUNS: [string, RoomKind][] = [
  // Inside.
  ["kitchen", "kitchen"], ["kitchenette", "kitchen"], ["pantry", "kitchen"],
  ["bathroom", "bathroom"], ["bath", "bathroom"], ["half bath", "bathroom"], ["powder room", "bathroom"], ["ensuite", "bathroom"], ["en suite", "bathroom"], ["en-suite", "bathroom"], ["shower", "bathroom"], ["washroom", "bathroom"], ["restroom", "bathroom"], ["lavatory", "bathroom"],
  ["bedroom", "bedroom"], ["nursery", "bedroom"], ["primary suite", "bedroom"], ["master suite", "bedroom"], ["guest room", "bedroom"], ["bunk room", "bedroom"],
  ["dining", "dining"], ["dining room", "dining"], ["dining area", "dining"], ["breakfast nook", "dining"], ["dinette", "dining"],
  ["basement", "basement"], ["cellar", "basement"], ["wine cellar", "basement"],
  ["garage", "garage"],
  ["laundry", "laundry"], ["laundry room", "laundry"], ["utility room", "laundry"], ["mudroom", "laundry"], ["mud room", "laundry"],
  ["office", "office"], ["home office", "office"], ["study", "office"], ["den", "office"], ["library", "office"], ["bonus", "office"], ["bonus room", "office"], ["loft", "office"], ["flex room", "office"],
  ["foyer", "entry"], ["entry hall", "entry"], ["hall", "entry"], ["hallway", "entry"], ["stair", "entry"], ["stairs", "entry"], ["staircase", "entry"], ["stairway", "entry"], ["landing", "entry"], ["vestibule", "entry"],
  ["living", "living"], ["living room", "living"], ["family room", "living"], ["family", "living"], ["great room", "living"], ["front room", "living"], ["media room", "living"], ["media", "living"], ["theater", "living"], ["theatre", "living"], ["gym", "living"], ["rec room", "living"], ["recreation room", "living"], ["game room", "living"], ["playroom", "living"], ["play room", "living"], ["sitting room", "living"], ["parlor", "living"], ["parlour", "living"], ["attic", "living"], ["sunroom", "living"], ["sun room", "living"], ["garden room", "living"], ["closet", "living"],
  // Outside.
  ["exterior", "exterior"], ["elevation", "exterior"], ["facade", "exterior"], ["façade", "exterior"], ["siding", "exterior"], ["roof", "exterior"], ["roofline", "exterior"], ["outside", "exterior"], ["aerial", "exterior"],
  ["deck", "deck"], ["patio", "deck"], ["porch", "deck"], ["balcony", "deck"], ["veranda", "deck"], ["terrace", "deck"], ["lanai", "deck"],
  ["driveway", "path"], ["walkway", "path"], ["walk", "path"], ["boardwalk", "path"], ["sidewalk", "path"], ["pathway", "path"], ["path", "path"], ["steps", "path"],
  ["yard", "yard"], ["backyard", "yard"], ["garden", "yard"], ["lawn", "yard"], ["landscaping", "yard"], ["grounds", "yard"], ["greenbelt", "yard"],
  ["shed", "outbuilding"], ["gazebo", "outbuilding"], ["pergola", "outbuilding"], ["carport", "outbuilding"], ["barn", "outbuilding"], ["greenhouse", "outbuilding"], ["outbuilding", "outbuilding"], ["cabana", "outbuilding"],
  // Unclear: staged only.
  ["entry", "other"], ["entryway", "other"], ["entrance", "other"], ["stoop", "other"], ["view", "other"], ["views", "other"], ["lot", "other"], ["woods", "other"], ["trees", "other"], ["scenery", "other"], ["water", "other"], ["waterfront", "other"], ["mountain", "other"], ["mountains", "other"], ["territorial", "other"], ["pool", "other"],
];
const NOUN_RES: [RegExp, RoomKind][] = NOUNS.map(([n, k]) => [new RegExp(`(?<![a-z0-9ç'-])${n.replace(/[-]/g, "\\-").replace(/ /g, "\\s+")}(?![a-z0-9ç-])`, "g"), k]);

/** What describes an area without naming it, taken out before its head noun is looked for. */
function described(part: string): string {
  return part
    // "Walk-in closet", "Walk-out basement": the walk is the room's, not a path.
    .replace(/\bwalk[- ]?(in|out|through|thru)\b/g, " ")
    // "Garden-level bedroom", "South-facing bedroom", "Lake-view bedroom": a hyphen joins the modifier. With a space
    // only after a compass word ("South facing bedroom"): "Kitchen facing garden" is the kitchen, its tail stripped below.
    .replace(/\b[a-z]+-(level|facing|view|side|front)\b/g, " ")
    .replace(/\b(north|south|east|west)(-?(east|west))?\s+facing\b/g, " ")
    // "Bedroom with deck access".
    .replace(/\b[a-z]+\s+access\b|\baccess\b/g, " ")
    // "Kitchen with garden view", "Deck off the kitchen", "View from the deck": the tail describes, the head names.
    .replace(/\s(with|facing|overlooking|off|onto|from|toward|towards|of|to|into|in|over|above|under|below|beside|near|by|next to|leading to|opening to|looking)\b.*$/, " ");
}

/** The kind an area's name says by its head noun: the last noun of the first part of the name that has one; null: none. */
function nameKind(label: string): RoomKind | null {
  const name = label
    .toLowerCase()
    .slice(0, 120)
    .replace(/&/g, " and ")
    // "Front of the house" names the house's outside before "of" is read as a tail.
    .replace(/\b(front|rear|back|side) of (the )?(house|home)\b/g, " facade ")
    .replace(/[/,;+|]/g, " , ")
    .replace(/[^a-z0-9ç\s,'-]/g, " ")
    .replace(/\s+/g, " ");
  for (const raw of name.split(/,|\band\b/)) {
    const part = ` ${described(raw.trim())} `;
    let head: { start: number; end: number; len: number; kind: RoomKind; noun: string } | null = null;
    for (const [re, kind] of NOUN_RES) {
      re.lastIndex = 0;
      for (let m = re.exec(part); m; m = re.exec(part)) {
        const end = m.index + m[0].length;
        if (!head || end > head.end || (end === head.end && m[0].length > head.len)) head = { start: m.index, end, len: m[0].length, kind, noun: m[0] };
      }
    }
    if (!head) continue;
    // Stairs or a landing after an outside word are outside ("Deck stairs", "Exterior stairs", "Garden stairs"): a path,
    // as "Deck steps" is, or a deck's landing; inside ("Stair landing", "Upstairs hallway") they are the entry's.
    if (/^(stair|stairs|staircase|stairway|landing)$/.test(head.noun)) {
      const before = part.slice(0, head.start);
      if (/\b(deck|porch|patio|balcony|terrace|veranda|lanai)\b/.test(before) && head.noun === "landing") return "deck";
      if (/\b(exterior|outside|outdoor|outdoors|deck|porch|patio|balcony|terrace|veranda|lanai|garden|yard|backyard|front|rear|back)\b/.test(before)) return "path";
    }
    return head.kind;
  }
  return null;
}

/**
 * The kind of an area as RoomKind: the reading's own kind, except "other" (or a kind this build does not know), which
 * is told from the area's name: what describes it taken out ("with a garden view", "garden-level", "walk-in"), its head
 * noun decides ("Front/garage elevation" is the outside; "Entry walk, boardwalk" a path; "Garden-level bedroom" a
 * bedroom), and a name whose head is unclear, or that has none, stays "other" (staged only). The name is the photo
 * reading's (AI) text: it only chooses among the fixed kinds and is never quoted into a picture's instruction
 * (lib/pictures/prompt.ts), so nothing written into it can instruct the picture service.
 */
export function areaKind(kind: string | null | undefined, label: string | null | undefined): RoomKind {
  if (kind && kind !== "other" && KNOWN.has(kind)) return kind as RoomKind;
  return nameKind(label ?? "") ?? "other";
}

/** "2 of 5 · heavily dated": the photo reading's scale (lib/vision/schema.ts). */
export const CONDITION_WORDS: Record<number, string> = { 1: "gut it", 2: "heavily dated", 3: "dated but functional", 4: "updated", 5: "recently renovated" };

export function conditionWords(condition: number): string {
  const c = Math.min(5, Math.max(1, Math.round(condition)));
  return `${c} of 5 · ${CONDITION_WORDS[c]}`;
}

/** The outside first (in the reading's own order among them), then the kitchen and the baths, then the rest. */
const RANK: Partial<Record<RoomKind, number>> = { exterior: 0, deck: 0, yard: 0, path: 0, outbuilding: 0, kitchen: 1, bathroom: 2 };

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
