/**
 * The fifty states and the District (2026-12-01, the owner's "Build all states"): where a house is, and what its state
 * changes in a flip's money. Until now the money was Washington's: its excise table, Seattle–Tacoma renovation prices,
 * one insurance figure and one property-tax share for everyone. Here each state gets its own, where RenoFlip has
 * researched it:
 *  - the tax on the sale (a transfer, deed or excise tax), the part the seller customarily pays;
 *  - how renovation prices compare with Seattle–Tacoma's (an area cost factor);
 *  - insurance, as the state's homeowners premium against Washington's;
 *  - the property tax a year as a share of the price, where the county record gives none;
 *  - who customarily pays the owner's title policy.
 *
 * NOTHING HERE IS MADE UP. Every row names its source and the day it was read (`source`, `asOf`). A state with no row
 * for a figure keeps what RenoFlip did before (the person's own transfer tax rate, Seattle–Tacoma prices, the typical
 * insurance and tax share), and the screens say plainly that RenoFlip has no table for that state yet.
 *
 * Washington's own numbers are not in these tables: its excise tax keeps its exact, dated tables (money.ts), its
 * prices are the list's own, and its insurance and tax share are the typical ones. So a Washington house works out to
 * the cent as it did before.
 *
 * Pure: plain data and functions, no I/O. The figures a deal used are kept with the deal (HouseMoney.stateCosts,
 * PriceListStamp.area), so a saved deal does not move when a table here is corrected.
 */

/** The fifty states and the District, by their two-letter codes. */
export const STATE_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "the District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine",
  MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada",
  NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
  WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

/** The codes in the order a list of states shows them: by name. */
export const STATE_CODES: string[] = Object.keys(STATE_NAMES).sort((a, b) => STATE_NAMES[a].replace(/^the /, "").localeCompare(STATE_NAMES[b].replace(/^the /, "")));

/** A state's name for a sentence ("Ohio", "the District of Columbia"), or the code itself when it is not one of the fifty-one. */
export const stateName = (code: string | null | undefined): string => (code && STATE_NAMES[code]) || (code ?? "");
/** The same, for the start of a line or a label ("The District of Columbia"). */
export const StateName = (code: string | null | undefined): string => {
  const n = stateName(code);
  return n.charAt(0).toUpperCase() + n.slice(1);
};
export const isStateCode = (v: unknown): v is string => typeof v === "string" && Object.hasOwn(STATE_NAMES, v);

/**
 * The first three digits of a ZIP code, by state (the U.S. Postal Service's allocation of ZIP code prefixes). A prefix
 * the Postal Service has not given out inside a state's run is taken as that state's: no real address carries one.
 * The military prefixes (090–098, 340, 962–966) and the territories' (006–009, 969) are no state's.
 */
const ZIP3_RUNS: [number, number, string][] = [
  [5, 5, "NY"], [10, 27, "MA"], [28, 29, "RI"], [30, 38, "NH"], [39, 49, "ME"], [50, 54, "VT"], [55, 55, "MA"], [56, 59, "VT"], [60, 69, "CT"],
  [70, 89, "NJ"], [100, 149, "NY"], [150, 196, "PA"], [197, 199, "DE"], [200, 200, "DC"], [201, 201, "VA"], [202, 205, "DC"], [206, 219, "MD"],
  [220, 246, "VA"], [247, 268, "WV"], [270, 289, "NC"], [290, 299, "SC"], [300, 319, "GA"], [320, 339, "FL"], [341, 349, "FL"], [350, 369, "AL"],
  [370, 385, "TN"], [386, 397, "MS"], [398, 399, "GA"], [400, 427, "KY"], [430, 459, "OH"], [460, 479, "IN"], [480, 499, "MI"], [500, 528, "IA"],
  [530, 549, "WI"], [550, 567, "MN"], [569, 569, "DC"], [570, 577, "SD"], [580, 588, "ND"], [590, 599, "MT"], [600, 629, "IL"], [630, 658, "MO"],
  [660, 679, "KS"], [680, 693, "NE"], [700, 714, "LA"], [716, 729, "AR"], [730, 731, "OK"], [733, 733, "TX"], [734, 749, "OK"], [750, 799, "TX"],
  [800, 816, "CO"], [820, 831, "WY"], [832, 838, "ID"], [840, 847, "UT"], [850, 865, "AZ"], [870, 884, "NM"], [885, 885, "TX"], [889, 898, "NV"],
  [900, 961, "CA"], [967, 968, "HI"], [970, 979, "OR"], [980, 994, "WA"], [995, 999, "AK"],
];

/**
 * ZIP codes that are not in their prefix's state (the review of 2026-12-01): Fishers Island, New York, has
 * Connecticut's 063; Alta, Wyoming, Idaho's 834; Texhoma, Texas, Oklahoma's 739. American Samoa's 96799 is a
 * territory's: no state's.
 */
const ZIP_EXCEPTIONS: Record<string, string | null> = { "06390": "NY", "83414": "WY", "73960": "TX", "96799": null };

