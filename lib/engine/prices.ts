/**
 * The renovation price list (2026-11-30, the owner's choice "Research, then you edit"): what each job of a flip costs,
 * as data. Until now the plan was priced from placeholder ranges written into renovation.ts.
 *
 * What ships here are RESEARCHED STARTING VALUES for the Seattle–Tacoma area, flip-grade finishes: each one picked
 * from the ranges public cost guides give (the notes are in the owner's stand folder, renovation-costs-2026-11-30.md),
 * none of them a quote and several of them plain guesses. Each row says how sure it is ("good", "rough", "guess") and
 * where its number comes from, so the owner, a contractor, knows which to correct first. His corrections live in the
 * database, on top of these (lib/pricing/store.ts), and a result keeps the prices it was worked out with
 * (RenovationBasis.prices), so a saved deal never changes by itself.
 *
 * A job is sized from what the house's facts say: bathrooms by their number, floors and paint by the living area. What
 * no fact gives (the number of windows, the roof's area, the siding's, a basement's size) is ESTIMATED from the living
 * area by the rules in quantitiesFor, and every such line says so.
 *
 * Pure: plain numbers, no I/O. The same functions price a house on the server and draw the admin's preview in the browser.
 */
import type { Condition } from "./types";
import type { CategoryKey } from "./renovation";
import type { AreaStamp } from "./states";

/** What a price is per. "siding" and "basement" are square feet of siding and of basement, both estimated. */
export type PriceUnit = "flat" | "bath" | "sqft" | "window" | "square" | "siding" | "basement";
export type PriceLevel = "refresh" | "replace";
/** How far the starting value can be trusted: a sourced figure for this job, a figure adjusted from a wider source, or a guess with no priced source. */
export type PriceConfidence = "good" | "rough" | "guess";

export interface PriceRow {
  /** "kitchen.replace", "addon.sewer-scope": the row's name in the list and in the database. */
  id: string;
  kind: "line" | "addon";
  /** A line of the plan and its level; absent on an add-on. */
  key?: CategoryKey;
  level?: PriceLevel;
  label: string;
  /** The job, in words. */
  what: string;
  unit: PriceUnit;
  /** The price used, per unit. */
  price: number;
  /** The typical range, per unit: a cost under `low` is called below the typical range for the work. */
  low: number;
  high: number;
  /** The share of the price that is labor (0..1): what "my crew is cheaper" applies to. */
  labor: number;
  confidence: PriceConfidence;
  /** Where the number comes from, short. */
  source: string;
  /** Add-ons: a house built before this year often needs it (RenoFlip's own rule of thumb). Absent: not a matter of age. */
  commonBefore?: number;
  /** Add-ons: the same job as this plan line at "replace" (a new panel is the Electrical line replaced). */
  sameAs?: CategoryKey;
}

export const PRICE_REGION = "Seattle–Tacoma";
/** The day the researched values were gathered, and that day at noon on the area's own clock (so no clock reads it as the day before). */
export const RESEARCHED_ON = "2026-11-30";
export const RESEARCHED_AT = `${RESEARCHED_ON}T20:00:00.000Z`;

export const UNIT_WORDS: Record<PriceUnit, { per: string; one: string; many: string }> = {
  flat: { per: "flat", one: "job", many: "jobs" },
  bath: { per: "per bathroom", one: "bathroom", many: "bathrooms" },
  sqft: { per: "per sq ft of living area", one: "sq ft", many: "sq ft" },
  window: { per: "per window", one: "window", many: "windows" },
  square: { per: "per roofing square (100 sq ft)", one: "roofing square", many: "roofing squares" },
  siding: { per: "per sq ft of siding", one: "sq ft of siding", many: "sq ft of siding" },
  basement: { per: "per sq ft of basement", one: "sq ft of basement", many: "sq ft of basement" },
};

const line = (key: CategoryKey, level: PriceLevel, label: string, what: string, unit: PriceUnit, price: number, low: number, high: number, labor: number, confidence: PriceConfidence, source: string): PriceRow => ({
  id: `${key}.${level}`, kind: "line", key, level, label, what, unit, price, low, high, labor, confidence, source,
});
const addon = (id: string, label: string, what: string, unit: PriceUnit, price: number, low: number, high: number, labor: number, confidence: PriceConfidence, source: string, commonBefore?: number, sameAs?: CategoryKey): PriceRow => ({
  id: `addon.${id}`, kind: "addon", label, what, unit, price, low, high, labor, confidence, source, ...(commonBefore ? { commonBefore } : {}), ...(sameAs ? { sameAs } : {}),
});

