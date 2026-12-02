/**
 * The money of a deal, itemised (2026-11-30, "My numbers"): how the flip is paid for, what the lender charges, what
 * buying, holding and selling cost, each as a line of its own, from the person's own numbers (lib/numbers) or the
 * typical ones below.
 *
 * Before this, a deal knew six rough numbers: one loan-to-cost, a rate, points, a buying percentage, a selling
 * percentage and a monthly holding cost (lib/engine/deal.ts, kept as it was for every deal worked out with them). A
 * deal that carries `money` (DealInputs.money) is worked out here instead.
 *
 * The typical values are starting points gathered from public pages on 2026-11-30
 * (~/Developer/flip-stand/lender-costs-2026-11-30.md keeps the sources); many of them are lender marketing or
 * ballpark figures, none is a quote or a fee schedule, and the screens call every one of them "typical" until the
 * person sets their own. A lender's real term sheet always wins.
 *
 * Pure: no React, no network, no clock (the closing date is given).
 *
 * Every state (2026-12-01): a house's state decides the tax on its sale, its typical insurance and property tax, and
 * who pays the owner's title policy (lib/engine/states.ts). The figures a deal used are kept with it
 * (HouseMoney.stateCosts). A deal that kept none (one saved before) works out exactly as it did.
 */
import { TYPICAL_INSURANCE, isStateCode, pastLimit, scheduleTax, stateName, type StateCosts, type TaxPart } from "./states";

export { TYPICAL_INSURANCE };

/** How the flip is paid for. "private" is a private lender (the same terms as a lender); "partner" is a partner's or the person's own cash, no loan. */
export type PayKind = "cash" | "lender" | "private" | "partner";
export const PAY_KINDS: PayKind[] = ["cash", "lender", "private", "partner"];

export interface LenderTerms {
  /** Share of the purchase price the lender funds (0.9 = 90%). */
  purchaseShare: number;
  /** Share of the renovation the lender funds. */
  rehabShare: number;
  /** The loan may not be more than this share of the resale value. */
  resaleCap: number;
  /** Annual interest rate. */
  rate: number;
  /** Points, as a share of the whole loan. */
  points: number;
  /** Documents, processing, valuation: dollars, paid once when there is a loan. */
  flatFees: number;
  /** What each draw of renovation money costs, and how many draws. */
  drawFee: number;
  draws: number;
  /** "whole": interest on the whole loan from day one. "drawn": only on money drawn (see drawnInterest). */
  interestOn: "whole" | "drawn";
}

export interface MoneyTerms {
  v: 1;
  pay: PayKind;
  lender: LenderTerms;
  /** A partner's share of the profit (0 = no partner). It comes off the profit after every cost; a loss is not shared. */
  partnerShare: number;
  buy: {
    /** The person's half of the escrow / closing fee on the purchase. Null: the typical fee for the price (typicalEscrowHalf). */
    escrow: number | null;
    /** The lender's title policy and recording. */
    title: number;
    /** Inspection, survey and the like. */
    other: number;
    /**
     * Outside Washington: the person's own rate for a transfer tax the buyer pays on the purchase. Null: the house's
     * state's buyer's part as RenoFlip's table has it (none where the custom is the seller's).
     */
    transferTax: number | null;
  };
  sell: {
    /** Agents' commission, as a share of the resale. */
    commission: number;
    /** Where the person flips, when the house itself does not say: Washington (its excise tax table) or elsewhere. Always `state === "WA"`. */
    washington: boolean;
    /**
     * The state the person usually flips in, when the house itself does not say (a two-letter code). Null: a state
     * RenoFlip was not told (a document saved before 2026-12-01 with "Another state").
     */
    state: string | null;
    /** The local excise rate added to Washington's state tax. */
    localExcise: number;
    /**
     * Outside Washington: the person's own transfer tax rate on the resale. Null: the house's state's tax as RenoFlip's
     * table has it (the seller's customary part), or none where RenoFlip has no table for the state.
     */
    transferTax: number | null;
    /** The person's half of the escrow / closing fee on the sale. Null: the typical fee for the resale. */
    escrow: number | null;
    /** The owner's title policy the seller buys, as a share of the resale, and a discount on it for a quick resale. */
    titlePct: number;
    titleDiscount: number;
    /** Staging and cleaning, dollars. */
    staging: number;
    /** Credits given to the buyer, as a share of the resale. */
    concessions: number;
  };
  hold: {
    /** Property tax a month. Null: a twelfth of the house's own tax from the county record, else taxShare of the price. */
    tax: number | null;
    /** The property tax a year, as a share of the price, where the record gives none. Null: the typical share for the house's state. */
    taxShare: number | null;
    /** Insurance a month. Null: the typical figure for the house's state. */
    insurance: number | null;
    utilities: number;
    /** HOA dues a month, where the listing states none. */
    hoa: number;
    /**
     * These dues are the person's own for this deal: they stand over the dues the listing states, zero included (the
     * audit of 2026-12-02, RF-02: $180 a month typed in Deal Studio was ignored for the listing's $90). Set by Deal
     * Studio when its HOA field is typed in, taken off when the field is emptied. Absent (My numbers, and every deal
     * before it): `hoa` is used only where the listing states none.
     */
    hoaOwn?: boolean;
  };
  /** Months from purchase to sale by how heavy the work is, the time to sell included; `sell` is the part of them the house is for sale. */
  months: { cosmetic: number; ready: number; heavy: number; sell: number };
  /** The profit wanted: dollars, and/or a share of the resale; the deal must clear the greater. */
  target: { dollars: number; share: number };
  /**
   * The person's crew against typical contractor prices: 0.15 = 15% cheaper, -0.1 = 10% dearer. On the LABOR share of
   * each job (2026-11-30, the price list's shares), never the materials.
   */
  crew: number;
  /** The reserve added to the renovation for what photos cannot show. */
  reserve: number;
}

