/**
 * The instruction sent with a room's photo to draw its "after" picture (2026-11-28). Built from the work the person's
 * plan chose for that room's lines (lib/engine/rooms.ts roomLines) — nothing else is asked for — plus what must stay,
 * and the rules a test of 45 pictures showed were needed: keep the geometry; keep the photo's own light; replace only
 * the appliances and fixtures that are in the photo, never add one; staging keeps every appliance and fixture.
 *
 * Every word of it comes from this file: the room's kind and its lines' work are checked against fixed lists, and no
 * text from the browser (not even the photo reading's own words, which the browser would send back) is quoted into it,
 * so nobody can put their own instructions to the picture service on RenoFlip's account.
 *
 * Pure: no network.
 */
import { isOutside, roomLines, type RoomKind } from "../engine/rooms";
import type { CategoryKey } from "../engine/renovation";

export type PictureMode = "renovate" | "stage";
/** A line's work as the plan has it: refresh or replace, or "required" (a roof the plan must redo). */
export type LineWork = "refresh" | "replace" | "required";

export interface PictureLine {
  key: CategoryKey;
  work: LineWork;
}

/** What each line's work looks like in a photo. Systems (wiring, pipes, heating) do not show and are never drawn. */
const WORK: Partial<Record<CategoryKey, Partial<Record<LineWork, string>>>> = {
  kitchen: {
    refresh:
      "Kitchen, light refresh: paint the existing cabinet boxes and doors a soft white (the same doors, the same number, the same profile); new brushed-nickel pulls; a new faucet on the same sink; a new flush ceiling light in the same spot; new white outlet and switch cover plates. Keep the countertops, the backsplash, the sink and the appliances exactly as they are.",
    replace:
      "Kitchen, full replacement in the same layout: new white shaker cabinets on the same footprint; white quartz countertops; a white tile backsplash; a new sink and faucet in the same spot; and new stainless versions of only the appliances that are in the photo, each in its own place and size.",
  },
  baths: {
    refresh:
      "Bathroom, light refresh: a new faucet on the same sink; a new framed mirror and a new wall light where the old ones are; a new towel bar and paper holder; paint the wall above the tile a soft white; clean the grout. Keep the tile, the tub, the toilet, the sink and the floor exactly as they are.",
    replace:
      "Bathroom, full remodel in the same layout: a white vanity with a quartz top and sink where the old sink is; a new toilet in the same place; the tub or shower where it is now, with a modern tile surround; new floor tile; a new mirror and wall light; new chrome fixtures.",
  },
  flooring: {
    refresh: "Floors: clean the existing floor and give it a fresh coat of its own finish: the very same floor, the same boards, planks or tiles in the same pattern, direction and width, in the same colour (no new stain). Never a different floor.",
    replace: "Floors: new light oak luxury vinyl plank (tile in wet areas) with new baseboards; floor and wall vents stay where they are, with new covers.",
  },
  paint: {
    refresh: "Walls and ceiling: fresh paint in their current colours; trim touched up.",
    replace: "Walls and ceiling: repaint a light warm neutral; trim and interior doors painted white.",
  },
  exterior: {
    refresh: "Outside: power-wash and repaint the siding and trim in their current colours; paint the front door in its colour; a new door handle; a new porch light in the same spot.",
    replace:
      "Outside: new lap siding and trim in a modern neutral; the fascia, soffit, gutters and downspouts in a dark contrast colour, in the same places; a new front door of the same size; a new porch light in the same spot.",
  },
  // What a flipper's landscaper does (2026-11-30): a clean-up for a refresh; new beds for a redo, with lawn only where a
  // lawn grows (open, sunny ground) and shade planting under trees. The ground keeps its kind (the OUTDOORS rule).
  landscaping: {
    refresh:
      "Yard, clean-up: clear fallen branches, leaves and debris; prune and shape the overgrown shrubs and cut them back from the house; edge the beds; fresh dark bark mulch over the bare soil and in the beds; mow and edge the lawn where there is lawn.",
    replace:
      "Yard, new planting: new beds of low evergreen shrubs and perennials in dark bark mulch; lawn only where the ground is open and sunny, and shade plants with mulch under the trees; overgrown shrubs and volunteer growth cleared from the house; paths and steps cleaned, on the same route and in the same material.",
  },
  windows: {
    refresh: "Windows: clean the glass and repaint the window trim; the same windows, panes and grids.",
    replace: "Windows: new vinyl windows in the same openings, with the same number of panes and the same grid pattern.",
  },
  roof: {
    refresh: "Roof: clean the moss and debris off the same shingles, the same colour.",
    replace: "Roof: new architectural shingles on the same roof planes, pitch, ridge and eaves; the chimney stays.",
    required: "Roof: new architectural shingles on the same roof planes, pitch, ridge and eaves; the chimney stays.",
  },
  basement: {
    refresh: "Basement: paint the walls and ceiling, clean the floor.",
    replace: "Basement: finished walls and ceiling, new flooring and new lighting in the same room shape.",
  },
};

