/**
 * Every number of "My numbers", once: its place in the document, what it is called, its unit, its bounds, and one
 * line saying what it is and who usually pays it. The setup, the Studio's editor, the server's check and the messages
 * all read this list, so a field cannot be called two things or held to two ranges.
 *
 * The typical values are lib/engine/money.ts TYPICAL_MONEY. Their sources, and what is only a ballpark, are in the
 * notes of 2026-11-30 (see that file's header); the words below say "typical" wherever the value is one.
 */
import { MONEY_BOUNDS, TYPICAL_MONEY, type MoneyTerms } from "@/lib/engine/money";

export type MoneyUnit = "pct" | "usd" | "usdMonth" | "count" | "months";

export interface MoneyField {
  /** Where the number lives, e.g. "lender.rate". */
  path: string;
  label: string;
  unit: MoneyUnit;
  min: number;
  max: number;
  /** What it is and who usually pays it, in one line. */
  help: string;
  /** The number may be left empty: then the typical value for the house is used (what `auto` says). */
  auto?: string;
  /** Decimals shown for a percentage. */
  digits?: number;
  /** RenoFlip's own starting guess, with no source behind it (the months by kind of work): never called "typical". */
  guess?: true;
}

export type MoneyGroupId = "pay" | "lender" | "buy" | "sell" | "hold" | "crew";

export interface MoneyGroup {
  id: MoneyGroupId;
  /** The step's question in the setup, and the group's heading in the editor. */
  question: string;
  heading: string;
  /** One or two plain sentences under the question. */
  about: string;
  fields: MoneyField[];
}

const B = MONEY_BOUNDS;
const f = (path: string, label: string, unit: MoneyUnit, b: { min: number; max: number }, help: string, more: Partial<MoneyField> = {}): MoneyField => ({ path, label, unit, min: b.min, max: b.max, help, ...more });