/** What a house itself says about its costs. Kept with the deal's terms (DealInputs.house) so it works out the same again. */
export interface HouseMoney {
  /** The house is in Washington (its address's state, or its zip code, says so). Absent: not known, the person's own setting decides. */
  washington?: boolean;
  /** The house's state (two letters), when its address, its record or its ZIP code says so. Absent: not known (or a deal saved before 2026-12-01). */
  state?: string;
  /**
   * What the state changes in the money, as RenoFlip had it on the day of the analysis (lib/engine/states.ts): the
   * house's own state's, or where it does not say, the one the person flips in. Absent on a deal saved before
   * 2026-12-01: it works out as it always did.
   */
  stateCosts?: StateCosts;
  /** The day the deal was analysed (YYYY-MM-DD). The resale is taken to close that day plus the months held, and the excise tax table of the closing day applies. */
  asOf?: string;
  /** The year's property tax: from the county record when the data provider gives it, else as the listing states it. */
  taxAnnual?: number | null;
  /** Where taxAnnual came from. Absent: the record. */
  taxSource?: "record" | "listing";
  /** The tax year of taxAnnual. */
  taxYear?: number | null;
  /** HOA dues a month, when the listing states them. */
  hoaMonthly?: number | null;
}

/**
 * The typical numbers a person starts from. Sources and what is NOT verified: the notes file named at the top. Every
 * one is editable in My numbers, and none is presented as a fact.
 */
/** The typical property tax a year as a share of the price, where the record gives none and RenoFlip has no rate for the state. */
export const TYPICAL_TAX_SHARE = 0.01;

export const TYPICAL_MONEY: MoneyTerms = {
  v: 1,
  pay: "lender",
  lender: { purchaseShare: 0.9, rehabShare: 1, resaleCap: 0.75, rate: 0.105, points: 0.02, flatFees: 2_500, drawFee: 200, draws: 4, interestOn: "whole" },
  partnerShare: 0,
  buy: { escrow: null, title: 600, other: 500, transferTax: null },
  sell: { commission: 0.05, washington: true, state: "WA", localExcise: 0.005, transferTax: null, escrow: null, titlePct: 0.004, titleDiscount: 0, staging: 0, concessions: 0 },
  hold: { tax: null, taxShare: null, insurance: null, utilities: 250, hoa: 0 },
  months: { cosmetic: 3, ready: 5, heavy: 7, sell: 2 },
  target: { dollars: 60_000, share: 0 },
  crew: 0,
  reserve: 0.12,
};

/**
 * Whether a person who has saved no numbers of their own gets the typical ones above (the itemised model) or the six
 * rough numbers the engine had before (DEFAULT_DEAL_TERMS). One switch, on purpose: turning it moves every number a
 * person without saved numbers sees, the landing page's sample among them.
 */
export const TYPICAL_FOR_EVERYONE = true;

type Bound = { min: number; max: number };
/** What each number may be: the setup's fields, the Studio's and what the server accepts all read these. */
export const MONEY_BOUNDS = {
  lender: {
    purchaseShare: { min: 0, max: 1 },
    rehabShare: { min: 0, max: 1 },
    resaleCap: { min: 0.3, max: 1 },
    rate: { min: 0, max: 0.4 },
    points: { min: 0, max: 0.1 },
    flatFees: { min: 0, max: 50_000 },
    drawFee: { min: 0, max: 2_000 },
    draws: { min: 0, max: 30 },
  },
  partnerShare: { min: 0, max: 0.9 },
  buy: { escrow: { min: 0, max: 50_000 }, title: { min: 0, max: 50_000 }, other: { min: 0, max: 100_000 }, transferTax: { min: 0, max: 0.06 } },
  sell: {
    commission: { min: 0, max: 0.1 },
    localExcise: { min: 0, max: 0.02 },
    transferTax: { min: 0, max: 0.06 },
    escrow: { min: 0, max: 50_000 },
    titlePct: { min: 0, max: 0.02 },
    titleDiscount: { min: 0, max: 0.9 },
    staging: { min: 0, max: 100_000 },
    concessions: { min: 0, max: 0.1 },
  },
  hold: { tax: { min: 0, max: 20_000 }, taxShare: { min: 0, max: 0.05 }, insurance: { min: 0, max: 5_000 }, utilities: { min: 0, max: 5_000 }, hoa: { min: 0, max: 5_000 } },
  months: { cosmetic: { min: 1, max: 36 }, ready: { min: 1, max: 36 }, heavy: { min: 1, max: 36 }, sell: { min: 0, max: 12 } },
  target: { dollars: { min: 0, max: 10_000_000 }, share: { min: 0, max: 0.5 } },
  crew: { min: -0.5, max: 0.5 },
  reserve: { min: 0, max: 1 },
} as const satisfies Record<string, Bound | Record<string, Bound>>;

const hold = (v: unknown, b: Bound, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(b.max, Math.max(b.min, v)) : fallback);
const holdOrNull = (v: unknown, b: Bound, fallback: number | null): number | null => (v === null ? null : typeof v === "number" && Number.isFinite(v) ? Math.min(b.max, Math.max(b.min, v)) : fallback);

/**
 * Any value read as a person's numbers: every number held inside its bounds, anything missing or not a number taken
 * from the typical ones. Never throws: a document saved by an older version, or a broken one, still opens.
 */
