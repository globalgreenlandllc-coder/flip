import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_TERMS, evaluateDeal, maxAllowableOffer } from "./index.ts";
import { TONE_SHORT, dealSentence, dealSentences, dealStanding, dealTone, meetsTarget, offerGap, priceWords, screenStanding, targetPhrase, toneOf, toneWords, wholeOffer, withWeakComps, type DealLineInput, type Standing } from "./deal-line.ts";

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
  downside: d.worstCaseProfit,
  demo: false,
  untested: false,
  ...over,
});

const usd = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

/** The whole-dollar price where the downside (resale 10% lower, the work 20% higher) still leaves a profit of about `left`. */
function priceWithDownside(left: number): number {
  let lo = 0;
  let hi = 700_000;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (dealAt(mid).worstCaseProfit > left) lo = mid;
    else hi = mid;
  }
  return Math.floor(lo);
}

test("where a deal stands: the target made and the downside holding is green; a profit short of either is amber; no profit is red", () => {
  const safe = dealAt(priceWithDownside(5_000));
  assert.ok(safe.profit >= safe.targetProfit! && safe.worstCaseProfit > 0);
  assert.equal(dealStanding(safe), "makes");
  assert.equal(dealTone(safe), "good");

  const mao = safe.maxAllowableOffer;
  const exposed = dealAt(Math.floor(mao) - 2_000);
  assert.ok(exposed.profit >= exposed.targetProfit! && exposed.worstCaseProfit < 0, "the target is made, the downside is a loss");
  assert.equal(dealStanding(exposed), "downside");
  assert.equal(dealTone(exposed), "thin");

  const short = dealAt(Math.floor(mao) + 20_000);
  assert.ok(short.profit > 0 && short.profit < short.targetProfit!);
  assert.equal(dealStanding(short), "short");
  assert.equal(dealTone(short), "thin");

  const lost = dealAt(690_000);
  assert.ok(lost.profit < 0);
  assert.equal(dealStanding(lost), "loss");
  assert.equal(dealTone(lost), "bad");
});

test("the colour is the engine's own verdict at every price and target, to the cent: GO is green, TIGHT amber, PASS red", () => {
  const byVerdict = { GO: "good", TIGHT: "thin", PASS: "bad" } as const;
  let seen = 0;
  for (const target of [0, 20_000, 60_000, 150_000]) {
    const mao = dealAt(400_000, 700_000, 40_000, target).maxAllowableOffer;
    // Every few thousand dollars, and cent by cent around the offer, where the verdict turns.
    const prices = [...Array.from({ length: 96 }, (_, i) => 100_000 + i * 7_321), ...Array.from({ length: 81 }, (_, i) => mao + (i - 40) / 20), Math.floor(mao), Math.round(mao), Math.ceil(mao)];
    for (const price of prices) {
      const d = dealAt(price, 700_000, 40_000, target);
      assert.equal(dealTone(d), byVerdict[d.verdict as keyof typeof byVerdict], `target ${target}, price ${price}: ${d.verdict}, profit ${d.profit}`);
      seen++;
    }
  }
  assert.ok(seen > 700);
});

test("green never stands beside a deal that loses on the downside", () => {
  for (let price = 300_000; price <= 600_000; price += 1_117) {
    const d = dealAt(price);
    if (dealTone(d) === "good") assert.ok(d.worstCaseProfit > 0 && d.profit >= 60_000 && d.verdict === "GO", `price ${price}`);
  }
});

test("a price cents over the offer is short of the target, as the engine has it: amber, 'under your price', never 'the most to pay'", () => {
  const mao = dealAt(400_000).maxAllowableOffer;
  // 60 cents over: the profit shows as $59,999.
  const over = dealAt(mao + 0.6);
  assert.equal(Math.round(over.profit), 59_999);
  assert.equal(meetsTarget(over), false);
  assert.equal(dealStanding(over), "short");
  assert.equal(over.verdict, "TIGHT");
  assert.equal(offerGap(over.purchasePrice, over.maxAllowableOffer, meetsTarget(over)).kind, "above");
  const s = dealSentence(lineOf(over));
  assert.match(s, /offer no more than \$[\d,]+, which is \$[12] under the asking price\. At \$[\d,]+ the deal makes about \$59,999\./);
  assert.doesNotMatch(s, /the most to pay/);
  // 20 cents over: the profit rounds to the target itself, and the engine still calls it short. So does the line:
  // amber, and "just under", never "makes about $60,000" beside "under the target".
  const cents = dealAt(mao + 0.2);
  assert.equal(Math.round(cents.profit), 60_000);
  assert.equal(cents.verdict, "TIGHT");
  assert.equal(dealStanding(cents), "short");
  assert.match(dealSentence(lineOf(cents)), /the deal makes just under \$60,000\./);
});