const USED_BEFORE = "No priced source was found; this is the working figure RenoFlip used before the price list.";

/**
 * The researched starting values. Every price is a pick from a range, adjusted for Seattle and flip-grade finishes:
 * none is quoted from a source, and the owner corrects them in Admin → Renovation prices.
 */
export const RESEARCHED_PRICES: PriceRow[] = [
  line("kitchen", "refresh", "Kitchen · cosmetic refresh", "Paint or refinish the cabinets, new hardware, faucet and lighting; counters only where they must go.", "flat", 15_000, 10_000, 32_271, 0.45, "rough",
    "A Seattle-area remodeler's guide (Mercer Island Remodeling, February 2026): cosmetic refresh $10,000–$30,000. Cost vs Value 2025's Seattle minor kitchen remodel (new cabinet fronts on the old boxes, counters, appliances) is $32,271: the top of this range. The labor share is a guess."),
  line("kitchen", "replace", "Kitchen · full remodel, same layout", "New cabinets, quartz counters, backsplash, sink and the appliances, where they stand now.", "flat", 40_000, 40_000, 80_000, 0.3, "rough",
    "A Seattle-area remodeler's guide (Mercer Island Remodeling, February 2026): mid-range $40,000–$80,000 for new cabinets, counters, flooring and appliances. The start is its low end, for flip-grade finishes. The labor share is a guess."),
  line("baths", "refresh", "Bathroom · refresh", "New fixtures, mirror and light, paint, regrout; the tile and tub stay.", "bath", 6_500, 4_500, 10_900, 0.5, "rough",
    "This Old House (July 2026): a basic refresh is $8,478–$10,883 nationally. The flip-grade start below it is RenoFlip's pick."),
  line("baths", "replace", "Bathroom · full remodel, same layout", "New vanity, toilet, tub or shower surround, tile floor and fixtures.", "bath", 22_000, 15_000, 36_000, 0.5, "rough",
    "This Old House (July 2026): national average $18,706. Cost vs Value 2025: Seattle midrange bath $36,146."),
  line("flooring", "refresh", "Floors · refinish what is there", "Sand and refinish the existing hardwood.", "sqft", 4.5, 3, 8, 0.7, "rough",
    "This Old House (June 2026): refinishing hardwood is $3–$8 per sq ft nationally. The labor share is a guess."),
  line("flooring", "replace", "Floors · new plank flooring", "New luxury vinyl plank, installed.", "sqft", 7, 5, 12, 0.4, "rough",
    "Fixr (January 2025): most people pay $5–$12 per sq ft installed, nationally."),
  line("paint", "refresh", "Interior paint", "Walls, ceilings and trim, the whole house.", "sqft", 3, 1, 4, 0.75, "good",
    "This Old House (April 2026): $1–$4 per sq ft of floor space, nationally. The labor share is a guess (the guide says only that labor is the bulk of it)."),
  line("paint", "replace", "Interior paint · full repaint", "Walls, ceilings and trim, the whole house (the same job as a refresh).", "sqft", 3, 1, 4, 0.75, "good",
    "This Old House (April 2026): $1–$4 per sq ft of floor space, nationally. The labor share is a guess (the guide says only that labor is the bulk of it)."),
  line("exterior", "refresh", "Exterior · paint and minor repair", "Paint the outside and fix what the paint would show.", "flat", 7_000, 4_400, 12_700, 0.75, "rough",
    "This Old House (March 2026): painting a 2,000 sq ft house is $4,400–$8,800 on one storey and $6,900–$12,700 on two, nationally. RenoFlip does not know the number of storeys: this is the Seattle-adjusted start for one."),
  line("exterior", "replace", "Exterior · new siding", "Fiber-cement siding in place of what is there.", "siding", 11, 5, 19, 0.5, "rough",
    "This Old House (April 2026): fiber cement is $5–$14 per sq ft nationally. Cost vs Value 2025 puts Seattle siding jobs at 1.38× the national cost, so the high end is $14 × 1.38."),
  line("landscaping", "refresh", "Yard · cleanup and refresh", "Haul-away, pruning, mulch and sod patches.", "flat", 1_500, 1_000, 3_000, 0.7, "guess",
    "No priced source was found. A working guess."),
  line("landscaping", "replace", "Yard · front-yard redo", "New beds, plants and lawn at the front.", "flat", 8_000, 5_000, 12_000, 0.5, "guess",
    "No priced source was found. A working guess."),
  line("windows", "refresh", "Windows · repair what is there", "Reglaze, re-caulk, paint and new screens.", "flat", 2_250, 1_500, 3_000, 0.7, "guess", USED_BEFORE),
  line("windows", "replace", "Windows · new vinyl windows", "Replacement vinyl windows, installed.", "window", 750, 575, 1_300, 0.35, "rough",
    "Fixr (January 2026): $350–$800 a window nationally, average $575. A Seattle-area figure seen in search results only: $750–$1,300."),
  line("roof", "refresh", "Roof · moss treatment and minor repair", "Clean, treat and patch; the roof stays.", "flat", 2_750, 1_500, 4_000, 0.7, "guess", USED_BEFORE),
  line("roof", "replace", "Roof · tear-off and new shingles", "Asphalt composition shingles in place of the old roof.", "square", 650, 450, 1_000, 0.55, "rough",
    "This Old House's Washington page (November 2026): asphalt is $4.43 per sq ft. Seattle contractor figures seen in search results only: $450–$1,000 a square."),
  line("electrical", "refresh", "Electrical · service and make safe", "New devices and fixtures, small repairs.", "flat", 2_250, 1_500, 3_000, 0.7, "guess", USED_BEFORE),
  line("electrical", "replace", "Electrical · panel upgrade", "A new service panel.", "flat", 3_500, 2_350, 4_700, 0.6, "rough",
    "This Old House (June 2026): $1,300–$3,000 nationally. Seattle contractor figures seen in search results only: $2,350–$4,700."),
  line("plumbing", "refresh", "Plumbing · service and repair", "Fix leaks, new shut-offs and supply lines.", "flat", 3_000, 2_000, 4_000, 0.7, "guess", USED_BEFORE),
  line("plumbing", "replace", "Plumbing · repipe", "New supply pipes for a two-bathroom house.", "flat", 9_000, 8_000, 15_000, 0.6, "rough",
    "Seattle figures seen in search results only: $8,000–$15,000. Not verified on a page."),
  line("hvac", "refresh", "Heating · service", "Service the system and replace small parts.", "flat", 1_000, 500, 1_500, 0.8, "guess", USED_BEFORE),
  line("hvac", "replace", "Heating · new furnace", "A new gas furnace.", "flat", 6_000, 3_800, 10_000, 0.35, "rough",
    "This Old House (June 2026): $3,800–$10,000 nationally. The labor share is a guess."),
  line("basement", "refresh", "Basement · clean up and paint", "Paint, floor coating and lights in the space as it is.", "basement", 4, 2, 6, 0.6, "guess",
    "No priced source was found. A working guess."),
  line("basement", "replace", "Basement · finish the space", "Frame, insulate, drywall, floor and light an unfinished basement.", "basement", 20, 7, 23, 0.5, "rough",
    "This Old House (April 2026): $7–$23 per sq ft nationally. The start is Seattle-adjusted."),

  addon("sewer-scope", "Sewer scope", "A camera inspection of the line to the street.", "flat", 400, 250, 600, 0.9, "rough", "A Seattle plumber's guide (July 2026): $250–$600.", 1980),
  addon("sewer-repair", "Side sewer repair", "Repair a section of the line to the street.", "flat", 6_000, 2_500, 8_000, 0.6, "rough", "A Seattle plumber's guide (July 2026): repairs $2,500–$8,000; a full line $6,000–$20,000 and up.", 1970),
  addon("panel", "Electrical panel upgrade", "A new service panel: the Electrical line replaced.", "flat", 3_500, 2_350, 4_700, 0.6, "rough", "This Old House (June 2026): $1,300–$3,000 nationally; Seattle figures in search results only: $2,350–$4,700.", 1970, "electrical"),
  addon("rewire", "Whole-house rewire", "New wiring through the house. On top of the Electrical line.", "sqft", 10, 6, 10, 0.65, "rough", "This Old House (June 2026): $6–$10 per sq ft nationally. The labor share is a guess.", 1950),
  addon("repipe", "Repipe", "New supply pipes for a two-bathroom house: the Plumbing line replaced.", "flat", 9_000, 8_000, 15_000, 0.6, "rough", "Seattle figures seen in search results only: $8,000–$15,000.", 1970, "plumbing"),
  addon("furnace", "New furnace", "A new gas furnace: the Heating line replaced.", "flat", 6_000, 3_800, 10_000, 0.35, "rough", "This Old House (June 2026): $3,800–$10,000 nationally.", undefined, "hvac"),
  addon("mini-split", "Ductless mini-split, one zone", "A heat pump for one room or floor.", "flat", 4_500, 1_300, 8_000, 0.35, "rough", "This Old House (June 2026): $1,300–$8,000 nationally."),
  addon("water-heater", "Water heater", "A new tank water heater, installed.", "flat", 1_500, 600, 1_950, 0.4, "rough", "This Old House (June 2026): $600–$1,800 by size; another of its guides gives an average of $1,950."),
  addon("oil-tank", "Oil tank decommissioning", "Empty and close, or remove, a buried heating-oil tank.", "flat", 3_000, 700, 4_500, 0.7, "guess", "An undated City of Seattle note gives $700–$1,000; newer figures are far higher. A guess.", 1970),
  addon("foundation", "Foundation or crawl-space repair", "A moderate repair.", "flat", 5_000, 2_000, 7_000, 0.6, "rough", "This Old House (March 2026): moderate foundation repairs $2,000–$7,000 nationally.", 1950),
  addon("tree", "Tree removal, with the stump", "One medium tree taken down and its stump ground out.", "flat", 1_200, 550, 1_500, 0.9, "rough", "Fixr (January 2025): a medium tree $450–$700 and a stump $100–$500 nationally; the Seattle start is a guess."),
  addon("dumpster", "Dumpster", "One 20-yard rental.", "flat", 900, 450, 1_140, 0.2, "rough", "Seattle figures seen in search results only: $454–$1,140."),
];