export function clampMoney(raw: unknown, base: MoneyTerms = TYPICAL_MONEY): MoneyTerms {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const part = (k: string) => (r[k] && typeof r[k] === "object" ? (r[k] as Record<string, unknown>) : {});
  const l = part("lender");
  const b = part("buy");
  const s = part("sell");
  const h = part("hold");
  const m = part("months");
  const t = part("target");
  const B = MONEY_BOUNDS;
  // Where the person flips. A document saved before 2026-12-01 has no state, only Washington or not: Washington is
  // "WA", "Another state" is a state RenoFlip was not told (null).
  const legacy = !Object.hasOwn(s, "state");
  const said = isStateCode(s.state) ? s.state : s.state === null ? null : undefined;
  const state = said !== undefined ? said : typeof s.washington === "boolean" ? (s.washington ? "WA" : null) : base.sell.state;
  // In such a document the transfer tax rate, the insurance and the tax share were numbers the setup filled with the
  // typical ones: left at those, they become "typical for the state" (null); changed, they stay the person's. A
  // Washington deal works out the same either way (its typical figures are these).
  const legacyNull = (v: unknown, typical: number): boolean => legacy && typeof v === "number" && Math.abs(v - typical) < 1e-9;
  return {
    v: 1,
    pay: PAY_KINDS.includes(r.pay as PayKind) ? (r.pay as PayKind) : base.pay,
    lender: {
      purchaseShare: hold(l.purchaseShare, B.lender.purchaseShare, base.lender.purchaseShare),
      rehabShare: hold(l.rehabShare, B.lender.rehabShare, base.lender.rehabShare),
      resaleCap: hold(l.resaleCap, B.lender.resaleCap, base.lender.resaleCap),
      rate: hold(l.rate, B.lender.rate, base.lender.rate),
      points: hold(l.points, B.lender.points, base.lender.points),
      flatFees: hold(l.flatFees, B.lender.flatFees, base.lender.flatFees),
      drawFee: hold(l.drawFee, B.lender.drawFee, base.lender.drawFee),
      draws: Math.round(hold(l.draws, B.lender.draws, base.lender.draws)),
      interestOn: l.interestOn === "drawn" || l.interestOn === "whole" ? l.interestOn : base.lender.interestOn,
    },
    partnerShare: hold(r.partnerShare, B.partnerShare, base.partnerShare),
    buy: {
      escrow: holdOrNull(b.escrow, B.buy.escrow, base.buy.escrow),
      title: hold(b.title, B.buy.title, base.buy.title),
      other: hold(b.other, B.buy.other, base.buy.other),
      transferTax: holdOrNull(b.transferTax, B.buy.transferTax, base.buy.transferTax),
    },
    sell: {
      commission: hold(s.commission, B.sell.commission, base.sell.commission),
      washington: state === "WA",
      state,
      localExcise: hold(s.localExcise, B.sell.localExcise, base.sell.localExcise),
      transferTax: legacyNull(s.transferTax, 0) ? null : holdOrNull(s.transferTax, B.sell.transferTax, base.sell.transferTax),
      escrow: holdOrNull(s.escrow, B.sell.escrow, base.sell.escrow),
      titlePct: hold(s.titlePct, B.sell.titlePct, base.sell.titlePct),
      titleDiscount: hold(s.titleDiscount, B.sell.titleDiscount, base.sell.titleDiscount),
      staging: hold(s.staging, B.sell.staging, base.sell.staging),
      concessions: hold(s.concessions, B.sell.concessions, base.sell.concessions),
    },
    hold: {
      tax: holdOrNull(h.tax, B.hold.tax, base.hold.tax),
      taxShare: legacyNull(h.taxShare, TYPICAL_TAX_SHARE) ? null : holdOrNull(h.taxShare, B.hold.taxShare, base.hold.taxShare),
      insurance: legacyNull(h.insurance, TYPICAL_INSURANCE) ? null : holdOrNull(h.insurance, B.hold.insurance, base.hold.insurance),
      utilities: hold(h.utilities, B.hold.utilities, base.hold.utilities),
      hoa: hold(h.hoa, B.hold.hoa, base.hold.hoa),
      // Only as the document itself says it: never taken from the typical numbers.
      ...(h.hoaOwn === true ? { hoaOwn: true } : {}),
    },
    months: {
      cosmetic: Math.round(hold(m.cosmetic, B.months.cosmetic, base.months.cosmetic)),
      ready: Math.round(hold(m.ready, B.months.ready, base.months.ready)),
      heavy: Math.round(hold(m.heavy, B.months.heavy, base.months.heavy)),
      sell: Math.round(hold(m.sell, B.months.sell, base.months.sell)),
    },
    target: { dollars: hold(t.dollars, B.target.dollars, base.target.dollars), share: hold(t.share, B.target.share, base.target.share) },
    crew: hold(r.crew, B.crew, base.crew),
    reserve: hold(r.reserve, B.reserve, base.reserve),
  };
}

const flat = (m: MoneyTerms): (number | string | boolean | null)[] => [
  m.pay, m.lender.purchaseShare, m.lender.rehabShare, m.lender.resaleCap, m.lender.rate, m.lender.points, m.lender.flatFees, m.lender.drawFee, m.lender.draws, m.lender.interestOn,
  m.partnerShare, m.buy.escrow, m.buy.title, m.buy.other, m.buy.transferTax,
  m.sell.commission, m.sell.washington, m.sell.state, m.sell.localExcise, m.sell.transferTax, m.sell.escrow, m.sell.titlePct, m.sell.titleDiscount, m.sell.staging, m.sell.concessions,
  m.hold.tax, m.hold.taxShare, m.hold.insurance, m.hold.utilities, m.hold.hoa, m.hold.hoaOwn === true,
  m.months.cosmetic, m.months.ready, m.months.heavy, m.months.sell, m.target.dollars, m.target.share, m.crew, m.reserve,
];

/**
 * A person's standing numbers (My numbers): "these dues are mine for this deal" is one deal's to say (Deal Studio),
 * never a standing setting, where it would put the person's dues over every listing's (the review of 2026-12-02).
 */
export function standingMoney(m: MoneyTerms): MoneyTerms {
  if (m.hold.hoaOwn === undefined) return m;
  const { hoaOwn: _own, ...hold } = m.hold;
  void _own;
  return { ...m, hold };
}

/** Two sets of numbers that work out the same deal (to half a cent, and to a twenty-thousandth of a rate). */
export function sameMoney(a: MoneyTerms | undefined, b: MoneyTerms | undefined): boolean {
  if (!a || !b) return a === b;
  const x = flat(a);
  const y = flat(b);
  return x.every((v, i) => (typeof v === "number" && typeof y[i] === "number" ? Math.abs(v - (y[i] as number)) < (Math.abs(v) >= 1 ? 0.005 : 0.000_05) : v === y[i]));
}