export const MONEY_GROUPS: MoneyGroup[] = [
  {
    id: "pay",
    question: "How do you pay for a flip?",
    heading: "How I pay",
    about: "It decides whether a deal carries a loan's interest and fees, and whether a partner takes a share of the profit.",
    fields: [f("partnerShare", "Partner's share of the profit", "pct", B.partnerShare, "If a partner takes part of the profit, their share comes off it after every cost. Leave 0 if you keep it all. A loss is not shared.", { digits: 0 })],
  },
  {
    id: "lender",
    question: "What does your lender charge?",
    heading: "My lender",
    about: "Typical terms of a fix-and-flip loan are filled in. Your lender's own term sheet always wins: copy its numbers here.",
    fields: [
      f("lender.rate", "Interest rate, a year", "pct", B.lender.rate, "What the lender charges on the loan each year. Typical for a flip loan: about 8.5% to 12%.", { digits: 2 }),
      f("lender.points", "Points", "pct", B.lender.points, "The lender's fee for making the loan, as a share of the whole loan, paid once. Typical: 1 to 3 points.", { digits: 2 }),
      f("lender.purchaseShare", "Share of the price the lender pays", "pct", B.lender.purchaseShare, "The rest of the price is your down payment. Typical: 85% to 95%.", { digits: 0 }),
      f("lender.rehabShare", "Share of the renovation the lender pays", "pct", B.lender.rehabShare, "Usually paid out in draws as the work is done. Typical: up to 100%.", { digits: 0 }),
      f("lender.resaleCap", "Loan limit against the resale value", "pct", B.lender.resaleCap, "The loan may not be more than this share of what the house should sell for. The loan is the lower of this and the two shares above. Typical: 70% to 80%.", { digits: 0 }),
      f("lender.flatFees", "Lender's flat fees", "usd", B.lender.flatFees, "Documents, processing and valuation, paid once. Typical: about $2,500 to $4,000 in all."),
      f("lender.drawFee", "Fee for each draw", "usd", B.lender.drawFee, "What the lender charges each time it releases renovation money. Typical: $150 to $300."),
      f("lender.draws", "Number of draws", "count", B.lender.draws, "How many times you expect to ask for renovation money."),
    ],
  },
  {
    id: "buy",
    question: "What do you pay when you buy?",
    heading: "When I buy",
    about: "Costs of closing on the purchase, apart from the lender's. In Washington the escrow fee is usually split between buyer and seller.",
    fields: [
      f("buy.escrow", "Escrow / closing fee (your half)", "usd", B.buy.escrow, "The escrow or closing company's fee for the purchase; in attorney states, the closing attorney's.", { auto: "Typical for the price: about $1,200 up to $500,000, a little more above" }),
      f("buy.title", "Title and recording", "usd", B.buy.title, "The lender's title policy and recording the deed, paid by the buyer. A ballpark; ask your escrow company."),
      f("buy.other", "Inspection and other buying costs", "usd", B.buy.other, "Inspection, sewer scope, survey: whatever you pay before you own the house."),
      f("buy.transferTax", "Transfer tax on the purchase (outside Washington)", "pct", B.buy.transferTax, "Where the buyer pays a state's transfer tax (all or half of it: Delaware, Pennsylvania, New York's mansion tax from $1M, Tennessee, Vermont…), RenoFlip works it out by the house's state. Enter a rate to use yours instead.", { digits: 2, auto: "The buyer's part by the house's state, where it has one" }),
    ],
  },
  {
    id: "sell",
    question: "What do you pay when you sell?",
    heading: "When I sell",
    about: "The seller usually pays the agents, the state's tax on the sale, half of the escrow fee and the owner's title policy. Who pays the tax and the title policy differs by state: RenoFlip follows each state's custom.",
    fields: [
      f("sell.commission", "Agents' commission", "pct", B.sell.commission, "Both agents' commission as a share of the sale price, when you pay both. Typical: about 5% to 5.5%.", { digits: 2 }),
      f("sell.localExcise", "Local excise tax rate (Washington)", "pct", B.sell.localExcise, "Added to Washington's state excise tax, which RenoFlip works out from the sale price by the state's table. Typical: 0.5% in most cities; check yours.", { digits: 2 }),
      f("sell.transferTax", "Transfer tax on the sale (outside Washington)", "pct", B.sell.transferTax, "For a house outside Washington RenoFlip works out its state's tax on the sale, the seller's customary part. Cities and counties can add their own: enter one rate here to use yours instead.", { digits: 2, auto: "The house's state's tax, the seller's part, by RenoFlip's table" }),
      f("sell.escrow", "Escrow / closing fee (your half)", "usd", B.sell.escrow, "The escrow or closing company's fee for the sale.", { auto: "Typical for the sale price: about $1,200 up to $500,000, a little more above" }),
      f("sell.titlePct", "Owner's title policy", "pct", B.sell.titlePct, "The policy for the buyer, as a share of the price. The seller buys it in Washington; where the buyer customarily does, RenoFlip counts it on your purchase instead. A ballpark of 0.3% to 0.5%; ask your title company.", { digits: 2 }),
      f("sell.titleDiscount", "Discount on that policy for a quick resale", "pct", B.sell.titleDiscount, "Some counties give a short-term rate when a house is sold again within months. Leave 0 unless your title company confirms it.", { digits: 0 }),
      f("sell.staging", "Staging and cleaning", "usd", B.sell.staging, "What you spend to get the house ready to show."),
      f("sell.concessions", "Credits to the buyer", "pct", B.sell.concessions, "Closing-cost credits or repairs you usually give the buyer, as a share of the sale price.", { digits: 2 }),
    ],
  },
  {
    id: "hold",
    question: "What does a house cost you while you hold it?",
    heading: "While I hold",
    about: "Paid every month from the purchase to the sale, on top of the loan's interest. The months follow how heavy the work is, read off what it costs a square foot; the months below are your own or RenoFlip's starting guess.",
    fields: [
      f("hold.tax", "Property tax, a month", "usdMonth", B.hold.tax, "Leave empty and RenoFlip uses a twelfth of the house's own tax from the county record when it has it.", { auto: "From the county record, else the typical share below" }),
      f("hold.taxShare", "Property tax where there is no record, a year", "pct", B.hold.taxShare, "A year's property tax as a share of the price, used only when the record gives no tax for the house.", { digits: 2, auto: "Typical for the house's state: 1% in Washington, the state's effective rate elsewhere" }),
      f("hold.insurance", "Insurance, a month", "usdMonth", B.hold.insurance, "Vacant-house or builder's-risk insurance. Typical: $80 to $200 in Washington; other states' scaled to their homeowners premiums.", { auto: "Typical for the house's state: $150 a month in Washington" }),
      f("hold.utilities", "Utilities, a month", "usdMonth", B.hold.utilities, "Power, water, heat, yard care. Typical: $125 to $440."),
      f("hold.hoa", "HOA dues, a month", "usdMonth", B.hold.hoa, "Used when the listing states none. When it states them, the listing's own dues are used."),
      f("months.cosmetic", "Months for cosmetic work", "months", B.months.cosmetic, "From buying to the sale closing, for paint, floors and fixtures. RenoFlip's starting guess, not a measured figure: put your own.", { guess: true }),
      f("months.ready", "Months for a market-ready remodel", "months", B.months.ready, "From buying to the sale closing, for a kitchen, baths and the like. A starting guess: put your own.", { guess: true }),
      f("months.heavy", "Months for a heavy remodel", "months", B.months.heavy, "From buying to the sale closing, for a house that needs most things. A starting guess: put your own.", { guess: true }),
      f("months.sell", "Of those, months on the market", "months", B.months.sell, "The part of the months above the finished house is for sale and closing. A starting guess: put your own.", { guess: true }),
    ],
  },
  {
    id: "crew",
    question: "Your crew and your target",
    heading: "My crew and my target",
    about: "If your own crew does the work for less (or more) than typical contractor prices, say by how much. And say what a deal must make to be worth your time.",
    fields: [
      f("crew", "My crew's labor against typical", "pct", B.crew, "15 means your crew's labor costs 15% less than the typical labor in RenoFlip's price list; -10 means 10% more. It moves the labor part of each job (the list says each job's share), never the materials.", { digits: 0 }),
      f("target.dollars", "Profit a deal must make", "usd", B.target.dollars, "The most you can offer is worked out so that this is left after every cost."),
      f("target.share", "…or this share of the resale, if greater", "pct", B.target.share, "Leave 0 to use the dollars alone. With both, a deal must clear the greater.", { digits: 1 }),
      f("reserve", "Reserve for what photos cannot show", "pct", B.reserve, "Added to every renovation budget for surprises behind the walls. Typical: 10% to 15%.", { digits: 0 }),
    ],
  },
];