test("the offer is shown in whole dollars, rounded down: the price typed from it makes the target, and is called the offer", () => {
  for (const target of [0, 37_500, 60_000, 123_456]) {
    const mao = dealAt(400_000, 700_000, 40_000, target).maxAllowableOffer;
    const typed = dealAt(wholeOffer(mao), 700_000, 40_000, target);
    assert.ok(typed.profit >= target, `target ${target}: the whole-dollar offer makes it`);
    assert.equal(meetsTarget(typed), true);
    assert.deepEqual(offerGap(typed.purchasePrice, typed.maxAllowableOffer, true), { kind: "at" });
    // A dollar more does not.
    const more = dealAt(wholeOffer(mao) + 1, 700_000, 40_000, target);
    assert.equal(meetsTarget(more), false);
    assert.deepEqual(offerGap(more.purchasePrice, more.maxAllowableOffer, false), { kind: "above", by: 1 });
  }
  assert.equal(wholeOffer(486_123.9), 486_123);
  assert.equal(wholeOffer(486_123), 486_123);
});

test("the gap and the colour cannot disagree: above the offer exactly where the target is missed, cent by cent around it", () => {
  const mao = dealAt(400_000).maxAllowableOffer;
  for (let cents = -300; cents <= 300; cents += 7) {
    const d = dealAt(mao + cents / 100);
    const meets = meetsTarget(d);
    const gap = offerGap(d.purchasePrice, d.maxAllowableOffer, meets);
    assert.equal(gap.kind === "above", !meets, `${cents} cents`);
    assert.equal(d.profit >= 60_000, meets, `${cents} cents`);
    assert.equal(dealStanding(d) === "short", !meets, `${cents} cents`);
    if (gap.kind === "above" || gap.kind === "below") assert.ok(gap.by >= 1);
  }
});

test("a target of $0 at the most to offer is never green: the engine's own verdict there, PASS or TIGHT", () => {
  const mao = dealAt(400_000, 700_000, 40_000, 0).maxAllowableOffer;
  const byVerdict = { GO: "good", TIGHT: "thin", PASS: "bad" } as const;
  for (const price of [mao, wholeOffer(mao), wholeOffer(mao) + 1]) {
    const d = dealAt(price, 700_000, 40_000, 0);
    assert.notEqual(dealTone(d), "good", `price ${price}`);
    assert.equal(dealTone(d), byVerdict[d.verdict as keyof typeof byVerdict], `price ${price}: ${d.verdict}`);
  }
  // No profit is "No profit", and the sentence says the deal makes nothing; a loss the screen rounds to $0 is not called a loss.
  assert.equal(dealStanding({ profit: 0, targetProfit: 0, purchasePrice: 500_000, maxAllowableOffer: 500_000 }), "none");
  assert.equal(toneWords("none", true), "No profit");
  assert.equal(dealStanding({ profit: -0.4, targetProfit: 60_000, purchasePrice: 500_000, maxAllowableOffer: 400_000 }), "none");
  assert.equal(dealStanding({ profit: -0.6, targetProfit: 60_000, purchasePrice: 500_000, maxAllowableOffer: 400_000 }), "loss");
  const zero = dealAt(400_000, 700_000, 40_000, 0);
  assert.match(dealSentence(lineOf(zero, { profit: 0, price: 500_000, maxOffer: 500_000, analysedPrice: 500_000 })), /the deal makes nothing\./);
});

test("a deal saved without its target is told by its price against the most to offer; a card tells the downside from its verdict", () => {
  assert.equal(dealStanding({ profit: 5_000, purchasePrice: 500_000, maxAllowableOffer: 450_000 }), "short");
  assert.equal(dealStanding({ profit: 80_000, purchasePrice: 400_000, maxAllowableOffer: 450_000 }), "makes");
  assert.equal(dealStanding({ profit: 80_000, purchasePrice: 400_000, maxAllowableOffer: 450_000, holdsOnDownside: false }), "downside");
  assert.equal(dealStanding({ profit: 80_000, purchasePrice: 400_000, maxAllowableOffer: 450_000, worstCaseProfit: -1, holdsOnDownside: true }), "downside", "the figure, where it is kept, decides");
  assert.equal(dealStanding({ profit: -1, purchasePrice: 400_000, maxAllowableOffer: 450_000 }), "loss");
  // No price reaches the target: never green, whatever the profit.
  assert.equal(dealStanding({ profit: 10_000, purchasePrice: 0, maxAllowableOffer: -5_000 }), "short");
  // At the offer to the cent it is made; cents over, it is not.
  assert.equal(dealStanding({ profit: 60_000, purchasePrice: 450_000, maxAllowableOffer: 450_000 }), "makes");
  assert.equal(dealStanding({ profit: 59_999.6, purchasePrice: 450_000.4, maxAllowableOffer: 450_000 }), "short");
});