/**
 * The numbers with a new way of paying. A partner's cash with no share of the profit would be all cash under another
 * name, so choosing it starts the share at half, the split most often talked of (the person changes it).
 */
export function withPay(m: MoneyTerms, pay: PayKind): MoneyTerms {
  return { ...m, pay, ...(pay === "partner" && m.partnerShare === 0 ? { partnerShare: 0.5 } : {}) };
}

/**
 * Where the person usually flips: Washington when they say so (`washington`, as every document has always said), else
 * their state, when it is one RenoFlip was told (null: not told).
 */
export const usualState = (m: MoneyTerms): string | null => (m.sell.washington ? "WA" : m.sell.state === "WA" ? null : (m.sell.state ?? null));

/** True when the way the flip is paid for has a loan. */
export const hasLoan = (m: MoneyTerms): boolean => m.pay === "lender" || m.pay === "private";

/**
 * The typical half of an escrow / closing fee for a price: about $1,200 a side up to $500,000, rising $0.75 for each
 * $1,000 above (about $1,500 a side at $900,000). One company's filed Washington schedule put the whole fee at $2,400
 * up to $500,000; the rise above that is an extrapolation. A ballpark to confirm with an escrow company.
 */
export function typicalEscrowHalf(price: number): number {
  // A closing has a fee whatever the price: the same $1,200 from a price of nothing, so the profit has no jump at $0.
  return 1_200 + Math.max(0, (Number.isFinite(price) ? price : 0) - 500_000) * 0.000_75;
}

/**
 * Washington's real estate excise tax, state part: graduated, each rate on the part of the price inside its band
 * (Department of Revenue, "Graduated REET Structure effective Jan. 1, 2023"). The bands' tops move on 2027-01-01
 * (as the notes of 2026-11-30 read the Department's page); the rates stay.
 */
export const WA_EXCISE_TABLES: { from: string; label: string; bands: { upTo: number; rate: number }[] }[] = [
  { from: "2023-01-01", label: "the table in force since January 1, 2023", bands: [{ upTo: 525_000, rate: 0.011 }, { upTo: 1_525_000, rate: 0.0128 }, { upTo: 3_025_000, rate: 0.0275 }, { upTo: Infinity, rate: 0.03 }] },
  { from: "2027-01-01", label: "the table in force from January 1, 2027", bands: [{ upTo: 551_000, rate: 0.011 }, { upTo: 1_551_000, rate: 0.0128 }, { upTo: 3_051_000, rate: 0.0275 }, { upTo: Infinity, rate: 0.03 }] },
];

/** A day as YYYY-MM-DD, when the text starts with a real day of the calendar; undefined when it does not. */
export function dayOf(text: string | null | undefined): string | undefined {
  const iso = typeof text === "string" && /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : "";
  const d = new Date(`${iso}T00:00:00Z`);
  return iso && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : undefined;
}

/**
 * The day a resale closes: the day of the analysis plus the months held (YYYY-MM-DD). The engine never reads the
 * clock: a day that cannot be read gives no closing day, as a deal with no day does (the excise line then names the
 * table without a month). Every deal the app works out carries the day it was analysed on.
 */
export function closingDay(asOf: string, months: number): string | undefined {
  const day = dayOf(asOf);
  if (!day) return undefined;
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + Math.round(Number.isFinite(months) ? months : 0));
  return d.toISOString().slice(0, 10);
}

/** The table that applies to a sale closing on a day (YYYY-MM-DD). With no day, the first. */
export function exciseTableFor(closing?: string): (typeof WA_EXCISE_TABLES)[number] {
  let table = WA_EXCISE_TABLES[0];
  if (closing) for (const t of WA_EXCISE_TABLES) if (closing.slice(0, 10) >= t.from) table = t;
  return table;
}

/** The state excise tax on a sale price, band by band. */
export function washingtonExcise(price: number, closing?: string): number {
  if (!(price > 0)) return 0;
  let tax = 0;
  let floor = 0;
  for (const band of exciseTableFor(closing).bands) {
    if (price <= floor) break;
    tax += (Math.min(price, band.upTo) - floor) * band.rate;
    floor = band.upTo;
  }
  return tax;
}

/** The fifty states, the District and the territories, by their two-letter codes: the codes an address can end in. */
const STATE_CODES = new Set(
  "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC PR VI GU AS MP".split(" "),
);
/** The states' names, for an address that writes its state out. Only whether it is Washington matters. */
const STATE_NAMES = /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming)\s*$/i;

/**
 * Whether one place is in Washington, when it says so for certain; undefined when it does not.
 *  - Its state, where the text ends in one: a two-letter code or a state's name, with or without a zip code after it
 *    ("…, Kirkland, WA", "…, Covington WA 98042", "…, Kirkland, Washington"). Any other state: not Washington.
 *    Two letters count as a state's code only where a city part can end: after a comma, or before a zip code, and
 *    never at the end of a street line. "8512 20th Ave NE", "123 Maple Ct", "100 Pine Wy" and "45 Elm La" end in a
 *    street's words that are also codes (Nebraska, Connecticut, Wyoming, Louisiana): they say nothing.
 *  - Else a zip code, only when it is the text's last word ("98203", "… 98402-1234"): Washington's run from 98001 to
 *    99403. A five-digit number anywhere else (a house number such as 12345, a street such as 16404 SE…) is not one.
 * A country at the end ("…, WA 98092, USA") is set aside first.
 */