/** What may be typed into the list, per unit: wide enough for any real price, narrow enough to stop a slip of the hand. */
export const PRICE_BOUNDS: Record<PriceUnit, { min: number; max: number }> = {
  flat: { min: 1, max: 500_000 },
  bath: { min: 1, max: 200_000 },
  sqft: { min: 0.1, max: 500 },
  window: { min: 1, max: 20_000 },
  square: { min: 1, max: 10_000 },
  siding: { min: 0.1, max: 500 },
  basement: { min: 0.1, max: 1_000 },
};
/** The region factor's range (1 = the list as it stands). */
export const FACTOR_BOUNDS = { min: 0.5, max: 2 };

/** The owner's own values for one row, on top of the researched ones. */
export interface PriceEdit {
  id: string;
  price: number;
  low: number;
  high: number;
  labor: number;
}

/** The price list in force. */
export interface PriceList {
  rows: PriceRow[];
  /** Ids of the rows that carry the owner's own values. */
  edited: string[];
  /** Every price is multiplied by this (1 = as listed). */
  factor: number;
  /** 0: the researched values as they shipped; otherwise the number of the newest change. */
  version: number;
  /** When the list last changed (ISO): the day of the research for version 0. */
  updatedAt: string;
}

const rowById = new Map(RESEARCHED_PRICES.map((r) => [r.id, r]));
export const researchedRow = (id: string): PriceRow | undefined => rowById.get(id);