/**
 * A line's work as an area of one kind shows it, where that differs from the line's own words: a deck or porch shows
 * the outside's work on the house's walls seen from it, with its own boards washed, never rebuilt (no line prices a new
 * deck); a driveway or path shows the yard's work along it, the path itself kept.
 */
const KIND_WORK: Partial<Record<RoomKind, Partial<Record<CategoryKey, Partial<Record<LineWork, string>>>>>> = {
  deck: {
    exterior: {
      refresh: "Deck, patio or porch: power-wash the deck boards, steps and railings (or the patio's concrete or pavers), the same boards in the same colour; power-wash and repaint the house's siding and trim seen from it in their current colours; a new porch light in the same spot.",
      replace:
        "Deck, patio or porch: power-wash the deck boards, steps and railings (or the patio's concrete or pavers), the same boards in the same colour; the house's walls seen from it in new lap siding and trim in a modern neutral, with the gutters and downspouts in a dark contrast colour in the same places; a new door of the same size where there is one.",
    },
  },
  path: {
    landscaping: {
      refresh: "Driveway, walks and paths: the same route, size and material, power-washed or swept, weeds pulled from the joints and gravel; the edges trimmed, and the beds beside them weeded with fresh dark bark mulch.",
      replace: "Driveway, walks and paths: the same route, size and material, cleaned; new low planting in dark bark mulch along the edges where there is soil; overgrown shrubs cut back from the path.",
    },
  },
};

/** The words for a line's work in an area of this kind. */
function workWords(kind: RoomKind, key: CategoryKey, work: LineWork): string | undefined {
  return KIND_WORK[kind]?.[key]?.[work] ?? WORK[key]?.[work];
}

/** What "staging" is for each kind of room: no construction, only clearing, tidying and decor. */
const STAGE: Record<RoomKind, string> = {
  kitchen: "Staging, no construction: clear the counters, leaving only a bowl of lemons, a small plant and a cutting board; take papers and magnets off the fridge; tidy the curtains.",
  bathroom: "Staging, no construction: remove loose furniture and personal items; fold fresh white towels on the towel bar; a small plant; a neat bath mat.",
  living: "Staging, no construction: clear the clutter and stage the room with simple modern furniture that fits its size: a sofa, a rug, a coffee table and a lamp.",
  dining: "Staging, no construction: clear the clutter and stage the room with a simple dining table and chairs that fit its size, and a centrepiece.",
  bedroom: "Staging, no construction: clear the clutter and stage the room with a made bed, two nightstands with lamps and a rug that fit its size.",
  basement: "Staging, no construction: clear boxes and loose items, sweep the floor.",
  exterior: "Staging, no construction: two potted plants by the door, a new doormat, the porch light on, the lawn mowed and edged, the beds weeded with fresh mulch, nothing left lying in the yard.",
  garage: "Staging, no construction: clear boxes and loose items, sweep the floor.",
  laundry: "Staging, no construction: clear the clutter, fold a stack of towels, sweep the floor.",
  entry: "Staging, no construction: clear the shoes, coats and clutter; a simple runner rug and, where there is room, a small console table with a lamp.",
  office: "Staging, no construction: clear the clutter and stage it as a simple home office: a desk, a chair and a lamp that fit its size.",
  yard: "Staging, no construction: tidy the yard: clear loose debris and fallen branches, mow and edge the lawn where there is lawn, fresh dark bark mulch in the beds. Nothing is built, paved or removed.",
  deck: "Staging, no construction: sweep the deck or patio; a simple outdoor table with chairs that fit its size and two potted plants. Nothing is built or removed.",
  path: "Staging, no construction: sweep the driveway and walks, pull the weeds along them, fresh dark bark mulch in the beds beside them. Nothing is built, paved or removed.",
  outbuilding: "Staging, no construction: tidy around it: clear loose debris and leaves, sweep its doorway, trim the plants beside it. Nothing is built, repaired or removed.",
  other: "Staging, no construction: tidy and clear what is loose in the photo; nothing else changes.",
};

