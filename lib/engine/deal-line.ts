/**
 * "The deal in one line" (2026-11-29, the owner: "How much is that house for sale? How much you clearly offering …
 * if it's a green, then means positive, I mean good. If it's red, then it's negative, profit"): what colour a deal's
 * profit is, how the price stands against the most to offer, and the plain sentence said under the numbers.
 *
 * Everything here reads numbers a deal already holds (lib/engine/deal.ts, lib/engine/studio.ts): nothing is worked
 * out a second time. The colour is about the arithmetic alone, never the verdict: a deal on made-up or untested
 * numbers can make its target on paper, and the sentence says which numbers those are before it says anything else.
 *
 * Pure: no React, no network.
 */

/** Green, amber, red: the profit makes the target, is a profit short of it, or is a loss. */
export type DealTone = "good" | "thin" | "bad";

export interface ToneInput {
  profit: number;
  /** The profit the most-to-offer was solved for. Absent on deals saved before it was kept. */
  targetProfit?: number;
  purchasePrice: number;
  maxAllowableOffer: number;
}

/** A dollar apart is the same price: the Studio's own tolerance (components/report/studio.tsx, "Use maximum offer"). */
const SAME_PRICE = 1;

/**
 * The colour of a deal's profit. Red: a loss (as the screen rounds it). Green: the target is made, which is the same
 * thing as the price standing at or under the most to offer (that offer is the price where profit equals the target),
 * so a deal that does not say its target is still told by its price. Amber: a profit, short of the target.
 */
export function dealTone(d: ToneInput): DealTone {
  if (Math.round(d.profit) < 0) return "bad";
  const withinOffer = d.maxAllowableOffer >= 0 && d.purchasePrice - d.maxAllowableOffer < SAME_PRICE;
  const meetsTarget = typeof d.targetProfit === "number" && Number.isFinite(d.targetProfit) && Math.round(d.profit) >= Math.round(d.targetProfit);
  return withinOffer || meetsTarget ? "good" : "thin";
}

/** The few words that go with the colour, so the colour is never the only thing that says it. */
export function toneWords(tone: DealTone, targetIsYours: boolean): string {
  const target = targetIsYours ? "your target" : "the target";
  return tone === "good" ? `Makes ${target}` : tone === "thin" ? `Under ${target}` : "Loses money";
}

/** How the price stands against the most to offer. `by` is whole dollars, never zero. */
export type OfferGap = { kind: "none" } | { kind: "at" } | { kind: "above"; by: number } | { kind: "below"; by: number };

/** Below zero no price reaches the target; within a dollar the price is the offer; otherwise how far above or below. */
export function offerGap(price: number, maxOffer: number): OfferGap {
  if (!(maxOffer >= 0)) return { kind: "none" };
  if (Math.abs(price - maxOffer) < SAME_PRICE) return { kind: "at" };
  const by = Math.max(1, Math.round(Math.abs(price - maxOffer)));
  return price > maxOffer ? { kind: "above", by } : { kind: "below", by };
}

/** "$420,000"; a loss is "-$27,900" (as components/ui/format.ts says it). */
const usd = (n: number) => {
  const r = Math.round(n);
  return `${r < 0 ? "-" : ""}$${Math.abs(r).toLocaleString("en-US")}`;
};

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
  /** Months from purchase to sale. Absent on deals saved before the terms were kept. */
  months?: number;
  profit: number;
  demo: boolean;
  untested: boolean;
}

/** The target as the sentence names it. */
export function targetPhrase(target: number | undefined, yours: boolean): string {
  if (typeof target !== "number" || !Number.isFinite(target)) return "the profit target";
  return `${yours ? "your" : "the"} ${usd(target)} target`;
}

/** True when the deal is worked at the analysed price (within half a dollar, as lib/engine/studio.ts isAskingPrice). */
const atAnalysed = (x: DealLineInput) => Math.abs(x.price - x.analysedPrice) < 0.5;

/** What the price is called, mid-sentence: "the asking price", or "your price" once it is the person's. */
export function priceWords(x: Pick<DealLineInput, "price" | "analysedPrice" | "priceKind">): string {
  return x.priceKind === "asking" && Math.abs(x.price - x.analysedPrice) < 0.5 ? "the asking price" : "your price";
}

/**
 * The deal in plain sentences, each one built from the numbers alone:
 *
 *   1. on made-up sales, that first;
 *   2. the price (what the listing asks; the person's own, once changed);
 *   3. what to offer against it, or that no price works, with what the deal makes or loses at the price;
 *   4. the work to put in, the resale to expect and the months;
 *   5. on real sold prices, that the estimate is untested; and always that it is an estimate, not advice.
 *
 * Nothing is said that the numbers do not hold: a deal that never kept its target says "the profit target", one that
 * never kept its months says none.
 */
export function dealSentences(x: DealLineInput): string[] {
  const out: string[] = [];
  const target = targetPhrase(x.target, x.targetIsYours);
  const same = atAnalysed(x);
  const called = priceWords(x);
  const gap = offerGap(x.price, x.maxOffer);
  const loses = Math.round(x.profit) < 0;
  const outcome = loses ? `loses about ${usd(-x.profit)}` : `makes about ${usd(x.profit)}`;

  if (x.demo) out.push("These numbers rest on made-up demo sales, not this house's market.");

  if (x.priceKind === "asking") out.push(same ? `Asking is ${usd(x.price)}.` : `The listing asks ${usd(x.analysedPrice)}; this is worked at your price of ${usd(x.price)}.`);
  else out.push(same ? `Your price is ${usd(x.price)}.` : `You entered ${usd(x.analysedPrice)}; this is worked at ${usd(x.price)}.`);

  if (gap.kind === "none") {
    out.push(`No purchase price makes ${target} here: at ${usd(x.price)} the deal ${outcome}.`);
  } else if (gap.kind === "above") {
    out.push(`To make ${target}, offer no more than ${usd(x.maxOffer)}, which is ${usd(gap.by)} under ${called}. At ${usd(x.price)} the deal ${outcome}.`);
  } else if (gap.kind === "at") {
    out.push(`That is the most to pay and still make ${target}: the deal ${outcome}.`);
  } else {
    out.push(`At that price the deal ${outcome}, and you could pay up to ${usd(x.maxOffer)} and still make ${target}.`);
  }

  const months = typeof x.months === "number" && Number.isFinite(x.months) ? ` in about ${x.months} month${x.months === 1 ? "" : "s"}` : "";
  out.push(`Put about ${usd(x.rehabWithReserve)} into the work, reserve included, and expect to sell near ${usd(x.resale)}${months}.`);

  if (!x.demo && x.untested) out.push("The sold prices are real, but the estimate built on them has not been accuracy-tested: check it before you offer.");
  out.push("An estimate, not advice.");
  return out;
}

/** The sentences as one paragraph. */
export const dealSentence = (x: DealLineInput): string => dealSentences(x).join(" ");