/** A new price this many times the researched one, or this fraction of it, is taken only when the admin says they mean it. */
export const FAR_FROM_RESEARCHED = 5;

/** Why a price far from the researched value needs the admin's "I mean it", in words; null when it does not. */
export function farFromResearched(row: PriceRow, price: number): string | null {
  const was = researchedRow(row.id);
  if (!was || !Number.isFinite(price)) return null;
  if (price > was.price * FAR_FROM_RESEARCHED) return `That is more than ${FAR_FROM_RESEARCHED} times the researched value (${usd(was.price)}). Tick "I mean it" to save it.`;
  if (price < was.price / FAR_FROM_RESEARCHED) return `That is less than a fifth of the researched value (${usd(was.price)}). Tick "I mean it" to save it.`;
  return null;
}

/** Why an edit cannot be taken, in words; null when it can. */
export function editError(row: PriceRow, e: { price: number; low: number; high: number; labor: number }): string | null {
  const b = PRICE_BOUNDS[row.unit];
  const nums = [e.price, e.low, e.high, e.labor];
  if (!nums.every((n) => typeof n === "number" && Number.isFinite(n))) return "Every field must be a number.";
  if (e.price < b.min || e.price > b.max) return `The price must be between ${b.min.toLocaleString("en-US")} and ${b.max.toLocaleString("en-US")} ${UNIT_WORDS[row.unit].per === "flat" ? "dollars" : `dollars ${UNIT_WORDS[row.unit].per}`}.`;
  if (e.low < 0 || e.high > b.max) return `The range must stay between 0 and ${b.max.toLocaleString("en-US")}.`;
  if (!(e.low <= e.price && e.price <= e.high)) return "The price must lie inside its own range: low ≤ price ≤ high.";
  if (e.labor < 0 || e.labor > 1) return "The labor share must be between 0% and 100%.";
  return null;
}

