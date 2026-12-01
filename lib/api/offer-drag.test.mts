import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_TERMS, DEFAULT_MARKET_CONFIG, evaluate } from "../engine/index.ts";
import { generateMarketData } from "../engine/synthetic.ts";
import { liveNumbers, studioBase, type StudioInputs } from "../engine/studio.ts";
import { lineView, offerTrack, snapOffer } from "../engine/line-views.ts";
import { scenarioFor } from "./scenario.ts";
import type { Report } from "../engine/types.ts";

const ASOF = "2026-09-01";
const NOW = new Date("2026-12-01T10:00:00Z");

function report(asking = 420_000): Report {
  const { subject, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  return evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: asking, rehab: 70_000 } });
}

test("offer drag: a dragged offer saved as a scenario is priced by the server exactly as the line showed it", () => {
  const r = report();
  const base = studioBase(r);
  assert.ok(base.editable);
  if (!base.editable) return;
  const track = offerTrack(r.deal.purchasePrice)!;
  for (const raw of [track.min, 301_234, r.deal.purchasePrice - 25_000, Math.floor(r.deal.maxAllowableOffer), track.max]) {
    const price = raw === Math.floor(r.deal.maxAllowableOffer) ? raw : snapOffer(raw, track);
    const inputs: StudioInputs = { ...base.inputs, purchase: price };
    // What the line shows at that price (Deal Studio's live numbers).
    const line = liveNumbers(base.rehab, base.resale, inputs, r.deal.purchasePrice);
    // What the server keeps if the person saves it (Save this scenario): worked from the inputs alone.
    const saved = scenarioFor(r, inputs, { demo: true, now: NOW });
    assert.ok(saved.ok, `saved at ${price}`);
    if (!saved.ok || !saved.scenario) {
      assert.equal(price, r.deal.purchasePrice, "only the analysis' own price keeps no scenario");
      continue;
    }
    assert.equal(saved.scenario.snapshot.profit, line.deal.profit, `profit at ${price}`);
    assert.equal(saved.scenario.snapshot.maxOffer, line.deal.maxAllowableOffer, `most to offer at ${price}`);
    assert.equal(saved.scenario.snapshot.cashNeeded, line.cashNeeded, `cash at ${price}`);
    // The downside the line's chip shows is the one the deal keeps.
    assert.equal(lineView("downside", line.deal, inputs.months, line)!.profit, line.deal.worstCaseProfit);
  }
});