export function isWashingtonZip(place: string | null | undefined): boolean | undefined {
  if (typeof place !== "string") return undefined;
  const text = place
    .trim()
    .replace(/[.,;]+$/, "")
    .replace(/(?:^|[\s,])(?:USA|U\.S\.A|US|United States(?: of America)?)$/i, "")
    .trim()
    .replace(/[.,;]+$/, "");
  if (!text) return undefined;
  const zipAtEnd = /(?:^|[\s,])(\d{5})(?:-\d{4})?$/.exec(text);
  const beforeZip = zipAtEnd ? text.slice(0, zipAtEnd.index).trim().replace(/[.,]+$/, "") : text;
  // The word before the zip code (or the last word), when it is a state's code where a city part ends: the part it
  // ends (from the last comma) is not a street line (one starting with a house number), and a comma comes before it
  // or a zip code after it.
  const code = /(?:^|[\s,])([A-Za-z]{2})\.?$/.exec(beforeZip);
  if (code && STATE_CODES.has(code[1].toUpperCase())) {
    const part = beforeZip.slice(beforeZip.lastIndexOf(",") + 1).trim();
    if ((beforeZip.includes(",") || zipAtEnd) && !/^\d/.test(part)) return code[1].toUpperCase() === "WA";
  }
  const name = STATE_NAMES.exec(beforeZip);
  // A state's name is the state only after a comma or as the text's own end ("…, Kirkland, Washington"); "Washington"
  // alone is also a street's or a city's name, so a bare one with nothing before it is not read as the state.
  if (name && /,\s*$/.test(beforeZip.slice(0, name.index)) && !/^washington$/i.test(text)) return name[1].toLowerCase() === "washington";
  if (zipAtEnd) {
    const n = Number(zipAtEnd[1]);
    return n >= 98_001 && n <= 99_403;
  }
  return undefined;
}

/**
 * Whether a house is in Washington, from the first of its places that says so for certain (its address, then its
 * record's, then its zip code). Undefined when none does: then the person's own "where I flip" decides, never a guess.
 */
export function washingtonOf(...places: (string | null | undefined)[]): boolean | undefined {
  for (const p of places) {
    const w = isWashingtonZip(p);
    if (w !== undefined) return w;
  }
  return undefined;
}

/** How heavy a renovation is, for the months it takes. */
export type ScopeWeight = "cosmetic" | "ready" | "heavy";
export const SCOPE_WEIGHTS: ScopeWeight[] = ["cosmetic", "ready", "heavy"];
export const SCOPE_WORDS: Record<ScopeWeight, string> = { cosmetic: "cosmetic work", ready: "a market-ready remodel", heavy: "a heavy remodel" };

/**
 * Where a renovation's cost a square foot (before the reserve) stops being cosmetic and stops being market-ready.
 * Drawn from the engine's own condition tiers (MarketConfig.rehabPerSqft: a house in average shape about $25, a dated
 * one about $42, a distressed one about $75). A rule of thumb, kept in one place with the months.
 */
export const SCOPE_PER_SQFT = { cosmeticUpTo: 30, readyUpTo: 58 };

export function scopeWeight(rehab: number, sqft: number | null | undefined): ScopeWeight {
  if (!(typeof sqft === "number" && sqft > 0) || !Number.isFinite(rehab)) return "ready";
  const per = rehab / sqft;
  return per <= SCOPE_PER_SQFT.cosmeticUpTo ? "cosmetic" : per <= SCOPE_PER_SQFT.readyUpTo ? "ready" : "heavy";
}

export const monthsFor = (m: MoneyTerms, weight: ScopeWeight): number => m.months[weight];

/**
 * Where a deal's months came from, when they came from the rule rather than from the person: how heavy the work is,
 * read off its typical cost a square foot, and the person's months for that kind of work. Kept with the deal's terms
 * so the result can say so ("3 months: cosmetic work by its cost a square foot").
 */
export interface MonthsRule {
  weight: ScopeWeight;
  /** The renovation's cost a square foot the weight was read from; null when the house's size is not known. */
  perSqft: number | null;
  /** The renovation was the one the person typed (Quick numbers), not one priced at typical prices. */
  typed?: true;
}

/** The rule's months and how they were found, for a renovation and a house's size. `typed`: the renovation was typed. */
export function monthsRuleFor(m: MoneyTerms, rehab: number, sqft: number | null | undefined, typed = false): { months: number; rule: MonthsRule } {
  const weight = scopeWeight(rehab, sqft);
  const perSqft = typeof sqft === "number" && sqft > 0 && Number.isFinite(rehab) ? rehab / sqft : null;
  return { months: monthsFor(m, weight), rule: { weight, perSqft, ...(typed ? { typed: true as const } : {}) } };
}

/** The profit a deal must clear: the greater of the dollars and the share of the resale. */
export function targetFor(dollars: number, m: MoneyTerms | undefined, resale: number): number {
  const share = m && m.target.share > 0 && Number.isFinite(resale) ? m.target.share * resale : 0;
  return Math.max(dollars, share);
}

/**
 * A tax on one side of a flip (the sale, or the purchase), as worked out. `kind`: Washington's own tables ("wa", the
 * sale only), the person's own rate ("mine"), the house's state's table ("table"), the table's last rate for a price
 * past its end ("over": the least the tax can be, `past` says from where), or nothing RenoFlip knows of ("none": no
 * table for the state, or the state not known). `code`: the state (null: not known).
 */
export interface TransferLine {
  kind: "wa" | "mine" | "table" | "over" | "none";
  code: string | null;
  /** The tax's name by the table ("realty transfer fee", "mansion tax"); empty otherwise. */
  name: string;
  /** The custom (states.ts TransferRow.custom), the share of the tax counted on this side, and whether the rate was read on an official page. */
  custom: string;
  share: number;
  verified: "official" | "secondary" | "";
  /** The table's note (a local tax not counted) and its source. */
  note: string;
  source: string;
  /** Where the table stops, for a price past it ("above $2M", "from $2M"); empty otherwise. */
  past: string;
  /** The tax itself (for the sale, `state` is the same). */
  amount: number;
}

