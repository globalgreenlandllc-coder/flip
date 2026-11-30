/**
 * "The deal in one line" (2026-11-29, the owner: "How much is that house for sale? How much you clearly offering …
 * if it's a green, then means positive, I mean good. If it's red, then it's negative, profit"): where a deal stands,
 * what colour that is, how the price stands against the most to offer, and the plain sentence said under the numbers.
 *
 * Everything here reads numbers a deal already holds (lib/engine/deal.ts, lib/engine/studio.ts): nothing is worked
 * out a second time. Where a deal stands is told by the engine's own comparisons for its verdict (deal.ts: the target
 * made and the downside above zero is its GO, a profit short of either its TIGHT, no profit its PASS), so the colour
 * and the verdict the engine worked out can never disagree: green is never beside a TIGHT. It is the arithmetic alone,
 * never the verdict shown: a deal on made-up numbers can make its target on paper (its verdict carries DEMO), and the
 * sentence says which numbers those are before it says anything else. The one thing the shown verdict adds to the
 * colour: weak comparable sales (CHECK THE COMPS) are amber where the arithmetic alone would be green.
 *
 * The offer is shown in whole dollars, rounded down (lib/engine/deal.ts wholeOffer): a person types whole dollars,
 * and the price typed from what is shown must make the target.
 *
 * Pure: no React, no network.
 */

import { weakComps } from "./confidence";
import { wholeOffer } from "./deal";

/** Green, amber, red. */
export type DealTone = "good" | "thin" | "bad";

/**
 * Where a deal stands, from its own figures:
 *   makes     the target is made and the downside still leaves a profit           green
 *   comps     the same, on weak comparable sales (the verdict CHECK THE COMPS, or
 *             any verdict whose reasons include them: worked from no more than
 *             the low end of the resale range)                                     amber
 *   check     the same, under a verdict that says to check first (CHECK FIRST: a
 *             resale typed above the fully renovated value, a deal saved before
 *             28 November)                                                         amber
 *   downside  the target is made, but not on the downside (the engine's TIGHT)    amber
 *   short     a profit, short of the target (the engine's other TIGHT)            amber
 *   none      no profit: $0 as the screen shows it (the engine's PASS)            red
 *   loss      a loss                                                               red
 */
export type Standing = "makes" | "comps" | "check" | "downside" | "short" | "none" | "loss";

export interface ToneInput {
  profit: number;
  /** The profit the most-to-offer was solved for. Absent on deals saved before it was kept. */
  targetProfit?: number;
  purchasePrice: number;
  maxAllowableOffer: number;
  /** The profit with the resale 10% lower and the work 20% higher. Absent where it is not kept (a deal's card). */
  worstCaseProfit?: number;
  /** Where the downside figure is not kept: whether the deal holds on it (a card tells it from the saved verdict). */
  holdsOnDownside?: boolean;
  /**
   * The verdict the deal carries, where it has one. A verdict that says to check (CHECK THE COMPS, CHECK FIRST:
   * lib/engine/gate.ts) is never beside green: a deal whose numbers work under it is amber, and says what to check.
   */
  verdict?: string;
  /** Why a GO was not given, where the deal keeps it: weak comparable sales among the reasons make it "comps". */
  withheld?: { code: string }[];
}

const known = (n: number | undefined): n is number => typeof n === "number" && Number.isFinite(n);

/**
 * The target is made: the engine's own comparison (deal.ts, `profit >= targetProfit`), to the cent. A deal that does
 * not say its target is told by its price, which makes the target exactly when it is at or under the most to offer
 * (that offer is the price where profit equals the target).
 */
export function meetsTarget(d: Pick<ToneInput, "profit" | "targetProfit" | "purchasePrice" | "maxAllowableOffer">): boolean {
  if (known(d.targetProfit)) return d.profit >= d.targetProfit;
  return d.maxAllowableOffer >= 0 && d.purchasePrice <= d.maxAllowableOffer;
}

/**
 * Where the deal stands (see Standing), by the engine's comparisons: no profit unless `profit > 0` (its PASS; a loss
 * the screen rounds to $0 is "no profit", not a loss), the target as meetsTarget, the downside holding only above zero.
 */
