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
import { roomLines, type RoomKind } from "../engine/rooms";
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
    refresh: "Floors: clean and refinish the existing floor in its own material and colour.",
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
  landscaping: {
    refresh: "Yard: mow and edge the lawn, trim the shrubs, fresh mulch in the beds, clean the walkway.",
    replace: "Yard: new simple planting beds with low shrubs and mulch, a tidy lawn, and a clean walkway on the same path.",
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
  other: "Staging, no construction: clear the clutter and add a few simple decor pieces that fit the room.",
};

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
    if (!allowed.has(l.key) || seen.has(l.key) || !WORK[l.key]?.[l.work]) return false;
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
  if (input.mode === "stage") return `${STAGE[input.kind]} ${STAGE_RULES}`;
  const lines = drawableLines(input.kind, input.lines);
  if (lines.length === 0) return null;
  const work = lines.map((l) => WORK[l.key]![l.work]!).join(" ");
  const untouched = roomLines(input.kind).filter((k) => !lines.some((l) => l.key === k));
  const untouchedLine = untouched.length ? ` Not in the work list, so left exactly as they are: ${untouched.map((k) => NAMES[k]).join(", ")}.` : "";
  return `WORK: ${work}${untouchedLine} ${RULES}`;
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