test("the words beside the colour say why, and name the target as the person's only when it is", () => {
  assert.equal(toneWords("makes", true), "Makes your target");
  assert.equal(toneWords("makes", false), "Makes the target");
  assert.equal(toneWords("downside", false), "Makes the target, but not on the downside");
  assert.equal(toneWords("short", true), "Under your target");
  assert.equal(toneWords("none", false), "No profit");
  assert.equal(toneWords("loss", false), "Loses money");
  for (const s of ["makes", "downside", "short", "none", "loss"] as Standing[]) assert.ok(TONE_SHORT[s].length > 0 && TONE_SHORT[s].length <= 14);
  assert.deepEqual((["makes", "downside", "short", "none", "loss"] as Standing[]).map(toneOf), ["good", "thin", "thin", "bad", "bad"]);
  assert.equal(targetPhrase(60_000, true), "your $60,000 target");
  assert.equal(targetPhrase(60_000, false), "the $60,000 target");
  assert.equal(targetPhrase(undefined, true), "the profit target");
});

test("the gap to the offer: none below zero; at the whole-dollar offer when the target is made; else the difference of the dollars shown", () => {
  assert.deepEqual(offerGap(500_000, -1, false), { kind: "none" });
  assert.deepEqual(offerGap(500_000, Number.NaN, false), { kind: "none" });
  assert.deepEqual(offerGap(500_000, 500_000.9, true), { kind: "at" });
  assert.deepEqual(offerGap(486_123, 486_123.4, true), { kind: "at" });
  assert.deepEqual(offerGap(486_123.3, 486_123.4, true), { kind: "at" });
  assert.deepEqual(offerGap(486_122, 486_123.4, true), { kind: "below", by: 1 });
  assert.deepEqual(offerGap(525_000, 486_123.4, false), { kind: "above", by: 38_877 });
  assert.deepEqual(offerGap(450_000, 486_123.4, true), { kind: "below", by: 36_123 });
  assert.deepEqual(offerGap(486_124, 486_123.4, false), { kind: "above", by: 1 });
  // Cents over an offer that rounds up: still a dollar above the offer shown ($486,123), never "at" it.
  assert.deepEqual(offerGap(486_123.8, 486_123.6, false), { kind: "above", by: 1 });
});

test("the sentence, target made and holding: the price, what it makes, how far the offer could go, the work, the resale and the months", () => {
  const d = dealAt(priceWithDownside(5_000));
  const s = dealSentence(lineOf(d));
  assert.equal(
    s,
    `Asking is ${usd(d.purchasePrice)}. At that price the deal makes about ${usd(d.profit)}, and you could pay up to ${usd(wholeOffer(d.maxAllowableOffer))} and still make the ${usd(d.targetProfit!)} target. ` +
      `Put about ${usd(d.rehabWithReserve)} into the work, reserve included, and expect to sell near ${usd(d.arv)} in about ${d.terms!.holdingMonths} months. An estimate, not advice.`,
  );
});

test("the sentence, target made but not on the downside: it says what the downside leaves", () => {
  const mao = dealAt(400_000).maxAllowableOffer;
  const d = dealAt(Math.floor(mao) - 2_000);
  const parts = dealSentences(lineOf(d));
  assert.equal(parts[2], `But if the resale comes in 10% lower and the work runs 20% over, it loses about ${usd(-d.worstCaseProfit)}.`);
  assert.ok(!dealSentences(lineOf(dealAt(priceWithDownside(5_000)))).some((s) => /^But if the resale/.test(s)), "a deal that holds does not say it");
});