export function dealStanding(d: ToneInput): Standing {
  if (!(d.profit > 0)) return Math.round(d.profit) < 0 ? "loss" : "none";
  if (!meetsTarget(d)) return "short";
  const holds = known(d.worstCaseProfit) ? d.worstCaseProfit > 0 : (d.holdsOnDownside ?? true);
  if (!holds) return "downside";
  // Weak comparable sales, whatever the verdict says beside them (with a resale typed above the fully renovated value
  // it is CHECK FIRST, and the comps are still weak), or not confirmed when the deal was saved: amber, "check the comps".
  if (d.verdict === CHECK_THE_COMPS || (d.withheld ?? []).some((r) => r?.code === "LOW_CONFIDENCE" || r?.code === "NOT_SEALED")) return "comps";
  if (d.verdict === "CHECK FIRST") return "check";
  return "makes";
}

/** The verdict that stands in for a GO where the comparable sales are weak (lib/engine/gate.ts). */
export const CHECK_THE_COMPS = "CHECK THE COMPS";

/**
 * A deal as its standing reads it where the comparable sales are weak: one that is not gated yet (an approach's card,
 * worked in the browser) is told so here, by the same rule as the gate's.
 */
export const withWeakComps = <T extends ToneInput>(deal: T, weak: boolean): T => (weak && (deal.verdict === "GO" || deal.verdict === undefined) ? { ...deal, verdict: CHECK_THE_COMPS } : deal);

export const toneOf = (s: Standing): DealTone => (s === "makes" ? "good" : s === "comps" || s === "check" || s === "downside" || s === "short" ? "thin" : "bad");

/** The colour of a deal's profit: one rule, wherever a profit is shown. */
export const dealTone = (d: ToneInput): DealTone => toneOf(dealStanding(d));

/**
 * Where a home of the deal finder's first look stands at its asking price (lib/engine/screen.ts ScreenResult): the
 * same rule as a deal's, on the same figures the screen worked out (its profit, its downside, its most to pay), so a
 * home is never green in Find deals and amber in its full analysis for the downside alone. Null: nothing to value it
 * against. (The first look guesses the repair; the full analysis prices it from the photos and may come out lower.)
 */
export function screenStanding(screen: { profit: number | null; worstCaseProfit: number | null; maxOffer: number | null; target?: number | null; arv?: { confidence: string } | null }, askingPrice: number, targetProfit: number): Standing | null {
  if (screen.profit === null || screen.maxOffer === null) return null;
  // The profit the screen itself was held to, when it says (a person's target may be a share of the resale: My numbers).
  const target = typeof screen.target === "number" && Number.isFinite(screen.target) ? screen.target : targetProfit;
  // Weak comparable sales: never green, as on the full analysis (the first look is worked from the low end too). The
  // same rule as the heat's "Check the comps" (screen.ts heatOf) and the result's CHECK THE COMPS (gate.ts).
  return dealStanding({ profit: screen.profit, targetProfit: target, purchasePrice: askingPrice, maxAllowableOffer: screen.maxOffer, worstCaseProfit: screen.worstCaseProfit ?? undefined, ...(weakComps(screen.arv) ? { verdict: CHECK_THE_COMPS } : {}) });
}

/** The words that go with the colour, so the colour is never the only thing that says it. */
export function toneWords(standing: Standing, targetIsYours: boolean): string {
  const target = targetIsYours ? "your target" : "the target";
  if (standing === "makes") return `Makes ${target}`;
  if (standing === "comps") return `Makes ${target}: check the comps`;
  if (standing === "check") return `Makes ${target}: check first`;
  if (standing === "downside") return `Makes ${target}, but not on the downside`;
  if (standing === "short") return `Under ${target}`;
  return standing === "none" ? "No profit" : "Loses money";
}

/** The same in a word or two, where there is no room for the sentence (a card's corner, a table's row). */
export const TONE_SHORT: Record<Standing, string> = { makes: "On target", comps: "Check the comps", check: "Check first", downside: "Thin downside", short: "Under target", none: "No profit", loss: "Loss" };

export { wholeOffer };

/** How the price stands against the most to offer. `by` is whole dollars, never zero. */
export type OfferGap = { kind: "none" } | { kind: "at" } | { kind: "above"; by: number } | { kind: "below"; by: number };

/**
 * `meets`: the deal makes its target at this price (meetsTarget), so the gap and the colour are told by one
 * comparison and cannot disagree. Below zero no price reaches the target. A price that does not make the target is
 * above the offer, by a dollar at least; one that does is at it (the whole-dollar offer, or the cents between it and
 * the exact one) or under it. The dollars said are the difference of the price and the offer as shown.
 */
export function offerGap(price: number, maxOffer: number, meets: boolean): OfferGap {
  if (!(maxOffer >= 0)) return { kind: "none" };
  const over = Math.round(price) - wholeOffer(maxOffer);
  if (!meets) return { kind: "above", by: Math.max(1, over) };
  return over >= 0 ? { kind: "at" } : { kind: "below", by: -over };
}

