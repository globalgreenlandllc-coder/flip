import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_TERMS, evaluateDeal, maxAllowableOffer } from "./index.ts";
import { dealSentence, dealSentences, dealTone, offerGap, priceWords, targetPhrase, toneWords, type DealLineInput } from "./deal-line.ts";

/** A deal the engine works out, at a price, on a resale: the colour and the sentence are told from its own numbers. */
function dealAt(price: number, resale = 700_000, rehab = 40_000, target = DEFAULT_DEAL_TERMS.targetProfit) {
  return evaluateDeal(resale, { ...DEFAULT_DEAL_TERMS, askingPrice: price, rehab, targetProfit: target });
}

const lineOf = (d: ReturnType<typeof dealAt>, over: Partial<DealLineInput> = {}): DealLineInput => ({
  price: d.purchasePrice,
  analysedPrice: d.purchasePrice,
  priceKind: "asking",
  maxOffer: d.maxAllowableOffer,
  target: d.targetProfit,
  targetIsYours: false,
  rehabWithReserve: d.rehabWithReserve,
  resale: d.arv,
  months: d.terms?.holdingMonths,
  profit: d.profit,
  demo: false,
  untested: false,
  ...over,
});

const usd = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

test("the colour: green when the target is made, amber for a profit short of it, red for a loss", () => {
  const mao = dealAt(400_000).maxAllowableOffer;
  const good = dealAt(Math.floor(mao) - 20_000);
  const thin = dealAt(Math.floor(mao) + 20_000);
  assert.ok(good.profit >= good.targetProfit!);
  assert.equal(dealTone(good), "good");
  assert.ok(thin.profit > 0 && thin.profit < thin.targetProfit!);
  assert.equal(dealTone(thin), "thin");
  const bad = dealAt(690_000);
  assert.ok(bad.profit < 0);
  assert.equal(dealTone(bad), "bad");
});

test("the colour follows the engine at every price: green exactly where profit reaches the target, red exactly where it is a loss", () => {
  for (let price = 100_000; price <= 800_000; price += 7_321) {
    const d = dealAt(price);
    const tone = dealTone(d);
    if (Math.round(d.profit) < 0) assert.equal(tone, "bad", `price ${price}`);
    else if (d.profit >= d.targetProfit!) assert.equal(tone, "good", `price ${price}`);
    else if (d.purchasePrice - d.maxAllowableOffer >= 1) assert.equal(tone, "thin", `price ${price}`);
  }
});

test("the maximum offer itself is green, and 'Use maximum offer' (the offer rounded down) too", () => {
  const d0 = dealAt(400_000);
  const atOffer = dealAt(Math.floor(d0.maxAllowableOffer));
  assert.equal(dealTone(atOffer), "good");
  assert.deepEqual(offerGap(atOffer.purchasePrice, atOffer.maxAllowableOffer), { kind: "at" });
  // A dollar and more above it is no longer the offer.
  const above = dealAt(Math.floor(d0.maxAllowableOffer) + 3);
  assert.equal(offerGap(above.purchasePrice, above.maxAllowableOffer).kind, "above");
  assert.equal(dealTone(above), "thin");
});

test("a deal saved without its target is told by its price against the most to offer", () => {
  const d = dealAt(400_000);
  const saved = { profit: d.profit, purchasePrice: d.purchasePrice, maxAllowableOffer: d.maxAllowableOffer };
  assert.equal(dealTone(saved), d.profit >= d.targetProfit! ? "good" : "thin");
  assert.equal(dealTone({ profit: 5_000, purchasePrice: 500_000, maxAllowableOffer: 450_000 }), "thin");
  assert.equal(dealTone({ profit: 80_000, purchasePrice: 400_000, maxAllowableOffer: 450_000 }), "good");
  assert.equal(dealTone({ profit: -1, purchasePrice: 400_000, maxAllowableOffer: 450_000 }), "bad");
  // No price reaches the target: never green, whatever the profit.
  assert.equal(dealTone({ profit: 10_000, purchasePrice: 0, maxAllowableOffer: -5_000 }), "thin");
});

test("a loss the screen rounds to $0 is not called a loss, and a zero target is made at $0", () => {
  assert.equal(dealTone({ profit: -0.4, targetProfit: 60_000, purchasePrice: 500_000, maxAllowableOffer: 400_000 }), "thin");
  assert.equal(dealTone({ profit: 0, targetProfit: 0, purchasePrice: 500_000, maxAllowableOffer: 500_000 }), "good");
});

test("the words beside the colour name the target as the person's only when it is", () => {
  assert.equal(toneWords("good", true), "Makes your target");
  assert.equal(toneWords("good", false), "Makes the target");
  assert.equal(toneWords("thin", true), "Under your target");
  assert.equal(toneWords("bad", false), "Loses money");
  assert.equal(targetPhrase(60_000, true), "your $60,000 target");
  assert.equal(targetPhrase(60_000, false), "the $60,000 target");
  assert.equal(targetPhrase(undefined, true), "the profit target");
});

test("the gap to the offer: none below zero, at within a dollar, else whole dollars above or below (as the Studio says it)", () => {
  assert.deepEqual(offerGap(500_000, -1), { kind: "none" });
  assert.deepEqual(offerGap(500_000, Number.NaN), { kind: "none" });
  assert.deepEqual(offerGap(500_000, 500_000.9), { kind: "at" });
  assert.deepEqual(offerGap(525_000, 486_123.4), { kind: "above", by: 38_877 });
  assert.deepEqual(offerGap(450_000, 486_123.4), { kind: "below", by: 36_123 });
});