/** Every line of a deal's money, as worked out. */
export interface MoneyLines {
  /** How the flip is paid for (MoneyTerms.pay). */
  pay: PayKind;
  loan: {
    amount: number;
    /** The part of the loan that pays for the house, and the part that pays for the work. */
    purchasePart: number;
    rehabPart: number;
    /** What the loan would be by cost, and by the cap against the resale: the loan is the lower. */
    byCost: number;
    byResale: number;
    /** Which of the two decided it. "none": no loan. */
    binding: "cost" | "resale" | "none";
    /** The price less the loan's purchase part: the cash down on the house. */
    downPayment: number;
    /** The renovation budget the loan was sized on (the reserve left out), and the reserve: never lent, the flipper's own cash. */
    budget: number;
    reserve: number;
  };
  lender: { interest: number; points: number; flatFees: number; drawFees: number; total: number };
  /**
   * `ownerTitle`: the owner's title policy on the purchase, where the buyer customarily pays it (the house's state's
   * custom, states.ts); 0 where the seller does, as in Washington (then it is the sale's `title`).
   */
  buy: { escrow: number; escrowTypical: boolean; title: number; ownerTitle: number; /** The share of the price the owner's title policy was worked at. */ ownerTitleRate: number; other: number; transfer: TransferLine; total: number };
  sell: {
    commission: number;
    /**
     * The tax on the sale. Washington: the state tax by its table and the local tax ("wa"). Elsewhere: the person's own
     * transfer tax rate ("mine"), the house's state's tax by RenoFlip's table, the seller's customary part ("table"), or
     * nothing where RenoFlip has no table for the state ("none"). `code`: the state it is for (null: not known).
     * `closing`: the day the sale is taken to close, when it is known.
     */
    excise: TransferLine & {
      washington: boolean;
      state: number;
      local: number;
      total: number;
      table: string;
      closing: string | null;
    };
    escrow: number;
    escrowTypical: boolean;
    title: number;
    /** Who pays the owner's title policy, by the house's state's custom: the seller (the line above), the buyer (on the purchase), or half each. */
    titlePayer: "seller" | "buyer" | "split";
    /** The sources disagree on who pays it in the house's state: the seller's line stands, and says the custom varies. */
    titleVaries: boolean;
    staging: number;
    concessions: number;
    total: number;
  };
  hold: {
    months: number;
    tax: number;
    /**
     * Where the property tax came from: the person's own number, the county record, the listing, the person's own share
     * of the price ("share"), the state's typical share ("state"), or RenoFlip's typical one.
     */
    taxFrom: "mine" | "record" | "listing" | "share" | "state" | "typical";
    /** The share of the price a year the tax was worked from, when it was (taxFrom "share", "state" or "typical"). */
    taxShare: number;
    insurance: number;
    /** Where the insurance came from: the person's own, the typical figure scaled for the house's state, or the typical one. */
    insuranceFrom: "mine" | "state" | "typical";
    /** The sources of the state's figures used (insurance, the tax share), for the line under each. Empty when none was used. */
    insuranceSource: string;
    taxShareSource: string;
    utilities: number;
    hoa: number;
    hoaFrom: "listing" | "mine";
    /** The dues the listing states, where it states them and the person's own are used in their place (hoaOwn). Null otherwise; absent on lines kept before 2026-12-02. */
    hoaListed?: number | null;
    monthly: number;
    total: number;
  };
  partner: { share: number; cut: number; before: number };
  /** Every cost paid before the sale, less the loan: the person's own cash, or with a partner's cash, the partner's. */
  cashNeeded: number;
  /** Every cost of the deal (the price, the work and its reserve, the lender, buying, holding, selling): what the resale must pay back. */
  costs: number;
  /** What is left after the costs and the partner's share. */
  profit: number;
}

/**
 * Interest when it is charged only on money drawn. The house's part of the loan is drawn on day one. The work's part
 * is taken as drawn evenly across the months of work (the hold less the months the house is for sale, a month at
 * least), so half of it is out on average while the work goes on, and all of it while the house sells. An assumption,
 * said on the screen: a lender's own draw schedule will differ.
 */
export function drawnInterest(purchasePart: number, rehabPart: number, rate: number, months: number, sellMonths: number): number {
  const work = Math.min(months, Math.max(1, months - sellMonths));
  return (purchasePart * rate * months) / 12 + (rehabPart * rate * (work / 2 + (months - work))) / 12;
}

/**
 * A deal's money at a price. `rehab` is the renovation with its reserve, as a deal carries it. `opts.reserve`: the
 * reserve's share (0.12): a lender funds the renovation budget, never the reserve, which is the flipper's own cushion.
 * `opts.sizedOn`: the resale and the renovation (with its reserve) the loan was sized on, when the sale or the work is
 * being stressed (a house that sells for 10% less was still lent against the value expected, and a renovation that
 * runs 20% over is not lent more for).
 */