/** "$420,000"; a loss is "-$27,900" (as components/ui/format.ts says it). */
const usd = (n: number) => {
  const r = Math.round(n);
  return `${r < 0 ? "-" : ""}$${Math.abs(r).toLocaleString("en-US")}`;
};

/** Where the resale the deal is worked on comes from: what the analysis found, an estimate for a changed scope (or a
 *  plan that leaves part of the house below par), a value kept when the scope changed, one the person typed in the
 *  advisor, or ("own") the resale value they entered because no sold prices could be had for the house. */
export type ResaleKind = "found" | "estimate" | "kept" | "mine" | "own";

export interface DealLineInput {
  /** The price the deal is worked at now. */
  price: number;
  /** The price the analysis was run at: the listing's asking price, or the one typed into Quick numbers. */
  analysedPrice: number;
  /** What that analysed price is. */
  priceKind: "asking" | "entered";
  maxOffer: number;
  /** The profit target. Absent on deals saved before it was kept. */
  target?: number;
  /** The person set the target (Quick numbers, or the Studio's target field): it is called theirs. */
  targetIsYours: boolean;
  /** The renovation with its reserve. */
  rehabWithReserve: number;
  resale: number;
  /** Where that resale comes from. Absent: what the analysis found. */
  resaleKind?: ResaleKind;
  /** Months from purchase to sale. Absent on deals saved before the terms were kept. */
  months?: number;
  profit: number;
  /** The profit with the resale 10% lower and the work 20% higher. */
  downside?: number;
  demo: boolean;
  untested: boolean;
  /** The verdict the deal carries (CHECK THE COMPS and CHECK FIRST are amber, never green). */
  verdict?: string;
  /** Why a GO was not given (DealResult.withheld): weak comparable sales among them make it amber whatever the verdict. */
  withheld?: { code: string }[];
  /** How solid the resale value is, where it was drawn from comparable sales (lib/engine/confidence.ts). */
  confidence?: { label: string; reason: string } | null;
  /**
   * The deal is worked from the low end of the resale range (weak comparable sales): `middle` is what it would
   * otherwise have been worked from (the range's middle, or what the planned work reaches: DealResult.careful).
   */
  careful?: { middle: number } | null;
}

/** The target as the sentence names it. */
export function targetPhrase(target: number | undefined, yours: boolean): string {
  if (!known(target)) return "the profit target";
  return `${yours ? "your" : "the"} ${usd(target)} target`;
}

/** True when the deal is worked at the analysed price (within half a dollar, as lib/engine/studio.ts isAskingPrice). */
const atAnalysed = (x: Pick<DealLineInput, "price" | "analysedPrice">) => Math.abs(x.price - x.analysedPrice) < 0.5;

/** What the price is called, mid-sentence: "the asking price", or "your price" once it is the person's. */
export function priceWords(x: Pick<DealLineInput, "price" | "analysedPrice" | "priceKind">): string {
  return x.priceKind === "asking" && atAnalysed(x) ? "the asking price" : "your price";
}

/** The deal's figures as the standing reads them. */
const toneInput = (x: DealLineInput): ToneInput => ({ profit: x.profit, targetProfit: x.target, purchasePrice: x.price, maxAllowableOffer: x.maxOffer, worstCaseProfit: x.downside, verdict: x.verdict, withheld: x.withheld });

/**
 * The deal in plain sentences, each one built from the numbers alone:
 *
 *   1. on made-up sales, that first;
 *   2. the price (what the listing asks; the person's own, once changed);
 *   3. what to offer against it, or that no price works, with what the deal makes or loses at the price;
 *   4. where the target is made but not on the downside, what the downside leaves;
 *   5. the work to put in, the resale and the months: "expect to sell near" only for the resale the analysis found;
 *      an estimate is called the estimate, a typed or kept resale the person's own;
 *   6. on real sold prices, how solid the comparable sales behind the resale are (its confidence and the reason); where
 *      they are weak, that the deal is worked from the low end of the range and the comps are to be checked; on the
 *      person's own resale value, that nothing checked it; and always that it is an estimate, not advice.
 *
 * Nothing is said that the numbers do not hold: a deal that never kept its target says "the profit target", one that
 * never kept its months says none.
 */
