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
 */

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
  };
  sell: {
    /** Agents' commission, as a share of the resale. */
    commission: number;
    /** Where the person flips, when the house itself does not say: Washington (its excise tax table) or elsewhere (transferTax). */
    washington: boolean;
    /** The local excise rate added to Washington's state tax. */
    localExcise: number;
    /** Outside Washington: one transfer tax rate on the resale. */
    transferTax: number;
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
    /** The typical property tax a year, as a share of the price, where the record gives none. */
    taxShare: number;
    insurance: number;
    utilities: number;
    /** HOA dues a month, where the listing states none. */
    hoa: number;
  };
  /** Months from purchase to sale by how heavy the work is, the time to sell included; `sell` is the part of them the house is for sale. */
  months: { cosmetic: number; ready: number; heavy: number; sell: number };
  /** The profit wanted: dollars, and/or a share of the resale; the deal must clear the greater. */
  target: { dollars: number; share: number };
  /** The person's crew against typical contractor prices: 0.15 = 15% cheaper, -0.1 = 10% dearer. */
  crew: number;
  /** The reserve added to the renovation for what photos cannot show. */
  reserve: number;
}

/** What a house itself says about its costs. Kept with the deal's terms (DealInputs.house) so it works out the same again. */
export interface HouseMoney {
  /** The house is in Washington (its zip code says so). Absent: not known, the person's own setting decides. */
  washington?: boolean;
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
export const TYPICAL_MONEY: MoneyTerms = {
  v: 1,
  pay: "lender",
  lender: { purchaseShare: 0.9, rehabShare: 1, resaleCap: 0.75, rate: 0.105, points: 0.02, flatFees: 2_500, drawFee: 200, draws: 4, interestOn: "whole" },
  partnerShare: 0,
  buy: { escrow: null, title: 600, other: 500 },
  sell: { commission: 0.05, washington: true, localExcise: 0.005, transferTax: 0, escrow: null, titlePct: 0.004, titleDiscount: 0, staging: 0, concessions: 0 },
  hold: { tax: null, taxShare: 0.01, insurance: 150, utilities: 250, hoa: 0 },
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
  buy: { escrow: { min: 0, max: 50_000 }, title: { min: 0, max: 50_000 }, other: { min: 0, max: 100_000 } },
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
    buy: { escrow: holdOrNull(b.escrow, B.buy.escrow, base.buy.escrow), title: hold(b.title, B.buy.title, base.buy.title), other: hold(b.other, B.buy.other, base.buy.other) },
    sell: {
      commission: hold(s.commission, B.sell.commission, base.sell.commission),
      washington: typeof s.washington === "boolean" ? s.washington : base.sell.washington,
      localExcise: hold(s.localExcise, B.sell.localExcise, base.sell.localExcise),
      transferTax: hold(s.transferTax, B.sell.transferTax, base.sell.transferTax),
      escrow: holdOrNull(s.escrow, B.sell.escrow, base.sell.escrow),
      titlePct: hold(s.titlePct, B.sell.titlePct, base.sell.titlePct),
      titleDiscount: hold(s.titleDiscount, B.sell.titleDiscount, base.sell.titleDiscount),
      staging: hold(s.staging, B.sell.staging, base.sell.staging),
      concessions: hold(s.concessions, B.sell.concessions, base.sell.concessions),
    },
    hold: {
      tax: holdOrNull(h.tax, B.hold.tax, base.hold.tax),
      taxShare: hold(h.taxShare, B.hold.taxShare, base.hold.taxShare),
      insurance: hold(h.insurance, B.hold.insurance, base.hold.insurance),
      utilities: hold(h.utilities, B.hold.utilities, base.hold.utilities),
      hoa: hold(h.hoa, B.hold.hoa, base.hold.hoa),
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
  m.partnerShare, m.buy.escrow, m.buy.title, m.buy.other,
  m.sell.commission, m.sell.washington, m.sell.localExcise, m.sell.transferTax, m.sell.escrow, m.sell.titlePct, m.sell.titleDiscount, m.sell.staging, m.sell.concessions,
  m.hold.tax, m.hold.taxShare, m.hold.insurance, m.hold.utilities, m.hold.hoa,
  m.months.cosmetic, m.months.ready, m.months.heavy, m.months.sell, m.target.dollars, m.target.share, m.crew, m.reserve,
];

/** Two sets of numbers that work out the same deal (to half a cent, and to a twenty-thousandth of a rate). */
export function sameMoney(a: MoneyTerms | undefined, b: MoneyTerms | undefined): boolean {
  if (!a || !b) return a === b;
  const x = flat(a);
  const y = flat(b);
  return x.every((v, i) => (typeof v === "number" && typeof y[i] === "number" ? Math.abs(v - (y[i] as number)) < (Math.abs(v) >= 1 ? 0.005 : 0.000_05) : v === y[i]));
}

/** True when the way the flip is paid for has a loan. */
export const hasLoan = (m: MoneyTerms): boolean => m.pay === "lender" || m.pay === "private";

/**
 * The typical half of an escrow / closing fee for a price: about $1,200 a side up to $500,000, rising $0.75 for each
 * $1,000 above (about $1,500 a side at $900,000). One company's filed Washington schedule put the whole fee at $2,400
 * up to $500,000; the rise above that is an extrapolation. A ballpark to confirm with an escrow company.
 */
export function typicalEscrowHalf(price: number): number {
  if (!(price > 0)) return 0;
  return 1_200 + Math.max(0, price - 500_000) * 0.000_75;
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

/** The day a resale closes: the day of the analysis plus the months held (YYYY-MM-DD). */
export function closingDay(asOf: string, months: number): string {
  const d = new Date(asOf.slice(0, 10) + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return asOf.slice(0, 10);
  d.setUTCMonth(d.getUTCMonth() + Math.round(months));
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

/**
 * Whether a place is in Washington: an address that ends in a state and a zip code says so by its state ("…, WA
 * 98203"); a zip code alone by its range (Washington's run from 98001 to 99403). Undefined when it says neither.
 */
export function isWashingtonZip(place: string | null | undefined): boolean | undefined {
  if (typeof place !== "string") return undefined;
  const state = place.match(/\b([A-Za-z]{2})\.?,?\s+\d{5}(?:-\d{4})?\s*$/);
  if (state) return state[1].toUpperCase() === "WA";
  // The last five-digit number: in an address the zip code comes after the house number, which may have five digits too.
  const all = place.match(/\b\d{5}\b/g);
  if (!all) return undefined;
  const n = Number(all[all.length - 1]);
  return n >= 98_001 && n <= 99_403;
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

/** The profit a deal must clear: the greater of the dollars and the share of the resale. */
export function targetFor(dollars: number, m: MoneyTerms | undefined, resale: number): number {
  const share = m && m.target.share > 0 && Number.isFinite(resale) ? m.target.share * resale : 0;
  return Math.max(dollars, share);
}

/** Every line of a deal's money, as worked out. */
export interface MoneyLines {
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
  };
  lender: { interest: number; points: number; flatFees: number; drawFees: number; total: number };
  buy: { escrow: number; escrowTypical: boolean; title: number; other: number; total: number };
  sell: {
    commission: number;
    /** Washington: the state tax by its table and the local tax. Elsewhere: one transfer tax. `closing`: the day the sale is taken to close, when it is known. */
    excise: { washington: boolean; state: number; local: number; total: number; table: string; closing: string | null };
    escrow: number;
    escrowTypical: boolean;
    title: number;
    staging: number;
    concessions: number;
    total: number;
  };
  hold: {
    months: number;
    tax: number;
    /** Where the property tax came from: the person's own number, the county record, the listing, or the typical share of the price. */
    taxFrom: "mine" | "record" | "listing" | "typical";
    insurance: number;
    utilities: number;
    hoa: number;
    hoaFrom: "listing" | "mine";
    monthly: number;
    total: number;
  };
  partner: { share: number; cut: number; before: number };
  /** Every cost paid before the sale, less the loan. */
  cashNeeded: number;
  /** The total of every cost but the partner's share, and the profit after it. */
  costs: number;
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
 * A deal's money at a price. `sizedOn`: the resale and the renovation the loan was sized on, when the sale or the work
 * is being stressed (a house that sells for 10% less was still lent against the value expected, and a renovation that
 * runs 20% over is not lent more for).
 */
export function moneyCosts(purchase: number, resale: number, rehab: number, months: number, m: MoneyTerms, house: HouseMoney = {}, sizedOn?: { resale: number; rehab: number }): MoneyLines {
  const lentResale = sizedOn ? sizedOn.resale : resale;
  const lentRehab = sizedOn ? sizedOn.rehab : rehab;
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

  const buyEscrow = m.buy.escrow ?? typicalEscrowHalf(purchase);
  const buy = { escrow: buyEscrow, escrowTypical: m.buy.escrow === null, title: m.buy.title, other: m.buy.other, total: buyEscrow + m.buy.title + m.buy.other };

  const washington = house.washington ?? m.sell.washington;
  const closing = house.asOf ? closingDay(house.asOf, months) : undefined;
  const state = washington ? washingtonExcise(resale, closing) : m.sell.transferTax * resale;
  const local = washington ? m.sell.localExcise * resale : 0;
  const sellEscrow = m.sell.escrow ?? typicalEscrowHalf(resale);
  const commission = m.sell.commission * resale;
  const title = m.sell.titlePct * resale * (1 - m.sell.titleDiscount);
  const concessions = m.sell.concessions * resale;
  const sell = {
    commission,
    excise: { washington, state, local, total: state + local, table: washington ? exciseTableFor(closing).label : "", closing: closing ?? null },
    escrow: sellEscrow,
    escrowTypical: m.sell.escrow === null,
    title,
    staging: m.sell.staging,
    concessions,
    total: commission + state + local + sellEscrow + title + m.sell.staging + concessions,
  };

  const fromRecord = m.hold.tax === null && typeof house.taxAnnual === "number" && house.taxAnnual > 0;
  const tax = m.hold.tax !== null ? m.hold.tax : fromRecord ? (house.taxAnnual as number) / 12 : (m.hold.taxShare * purchase) / 12;
  const listed = typeof house.hoaMonthly === "number" && house.hoaMonthly >= 0;
  const hoa = listed ? (house.hoaMonthly as number) : m.hold.hoa;
  const monthly = tax + m.hold.insurance + m.hold.utilities + hoa;
  const holding = {
    months,
    tax,
    taxFrom: (m.hold.tax !== null ? "mine" : fromRecord ? (house.taxSource ?? "record") : "typical") as "mine" | "record" | "listing" | "typical",
    insurance: m.hold.insurance,
    utilities: m.hold.utilities,
    hoa,
    hoaFrom: (listed ? "listing" : "mine") as "listing" | "mine",
    monthly,
    total: monthly * months,
  };

  const costs = purchase + rehab + buy.total + lender.total + holding.total + sell.total;
  const before = resale - costs;
  const cut = before > 0 ? before * m.partnerShare : 0;
  return {
    loan: { amount, purchasePart, rehabPart, byCost, byResale, binding: amount <= 0 ? "none" : byResale < byCost ? "resale" : "cost", downPayment: purchase - purchasePart },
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
export function solveOffer(resale: number, rehab: number, months: number, m: MoneyTerms, house: HouseMoney, target: number): number {
  const profitAt = (p: number) => moneyCosts(p, resale, rehab, months, m, house).profit;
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

/** A person's numbers in a few words, for the summary card and the line under a result. */
export function moneySummary(m: MoneyTerms): string[] {
  const pct = (v: number, digits = 1) => `${(Math.round(v * 100 * 10 ** digits) / 10 ** digits).toLocaleString("en-US")}%`;
  const out: string[] = [];
  if (hasLoan(m)) {
    out.push(`${m.pay === "private" ? "Private lender" : "Lender"} at ${pct(m.lender.rate, 2)}`, `${(Math.round(m.lender.points * 10_000) / 100).toLocaleString("en-US")} point${m.lender.points === 0.01 ? "" : "s"}`, `${pct(m.lender.purchaseShare, 0)} / ${pct(m.lender.rehabShare, 0)} / ${pct(m.lender.resaleCap, 0)}`);
    if (m.lender.interestOn === "drawn") out.push("interest on money drawn");
  } else {
    out.push(m.pay === "partner" ? "A partner's cash" : "All cash");
  }
  if (m.partnerShare > 0) out.push(`partner takes ${pct(m.partnerShare, 0)} of the profit`);
  out.push(`agent ${pct(m.sell.commission, 2)}`, m.sell.washington ? "excise by Washington's table" : `transfer tax ${pct(m.sell.transferTax, 2)}`);
  if (m.crew !== 0) out.push(`my crew ${m.crew > 0 ? "−" : "+"}${pct(Math.abs(m.crew), 0)}`);
  return out;
}

/**
 * A deal's terms from a person's numbers: the hold, the reserve and the target the deal starts on, the itemised
 * terms themselves, and what the house says. The six rough numbers of the old model are filled in as mirrors (they
 * are part of the terms' shape and of a saved scenario), and count for nothing while `money` is there.
 */
export function termsFromMoney(m: MoneyTerms, opts: { months: number; house?: HouseMoney; from: "mine" | "typical" }): {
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
} {
  const loan = hasLoan(m);
  return {
    hiddenRiskReserve: m.reserve,
    holdingMonths: opts.months,
    monthlyHolding: Math.min(100_000, (m.hold.tax ?? 0) + m.hold.insurance + m.hold.utilities + m.hold.hoa),
    financing: { rate: loan ? m.lender.rate : 0, ltc: loan ? m.lender.purchaseShare : 0, points: loan ? m.lender.points : 0 },
    closingBuyPct: 0,
    closingSellPct: Math.min(0.15, m.sell.commission),
    targetProfit: m.target.dollars,
    money: m,
    ...(opts.house ? { house: opts.house } : {}),
    moneyFrom: opts.from,
  };
}