test("the sentence, target met: the price, what it makes, how far the offer could go, the work, the resale and the months", () => {
  const mao = dealAt(400_000).maxAllowableOffer;
  const d = dealAt(Math.floor(mao) - 20_000);
  const s = dealSentence(lineOf(d));
  assert.equal(
    s,
    `Asking is ${usd(d.purchasePrice)}. At that price the deal makes about ${usd(d.profit)}, and you could pay up to ${usd(d.maxAllowableOffer)} and still make the ${usd(d.targetProfit!)} target. ` +
      `Put about ${usd(d.rehabWithReserve)} into the work, reserve included, and expect to sell near ${usd(d.arv)} in about ${d.terms!.holdingMonths} months. An estimate, not advice.`,
  );
});

test("the sentence, asking above the offer: what to offer, how far under the asking price that is, and what the asking price leaves", () => {
  const mao = dealAt(400_000).maxAllowableOffer;
  const d = dealAt(Math.floor(mao) + 20_000);
  const parts = dealSentences(lineOf(d));
  assert.equal(parts[0], `Asking is ${usd(d.purchasePrice)}.`);
  assert.equal(parts[1], `To make the ${usd(d.targetProfit!)} target, offer no more than ${usd(d.maxAllowableOffer)}, which is ${usd(Math.round(d.purchasePrice - d.maxAllowableOffer))} under the asking price. At ${usd(d.purchasePrice)} the deal makes about ${usd(d.profit)}.`);
});

test("the sentence, a loss: it says loses, with the amount as a positive number", () => {
  const d = dealAt(690_000);
  const s = dealSentence(lineOf(d));
  assert.match(s, new RegExp(`At \\$690,000 the deal loses about \\${usd(-d.profit)}\\.`));
  assert.doesNotMatch(s, /-\$/);
});

test("the sentence, no price works: said in words, never as a negative price", () => {
  const d = dealAt(300_000, 200_000, 150_000);
  assert.ok(d.maxAllowableOffer < 0);
  const parts = dealSentences(lineOf(d));
  assert.equal(parts[1], `No purchase price makes the ${usd(d.targetProfit!)} target here: at $300,000 the deal loses about ${usd(-d.profit)}.`);
  assert.doesNotMatch(parts.join(" "), /offer no more than|-\$/);
});

test("the sentence at the maximum offer says it is the most to pay", () => {
  const d = dealAt(Math.floor(dealAt(400_000).maxAllowableOffer));
  assert.match(dealSentence(lineOf(d)), /That is the most to pay and still make the \$60,000 target: the deal makes about \$60,00\d\./);
});

test("a changed price is called the person's, with the listing's beside it; a typed price is never called the asking price", () => {
  const d = dealAt(450_000);
  const changed = dealSentences(lineOf(d, { analysedPrice: 525_000 }));
  assert.equal(changed[0], "The listing asks $525,000; this is worked at your price of $450,000.");
  assert.equal(priceWords({ price: 450_000, analysedPrice: 525_000, priceKind: "asking" }), "your price");
  assert.equal(priceWords({ price: 525_000, analysedPrice: 525_000, priceKind: "asking" }), "the asking price");
  const typed = dealSentences(lineOf(d, { priceKind: "entered" }));
  assert.equal(typed[0], "Your price is $450,000.");
  assert.doesNotMatch(typed.join(" "), /asking/i);
  const typedChanged = dealSentences(lineOf(d, { priceKind: "entered", analysedPrice: 500_000 }));
  assert.equal(typedChanged[0], "You entered $500,000; this is worked at $450,000.");
  // Above the offer at a price that is the person's: the offer is under "your price".
  const high = dealAt(Math.floor(d.maxAllowableOffer) + 30_000);
  assert.match(dealSentence(lineOf(high, { analysedPrice: 400_000 })), /under your price\./);
});

test("demo numbers are said first, real sold prices say the estimate is untested, and every sentence ends as an estimate, not advice", () => {
  const d = dealAt(400_000);
  const demo = dealSentences(lineOf(d, { demo: true, untested: true }));
  assert.equal(demo[0], "These numbers rest on made-up demo sales, not this house's market.");
  assert.equal(demo.at(-1), "An estimate, not advice.");
  assert.ok(!demo.some((s) => /accuracy-tested/.test(s)), "a demo is not called real sold prices");
  const real = dealSentences(lineOf(d, { untested: true }));
  assert.equal(real.at(-2), "The sold prices are real, but the estimate built on them has not been accuracy-tested: check it before you offer.");
  assert.equal(real.at(-1), "An estimate, not advice.");
  assert.equal(dealSentences(lineOf(d)).at(-1), "An estimate, not advice.");
});

test("a deal that kept neither its target nor its months says neither", () => {
  const d = dealAt(400_000);
  const s = dealSentence(lineOf(d, { target: undefined, months: undefined }));
  assert.match(s, /still make the profit target\./);
  assert.match(s, /expect to sell near \$700,000\. An estimate/);
  assert.doesNotMatch(s, /month/);
  assert.match(dealSentence(lineOf(d, { months: 1 })), /in about 1 month\./);
});

test("your target is called yours", () => {
  const d = dealAt(400_000, 700_000, 40_000, 80_000);
  assert.match(dealSentence(lineOf(d, { targetIsYours: true })), /your \$80,000 target/);
});

test("the offer the sentence names is the engine's own", () => {
  const d = dealAt(525_000);
  assert.equal(d.maxAllowableOffer, maxAllowableOffer(d.arv, d.rehabWithReserve, { ...DEFAULT_DEAL_TERMS, askingPrice: 525_000, rehab: 40_000 }));
});