/** The state a ZIP code is in ("98103" → "WA"), from its first three digits (a few ZIP codes first: ZIP_EXCEPTIONS). Undefined: not a ZIP code, or no state's. */
export function stateOfZip(zip: string | null | undefined): string | undefined {
  const m = typeof zip === "string" ? /^(\d{3})(\d{2})(?:-\d{4})?$/.exec(zip.trim()) : null;
  if (!m) return undefined;
  const five = m[1] + m[2];
  if (Object.hasOwn(ZIP_EXCEPTIONS, five)) return ZIP_EXCEPTIONS[five] ?? undefined;
  const n = Number(m[1]);
  for (const [from, to, code] of ZIP3_RUNS) if (n >= from && n <= to) return code;
  return undefined;
}

/** Every two-letter code an address can end in: the states, the District and the territories. */
const ADDRESS_CODES = new Set([...Object.keys(STATE_NAMES), "PR", "VI", "GU", "AS", "MP"]);
/** A state's name written out at the end of an address, to its code. */
const NAME_TO_CODE: Record<string, string> = Object.fromEntries(Object.entries(STATE_NAMES).filter(([c]) => c !== "DC").map(([c, n]) => [n.toLowerCase(), c]));
/** A word that begins a unit's part of an address, or stands right before its number or letter ("Apt 4", "Suite IN", "#12"). */
const UNIT_WORD = /^(?:apt|apartment|unit|suite|ste|bldg|building|lot|rm|room|fl|floor|spc|space|trlr|no|#.*)\.?$/i;
/** State codes that are also a street's kind or a compass point: Court, Lane, Way, northeast. After other words they are a state only with a ZIP code that agrees. */
const CODE_OR_STREET = new Set(["CT", "LA", "WY", "NE"]);
/** A part of an address that can be a city's name: letters, never a house number, a unit, or anything with a digit in it. */
const isCityPart = (part: string): boolean => /^[A-Za-z][A-Za-z .'-]*$/.test(part) && !UNIT_WORD.test(part.split(/\s+/)[0]);

/**
 * What one place says about its state, and whether the reading is sure: a ZIP code stands at its end, or it is written
 * the standard way, the state as a part of its own after a city's part ("…, Kirkland, WA", "…, Portland, Oregon"). A
 * state read from looser words ("…, Covington WA") is not sure: a ZIP code in another place outweighs it (stateOf).
 */
function readPlace(place: string | null | undefined): { state: string; sure: boolean } | undefined {
  if (typeof place !== "string") return undefined;
  const text = place
    .trim()
    .replace(/[.,;]+$/, "")
    .replace(/(?:^|[\s,])(?:USA|U\.S\.A|US|United States(?: of America)?)$/i, "")
    .trim()
    .replace(/[.,;]+$/, "");
  if (!text) return undefined;
  const zipAtEnd = /(?:^|[\s,])(\d{5})(?:-\d{4})?$/.exec(text);
  // A Washington ZIP code counts only from 98001 to 99403, the run money.ts has always read as Washington's.
  const byZip = zipAtEnd ? stateOfZip(zipAtEnd[1]) : undefined;
  const zipState = byZip === "WA" && !(Number(zipAtEnd![1]) >= 98_001 && Number(zipAtEnd![1]) <= 99_403) ? undefined : byZip;
  const beforeZip = zipAtEnd ? text.slice(0, zipAtEnd.index).trim().replace(/[.,]+$/, "") : text;
  const parts = beforeZip.split(",").map((x) => x.trim()).filter(Boolean);
  const last = parts[parts.length - 1] ?? "";
  const prev = parts.length > 1 ? parts[parts.length - 2] : undefined;
  const words = last.split(/\s+/).filter(Boolean);
  const tail = (words[words.length - 1] ?? "").replace(/\.$/, "");
  if (/^[A-Za-z]{2}$/.test(tail) && ADDRESS_CODES.has(tail.toUpperCase())) {
    const code = tail.toUpperCase();
    const before = words.slice(0, -1);
    const ok =
      before.length === 0
        ? // The code alone after a comma ("…, Kirkland, WA"): a city's part must stand before it, not a street line or a unit.
          prev !== undefined && isCityPart(prev)
        : // The code after other words ("Covington WA"): after a comma or before a ZIP code, the words a city's and not a
          // unit's ("Apt DE", "Suite IN"), and a code that is also a street's word ("Maple Ct") only with a ZIP code that agrees.
          (parts.length > 1 || !!zipAtEnd) && isCityPart(before.join(" ")) && !UNIT_WORD.test(before[before.length - 1]) && (!CODE_OR_STREET.has(code) || zipState === code);
    // A territory's code is no state of the fifty-one.
    if (ok) return isStateCode(code) ? { state: code, sure: before.length === 0 || !!zipAtEnd } : undefined;
  }
  // A state's name written out as a part of its own: after a city's part ("…, Kirkland, Washington"), or with a ZIP code
  // that agrees. "Georgia" or "Washington" after a street line, or alone, is also a street's or a city's name.
  const named = NAME_TO_CODE[last.toLowerCase()];
  if (named && ((prev !== undefined && isCityPart(prev)) || zipState === named)) return { state: named, sure: true };
  return zipState ? { state: zipState, sure: true } : undefined;
}

/**
 * The state one place is in, when it says so for certain; undefined when it does not:
 *  - a two-letter code or a state's name where a city part ends ("…, Columbus, OH 43215", "…, Austin, Texas",
 *    "Spokane WA 99201"); never at the end of a street line ("8512 20th Ave NE", "Unit 5, Maple Ct"), right after a
 *    unit word ("Apt DE", "Suite IN") or after a street line alone ("123 N Main, Hi");
 *  - else a ZIP code that is the text's last word, by its prefix. A Washington ZIP code counts only from 98001 to
 *    99403, the run money.ts isWashingtonZip has always read as Washington's.
 * A territory's code is no state of the fifty-one: undefined.
 */
export function stateOfPlace(place: string | null | undefined): string | undefined {
  return readPlace(place)?.state;
}

/**
 * The state of a house, from its places best first (its address, its record's, its ZIP code). The first place that is
 * sure decides: one with a ZIP code, or an address written the standard way ("…, Portland, OR", as before). A state
 * read from looser words ("…, Covington WA") stands only where no place is sure, so a misread word never outweighs a
 * ZIP code.
 */
export function stateOf(...places: (string | null | undefined)[]): string | undefined {
  let loose: string | undefined;
  for (const p of places) {
    const r = readPlace(p);
    if (!r) continue;
    if (r.sure) return r.state;
    loose ??= r.state;
  }
  return loose;
}

// ---------------------------------------------------------------------------------------------------------------
// What a state changes in the money. Each row: the figure, where it comes from, the day it was read.

/**
 * A tax on a sale price. "marginal": each rate on the part of the price inside its band (Washington, Connecticut).
 * "whole": the rate of the bracket the price is in, on the whole price (the District, Hawaii, New York's mansion tax).
 */
export type TaxSchedule = (
  | { mode: "marginal"; bands: { upTo: number; rate: number }[] }
  | {
      mode: "whole";
      /** Brackets by the lowest price they start at (`from`, included; `over`: only a price above it). The last that fits applies. */
      brackets: { from: number; over?: true; rate: number }[];
    }
) & {
  /**
   * Where RenoFlip's table stops (Hawaii from $2M, New Jersey above $2M; `included`: the price `at` itself is still in
   * the table). Past it the last rate the table has is counted, as the least the tax can be, and the line says so.
   */
  limit?: { at: number; included: boolean };
};

/** One side's part of a state's tax: the schedule and the share of it that side customarily pays. */
export interface TaxPart {
  schedule: TaxSchedule;
  /** 1: all of it; 0.5: half (a tax customarily split). */
  share: number;
  /** Its own name where it is a tax of its own ("mansion tax", "recordation tax"). */
  name?: string;
  /** Read on an official page ("official"), or a secondary summary ("secondary": the screens say "est."). */
  verified: "official" | "secondary";
  /** Its source where it is not the row's. */
  source?: string;
}

/** A state's tax on a sale: the seller's part, the buyer's part, what it is called, and where it comes from. */
export interface TransferRow {
  /** What it is called there ("realty transfer fee", "deed stamps"); the line says "<State> <name>". */
  name: string;
  /** The custom: who pays. "varies": the sources disagree or call it negotiable (the seller's line counts it in full, and says so). */
  custom: "seller" | "buyer" | "split" | "both" | "varies" | "none";
  /** What the flipper pays when selling, and when buying. Absent: nothing on that side. */
  sell?: TaxPart;
  buy?: TaxPart;
  /** A local tax the table does not count, or another word for the person ("Philadelphia's is 4.578% in all"). */
  note?: string;
  source: string;
  asOf: string;
}

/** Whether a price is past where a schedule's table stops: the tax worked out there is the least it can be. */
export function pastLimit(price: number, schedule: TaxSchedule): boolean {
  return !!schedule.limit && (schedule.limit.included ? price > schedule.limit.at : price >= schedule.limit.at);
}

/** The tax a schedule puts on a price. Past the table's end (pastLimit) the last rate it has still applies: never less as the price rises. */
export function scheduleTax(price: number, schedule: TaxSchedule): number {
  if (!(price > 0)) return 0;
  if (schedule.mode === "marginal") return bandsTax(price, schedule.bands);
  let rate = 0;
  for (const b of schedule.brackets) if (b.over ? price > b.from : price >= b.from) rate = b.rate;
  return price * rate;
}

/** Renovation prices against the national average (1.00), and the source. */
export interface AreaRow {
  factor: number;
  source: string;
  asOf: string;
}

/** A metro or a ZIP code prefix with its own factor, more exact than its state's. */
export interface AreaPlace extends AreaRow {
  name: string;
  state: string;
  /** The ZIP code prefixes it covers ("430", "431"). */
  zip3: string[];
}

/** A state's average homeowners premium a year, and the source. */
export interface InsuranceRow {
  annual: number;
  source: string;
  asOf: string;
}

/** A state's effective property tax rate (tax a year as a share of the home's value), and the source. */
export interface TaxRateRow {
  rate: number;
  source: string;
  asOf: string;
}

/** Who customarily pays the owner's title policy in a state, and the source. "varies": the sources disagree (the seller's line stands, and says so). */
export interface TitleRow {
  payer: "seller" | "buyer" | "split" | "varies";
  source: string;
  asOf: string;
}

export interface StateTables {
  transfer: Partial<Record<string, TransferRow>>;
  /** The national basis, Seattle's factor on it (the list's own prices), the states', and places more exact. */
  area: { seattle: AreaRow | null; states: Partial<Record<string, AreaRow>>; places: AreaPlace[] };
  insurance: Partial<Record<string, InsuranceRow>>;
  taxRate: Partial<Record<string, TaxRateRow>>;
  title: Partial<Record<string, TitleRow>>;
}

/**
 * The tables as researched on 2026-12-01 (the owner's stand folder keeps the research with every source's address and
 * the decisions on how to apply it: all-states-research-2026-12-01.md). A figure the research could not source is left
 * out, never guessed. The sources, short:
 *  - transfer taxes: the states' own pages where read ("official": Washington, New York, Connecticut, Vermont, the
 *    District, Delaware, Philadelphia); every other rate from ListWithClever's transfer-tax table (updated Nov 7,
 *    2025), with who pays from it and HomeLight (Jan 21, 2025): a secondary summary, so the screens say "est.";
 *  - insurance: Insurance.com's average homeowners premium by state (updated Sep 15, 2026; $300k dwelling, $300k
 *    liability, $1,000 deductible);
 *  - property tax: the effective rate by state, Census ACS 2024 (table S2506) as the Motley Fool tabulates it
 *    (updated Sep 12, 2025);
 *  - who pays the owner's title policy: ListWithClever's title-insurance table (Apr 6, 2026) against Fidelity National
 *    Title as HomeLight cites it (Jun 22, 2026);
 *  - renovation prices by area: none yet. The source is the U.S. Army Corps of Engineers' area cost factors, not yet
 *    read; until then a house outside Seattle–Tacoma is priced at the list's own prices, as before.
 */
const ASOF = "2026-12-01";
/** A top band's edge: a deal keeps these rows as JSON, which has no Infinity. */
const NO_TOP = 1e12;
const CLV = "ListWithClever's transfer tax table, Nov 2025";
const CLV_HL = `${CLV}; who pays: HomeLight, Jan 2025`;
const flat = (rate: number): TaxSchedule => ({ mode: "whole", brackets: [{ from: 0, rate }] });
const all = (rate: number): TaxPart => ({ schedule: flat(rate), share: 1, verified: "secondary" });
const half = (rate: number): TaxPart => ({ schedule: flat(rate), share: 0.5, verified: "secondary" });
/** A state the tables say has no state tax on a sale. */
const none = (): TransferRow => ({ name: "transfer tax", custom: "none", source: CLV, asOf: ASOF });
/** A state whose rate the seller customarily pays. */
const seller = (rate: number, name = "transfer tax", note?: string): TransferRow => ({ name, custom: "seller", sell: all(rate), ...(note ? { note } : {}), source: CLV_HL, asOf: ASOF });
/** A state whose custom the sources disagree on, or call negotiable: counted in full on the seller's side, and said so. */
const varies = (rate: number, name = "transfer tax", note?: string): TransferRow => ({ name, custom: "varies", sell: all(rate), ...(note ? { note } : {}), source: CLV_HL, asOf: ASOF });
/** A state whose rate is customarily split between the buyer and the seller: half on each side of a flip. */
const split = (rate: number, name = "transfer tax", note?: string): TransferRow => ({ name, custom: "split", sell: half(rate), buy: half(rate), ...(note ? { note } : {}), source: CLV_HL, asOf: ASOF });

const INSURANCE_SOURCE = "Insurance.com, homeowners premiums by state, Sep 2026";
const INSURANCE: Record<string, number> = {
  AL: 3716, AK: 1492, AZ: 2397, AR: 3195, CA: 1653, CO: 5511, CT: 2132, DE: 1461, DC: 1558, FL: 8471, GA: 2301, HI: 738, ID: 2412, IL: 2802,
  IN: 2869, IA: 3148, KS: 5289, KY: 4471, LA: 5185, ME: 1299, MD: 2242, MA: 2112, MI: 3071, MN: 3333, MS: 2602, MO: 3783, MT: 3221, NE: 5513,
  NV: 1876, NH: 1324, NJ: 1449, NM: 3497, NY: 1844, NC: 3799, ND: 2846, OH: 2109, OK: 5378, OR: 1647, PA: 1434, RI: 2379, SC: 2870, SD: 3740,
  TN: 3198, TX: 4582, UT: 1771, VT: 1017, VA: 1939, WA: 1766, WV: 1961, WI: 1836, WY: 2075,
};

const TAX_SOURCE = "Census ACS 2024 via the Motley Fool, Sep 2025";
/** Effective property tax rates, percent. */
const TAX_PCT: Record<string, number> = {
  AL: 0.4, AK: 1.03, AZ: 0.42, AR: 0.54, CA: 0.77, CO: 0.5, CT: 1.63, DE: 0.49, DC: 0.65, FL: 0.8, GA: 0.81, HI: 0.27, ID: 0.43, IL: 1.96, IN: 0.73,
  IA: 1.31, KS: 1.23, KY: 0.73, LA: 0.58, ME: 0.91, MD: 0.95, MA: 0.99, MI: 1.19, MN: 1.02, MS: 0.64, MO: 0.82, MT: 0.68, NE: 1.43, NV: 0.48, NH: 1.44,
  NJ: 1.85, NM: 0.68, NY: 1.43, NC: 0.63, ND: 0.98, OH: 1.23, OK: 0.84, OR: 0.77, PA: 1.18, RI: 1.1, SC: 0.46, SD: 1.02, TN: 0.46, TX: 1.49, UT: 0.48,
  VT: 1.44, VA: 0.71, WA: 0.77, WV: 0.54, WI: 1.23, WY: 0.57,
};

const TITLE_SOURCE = "ListWithClever, Apr 2026, against Fidelity National Title via HomeLight, Jun 2026";
/**
 * Who pays the owner's title policy, by the decision of 2026-12-01: the seller where ListWithClever says so and
 * Fidelity agrees or does not list the state; the buyer likewise; half each where both say split or about half; any
 * disagreement: the seller (as in Washington), and the line says custom varies.
 */
const TITLE: Record<string, TitleRow["payer"]> = {
  AK: "seller", AZ: "seller", CO: "seller", FL: "seller", ID: "seller", IL: "seller", IN: "seller", KS: "seller", MI: "seller", MO: "seller", MT: "seller",
  NV: "seller", NC: "seller", OR: "seller", SC: "seller", TX: "seller", UT: "seller", WA: "seller", WI: "seller", WY: "seller",
  CT: "buyer", DE: "buyer", LA: "buyer", ME: "buyer", MD: "buyer", MA: "buyer", NH: "buyer", NJ: "buyer", NY: "buyer", PA: "buyer", RI: "buyer", VT: "buyer", WV: "buyer",
  HI: "split", NE: "split", SD: "split",
  AL: "varies", AR: "varies", CA: "varies", DC: "varies", GA: "varies", IA: "varies", KY: "varies", MN: "varies", MS: "varies", NM: "varies", ND: "varies",
  OH: "varies", OK: "varies", TN: "varies", VA: "varies",
};

export const STATE_TABLES: StateTables = {
  transfer: {
    AL: varies(0.001),
    AK: none(),
    AZ: none(),
    AR: seller(0.0033),
    CA: varies(0.0011, "documentary transfer tax", "Cities can add their own (Los Angeles 0.45%, more on sales above about $5.4M): not counted."),
    CO: varies(0.0002, "documentary fee"),
    CT: {
      name: "real estate conveyance tax",
      custom: "seller",
      sell: { schedule: { mode: "marginal", bands: [{ upTo: 800_000, rate: 0.0075 }, { upTo: 2_500_000, rate: 0.0125 }, { upTo: NO_TOP, rate: 0.0225 }] }, share: 1, verified: "official" },
      note: "The town's own conveyance tax is added on top: not counted.",
      source: "Connecticut Department of Revenue Services (bands since July 1, 2020)",
      asOf: ASOF,
    },
    DE: {
      name: "realty transfer tax",
      custom: "split",
      sell: { schedule: flat(0.04), share: 0.5, verified: "official" },
      buy: { schedule: flat(0.04), share: 0.5, verified: "official" },
      note: "4% in all (the state's 2.5% and up to 1.5% local; the state's 3% where there is no local tax), split equally.",
      source: "Delaware Division of Revenue",
      asOf: ASOF,
    },
    DC: {
      name: "deed transfer tax",
      custom: "seller",
      sell: { schedule: { mode: "whole", brackets: [{ from: 0, rate: 0.011 }, { from: 400_000, rate: 0.0145 }] }, share: 1, verified: "official" },
      buy: { schedule: { mode: "whole", brackets: [{ from: 0, rate: 0.011 }, { from: 400_000, rate: 0.0145 }] }, share: 1, name: "recordation tax", verified: "secondary", source: "DC Office of Tax and Revenue rates; the buyer's by custom (not verified)" },
      note: "The seller pays the deed transfer tax; the buyer, by custom, the recordation tax at the same rates.",
      source: "DC Office of Tax and Revenue",
      asOf: ASOF,
    },
    FL: varies(0.007, "documentary stamp tax", "Miami-Dade's rate differs: not counted."),
    GA: seller(0.001),
    HI: {
      name: "conveyance tax",
      custom: "seller",
      sell: {
        schedule: { mode: "whole", brackets: [{ from: 0, rate: 0.001 }, { from: 600_000, rate: 0.002 }, { from: 1_000_000, rate: 0.003 }], limit: { at: 2_000_000, included: false } },
        share: 1,
        verified: "secondary",
      },
      note: "From $2M Hawaii's rates are higher and not verified: RenoFlip counts 0.30% there, the least it can be.",
      source: "Hawaii's conveyance tax form, as search results quote it; ListWithClever, Nov 2025",
      asOf: ASOF,
    },
    ID: none(),
    IL: seller(0.0015, "real estate transfer tax", "The state's 0.10% and the county's 0.05%. Chicago adds 0.75% (the buyer's by custom, not verified): not counted."),
    IN: none(),
    IA: varies(0.0016, "real estate transfer tax"),
    KS: none(),
    KY: seller(0.001, "real estate transfer tax"),
    LA: none(),
    ME: split(0.0044, "real estate transfer tax"),
    MA: seller(0.0046, "deed excise tax"),
    MD: split(0.005, "state transfer tax", "Counties add their own transfer and recordation taxes, up to 1.5% (Baltimore City 1.5%): not counted."),
    MI: seller(0.0086, "real estate transfer tax", "The state's and the county's together."),
    MN: seller(0.0033, "deed tax"),
    MS: none(),
    MO: none(),
    MT: none(),
    NE: seller(0.0023, "documentary stamp tax"),
    NV: varies(0.0039, "real property transfer tax"),
    NH: { name: "real estate transfer tax", custom: "both", sell: all(0.0075), buy: all(0.0075), note: "In New Hampshire the buyer and the seller each pay 0.75%.", source: CLV_HL, asOf: ASOF },
    NJ: {
      name: "realty transfer fee",
      custom: "seller",
      sell: {
        schedule: { mode: "whole", brackets: [{ from: 0, rate: 0.008 }, { from: 1_000_000, over: true, rate: 0.018 }], limit: { at: 2_000_000, included: true } },
        share: 1,
        verified: "secondary",
        source: "about 0.80% (not verified on a primary page), and 1% of the whole price above $1M to $2M since July 10, 2025 (EY and NJCPA summaries)",
      },
      note: "Above $2M the fee's higher bands are not verified: RenoFlip counts 1.80% there, the least it can be.",
      source: "EY and NJCPA summaries; ListWithClever, Nov 2025",
      asOf: ASOF,
    },
    NM: none(),
    NY: {
      name: "real estate transfer tax",
      custom: "seller",
      sell: { schedule: flat(0.004), share: 1, verified: "official" },
      buy: { schedule: { mode: "whole", brackets: [{ from: 0, rate: 0 }, { from: 1_000_000, rate: 0.01 }] }, share: 1, name: "mansion tax", verified: "official" },
      note: "New York City adds its own transfer tax, and a supplemental tax from $2M: not counted.",
      source: "New York State Department of Taxation and Finance",
      asOf: ASOF,
    },
    NC: seller(0.002, "excise tax"),
    ND: none(),
    OH: seller(0.001, "conveyance fee"),
    OK: seller(0.0015, "documentary stamp tax"),
    OR: { ...none(), note: "No state tax; Washington County charges 0.10%: not counted." },
    PA: split(0.02, "realty transfer tax", "The state's 1% and usually 1% local. Philadelphia's is 4.578% in all (from July 1, 2025), Pittsburgh's 5%: there add the difference."),
    RI: seller(0.004, "real estate conveyance tax", "Changes made in 2025 are not verified."),
    SC: seller(0.0037, "deed recording fee"),
    SD: seller(0.001, "transfer fee"),
    TN: { name: "transfer tax", custom: "buyer", buy: all(0.0037), source: CLV_HL, asOf: ASOF },
    TX: none(),
    UT: none(),
    VT: {
      name: "property transfer tax",
      custom: "buyer",
      buy: { schedule: flat(0.0362), share: 1, verified: "secondary", source: "Vermont statute (32 V.S.A. § 9602): 3.4% for property that is not the buyer's home; the 0.22% clean-water surcharge as a secondary source reports it" },
      note: "The buyer's: 3.4% on a purchase that is not the buyer's own home (a flip's), and a 0.22% clean-water surcharge.",
      source: "Vermont statute, 32 V.S.A. § 9602",
      asOf: ASOF,
    },
    VA: split(0.0025, "recordation and grantor tax"),
    WV: seller(0.0022, "excise tax on transfers"),
    WI: seller(0.0033, "real estate transfer fee"),
    WY: none(),
  },
  area: { seattle: null, states: {}, places: [] },
  insurance: Object.fromEntries(Object.entries(INSURANCE).map(([c, annual]) => [c, { annual, source: INSURANCE_SOURCE, asOf: ASOF }])),
  taxRate: Object.fromEntries(Object.entries(TAX_PCT).map(([c, pct]) => [c, { rate: Math.round(pct * 100) / 10_000, source: TAX_SOURCE, asOf: ASOF }])),
  title: Object.fromEntries(Object.entries(TITLE).map(([c, payer]) => [c, { payer, source: TITLE_SOURCE, asOf: ASOF }])),
};

// ---------------------------------------------------------------------------------------------------------------
// A state's figures, as a deal keeps them.

/**
 * What a house's state changes in its money, as RenoFlip had it on the day of the analysis: kept with the deal
 * (HouseMoney.stateCosts), so a saved deal works out the same when a table is corrected. Each part is there only when
 * the tables have it; a missing part means the typical number, or the person's own.
 */
export interface StateCosts {
  /** The state these are for. */
  code: string;
  /** The house's own state ("house"), or, where the house does not say, the one the person flips in ("mine"). */
  from: "house" | "mine";
  /** The state's tax on a sale, as its table has it (both sides). Absent: RenoFlip has no table for the state. Never for Washington (its own tables). */
  transfer?: TransferRow;
  /** The typical insurance a month for the state: Washington's typical times the state's premium against Washington's, to the dollar. */
  insurance?: { monthly: number; ratio: number; source: string; asOf: string };
  /** The typical property tax a year as a share of the price, where the record gives none. */
  taxShare?: { rate: number; source: string; asOf: string };
  /** Who customarily pays the owner's title policy. Absent: the seller, as in Washington. */
  title?: { payer: TitleRow["payer"]; source: string; asOf: string };
}

/**
 * The typical insurance a month (vacant-house or builder's-risk), Washington's: the one figure other states' are scaled
 * from, and what a deal uses where the state has none (money.ts reads it from here).
 */
export const TYPICAL_INSURANCE = 150;

/** The figures for a state, from the tables. Washington's are its own (none of these): undefined parts throughout. */
export function stateCostsFor(code: string | null | undefined, from: StateCosts["from"] = "house", tables: StateTables = STATE_TABLES): StateCosts | undefined {
  if (!isStateCode(code)) return undefined;
  const out: StateCosts = { code, from };
  if (code === "WA") return out;
  const t = tables.transfer[code];
  // A copy of its own (plain data: the tables have no top band without an end, see NO_TOP), so a deal's figures are never the table's own objects.
  if (t) out.transfer = JSON.parse(JSON.stringify(t)) as TransferRow;
  const ins = tables.insurance[code];
  const wa = tables.insurance.WA;
  if (ins && wa && wa.annual > 0) {
    const ratio = ins.annual / wa.annual;
    out.insurance = { monthly: Math.round(TYPICAL_INSURANCE * ratio), ratio, source: ins.source, asOf: ins.asOf };
  }
  const tax = tables.taxRate[code];
  if (tax) out.taxShare = { rate: tax.rate, source: tax.source, asOf: tax.asOf };
  const title = tables.title[code];
  if (title) out.title = { payer: title.payer, source: title.source, asOf: title.asOf };
  return out;
}

/** The tax on a price by bands. */
export function bandsTax(price: number, bands: { upTo: number; rate: number }[]): number {
  if (!(price > 0)) return 0;
  let tax = 0;
  let floor = 0;
  for (const band of bands) {
    if (price <= floor) break;
    tax += (Math.min(price, band.upTo) - floor) * band.rate;
    floor = band.upTo;
  }
  return tax;
}

// ---------------------------------------------------------------------------------------------------------------
// Renovation prices by area.

/**
 * Where a house's renovation was priced for, as the plan keeps it (PriceListStamp.area): the place, its factor on the
 * national basis, and the multiplier on the list's Seattle–Tacoma prices (factor ÷ Seattle's).
 */
export interface AreaStamp {
  /** "OH" for a state, "OH:430" for a place inside it, by its first ZIP code prefix. */
  code: string;
  /** "Ohio", "Columbus, OH". */
  name: string;
  state: string;
  factor: number;
  seattle: number;
  /** factor ÷ seattle: what the list's prices are multiplied by. */
  multiplier: number;
  source: string;
  asOf: string;
}

/** ZIP codes 980xx to 984xx: Seattle, Tacoma, Everett and the counties around them, where the list's prices are its own. */
export const inListRegion = (zip: string | null | undefined): boolean => typeof zip === "string" && /^98[0-4]\d{2}/.test(zip.trim());

/**
 * The area a house's renovation is priced for: a place with its own factor where its ZIP code prefix has one, else its
 * state. Null where the list's own prices stand: the house is in Seattle–Tacoma (ZIP 980–984), its state is not known,
 * or the tables have no factor for it (or none for Seattle to measure against). Then the costs say so, as before.
 */
export function areaFor(where: { zip?: string | null; state?: string | null }, tables: StateTables = STATE_TABLES): AreaStamp | null {
  const zip = typeof where.zip === "string" && /^\d{5}/.test(where.zip.trim()) ? where.zip.trim().slice(0, 5) : null;
  if (zip && inListRegion(zip)) return null;
  const state = (zip ? stateOfZip(zip) : undefined) ?? (isStateCode(where.state) ? where.state : undefined);
  const seattle = tables.area.seattle;
  if (!state || !seattle || !(seattle.factor > 0)) return null;
  const place = zip ? tables.area.places.find((p) => p.state === state && p.zip3.includes(zip.slice(0, 3))) : undefined;
  const row: (AreaRow & { name: string; code: string }) | undefined = place
    ? { ...place, name: place.name, code: `${state}:${place.zip3[0]}` }
    : tables.area.states[state]
      ? { ...(tables.area.states[state] as AreaRow), name: StateName(state), code: state }
      : undefined;
  if (!row || !(row.factor > 0)) return null;
  const multiplier = Math.round((row.factor / seattle.factor) * 10_000) / 10_000;
  return { code: row.code, name: row.name, state, factor: row.factor, seattle: seattle.factor, multiplier, source: row.source, asOf: row.asOf };
}

/** The area a stamp names, as the tables have it now: a saved plan's prices are worked again on its own stamp, not this. */
export function areaByCode(code: string | null | undefined, tables: StateTables = STATE_TABLES): AreaStamp | null {
  if (typeof code !== "string") return null;
  const [state, zip3] = code.split(":");
  if (!isStateCode(state)) return null;
  return areaFor(zip3 && /^\d{3}$/.test(zip3) ? { zip: `${zip3}00`, state } : { state }, tables);
}

// ---------------------------------------------------------------------------------------------------------------
// The clock of a house's own place, for the days shown about it.

/** Each state's main time zone (a state across two has the zone most of its people live in). */
const TIME_ZONES: Record<string, string> = {
  AL: "America/Chicago", AK: "America/Anchorage", AZ: "America/Phoenix", AR: "America/Chicago", CA: "America/Los_Angeles", CO: "America/Denver",
  CT: "America/New_York", DE: "America/New_York", DC: "America/New_York", FL: "America/New_York", GA: "America/New_York", HI: "Pacific/Honolulu",
  ID: "America/Boise", IL: "America/Chicago", IN: "America/Indiana/Indianapolis", IA: "America/Chicago", KS: "America/Chicago", KY: "America/New_York",
  LA: "America/Chicago", ME: "America/New_York", MD: "America/New_York", MA: "America/New_York", MI: "America/Detroit", MN: "America/Chicago",
  MS: "America/Chicago", MO: "America/Chicago", MT: "America/Denver", NE: "America/Chicago", NV: "America/Los_Angeles", NH: "America/New_York",
  NJ: "America/New_York", NM: "America/Denver", NY: "America/New_York", NC: "America/New_York", ND: "America/Chicago", OH: "America/New_York",
  OK: "America/Chicago", OR: "America/Los_Angeles", PA: "America/New_York", RI: "America/New_York", SC: "America/New_York", SD: "America/Chicago",
  TN: "America/Chicago", TX: "America/Chicago", UT: "America/Denver", VT: "America/New_York", VA: "America/New_York", WA: "America/Los_Angeles",
  WV: "America/New_York", WI: "America/Chicago", WY: "America/Denver",
};

/** The time zone for days shown about a house in a state; Seattle's where the state is not known. */
export const timeZoneOfState = (code: string | null | undefined): string => (code && TIME_ZONES[code]) || "America/Los_Angeles";

// ---------------------------------------------------------------------------------------------------------------
// A state's figures read back from a stored or sent deal, held to their shape.

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const text = (v: unknown, max = 400): string | undefined => (typeof v === "string" && v.length <= max ? v : undefined);

function readSchedule(v: unknown): TaxSchedule | undefined {
  if (!v || typeof v !== "object") return undefined;
  const x = v as Record<string, unknown>;
  const l = x.limit as Record<string, unknown> | undefined;
  const limit = l && typeof l === "object" && finite(l.at) && l.at > 0 && typeof l.included === "boolean" ? { limit: { at: l.at, included: l.included } } : {};
  const rate = (r: unknown) => finite(r) && r >= 0 && r <= 0.1;
  if (x.mode === "marginal" && Array.isArray(x.bands) && x.bands.length > 0 && x.bands.length <= 12) {
    const bands = x.bands.map((b) => (b && typeof b === "object" ? (b as Record<string, unknown>) : {}));
    if (!bands.every((b) => finite(b.upTo) && b.upTo > 0 && rate(b.rate))) return undefined;
    return { mode: "marginal", bands: bands.map((b) => ({ upTo: b.upTo as number, rate: b.rate as number })), ...limit };
  }
  if (x.mode === "whole" && Array.isArray(x.brackets) && x.brackets.length > 0 && x.brackets.length <= 12) {
    const brackets = x.brackets.map((b) => (b && typeof b === "object" ? (b as Record<string, unknown>) : {}));
    if (!brackets.every((b) => finite(b.from) && b.from >= 0 && rate(b.rate))) return undefined;
    return { mode: "whole", brackets: brackets.map((b) => ({ from: b.from as number, ...(b.over === true ? { over: true as const } : {}), rate: b.rate as number })), ...limit };
  }
  return undefined;
}

function readPart(v: unknown): TaxPart | undefined {
  if (!v || typeof v !== "object") return undefined;
  const x = v as Record<string, unknown>;
  const schedule = readSchedule(x.schedule);
  if (!schedule || !finite(x.share) || x.share < 0 || x.share > 1 || (x.verified !== "official" && x.verified !== "secondary")) return undefined;
  return { schedule, share: x.share, verified: x.verified, ...(text(x.name, 80) ? { name: text(x.name, 80) } : {}), ...(text(x.source) ? { source: text(x.source) } : {}) };
}

/** A deal's state figures as stored or sent, held to their shape; anything else is dropped (the deal then works out as one that kept none). */
export function readStateCosts(v: unknown): StateCosts | undefined {
  if (!v || typeof v !== "object") return undefined;
  const x = v as Record<string, unknown>;
  if (!isStateCode(x.code) || (x.from !== "house" && x.from !== "mine")) return undefined;
  const out: StateCosts = { code: x.code, from: x.from };
  const t = x.transfer as Record<string, unknown> | undefined;
  const customs = ["seller", "buyer", "split", "both", "varies", "none"];
  if (t && typeof t === "object" && text(t.name, 80) !== undefined && customs.includes(t.custom as string) && text(t.source) !== undefined && text(t.asOf, 10) !== undefined) {
    const sell = t.sell === undefined ? undefined : readPart(t.sell);
    const buy = t.buy === undefined ? undefined : readPart(t.buy);
    if ((t.sell === undefined || sell) && (t.buy === undefined || buy)) {
      out.transfer = { name: t.name as string, custom: t.custom as TransferRow["custom"], ...(sell ? { sell } : {}), ...(buy ? { buy } : {}), ...(text(t.note) ? { note: text(t.note) } : {}), source: t.source as string, asOf: t.asOf as string };
    }
  }
  const i = x.insurance as Record<string, unknown> | undefined;
  if (i && typeof i === "object" && finite(i.monthly) && i.monthly >= 0 && i.monthly <= 5_000 && finite(i.ratio) && text(i.source) !== undefined && text(i.asOf, 10) !== undefined) {
    out.insurance = { monthly: i.monthly, ratio: i.ratio, source: i.source as string, asOf: i.asOf as string };
  }
  const r = x.taxShare as Record<string, unknown> | undefined;
  if (r && typeof r === "object" && finite(r.rate) && r.rate >= 0 && r.rate <= 0.05 && text(r.source) !== undefined && text(r.asOf, 10) !== undefined) {
    out.taxShare = { rate: r.rate, source: r.source as string, asOf: r.asOf as string };
  }
  const ti = x.title as Record<string, unknown> | undefined;
  if (ti && typeof ti === "object" && ["seller", "buyer", "split", "varies"].includes(ti.payer as string) && text(ti.source) !== undefined && text(ti.asOf, 10) !== undefined) {
    out.title = { payer: ti.payer as TitleRow["payer"], source: ti.source as string, asOf: ti.asOf as string };
  }
  return out;
}