export function dealSentences(x: DealLineInput): string[] {
  const out: string[] = [];
  const target = targetPhrase(x.target, x.targetIsYours);
  const same = atAnalysed(x);
  const called = priceWords(x);
  const standing = dealStanding(toneInput(x));
  const gap = offerGap(x.price, x.maxOffer, meetsTarget(toneInput(x)));
  const offer = usd(wholeOffer(x.maxOffer));
  const profit = Math.round(x.profit);
  // Cents short of the target, the profit rounds to the target itself: "just under" it, never "about" it.
  const centsShort = standing === "short" && known(x.target) && profit >= Math.round(x.target);
  const outcome = profit < 0 ? `loses about ${usd(-x.profit)}` : profit === 0 ? "makes nothing" : centsShort ? `makes just under ${usd(x.target!)}` : `makes about ${usd(x.profit)}`;

  if (x.demo) out.push("These numbers rest on made-up demo sales, not this house's market.");

  if (x.priceKind === "asking") out.push(same ? `Asking is ${usd(x.price)}.` : `The listing asks ${usd(x.analysedPrice)}; this is worked at your price of ${usd(x.price)}.`);
  else out.push(same ? `Your price is ${usd(x.price)}.` : `You entered ${usd(x.analysedPrice)}; this is worked at ${usd(x.price)}.`);

  if (gap.kind === "none") {
    out.push(`No purchase price makes ${target} here: at ${usd(x.price)} the deal ${outcome}.`);
  } else if (gap.kind === "above") {
    out.push(`To make ${target}, offer no more than ${offer}, which is ${usd(gap.by)} under ${called}. At ${usd(x.price)} the deal ${outcome}.`);
  } else if (gap.kind === "at") {
    out.push(`That is the most to pay and still make ${target}: the deal ${outcome}.`);
  } else {
    out.push(`At that price the deal ${outcome}, and you could pay up to ${offer} and still make ${target}.`);
  }

  if (standing === "downside" && known(x.downside)) {
    out.push(`But if the resale comes in 10% lower and the work runs 20% over, it ${Math.round(x.downside) < 0 ? `loses about ${usd(-x.downside)}` : "makes nothing"}.`);
  }

  const months = known(x.months) ? ` in about ${x.months} month${x.months === 1 ? "" : "s"}` : "";
  const work = `Put about ${usd(x.rehabWithReserve)} into the work, reserve included`;
  const kind = x.resaleKind ?? "found";
  // Weak comparable sales: the resale is the low end of the range, and is called that (never "expect to sell near").
  if (x.careful && (kind === "found" || kind === "estimate")) out.push(`${work}; the sale is taken at ${usd(x.resale)}${months}, the low end of the resale range, where it would otherwise be ${usd(x.careful.middle)}.`);
  else if (kind === "estimate") out.push(`${work}; by the estimate for this plan it sells near ${usd(x.resale)}${months}.`);
  else if (kind === "mine") out.push(`${work}; the sale is taken at your resale of ${usd(x.resale)}${months}.`);
  else if (kind === "own") out.push(`${work}; the sale is taken at your resale value, ${usd(x.resale)}${months ? `,${months}` : ""}. RenoFlip found no sold prices for this house to check that against.`);
  else if (kind === "kept") out.push(`${work}; the sale is taken at the resale you kept, ${usd(x.resale)}${months ? `,${months}` : ""}.`);
  else out.push(`${work}, and expect to sell near ${usd(x.resale)}${months}.`);

  // On real sold prices: how solid this house's own comparable sales are. Weak ones are a reason to check them.
  if (!x.demo && x.untested && x.confidence) {
    const low = /^Low/.test(x.confidence.label);
    out.push(`${x.confidence.label} in the resale value: ${x.confidence.reason}.${low ? " Check the comps before you offer." : ""}`);
  }
  out.push("An estimate, not advice.");
  return out;
}

/**
 * The sentences of a result that has no resale value yet (no sold prices could be had, and the person has not entered
 * theirs: lib/engine/own-resale.ts): the price, the work, and that the offer and the profit wait for that number.
 */
export function pendingSentences(x: { price: number; priceKind: "asking" | "entered"; rehabWithReserve: number }): string[] {
  return [
    x.priceKind === "asking" ? `Asking is ${usd(x.price)}.` : `Your price is ${usd(x.price)}.`,
    `Put about ${usd(x.rehabWithReserve)} into the work, reserve included.`,
    "RenoFlip found no sold prices for this house, so what to offer and what you would make need the resale value you expect after the work: enter it to finish the math.",
  ];
}

/** The sentences as one paragraph. */
export const dealSentence = (x: DealLineInput): string => dealSentences(x).join(" ");