/** The list with the owner's values on top. Edits for rows that no longer exist, or that no longer pass the bounds, are left out. */
export function priceList(edits: PriceEdit[] = [], meta: { factor?: number; version?: number; updatedAt?: string } = {}): PriceList {
  const by = new Map(edits.map((e) => [e.id, e]));
  const edited: string[] = [];
  const rows = RESEARCHED_PRICES.map((r) => {
    const e = by.get(r.id);
    if (!e || editError(r, e)) return r;
    edited.push(r.id);
    return { ...r, price: e.price, low: e.low, high: e.high, labor: e.labor };
  });
  const f = meta.factor;
  const factor = typeof f === "number" && Number.isFinite(f) && f >= FACTOR_BOUNDS.min && f <= FACTOR_BOUNDS.max ? f : 1;
  return { rows, edited, factor, version: meta.version ?? 0, updatedAt: meta.updatedAt ?? RESEARCHED_AT };
}

/** The researched list, as it ships: what a fresh database gives. */
export const RESEARCHED_LIST: PriceList = priceList();

/** The house's facts a job is sized from. */
export interface SizingFacts {
  sqft: number;
  baths: number | null;
  yearBuilt?: number | null;
}

/** A house whose bathroom count nobody gave is priced as having two (the least would flatter the deal). */
export const BATHS_WHEN_UNKNOWN = 2;
/** One window for about every 140 sq ft of living area: 13 on an 1,800 sq ft house. */
export const SQFT_PER_WINDOW = 140;
/** A roof is priced as a one-storey roof over the whole living area, with a fifth more for its pitch and overhangs. */
export const ROOF_FACTOR = 1.2;
/** Siding: about 0.9 sq ft of wall for every sq ft of living area. */
export const SIDING_FACTOR = 0.9;
/** A basement's size is in no record RenoFlip reads: it is priced as this many sq ft. */
export const BASEMENT_SQFT = 800;

export interface Quantities {
  sqft: number;
  baths: number;
  /** The number of bathrooms was not known: priced as BATHS_WHEN_UNKNOWN. */
  bathsAssumed: boolean;
  windows: number;
  roofSquares: number;
  sidingSqft: number;
  basementSqft: number;
}

/** How much of each job the house holds: counted where a fact says, estimated from the living area where none does. */
export function quantitiesFor(f: SizingFacts): Quantities {
  const sqft = Number.isFinite(f.sqft) && f.sqft > 0 ? f.sqft : 0;
  const known = typeof f.baths === "number" && Number.isFinite(f.baths) && f.baths > 0;
  return {
    sqft,
    baths: known ? Math.max(1, f.baths as number) : BATHS_WHEN_UNKNOWN,
    bathsAssumed: !known,
    windows: Math.min(40, Math.max(6, Math.round(sqft / SQFT_PER_WINDOW))),
    roofSquares: Math.max(10, Math.ceil((sqft * ROOF_FACTOR) / 100)),
    sidingSqft: Math.max(500, Math.round((sqft * SIDING_FACTOR) / 10) * 10),
    basementSqft: BASEMENT_SQFT,
  };
}

