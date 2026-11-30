import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_TERMS, DEFAULT_MARKET_CONFIG, REAL_SALES_CONFIG, REAL_SALES_TIERS, evaluate, evaluateDeal, fmt, screenListing, wholeOffer, withGate } from "./index.ts";
import type { PropertyFacts, Sale } from "./index.ts";
import { generateMarketData } from "./synthetic.ts";
import { dealSentence, dealStanding, offerGap, meetsTarget, screenStanding, toneOf, type Standing } from "./deal-line.ts";

/**
 * One deal never shows two offers (the review of 2026-11-29, round 2): the engine's own sentences name the offer the
 * screens show, in whole dollars rounded down, and the deal finder colours a home by the one rule, its downside
 * included.
 */

const dealAt = (price: number, resale = 700_000, rehab = 40_000, target = 60_000) => evaluateDeal(resale, { ...DEFAULT_DEAL_TERMS, askingPrice: price, rehab, targetProfit: target });
const dollarsIn = (s: string, re: RegExp) => Number((re.exec(s)?.[1] ?? "x").replace(/,/g, ""));

test("the deciding sentence names the whole-dollar offer and the gap of the dollars shown, wherever the price stands", () => {
  let short = 0;
  let pass = 0;
  let go = 0;
  for (const resale of [512_345.67, 700_000, 843_210.5]) {
    const mao = dealAt(300_000, resale).maxAllowableOffer;
    assert.notEqual(Math.round(mao), mao, "the offer has cents");
    for (const price of [mao - 150_000, mao - 5_000, wholeOffer(mao), wholeOffer(mao) + 1, mao + 2_500.4, mao + 9_999, mao + 200_000]) {
      const d = dealAt(price, resale);
      const offer = wholeOffer(d.maxAllowableOffer);
      const over = Math.round(price) - offer;
      if (/or walk\.$/.test(d.decidingFactor)) {
        assert.equal(dollarsIn(d.decidingFactor, /Offer \$([\d,]+) or walk\.$/), offer, d.decidingFactor);
        short++;
      } else if (/ABOVE your max offer/.test(d.decidingFactor)) {
        assert.equal(dollarsIn(d.decidingFactor, /ABOVE your max offer of \$([\d,]+)\./), offer, d.decidingFactor);
        assert.equal(dollarsIn(d.decidingFactor, /is \$([\d,]+) ABOVE/), Math.max(1, over), d.decidingFactor);
        pass++;
      } else if (/under your max offer/.test(d.decidingFactor)) {
        assert.equal(dollarsIn(d.decidingFactor, /is \$([\d,]+) under your max offer/), offer - Math.round(price), d.decidingFactor);
        go++;
      }
      // The line under the card says the same offer and the same gap.
      const gap = offerGap(d.purchasePrice, d.maxAllowableOffer, meetsTarget(d));
      if (gap.kind === "above") assert.equal(gap.by, Math.max(1, over));
      if (gap.kind === "below") assert.equal(gap.by, -over);
      const said = dealSentence({ price: d.purchasePrice, analysedPrice: d.purchasePrice, priceKind: "asking", maxOffer: d.maxAllowableOffer, target: 60_000, targetIsYours: false, rehabWithReserve: d.rehabWithReserve, resale: d.arv, months: 6, profit: d.profit, downside: d.worstCaseProfit, demo: false, untested: false });
      if (gap.kind === "above" || gap.kind === "below") assert.ok(said.includes(`$${fmt(offer)}`), said);
    }
  }
  assert.ok(short >= 3 && pass >= 3 && go >= 1, `${short} short, ${pass} pass, ${go} go`);
});

test("the price typed from the offer the sentence names makes the target: 'Offer $X or walk' is an offer that works", () => {
  for (const resale of [512_345.67, 700_000, 843_210.5]) {
    const mao = dealAt(300_000, resale).maxAllowableOffer;
    const shortBy = dealAt(mao + 4_000, resale);
    const named = dollarsIn(shortBy.decidingFactor, /Offer \$([\d,]+) or walk\.$/);
    const typed = dealAt(named, resale);
    assert.ok(typed.profit >= 60_000, `at $${named} the profit is ${typed.profit}`);
    assert.doesNotMatch(typed.decidingFactor, /short of/);
    // Rounded to the nearest dollar it could be cents too much (this is what the sentence named before).
    if (Math.round(mao) > mao) assert.match(dealAt(Math.round(mao), resale).decidingFactor, /short of/);
  }
});

test("the report's narrative and the gated sentence name the same whole-dollar offer", () => {
  const { subject, sales } = generateMarketData({ seed: 42, count: 600, asOf: "2026-09-01" });
  const report = evaluate({ subject, sales, asOf: "2026-09-01", config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 400_000 } });
  const offer = wholeOffer(report.deal.maxAllowableOffer);
  const line = report.narrative.find((n) => n.startsWith("Max allowable offer"))!;
  assert.equal(line, `Max allowable offer at $${fmt(DEFAULT_DEAL_TERMS.targetProfit)} target profit: $${fmt(offer)}.`);
  // Where the comparable sales are weak the GO is CHECK THE COMPS, and its sentence says how far under the offer the
  // price is: the dollars shown, of the offer worked from the low end of the range.
  const three = new Set(report.arv.comps.slice(0, 3).map((c) => c.sale.id));
  const weak = evaluate({ subject, sales: sales.filter((s) => three.has(s.id)), asOf: "2026-09-01", config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 150_000 }, careful: true });
  assert.deepEqual([weak.arv.confidence, weak.deal.verdict], ["LOW", "GO"]);
  const gated = withGate(weak);
  assert.equal(gated.deal.verdict, "CHECK THE COMPS");
  assert.equal(dollarsIn(gated.deal.decidingFactor, /is \$([\d,]+) under the max offer/), wholeOffer(weak.deal.maxAllowableOffer) - Math.round(weak.deal.purchasePrice), gated.deal.decidingFactor);
  assert.equal(weak.narrative.find((n) => n.startsWith("Max allowable offer")), `Max allowable offer at $${fmt(DEFAULT_DEAL_TERMS.targetProfit)} target profit: $${fmt(wholeOffer(weak.deal.maxAllowableOffer))}.`);
});