/**
 * The rules for a photo taken outside (2026-11-30, a yard's picture had laid a wood floor over the soil): nothing of
 * the inside is ever drawn there, every ground surface keeps its kind, and what is growing stays.
 */
const OUTDOORS =
  "OUTDOORS: this photo is outside. Never add flooring, decking, rugs, interior finishes or indoor furniture. Every ground surface keeps its kind: bare soil becomes planting beds, bark mulch or lawn, never a floor or a deck; gravel stays gravel; concrete, pavers and wood stay as they are, cleaned; paths, steps and boardwalks keep their route, size and material. Keep the trees and the big shrubs, and the fences, walls, sheds and outbuildings where and as they are, unless the work names them.";

/**
 * A floor the plan keeps (the audit of 2026-12-02, RF-06: the plan said to keep a living room's wood floor, and its
 * picture laid one of another pattern and tone, as if new flooring were in the budget). "Left exactly as they are" at
 * the end of the work list was not enough: it is said by itself, right after the work, for every room whose floor the
 * plan does not touch.
 */
const KEEP_FLOOR =
  "FLOOR: the floor is NOT in the work and must stay the very floor in the photo: the same material; the same boards, planks or tiles, in the same pattern, direction, width and joints; the same colour, grain and sheen. Do not refinish, restain, re-lay, replace or cover it, and add no rug over it. Only the photo's own light falls on it.";

const RULES =
  "Edit this exact photo of a real property. It is a before-and-after concept for a renovation estimate, so everything not in the work list must stay exactly as it is in the photo. " +
  "GEOMETRY: keep the camera position, framing and lens; keep the roof shape, every roof plane, the pitch, ridge, eaves and overhangs; keep the chimney, gutters and downspouts where they are; keep every wall, the ceiling height and soffits; keep every window and door opening in the same place and size, with the same number of panes and the same grid pattern; keep the room layout, the cabinet and counter footprint, and the places of the appliances, sinks, toilet, tub, radiators, outlets, switches and vents. " +
  "LIGHT: keep the photo's own light exactly: the same brightness and exposure, the same colour of light, the same time of day, sun direction, shadows and reflections. Do not brighten, re-light or colour-correct the photo. A new light fixture may appear but must not add light. " +
  "ONLY WHAT IS THERE: change or restyle only the appliances, fixtures and fittings that are in the photo, each in its own place; never add an appliance, fixture, window, door, island or built-in that is not in the photo. " +
  "Photorealistic, like the same listing photo taken after the work. No people, no text or watermark, no added rooms or additions.";

const STAGE_RULES =
  "Do not repaint, replace, repair or remove any part of the building: every appliance (the microwave and the fridge included), fixture, cabinet, counter, floor, window and door stays exactly as it is, in its place. Keep the camera, the geometry and the photo's own light exactly; do not brighten or re-light it. Photorealistic, like the same listing photo. No people, no text or watermark.";