const n0 = (n: number) => Math.round(n).toLocaleString("en-US");
const usd = (n: number) => (n % 1 ? `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `$${n0(n)}`);

/** How many units of a row this house holds, whether that is an estimate, and how to say it. */
export function sizeOf(unit: PriceUnit, q: Quantities): { qty: number; estimated: boolean; words: string } {
  switch (unit) {
    case "flat":
      return { qty: 1, estimated: false, words: "a flat typical price" };
    case "bath":
      return { qty: q.baths, estimated: q.bathsAssumed, words: q.bathsAssumed ? `${q.baths} bathrooms (the number is not known: priced as ${q.baths})` : `${q.baths} bathroom${q.baths === 1 ? "" : "s"}` };
    case "sqft":
      return { qty: q.sqft, estimated: false, words: `${n0(q.sqft)} sq ft of living area` };
    case "window":
      return { qty: q.windows, estimated: true, words: `about ${q.windows} windows, estimated from the size` };
    case "square":
      return { qty: q.roofSquares, estimated: true, words: `about ${q.roofSquares} roofing squares, estimated from the size as a one-storey roof` };
    case "siding":
      return { qty: q.sidingSqft, estimated: true, words: `about ${n0(q.sidingSqft)} sq ft of siding, estimated from the size` };
    case "basement":
      return { qty: q.basementSqft, estimated: true, words: `a basement of ${n0(q.basementSqft)} sq ft (its size is not known: priced as ${n0(q.basementSqft)})` };
  }
}

/** One job, priced for one house. Totals, in dollars. */
export interface PricedOption {
  unit: PriceUnit;
  qty: number;
  /** The quantity is an estimate (windows, roof, siding, basement) or an assumed number of bathrooms. */
  estimated: boolean;
  /** The price per unit, the region factor applied, and the typical range per unit. */
  price: number;
  unitLow: number;
  unitHigh: number;
  low: number;
  likely: number;
  high: number;
  /** The share of the cost that is labor. */
  labor: number;
  confidence: PriceConfidence;
  /** How it was sized and priced, in words: "about 13 windows, estimated from the size × $750". */
  how: string;
}

export type HousePrices = Record<CategoryKey, { refresh: PricedOption; replace: PricedOption }>;

/** An optional job photos cannot show, priced for one house. */
export interface HouseAddOn {
  id: string;
  label: string;
  what: string;
  cost: number;
  low: number;
  high: number;
  labor: number;
  confidence: PriceConfidence;
  how: string;
  /** The house's age makes it a common need, by RenoFlip's own rule of thumb. False: not a matter of age. Null: the year built is not known. */
  common: boolean | null;
  /** The same job as this plan line at "replace": while that line is replaced, ticking this would pay for it twice. */
  sameAs?: CategoryKey;
}

/** Which list a house was priced from: shown beside the costs, and kept with the result. */
export interface PriceListStamp {
  version: number;
  updatedAt: string;
  region: string;
  factor: number;
  /** The house's ZIP code is in the list's region (980–984: King, Pierce and Snohomish counties). Null: the ZIP code is not known. */
  inRegion: boolean | null;
  /**
   * Where the house was priced for, outside Seattle–Tacoma (2026-12-01): the list's prices times the area's cost
   * factor against Seattle's (lib/engine/states.ts areaFor). Absent: the list's own prices (no factor for the area yet).
   */
  area?: AreaStamp;
}

/** ZIP codes 980xx to 984xx: Seattle, Tacoma, Everett and the counties around them. */
export function inPriceRegion(zip: string | null | undefined): boolean | null {
  const z = typeof zip === "string" ? zip.trim().slice(0, 5) : "";
  return /^\d{5}$/.test(z) ? /^98[0-4]/.test(z) : null;
}

export interface PricedHouse {
  prices: HousePrices;
  addons: HouseAddOn[];
  list: PriceListStamp;
  quantities: Quantities;
  /**
   * The lines left out because the outside is usually the association's (a condo, a townhome with an association fee).
   * Empty for a house. They keep their prices: the plan leaves them out, and the person can put one back.
   */
  shared: CategoryKey[];
}

/**
 * A condo's outside (the exterior, the roof, the windows and the yard), and a townhome's where it pays an association, is
 * usually the association's to keep up, not the owner's. Those lines are left out of its renovation, and say so.
 */
export const SHARED_OUTSIDE: CategoryKey[] = ["exterior", "roof", "windows", "landscaping"];
export const SHARED_WORDS = "Left out: usually the association's.";

/**
 * Whether a home's outside is usually its association's (2026-11-30 re-check):
 *  - the record or the listing calls it a condo, a co-op or an apartment;
 *  - it is a townhouse that pays an association (a fee on the listing or the record). A fee-simple townhouse keeps up its
 *    own outside, like a house;
 *  - or it pays an association and its address is a unit ("Unit 4", "#12").
 * `types`: what each source calls it (the record's, the listing's); `hoaMonthly`: the fee either gives (0 = none).
 */
export function sharedOutside(home: { types?: (string | null | undefined)[]; hoaMonthly?: number | null; address?: string | null }): boolean {
  const types = (home.types ?? []).filter((t): t is string => typeof t === "string");
  if (types.some((t) => /condo|co-?op|apartment/i.test(t))) return true;
  const fee = typeof home.hoaMonthly === "number" && Number.isFinite(home.hoaMonthly) && home.hoaMonthly > 0;
  if (!fee) return false;
  if (types.some((t) => /town ?h(?:ouse|ome)/i.test(t))) return true;
  return typeof home.address === "string" && /(?:\b(?:unit|apt|apartment|suite|ste)\.?\s*[a-z0-9-]+|#\s*[a-z0-9-]+)/i.test(home.address);
}

/** The association fee a source gives: the first one given (a fee of 0 = none). Null: no source says. */
export function feeOf(...fees: (number | null | undefined)[]): number | null {
  for (const f of fees) if (typeof f === "number" && Number.isFinite(f) && f >= 0) return f;
  return null;
}

function priced(row: PriceRow, q: Quantities, factor: number): PricedOption {
  const s = sizeOf(row.unit, q);
  const price = row.price * factor;
  // A flat line names its own job, so the plan says what the price is for ("Heating · new furnace: a flat typical price.").
  const how = row.unit === "flat" ? `${row.label}: a flat typical price.` : `${s.words[0].toUpperCase()}${s.words.slice(1)} × ${usd(price)}.`;
  return { unit: row.unit, qty: s.qty, estimated: s.estimated, price, unitLow: row.low * factor, unitHigh: row.high * factor, low: row.low * factor * s.qty, likely: price * s.qty, high: row.high * factor * s.qty, labor: row.labor, confidence: row.confidence, how };
}

/**
 * The whole plan's prices for one house, and the optional jobs that could be added to it. `opts.area`: the area the
 * house is priced for (states.ts areaFor); its multiplier on the list's prices comes on top of the admin's factor.
 */
export function priceHouse(list: PriceList, facts: SizingFacts, zip?: string | null, opts: { shared?: boolean; area?: AreaStamp | null } = {}): PricedHouse {
  const q = quantitiesFor(facts);
  const area = opts.area && opts.area.multiplier > 0 ? opts.area : null;
  const factor = area ? list.factor * area.multiplier : list.factor;
  const shared = opts.shared ? SHARED_OUTSIDE : [];
  const prices = {} as HousePrices;
  for (const r of list.rows) {
    if (r.kind !== "line" || !r.key || !r.level) continue;
    // A left-out line keeps its price (the plan leaves it out; the person can put it back).
    (prices[r.key] ??= {} as HousePrices[CategoryKey])[r.level] = priced(r, q, factor);
  }
  const year = typeof facts.yearBuilt === "number" && Number.isFinite(facts.yearBuilt) ? facts.yearBuilt : null;
  const addons: HouseAddOn[] = list.rows
    .filter((r) => r.kind === "addon")
    .map((r) => {
      const p = priced(r, q, factor);
      return { id: r.id, label: r.label, what: r.what, cost: p.likely, low: p.low, high: p.high, labor: r.labor, confidence: r.confidence, how: p.how, common: r.commonBefore === undefined ? false : year === null ? null : year < r.commonBefore, ...(r.sameAs ? { sameAs: r.sameAs } : {}) };
    })
    // A tree or a yard job on a home whose yard is the association's is not the owner's either.
    .filter((a) => !(opts.shared && a.id === "addon.tree"));
  return { prices, addons, list: { version: list.version, updatedAt: list.updatedAt, region: PRICE_REGION, factor: list.factor, inRegion: inPriceRegion(zip), ...(area ? { area } : {}) }, quantities: q, shared: [...shared] };
}

/**
 * What a repair of each size is taken to be when nobody has read the photos (Quick numbers, and the deal finder's
 * first look): whole jobs from the list, nothing invented. "average" is the finder's light repair, "dated" its medium,
 * "distressed" its heavy.
 */
export const REPAIR_RECIPES: Record<Condition, { words: string; jobs: [CategoryKey, PriceLevel][] }> = {
  renovated: { words: "interior paint and a yard cleanup", jobs: [["paint", "refresh"], ["landscaping", "refresh"]] },
  updated: { words: "interior paint, the floors refinished and a yard cleanup", jobs: [["paint", "refresh"], ["flooring", "refresh"], ["landscaping", "refresh"]] },
  average: {
    words: "a cosmetic pass: kitchen and bathrooms refreshed, floors refinished, paint inside and out, a yard cleanup",
    jobs: [["kitchen", "refresh"], ["baths", "refresh"], ["flooring", "refresh"], ["paint", "refresh"], ["exterior", "refresh"], ["landscaping", "refresh"]],
  },
  dated: {
    words: "the kitchen remodeled, the bathrooms refreshed, new floors, paint inside and out, a yard cleanup, windows repaired",
    jobs: [["kitchen", "replace"], ["baths", "refresh"], ["flooring", "replace"], ["paint", "refresh"], ["exterior", "refresh"], ["landscaping", "refresh"], ["windows", "refresh"]],
  },
  distressed: {
    words: "everything replaced: kitchen, bathrooms, floors, paint, siding, yard, windows, roof, panel, pipes and furnace",
    jobs: [["kitchen", "replace"], ["baths", "replace"], ["flooring", "replace"], ["paint", "replace"], ["exterior", "replace"], ["landscaping", "replace"], ["windows", "replace"], ["roof", "replace"], ["electrical", "replace"], ["plumbing", "replace"], ["hvac", "replace"]],
  },
};

/** The repair a condition stands for, for this house: [low, likely, high] in dollars. */
export function repairFor(condition: Condition, house: PricedHouse): [number, number, number] {
  let low = 0, likely = 0, high = 0;
  for (const [key, level] of REPAIR_RECIPES[condition].jobs) {
    // A condo's or townhome's outside is left out: usually the association's.
    if (house.shared.includes(key)) continue;
    const p = house.prices[key][level];
    low += p.low;
    likely += p.likely;
    high += p.high;
  }
  return [low, likely, high];
}

/**
 * The share of a condition's repair for this house that is labor: each job's labor share, weighted by its price. What a
 * crew's prices move (2026-11-30, the owner's decision: a crew moves the labor share of each job, everywhere).
 */
export function repairLabor(condition: Condition, house: PricedHouse): number {
  let cost = 0;
  let labor = 0;
  for (const [key, level] of REPAIR_RECIPES[condition].jobs) {
    if (house.shared.includes(key)) continue;
    const p = house.prices[key][level];
    cost += p.likely;
    labor += p.likely * p.labor;
  }
  return cost > 0 ? labor / cost : 1;
}

/** repairLabor for every condition, in the shape the engine reads (MarketConfig.rehabLabor). */
export function rehabLaborFor(list: PriceList, facts: SizingFacts, opts: { shared?: boolean; area?: AreaStamp | null } = {}): Record<Condition, number> {
  const house = priceHouse(list, facts, null, opts);
  const out = {} as Record<Condition, number>;
  for (const c of Object.keys(REPAIR_RECIPES) as Condition[]) out[c] = repairLabor(c, house);
  return out;
}

/**
 * The same as dollars per sq ft of this house, in the shape the engine's condition-tier estimate reads
 * (MarketConfig.rehabPerSqft): the engine multiplies by the living area and gets the recipe's total back.
 */
export function rehabPerSqftFor(list: PriceList, facts: SizingFacts, opts: { shared?: boolean; area?: AreaStamp | null } = {}): Record<Condition, [number, number, number]> {
  const house = priceHouse(list, facts, null, opts);
  const sqft = house.quantities.sqft || 1;
  const out = {} as Record<Condition, [number, number, number]>;
  for (const c of Object.keys(REPAIR_RECIPES) as Condition[]) {
    const [lo, likely, hi] = repairFor(c, house);
    out[c] = [lo / sqft, likely / sqft, hi / sqft];
  }
  return out;
}