// ── The deal finder's first look ────────────────────────────────────────────
const ASOF = "2026-11-10";
const MILE = 1 / 69.0;
const HOME: PropertyFacts = { id: "home", lat: 47.1, lng: -122.3, submarket: "98000", sqft: 1_800, lotSqft: 7_200, beds: 3, baths: 2, yearBuilt: 1984, garage: null, condition: "dated" };
const daysBefore = (days: number) => new Date(Date.parse(`${ASOF}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
const sale = (n: number, price = 520_000): Sale => ({ id: `s${n}`, address: `${100 + n} Sample St`, lat: HOME.lat + (0.1 + (n % 5) * 0.05) * MILE, lng: HOME.lng, submarket: "98000", sqft: 1_800, lotSqft: 7_200, beds: 3, baths: 2, yearBuilt: 1984, garage: null, condition: "average", price, saleDate: daysBefore(30 + n * 10) });
const TOWN = Array.from({ length: 12 }, (_, i) => sale(i));
const TARGET = 60_000;
const screen = (askingPrice: number) => screenListing({ subject: HOME, askingPrice, sales: TOWN, asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS.slice(0, 3), terms: { ...DEFAULT_DEAL_TERMS, targetProfit: TARGET } });

test("a hot home that loses on the downside is amber in the finder, as in its full analysis: never green for the heat alone", () => {
  const offer = wholeOffer(screen(100_000).maxOffer!);
  const hot = screen(offer);
  assert.equal(hot.heat, "hot");
  assert.ok(hot.profit! >= TARGET && hot.worstCaseProfit! < 0, `profit ${hot.profit}, downside ${hot.worstCaseProfit}`);
  assert.equal(screenStanding(hot, offer, TARGET), "downside");
  assert.equal(toneOf(screenStanding(hot, offer, TARGET)!), "thin");
  // Far enough under the offer the downside holds too: green.
  const safe = screen(offer - 120_000);
  assert.ok(safe.worstCaseProfit! > 0);
  assert.equal(screenStanding(safe, offer - 120_000, TARGET), "makes");
});

test("the finder's standing is the full analysis's own rule on the same figures, at every asking price", () => {
  const seen = new Set<Standing>();
  for (let price = 150_000; price <= 620_000; price += 3_917) {
    const s = screen(price);
    const standing = screenStanding(s, price, TARGET)!;
    seen.add(standing);
    assert.equal(standing, dealStanding({ profit: s.profit!, targetProfit: TARGET, purchasePrice: price, maxAllowableOffer: s.maxOffer!, worstCaseProfit: s.worstCaseProfit! }), `price ${price}`);
    // Green only for a hot home whose downside leaves a profit; a hot home is never red; a cold one always is.
    if (toneOf(standing) === "good") assert.ok(s.heat === "hot" && s.worstCaseProfit! > 0, `price ${price}`);
    if (s.heat === "hot") assert.notEqual(toneOf(standing), "bad", `price ${price}`);
    if (s.heat === "warm") assert.equal(standing, "short", `price ${price}`);
    if (s.heat === "cold") assert.equal(toneOf(standing), "bad", `price ${price}`);
  }
  assert.deepEqual([...seen].sort(), ["downside", "loss", "makes", "short"]);
});

test("no profit is red in the finder too: $0, or a loss of cents, not only a loss the screen rounds below zero", () => {
  assert.equal(screenStanding({ profit: 0, worstCaseProfit: -40_000, maxOffer: 300_000 }, 360_000, TARGET), "none");
  assert.equal(screenStanding({ profit: -0.3, worstCaseProfit: -40_000, maxOffer: 300_000 }, 360_000, TARGET), "none");
  assert.equal(screenStanding({ profit: -12_000, worstCaseProfit: -60_000, maxOffer: 300_000 }, 372_000, TARGET), "loss");
  for (const s of ["none", "loss"] as Standing[]) assert.equal(toneOf(s), "bad");
});

test("a home that could not be valued has no standing", () => {
  assert.equal(screenStanding({ profit: null, worstCaseProfit: null, maxOffer: null }, 300_000, TARGET), null);
  const far = screenListing({ subject: { ...HOME, lat: HOME.lat + 5 * MILE }, askingPrice: 300_000, sales: TOWN, asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS.slice(0, 3), terms: { ...DEFAULT_DEAL_TERMS, targetProfit: TARGET } });
  assert.equal(far.heat, "unknown");
  assert.equal(screenStanding(far, 300_000, TARGET), null);
});