export function moneyCosts(purchase: number, resale: number, rehab: number, months: number, m: MoneyTerms, house: HouseMoney = {}, opts: { reserve?: number; sizedOn?: { resale: number; rehab: number } } = {}): MoneyLines {
  const sizedOn = opts.sizedOn;
  const reserveShare = typeof opts.reserve === "number" && Number.isFinite(opts.reserve) && opts.reserve > -1 ? opts.reserve : 0;
  const lentResale = sizedOn ? sizedOn.resale : resale;
  // The budget the loan funds: the renovation the deal expected, its reserve left out.
  const lentRehab = (sizedOn ? sizedOn.rehab : rehab) / (1 + reserveShare);
  const byCost = m.lender.purchaseShare * purchase + m.lender.rehabShare * lentRehab;
  const byResale = m.lender.resaleCap * lentResale;
  const amount = hasLoan(m) ? Math.max(0, Math.min(byCost, byResale)) : 0;
  const rehabPart = Math.min(m.lender.rehabShare * lentRehab, amount);
  const purchasePart = amount - rehabPart;
  const interest = amount <= 0 ? 0 : m.lender.interestOn === "drawn" ? drawnInterest(purchasePart, rehabPart, m.lender.rate, months, m.months.sell) : (amount * m.lender.rate * months) / 12;
  const points = amount * m.lender.points;
  const flatFees = amount > 0 ? m.lender.flatFees : 0;
  const drawFees = rehabPart > 0 ? m.lender.drawFee * m.lender.draws : 0;
  const lender = { interest, points, flatFees, drawFees, total: interest + points + flatFees + drawFees };

  // The house's state: its own (a deal analysed from 2026-12-01 keeps it with its figures), else Washington or not as a
  // deal saved before says, else where the person flips.
  const sc = house.stateCosts;
  const code: string | null = house.state ?? sc?.code ?? (house.washington === true ? "WA" : house.washington === false ? null : usualState(m));
  const washington = code === "WA";
  // The figures kept for this state, only when they are for it.
  const own = sc && sc.code === code ? sc : undefined;

  const payer = own?.title?.payer === "buyer" ? "buyer" : own?.title?.payer === "split" ? "split" : "seller";
  // Who pays the owner's title policy: the seller on the resale (Washington's custom, and wherever RenoFlip does not
  // know otherwise), the buyer on the purchase, or half each. A quick-resale discount is the seller's alone.
  const ownerTitle = payer === "buyer" ? m.sell.titlePct * purchase : payer === "split" ? (m.sell.titlePct * purchase) / 2 : 0;

  // The tax on each side, outside Washington: the person's own rate, else the state's table (its part for this side).
  const row = own?.transfer;
  const side = (price: number, mine: number | null, part: TaxPart | undefined): TransferLine => {
    const base = { code, name: part?.name ?? row?.name ?? "", custom: row?.custom ?? "", share: part?.share ?? 0, verified: part?.verified ?? ("" as const), note: row?.note ?? "", source: part?.source ?? row?.source ?? "", past: "" };
    if (mine !== null) return { ...base, kind: "mine", share: 1, verified: "", amount: mine * price };
    if (!row) return { ...base, kind: "none", amount: 0 };
    if (!part) return { ...base, kind: "table", amount: 0 };
    // Past the table's end its last rate still counts (never less tax as the price rises), and the line says "at least".
    const limit = part.schedule.limit;
    const millions = limit ? limit.at / 1_000_000 : 0;
    const over = limit && pastLimit(price, part.schedule) ? (limit.included ? "above " : "from ") + (Number.isInteger(millions) ? "$" + millions + "M" : "$" + limit.at.toLocaleString("en-US")) : "";
    return { ...base, kind: over ? "over" : "table", past: over, amount: scheduleTax(price, part.schedule) * part.share };
  };
  const buyTransfer: TransferLine = washington
    ? { kind: "wa", code, name: "", custom: "", share: 0, verified: "", note: "", source: "", past: "", amount: 0 }
    : side(purchase, m.buy.transferTax ?? null, row?.buy);
  const buyEscrow = m.buy.escrow ?? typicalEscrowHalf(purchase);
  const buy = {
    escrow: buyEscrow,
    escrowTypical: m.buy.escrow === null,
    title: m.buy.title,
    ownerTitle,
    ownerTitleRate: m.sell.titlePct,
    other: m.buy.other,
    transfer: buyTransfer,
    total: buyEscrow + m.buy.title + ownerTitle + m.buy.other + buyTransfer.amount,
  };

  const closing = house.asOf ? closingDay(house.asOf, months) : undefined;
  const sellTransfer: TransferLine = washington
    ? { kind: "wa", code, name: "", custom: "", share: 1, verified: "official", note: "", source: "", past: "", amount: washingtonExcise(resale, closing) }
    : side(resale, m.sell.transferTax, row?.sell);
  const state = sellTransfer.amount;
  const local = washington ? m.sell.localExcise * resale : 0;
  const sellEscrow = m.sell.escrow ?? typicalEscrowHalf(resale);
  const commission = m.sell.commission * resale;
  const sellerTitle = m.sell.titlePct * resale * (1 - m.sell.titleDiscount);
  const title = payer === "seller" ? sellerTitle : payer === "split" ? sellerTitle / 2 : 0;
  const concessions = m.sell.concessions * resale;
  const sell = {
    commission,
    excise: {
      ...sellTransfer,
      washington,
      state,
      local,
      total: state + local,
      table: washington ? exciseTableFor(closing).label : "",
      closing: closing ?? null,
    },
    escrow: sellEscrow,
    escrowTypical: m.sell.escrow === null,
    title,
    titlePayer: payer as "seller" | "buyer" | "split",
    titleVaries: own?.title?.payer === "varies",
    staging: m.sell.staging,
    concessions,
    total: commission + state + local + sellEscrow + title + m.sell.staging + concessions,
  };

  const fromRecord = m.hold.tax === null && typeof house.taxAnnual === "number" && house.taxAnnual > 0;
  const stateShare = own?.taxShare?.rate;
  const taxShare = m.hold.taxShare ?? stateShare ?? TYPICAL_TAX_SHARE;
  const tax = m.hold.tax !== null ? m.hold.tax : fromRecord ? (house.taxAnnual as number) / 12 : (taxShare * purchase) / 12;
  const insurance = m.hold.insurance ?? own?.insurance?.monthly ?? TYPICAL_INSURANCE;
  const listed = typeof house.hoaMonthly === "number" && house.hoaMonthly >= 0;
  // The person's own dues for this deal stand over the listing's (RF-02); otherwise the listing's, else the person's.
  const ownHoa = m.hold.hoaOwn === true;
  const hoa = listed && !ownHoa ? (house.hoaMonthly as number) : m.hold.hoa;
  const monthly = tax + insurance + m.hold.utilities + hoa;
  const holding = {
    months,
    tax,
    taxFrom: (m.hold.tax !== null ? "mine" : fromRecord ? (house.taxSource ?? "record") : m.hold.taxShare !== null ? "share" : stateShare !== undefined ? "state" : "typical") as MoneyLines["hold"]["taxFrom"],
    taxShare,
    insurance,
    insuranceFrom: (m.hold.insurance !== null ? "mine" : own?.insurance ? "state" : "typical") as MoneyLines["hold"]["insuranceFrom"],
    insuranceSource: m.hold.insurance === null && own?.insurance ? own.insurance.source : "",
    taxShareSource: m.hold.tax === null && !fromRecord && m.hold.taxShare === null && own?.taxShare ? own.taxShare.source : "",
    utilities: m.hold.utilities,
    hoa,
    hoaFrom: (listed && !ownHoa ? "listing" : "mine") as "listing" | "mine",
    hoaListed: listed && ownHoa ? (house.hoaMonthly as number) : null,
    monthly,
    total: monthly * months,
  };

  const costs = purchase + rehab + buy.total + lender.total + holding.total + sell.total;
  const before = resale - costs;
  const cut = before > 0 ? before * m.partnerShare : 0;
  const budget = rehab / (1 + reserveShare);
  return {
    pay: m.pay,
    loan: { amount, purchasePart, rehabPart, byCost, byResale, binding: amount <= 0 ? "none" : byResale < byCost ? "resale" : "cost", downPayment: purchase - purchasePart, budget, reserve: rehab - budget },
    lender,
    buy,
    sell,
    hold: holding,
    partner: { share: m.partnerShare, cut, before },
    cashNeeded: purchase + rehab + buy.total + lender.total + holding.total - amount,
    costs,
    profit: before - cut,
  };
}