test("the sentence, asking above the offer: what to offer, how far under the asking price that is, and what the asking price leaves", () => {
  const mao = dealAt(400_000).maxAllowableOffer;
  const d = dealAt(Math.floor(mao) + 20_000);
  const parts = dealSentences(lineOf(d));
  assert.equal(parts[0], `Asking is ${usd(d.purchasePrice)}.`);
  assert.equal(parts[1], `To make the ${usd(d.targetProfit!)} target, offer no more than ${usd(wholeOffer(d.maxAllowableOffer))}, which is ${usd(Math.round(d.purchasePrice) - wholeOffer(d.maxAllowableOffer))} under the asking price. At ${usd(d.purchasePrice)} the deal makes about ${usd(d.profit)}.`);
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

test("the resale is 'expect to sell near' only when the analysis found it: an estimate, a kept or a typed resale is called what it is", () => {
  const d = dealAt(400_000);
  assert.match(dealSentence(lineOf(d)), /reserve included, and expect to sell near \$700,000 in about 6 months\./);
  assert.match(dealSentence(lineOf(d, { resaleKind: "found" })), /expect to sell near \$700,000/);
  const estimate = dealSentence(lineOf(d, { resaleKind: "estimate" }));
  assert.match(estimate, /reserve included; by the estimate for this plan it sells near \$700,000 in about 6 months\./);
  const mine = dealSentence(lineOf(d, { resaleKind: "mine" }));
  assert.match(mine, /reserve included; the sale is taken at your resale of \$700,000 in about 6 months\./);
  const kept = dealSentence(lineOf(d, { resaleKind: "kept" }));
  assert.match(kept, /reserve included; the sale is taken at the resale you kept, \$700,000, in about 6 months\./);
  for (const s of [estimate, mine, kept]) assert.doesNotMatch(s, /expect to sell/);
  assert.match(dealSentence(lineOf(d, { resaleKind: "kept", months: undefined })), /the resale you kept, \$700,000\. An estimate/);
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

test("demo numbers are said first, real sold prices say how solid the comparable sales are, and every sentence ends as an estimate, not advice", () => {
  const d = dealAt(400_000);
  const medium = { label: "Medium confidence", reason: "8 sold homes within 0.5 miles in the last 6 months" };
  const demo = dealSentences(lineOf(d, { demo: true, untested: true, confidence: medium }));
  assert.equal(demo[0], "These numbers rest on made-up demo sales, not this house's market.");
  assert.equal(demo.at(-1), "An estimate, not advice.");
  assert.ok(!demo.some((s) => /confidence/.test(s)), "a demo is not given a real result's confidence sentence");
  const real = dealSentences(lineOf(d, { untested: true, confidence: medium }));
  assert.equal(real.at(-2), "Medium confidence in the resale value: 8 sold homes within 0.5 miles in the last 6 months.");
  assert.equal(real.at(-1), "An estimate, not advice.");
  assert.equal(dealSentences(lineOf(d)).at(-1), "An estimate, not advice.");
  // Nothing on a result speaks of an accuracy test, or of a GO it may not be.
  for (const s of real) assert.doesNotMatch(s, /accuracy|not a GO|untested|CHECK FIRST/i, s);
});

test("weak comparable sales: the sale is taken at the low end of the range and called that, the comps are to be checked, and the deal is never green", () => {
  // Worked from the low end ($660,000) of a range whose middle is $700,000.
  const d = dealAt(400_000, 660_000);
  assert.equal(d.verdict, "GO", "the numbers alone work");
  const low = { label: "Low confidence", reason: "only 3 comparable sales" };
  const x = lineOf(d, { untested: true, verdict: "CHECK THE COMPS", confidence: low, careful: { middle: 700_000 } });
  const s = dealSentences(x);
  assert.ok(s.includes("Put about $44,800 into the work, reserve included; the sale is taken at $660,000 in about 6 months, the low end of the resale range, where it would otherwise be $700,000."), s.join(" | "));
  assert.ok(!s.some((t) => /expect to sell near/.test(t)));
  assert.equal(s.at(-2), "Low confidence in the resale value: only 3 comparable sales. Check the comps before you offer.");
  // Where it stands: "comps", amber, and worded so; the same deal with solid comps is green.
  const tone = { profit: d.profit, targetProfit: d.targetProfit, purchasePrice: d.purchasePrice, maxAllowableOffer: d.maxAllowableOffer, worstCaseProfit: d.worstCaseProfit };
  assert.deepEqual([dealStanding({ ...tone, verdict: "CHECK THE COMPS" }), dealStanding({ ...tone, verdict: "GO" }), dealStanding(tone)], ["comps", "makes", "makes"]);
  assert.deepEqual([toneOf("comps"), TONE_SHORT.comps], ["thin", "Check the comps"]);
  assert.deepEqual([toneWords("comps", false), toneWords("comps", true)], ["Makes the target: check the comps", "Makes your target: check the comps"]);
  // An approach's card, worked in the browser and not gated yet, is told the same way; a TIGHT or a PASS stays itself.
  assert.equal(dealStanding(withWeakComps(tone, true)), "comps");
  assert.equal(dealStanding(withWeakComps({ ...tone, verdict: "GO" }, true)), "comps");
  assert.equal(dealStanding(withWeakComps(tone, false)), "makes");
  const tight = { ...tone, worstCaseProfit: -1 };
  assert.equal(dealStanding(withWeakComps(tight, true)), "downside");
  // The finder's first look: weak comparable sales are never a green pin.
  const look = { profit: d.profit, worstCaseProfit: d.worstCaseProfit, maxOffer: d.maxAllowableOffer };
  assert.deepEqual([screenStanding({ ...look, arv: { confidence: "LOW" } }, d.purchasePrice, d.targetProfit!), screenStanding({ ...look, arv: { confidence: "MEDIUM" } }, d.purchasePrice, d.targetProfit!), screenStanding(look, d.purchasePrice, d.targetProfit!)], ["comps", "makes", "makes"]);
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