export const MONEY_FIELDS: MoneyField[] = MONEY_GROUPS.flatMap((g) => g.fields);
export const fieldOf = (path: string): MoneyField => MONEY_FIELDS.find((x) => x.path === path)!;

export const PAY_WORDS: Record<MoneyTerms["pay"], { label: string; about: string }> = {
  lender: { label: "A lender", about: "A fix-and-flip or hard-money loan pays most of the price and the work." },
  private: { label: "A private lender", about: "A person lends you the money, on terms like a lender's." },
  cash: { label: "All cash", about: "Your own money. No interest, no points." },
  partner: { label: "A partner's cash", about: "A partner puts up the money and takes a share of the profit. No loan." },
};

/** Read a number at a path ("lender.rate"). */
export function moneyAt(m: MoneyTerms, path: string): number | null {
  const [a, b] = path.split(".");
  const top = (m as unknown as Record<string, unknown>)[a];
  const v = b === undefined ? top : (top as Record<string, unknown> | undefined)?.[b];
  return typeof v === "number" ? v : null;
}

/** A copy with the number at a path replaced. */
export function withMoneyAt(m: MoneyTerms, path: string, value: number | null): MoneyTerms {
  const [a, b] = path.split(".");
  if (b === undefined) return { ...m, [a]: value } as MoneyTerms;
  const top = (m as unknown as Record<string, Record<string, unknown>>)[a];
  return { ...m, [a]: { ...top, [b]: value } } as MoneyTerms;
}

export const typicalAt = (path: string): number | null => moneyAt(TYPICAL_MONEY, path);

/** A value as the screens write it. */
export function moneyWords(field: Pick<MoneyField, "unit" | "digits">, value: number): string {
  if (field.unit === "pct") return `${(Math.round(value * 100 * 10 ** (field.digits ?? 1)) / 10 ** (field.digits ?? 1)).toLocaleString("en-US")}%`;
  if (field.unit === "usd") return `$${Math.round(value).toLocaleString("en-US")}`;
  if (field.unit === "usdMonth") return `$${Math.round(value).toLocaleString("en-US")} a month`;
  if (field.unit === "months") return `${value} month${value === 1 ? "" : "s"}`;
  return String(value);
}