/** The lines of a room that a picture can show work for: the room's own lines, drawn only where the plan does work. */
export function drawableLines(kind: RoomKind, lines: PictureLine[]): PictureLine[] {
  const allowed = new Set(roomLines(kind));
  const seen = new Set<CategoryKey>();
  return lines.filter((l) => {
    if (!allowed.has(l.key) || seen.has(l.key) || !workWords(kind, l.key, l.work)) return false;
    seen.add(l.key);
    return true;
  });
}

/** The same picture: the same room, mode and work (so one is not made, or paid for, twice). */
export function pictureSignature(mode: PictureMode, lines: PictureLine[]): string {
  if (mode === "stage") return "stage";
  return `renovate|${[...lines].sort((a, b) => a.key.localeCompare(b.key)).map((l) => `${l.key}:${l.work}`).join(",")}`;
}

/**
 * The instruction for one room. Renovating: the work of each of the room's lines the plan changes, then what stays
 * (the room's lines left as they are), then the rules. Staging: the room's staging and the staging rules. Null when
 * renovating and the plan does no work this room shows.
 */
export function buildPicturePrompt(input: { kind: RoomKind; mode: PictureMode; lines: PictureLine[] }): string | null {
  const outdoors = isOutside(input.kind) ? ` ${OUTDOORS}` : "";
  if (input.mode === "stage") return `${STAGE[input.kind] ?? STAGE.other} ${STAGE_RULES}${outdoors}`;
  const lines = drawableLines(input.kind, input.lines);
  if (lines.length === 0) return null;
  const work = lines.map((l) => workWords(input.kind, l.key, l.work)!).join(" ");
  const untouched = roomLines(input.kind).filter((k) => !lines.some((l) => l.key === k));
  const untouchedLine = untouched.length ? ` Not in the work list, so left exactly as they are: ${untouched.map((k) => NAMES[k]).join(", ")}.` : "";
  // A room with a floor of its own that the plan keeps: said by itself, before the rules (RF-06). Not where the
  // room's own work lays a floor (a bathroom remodeled has new floor tile, a basement finished new flooring): the two
  // would contradict each other (the review of 2026-12-02).
  const laysFloor = lines.some((l) => (l.key === "baths" || l.key === "basement") && l.work === "replace");
  const keepFloor = untouched.includes("flooring") && !laysFloor && !isOutside(input.kind) ? ` ${KEEP_FLOOR}` : "";
  return `WORK: ${work}${untouchedLine}${keepFloor} ${RULES}${outdoors}`;
}

/** A renovation picture's lines, read back from its signature (pictureSignature). */
export function signatureLines(signature: string): PictureLine[] {
  if (!signature.startsWith("renovate|")) return [];
  return signature
    .slice("renovate|".length)
    .split(",")
    .filter(Boolean)
    .map((p) => {
      const [key, work] = p.split(":");
      return { key: key as CategoryKey, work: work as LineWork };
    });
}

/**
 * Two kinds of area whose renovation picture for this work is asked for in the very same words (2026-11-30, review):
 * then one picture of one photo is both areas' (a living room open to the dining room), drawn and counted once. The
 * same lines are not enough: a yard and a path both take the landscaping, but a path is drawn in its own words.
 */
export function sameInstruction(a: RoomKind, b: RoomKind, signature: string): boolean {
  if (a === b) return true;
  const lines = signatureLines(signature);
  if (lines.length === 0) return false;
  const pa = buildPicturePrompt({ kind: a, mode: "renovate", lines });
  return pa !== null && pa === buildPicturePrompt({ kind: b, mode: "renovate", lines });
}

const NAMES: Record<CategoryKey, string> = {
  kitchen: "the kitchen cabinets, counters and appliances",
  baths: "the bathroom fixtures and tile",
  flooring: "the floors",
  paint: "the wall and ceiling paint",
  exterior: "the siding, trim and front door",
  landscaping: "the yard and planting",
  windows: "the windows",
  roof: "the roof",
  electrical: "the electrical",
  plumbing: "the plumbing",
  hvac: "the heating and cooling",
  basement: "the basement finishes",
};