/**
 * The most that can be paid and still make the target. The loan's two caps, the tax table and the fees that follow
 * the price make the profit a broken line in the price, so there is no formula to turn round: it is found by halving
 * (the profit only falls as the price rises), to well under a cent. When even a price of nothing misses the target,
 * the answer is how far it misses by, below zero (the screens say "None").
 */
export function solveOffer(resale: number, rehab: number, months: number, m: MoneyTerms, house: HouseMoney, target: number, reserve = 0): number {
  const profitAt = (p: number) => moneyCosts(p, resale, rehab, months, m, house, { reserve }).profit;
  const atNothing = profitAt(0) - target;
  if (!Number.isFinite(atNothing)) return NaN;
  if (atNothing < 0) return atNothing;
  let lo = 0;
  let hi = Math.max(1, resale);
  for (let i = 0; i < 40 && profitAt(hi) >= target; i++) hi *= 2;
  for (let i = 0; i < 80 && hi - lo > 1e-7; i++) {
    const mid = (lo + hi) / 2;
    if (profitAt(mid) >= target) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * A person's numbers in a few words, for the summary card and the line under a result. `houseState`: the state of the
 * house a deal is for (its lines' own: MoneyLines.sell.excise.code; null when it is not known), so the line names the
 * tax that deal was worked with. Left out (My numbers): the state the person flips in.
 */
export function moneySummary(m: MoneyTerms, houseState?: string | null): string[] {
  const pct = (v: number, digits = 1) => `${(Math.round(v * 100 * 10 ** digits) / 10 ** digits).toLocaleString("en-US")}%`;
  const out: string[] = [];
  if (hasLoan(m)) {
    out.push(`${m.pay === "private" ? "Private lender" : "Lender"} at ${pct(m.lender.rate, 2)}`, `${(Math.round(m.lender.points * 10_000) / 100).toLocaleString("en-US")} point${m.lender.points === 0.01 ? "" : "s"}`, `${pct(m.lender.purchaseShare, 0)} / ${pct(m.lender.rehabShare, 0)} / ${pct(m.lender.resaleCap, 0)}`);
    if (m.lender.interestOn === "drawn") out.push("interest on money drawn");
  } else {
    out.push(m.pay === "partner" ? "A partner's cash" : "All cash");
  }
  if (m.partnerShare > 0) out.push(`partner takes ${pct(m.partnerShare, 0)} of the profit`);
  const state = houseState !== undefined ? houseState : usualState(m);
  out.push(
    `agent ${pct(m.sell.commission, 2)}`,
    state === "WA"
      ? "excise by Washington's table"
      : m.sell.transferTax !== null
        ? `own transfer tax rate ${pct(m.sell.transferTax, 2)}`
        : state
          ? `${stateName(state)}'s transfer tax`
          : houseState === null
            ? "no state transfer tax counted"
            : "each house's own state's transfer tax",
  );
  if (m.crew !== 0) out.push(`my crew's labor ${m.crew > 0 ? "−" : "+"}${pct(Math.abs(m.crew), 0)}`);
  return out;
}

/**
 * A deal's terms from a person's numbers: the hold, the reserve and the target the deal starts on, the itemised
 * terms themselves, and what the house says. The six rough numbers of the old model are filled in as mirrors (they
 * are part of the terms' shape and of a saved scenario), and count for nothing while `money` is there.
 */
export function termsFromMoney(m: MoneyTerms, opts: { months: number; house?: HouseMoney; from: "mine" | "typical"; monthsRule?: MonthsRule }): {
  hiddenRiskReserve: number;
  holdingMonths: number;
  monthlyHolding: number;
  financing: { rate: number; ltc: number; points: number };
  closingBuyPct: number;
  closingSellPct: number;
  targetProfit: number;
  money: MoneyTerms;
  house?: HouseMoney;
  moneyFrom: "mine" | "typical";
  monthsRule?: MonthsRule;
} {
  const loan = hasLoan(m);
  return {
    hiddenRiskReserve: m.reserve,
    holdingMonths: opts.months,
    monthlyHolding: Math.min(100_000, (m.hold.tax ?? 0) + (m.hold.insurance ?? opts.house?.stateCosts?.insurance?.monthly ?? TYPICAL_INSURANCE) + m.hold.utilities + m.hold.hoa),
    financing: { rate: loan ? m.lender.rate : 0, ltc: loan ? m.lender.purchaseShare : 0, points: loan ? m.lender.points : 0 },
    closingBuyPct: 0,
    closingSellPct: Math.min(0.15, m.sell.commission),
    targetProfit: m.target.dollars,
    money: m,
    ...(opts.house ? { house: opts.house } : {}),
    moneyFrom: opts.from,
    ...(opts.monthsRule ? { monthsRule: opts.monthsRule } : {}),
  };
}
