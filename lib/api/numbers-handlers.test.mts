/**
 * "My numbers" where a deal is worked out: the full analysis, Quick numbers (the evaluate route) and the deal finder
 * use the person's own numbers when the route has them; a result records the terms it used and works out the same
 * again; a caller of the API who sends the old rough terms is answered as before.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnalyzeHandler, type AnalyzeDeps } from "./analyze.ts";
import { createEvaluateHandler, type EvaluateDeps } from "./evaluate.ts";
import { demoProviders } from "../data/index.ts";
import { MemoryDataStore } from "../data/budget.ts";
import { createHouseData, type RentcastSettings } from "../data/house-data.ts";
import { createDealFinder, type DealSearch } from "../data/deal-finder.ts";
import type { Fetcher } from "../data/rentcast.ts";
import { SUBJECT_ADDRESS, TODAY, fakeRentcast, listing, record, soldHomes, subjectRecord } from "../data/rentcast-fixtures.mts";
import { DEFAULT_DEAL_TERMS } from "../engine/index.ts";
import { TYPICAL_FOR_EVERYONE, TYPICAL_MONEY, moneyCosts, type MoneyTerms } from "../engine/money.ts";
import { advisorBase, advisorLive, applyWholeScope, approachChoices, approaches, defaultAdvisor, followedWeight, highestProfit, scopeCost, scopeInputs } from "../engine/advisor.ts";
import { liveNumbers, liveReport, moneyWhose, studioBase, withMoney } from "../engine/studio.ts";
import { buildDealExport } from "./deal-export.ts";
import type { RenovationPlan } from "../engine/renovation.ts";
import type { Report } from "../engine/types.ts";
import { DEFAULT_LIMITS, MemoryUsageStore } from "../usage/limits.ts";
import type { PhotoReading } from "../vision/analyze-photos.ts";
import type { PhotoAssessment } from "../vision/schema.ts";
import { TYPICAL_NUMBERS, type PersonNumbers } from "../numbers/terms.ts";
import { scenarioFor } from "./scenario.ts";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]).toString("base64");
const ASSESSMENT: PhotoAssessment = {
  overallCondition: "dated",
  summary: "Dated but solid.",
  rooms: [{ room: "kitchen", label: "Kitchen", condition: 2, finishLevel: "dated", issues: ["oak cabinets"], keep: ["layout"], photoIndexes: [1] }],
  categoryNeeds: { kitchen: "replace", baths: "refresh", flooring: "refresh", paint: "refresh", exterior: "none", landscaping: "none", windows: "none", roof: "unknown", electrical: "unknown", plumbing: "unknown", hvac: "unknown", basement: "none" },
  redFlags: [],
  unknowns: [],
};

interface Reply {
  error: string;
  report: Report;
  plan: RenovationPlan;
  demo: boolean;
}

const mine = (over: (m: MoneyTerms) => void = () => {}): PersonNumbers => {
  const m = structuredClone(TYPICAL_MONEY);
  over(m);
  return { money: m, saved: true };
};

function rig(over: { numbers?: PersonNumbers | null; rentcast?: RentcastSettings; rentcastFetch?: Fetcher } = {}) {
  const usage = new MemoryUsageStore();
  const data = new MemoryDataStore();
  const now = new Date("2026-11-10T10:00:00.000Z");
  const asked: string[] = [];
  const numbers =
    over.numbers === null
      ? undefined
      : async (userId: string) => {
          asked.push(userId);
          return over.numbers ?? TYPICAL_NUMBERS;
        };
  const houseData = createHouseData({ rentcast: () => over.rentcast ?? null, store: data, now: () => now, fetcher: over.rentcastFetch });
  const analyzeDeps: AnalyzeDeps = {
    userId: async () => "ann",
    usage,
    limits: () => ({ ...DEFAULT_LIMITS, monthlyAnalyses: 5 }),
    now: () => now,
    houseData,
    fetchListing: async (url) => ({ url, host: new URL(url).hostname, fetched: false, note: "blocked", photos: [] }),
    resolveByAddress: async () => null,
    fetchPhotos: async (urls) => ({ photos: [], failed: urls }),
    readPhotos: async (): Promise<PhotoReading> => ({ assessment: ASSESSMENT, model: "claude-test", inputTokens: 1, outputTokens: 1 }),
    numbers,
  };
  const evaluateDeps: EvaluateDeps = { userId: async () => "ann", usage, limits: () => DEFAULT_LIMITS, now: () => now, providers: demoProviders, numbers };
  const post = (handler: (req: Request) => Promise<Response>) => async (body: unknown) => {
    const res = await handler(new Request("http://flip.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    return { status: res.status, body: (await res.json()) as Reply };
  };
  return { asked, data, houseData, now, analyze: post(createAnalyzeHandler(analyzeDeps)), evaluate: post(createEvaluateHandler(evaluateDeps)) };
}

const HOUSE = { photos: [{ base64: JPEG, mediaType: "image/jpeg" }], deal: { askingPrice: 640_000 } };
const near = (a: number, b: number, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);

test("analyze: with a person's numbers the deal is worked out from them, line by line, and says whose they are", async () => {
  const person = mine((m) => ((m.lender.rate = 0.09), (m.lender.points = 0.015), (m.sell.commission = 0.045), (m.target.dollars = 50_000), (m.reserve = 0.1)));
  const r = rig({ numbers: person });
  const res = await r.analyze(HOUSE);
  assert.equal(res.status, 200);
  assert.deepEqual(r.asked, ["ann"], "the numbers asked for are the session's person's");
  const { deal } = res.body.report;
  assert.ok(deal.lines, "every line of the money is in the answer");
  assert.deepEqual(deal.terms?.money, person.money);
  assert.equal(deal.terms?.moneyFrom, "mine");
  assert.equal(deal.terms?.targetProfit, 50_000);
  assert.equal(deal.terms?.hiddenRiskReserve, 0.1);
  assert.equal(deal.targetProfit, 50_000);
  near(deal.rehabWithReserve, res.body.plan.rehab.likely * 1.1);
  near(deal.lines!.sell.commission, deal.arv * 0.045);
  near(deal.lines!.lender.points, deal.lines!.loan.amount * 0.015);
  // The demo's house is in a Washington zip code: the state's table, for a sale closing after the months held.
  assert.equal(deal.lines!.sell.excise.washington, true);
  assert.equal(deal.terms?.house?.asOf, "2026-11-10");
  // The lines are the engine's own for those terms.
  const again = moneyCosts(deal.purchasePrice, deal.arv, deal.rehabWithReserve, deal.terms!.holdingMonths, person.money, deal.terms!.house, { reserve: deal.terms!.hiddenRiskReserve });
  near(again.profit, deal.profit);
  // And Deal Studio opens on them and gets the same deal back.
  const base = studioBase(res.body.report);
  assert.ok(base.editable);
  if (base.editable) near(liveNumbers(base.rehab, base.resale, base.inputs, deal.purchasePrice).deal.profit, deal.profit);
});

test("analyze: the months follow the size of the work, by the person's own table", async () => {
  const r = rig({ numbers: mine((m) => ((m.months.cosmetic = 2), (m.months.ready = 4), (m.months.heavy = 8))) });
  const res = await r.analyze(HOUSE);
  const { deal } = res.body.report;
  const per = res.body.plan.rehab.likely / res.body.report.subject.sqft;
  const want = per <= 30 ? 2 : per <= 58 ? 4 : 8;
  assert.equal(deal.terms?.holdingMonths, want, `$${per.toFixed(1)} a square foot`);
  assert.equal(deal.lines?.hold.months, want);
});

test("analyze: a crew that works for less lowers the renovation, and the advisor opens on the same costs", async () => {
  const typical = await rig({ numbers: mine() }).analyze(HOUSE);
  const res = await rig({ numbers: mine((m) => (m.crew = 0.15)) }).analyze(HOUSE);
  const { deal } = res.body.report;
  assert.equal(deal.terms?.crew, 0.15);
  // The crew comes off the labor share of each job (the price list's, kept with the plan), never the materials: the
  // renovation falls by less than 15%.
  const labor = res.body.plan.items.filter((i) => i.costLikely > 0 && i.action !== "skip").reduce((s, i) => s + i.costLikely * (1 - 0.15 * (i.labor ?? 1)), 0);
  near(deal.terms!.rehab, labor, 0.01);
  assert.ok(deal.terms!.rehab > typical.body.report.deal.terms!.rehab * 0.85 && deal.terms!.rehab < typical.body.report.deal.terms!.rehab);
  near(deal.terms!.rehab, scopeCost(res.body.plan, { costs: [], crewPct: 0.15 }).rehab, 0.01);
  assert.ok(deal.profit > typical.body.report.deal.profit);
  // The plan itself keeps typical prices; the advisor reads the crew from the deal and starts on it.
  assert.equal(res.body.plan.rehab.likely, typical.body.plan.rehab.likely);
  const base = studioBase(res.body.report);
  assert.ok(base.editable);
  if (!base.editable) return;
  const adv = advisorBase(res.body.report, res.body.plan, base);
  assert.ok(adv.ok, adv.ok ? "" : adv.why);
  if (adv.ok) {
    assert.equal(adv.base.crew, 0.15);
    assert.equal(defaultAdvisor(adv.base).crewPct, 0.15);
  }
  // A crew that costs more raises it, on the labor share too.
  const dearer = await rig({ numbers: mine((m) => (m.crew = -0.1)) }).analyze(HOUSE);
  near(dearer.body.report.deal.terms!.rehab, scopeCost(dearer.body.plan, { costs: [], crewPct: -0.1 }).rehab, 0.01);
  assert.ok(dearer.body.report.deal.terms!.rehab > typical.body.report.deal.terms!.rehab && dearer.body.report.deal.terms!.rehab < typical.body.report.deal.terms!.rehab * 1.1);
});

test("analyze: a caller who sends the old rough terms gets the old model, whatever the person saved", async () => {
  const r = rig({ numbers: mine((m) => (m.crew = 0.15)) });
  const res = await r.analyze({ ...HOUSE, deal: { askingPrice: 640_000, financing: { rate: 0.12 } } });
  const { deal } = res.body.report;
  assert.equal(deal.lines, undefined);
  assert.equal(deal.terms?.money, undefined);
  assert.equal(deal.terms?.crew, undefined);
  assert.deepEqual(deal.terms?.financing, { rate: 0.12, ltc: 0.85, points: 0.02 });
  assert.equal(deal.terms?.rehab, res.body.plan.rehab.likely);
});

test("analyze: a route without the numbers works out the deal as it always did", async () => {
  const res = await rig({ numbers: null }).analyze(HOUSE);
  const { deal } = res.body.report;
  assert.equal(deal.lines, undefined);
  assert.deepEqual(deal.terms?.financing, DEFAULT_DEAL_TERMS.financing);
  assert.equal(deal.terms?.holdingMonths, DEFAULT_DEAL_TERMS.holdingMonths);
});

test("analyze: a person who saved nothing gets the typical numbers, marked as that (or the rough ones, by the switch)", async () => {
  const res = await rig({}).analyze(HOUSE);
  const { deal } = res.body.report;
  if (TYPICAL_FOR_EVERYONE) {
    assert.deepEqual(deal.terms?.money, TYPICAL_MONEY);
    assert.equal(deal.terms?.moneyFrom, "typical");
    assert.ok(deal.lines);
  } else {
    assert.equal(deal.lines, undefined);
  }
});

test("analyze on real records: the holding cost uses a twelfth of the house's own tax from the county record", async () => {
  const api = fakeRentcast([{ ...subjectRecord(), propertyTaxes: { "2024": { year: 2024, total: 5_100 }, "2025": { year: 2025, total: 6_589 }, bad: { year: 2031, total: -4 } } }, ...soldHomes(40)]);
  const r = rig({ numbers: mine(), rentcast: { key: "test-key", baseUrl: "https://api.test/v1", budget: { requests: 45, perPerson: 30, windowDays: 31 } }, rentcastFetch: api.fetch });
  const res = await r.analyze({ listing: { url: "", fetched: true, address: SUBJECT_ADDRESS, price: 250_000, beds: 3, baths: 2, sqft: 1_800, photos: [] }, photos: HOUSE.photos });
  assert.equal(res.status, 200);
  assert.equal(res.body.demo, false);
  const { deal } = res.body.report;
  assert.deepEqual([deal.terms?.house?.taxAnnual, deal.terms?.house?.taxYear, deal.terms?.house?.washington], [6_589, 2025, true]);
  assert.equal(deal.lines?.hold.taxFrom, "record");
  near(deal.lines!.hold.tax, 6_589 / 12);
  // A person's own monthly tax stands over the record's.
  const own = rig({ numbers: mine((m) => (m.hold.tax = 300)), rentcast: { key: "test-key", baseUrl: "https://api.test/v1", budget: { requests: 45, perPerson: 30, windowDays: 31 } }, rentcastFetch: api.fetch });
  const second = await own.analyze({ listing: { url: "", fetched: true, address: SUBJECT_ADDRESS, price: 250_000, beds: 3, baths: 2, sqft: 1_800, photos: [] }, photos: HOUSE.photos });
  assert.equal(second.body.report.deal.lines?.hold.taxFrom, "mine");
  assert.equal(second.body.report.deal.lines?.hold.tax, 300);
});

test("evaluate (Quick numbers): the person's numbers, a typed renovation as typed, the crew only on one priced from the condition", async () => {
  const person = mine((m) => ((m.crew = 0.2), (m.lender.rate = 0.09)));
  const r = rig({ numbers: person });
  const auto = await r.evaluate({ address: "demo", deal: { askingPrice: 610_000 } });
  assert.equal(auto.status, 200);
  const a = auto.body.report.deal;
  assert.ok(a.lines);
  assert.equal(a.terms?.money?.lender.rate, 0.09);
  assert.equal(a.terms?.crew, 0.2);
  near(a.terms!.rehab, auto.body.report.rehab.likely, 0.01);
  assert.ok(auto.body.report.riskFlags.some((f) => f.code === "REHAB_FROM_CONDITION"), "it still says the renovation was priced from the condition");
  // Against the same house at typical prices: a fifth less on the labor share of the list's repair for its condition,
  // never on the materials (2026-11-30).
  const plain = await rig({ numbers: mine() }).evaluate({ address: "demo", deal: { askingPrice: 610_000 } });
  const { RESEARCHED_LIST, rehabLaborFor } = await import("../engine/prices.ts");
  const subject = auto.body.report.subject;
  near(a.terms!.rehab, plain.body.report.deal.terms!.rehab * (1 - 0.2 * rehabLaborFor(RESEARCHED_LIST, subject)[subject.condition]), 0.01);
  assert.ok(a.terms!.rehab > plain.body.report.deal.terms!.rehab * 0.8);

  const typed = await r.evaluate({ address: "demo", deal: { askingPrice: 610_000, rehab: 120_000, targetProfit: 80_000, holdingMonths: 9 } });
  const t = typed.body.report.deal;
  assert.equal(t.terms?.rehab, 120_000);
  assert.equal(t.terms?.crew, undefined);
  assert.equal(t.terms?.targetProfit, 80_000);
  assert.equal(t.terms?.holdingMonths, 9);
  assert.ok(t.lines);
  // The months from the rule: on a renovation typed, the rule says so (its cost a square foot is not at typical
  // prices); on one priced from the condition, it does not.
  const typedRule = (await r.evaluate({ address: "demo", deal: { askingPrice: 610_000, rehab: 120_000 } })).body.report.deal.terms?.monthsRule;
  assert.equal(typedRule?.typed, true);
  assert.equal(a.terms?.monthsRule?.typed, undefined);
  assert.ok(a.terms?.monthsRule, "priced from the condition, the months came from the rule");
  // The old rough terms from an API caller: the old model.
  const rough = await r.evaluate({ address: "demo", deal: { askingPrice: 610_000, financing: { rate: 0.11, ltc: 0.85, points: 0.02 } } });
  assert.equal(rough.body.report.deal.lines, undefined);
});

test("a saved scenario keeps the itemised numbers the person changed, and the house's facts are the deal's own", async () => {
  const res = await rig({ numbers: mine() }).analyze(HOUSE);
  const report = res.body.report;
  const base = studioBase(report);
  assert.ok(base.editable);
  if (!base.editable) return;
  const changed = { ...base.inputs, money: { ...base.inputs.money!, lender: { ...base.inputs.money!.lender, rate: 0.13 } }, house: { washington: false, taxAnnual: 1 } };
  const kept = scenarioFor(report, { inputs: changed }, { demo: true, now: new Date("2026-11-11T00:00:00Z"), plan: res.body.plan });
  assert.ok(kept.ok, kept.ok ? "" : kept.error);
  if (!kept.ok || !kept.scenario) return assert.fail("the scenario was not kept");
  assert.equal(kept.scenario.inputs.money?.lender.rate, 0.13);
  assert.deepEqual(kept.scenario.inputs.house, report.deal.terms?.house, "what the browser sent as the house's facts was dropped");
  assert.ok(kept.scenario.snapshot.profit < report.deal.profit);
  // Numbers out of range are refused, as in My numbers.
  const wild = scenarioFor(report, { inputs: { ...base.inputs, money: { ...base.inputs.money!, lender: { ...base.inputs.money!.lender, rate: 5 } } } }, { demo: true, now: new Date(), plan: res.body.plan });
  assert.equal(wild.ok, false);
  // Inputs sent without the itemised numbers (an older screen): the deal's own stand, it is not worked out as a rough one.
  const { money: _left, ...bare } = { ...base.inputs, purchase: base.inputs.purchase - 10_000 };
  void _left;
  const older = scenarioFor(report, { inputs: bare }, { demo: true, now: new Date(), plan: res.body.plan });
  assert.ok(older.ok && older.scenario);
  if (older.ok && older.scenario) {
    assert.deepEqual(older.scenario.inputs.money, base.inputs.money);
    near(older.scenario.snapshot.profit, liveNumbers(base.rehab, base.resale, { ...base.inputs, purchase: base.inputs.purchase - 10_000 }).deal.profit);
  }
  // The analysis' own inputs: nothing to keep.
  const same = scenarioFor(report, { inputs: base.inputs }, { demo: true, now: new Date(), plan: res.body.plan });
  assert.ok(same.ok && same.scenario === null);
});

test("the deal finder screens each home with the person's numbers: hot means hot for this person", async () => {
  // Forty homes sold near $520,000; one for sale at $330,000 (warm with the rough numbers: some profit, short of the target).
  const records = [...soldHomes(40), record(502, { north: -0.1 })];
  const forSale = [listing(502, { asking: 330_000, north: -0.1 })];
  const settings: RentcastSettings = { key: "test-key", baseUrl: "https://api.test/v1", budget: { requests: 45, perPerson: 30, windowDays: 31 } };
  const make = (person: PersonNumbers | null) => {
    const api = fakeRentcast(records, forSale);
    const data = new MemoryDataStore();
    const now = () => TODAY;
    return createDealFinder({ rentcast: () => settings, store: data, now, fetcher: api.fetch, houseData: createHouseData({ rentcast: () => settings, store: data, now, fetcher: api.fetch }), ...(person ? { numbers: async () => person } : {}) });
  };
  const search: DealSearch = { zips: ["98000"], price: [200_000, 600_000], targetProfit: 60_000, repair: "medium", propertyType: "Single Family" };
  const home = async (person: PersonNumbers | null) => {
    const answer = await make(person).find(search, "ann");
    assert.equal(answer.homes.length, 1);
    return answer.homes[0].screen;
  };
  const rough = await home(null);
  const typical = await home(mine());
  const cash = await home(mine((m) => (m.pay = "cash")));
  const dear = await home(mine((m) => ((m.lender.rate = 0.25), (m.lender.points = 0.06), (m.sell.commission = 0.08))));
  const crew = await home(mine((m) => (m.crew = 0.3)));
  for (const s of [rough, typical, cash, dear, crew]) assert.equal(typeof s.profit, "number");
  // The same sold homes for everyone: only the money differs.
  assert.equal(typical.arv!.point, rough.arv!.point);
  assert.ok(cash.profit! > typical.profit!, "all cash leaves more than a loan");
  assert.ok(dear.profit! < typical.profit!, "a dear loan and dear agents leave less");
  assert.ok(crew.profit! > typical.profit! && crew.rehab.likely < typical.rehab.likely, "a cheaper crew leaves more");
  assert.ok(cash.maxOffer! > dear.maxOffer!);
  // A target the person holds as a share of the resale counts, where it is the greater.
  const share = await home(mine((m) => (m.target.share = 0.3)));
  assert.ok(share.maxOffer! < typical.maxOffer!);
  // The screen says the profit it held the home to, so the list's colour is decided on the same target as its heat.
  assert.equal(typical.target, 60_000);
  assert.ok(Math.abs(share.target! - 0.3 * share.arv!.point) < 0.01 && share.target! > 60_000);
  assert.equal(rough.target, 60_000);
});

test("the months follow the renovation scope, the same on a card, in the search for the best scope and once it is in use", async () => {
  const person = mine((m) => ((m.months.cosmetic = 2), (m.months.ready = 4), (m.months.heavy = 8)));
  const res = await rig({ numbers: person }).analyze(HOUSE);
  const report = res.body.report;
  const base = studioBase(report);
  assert.ok(base.editable);
  if (!base.editable) return;
  const adv = advisorBase(report, res.body.plan, base);
  assert.ok(adv.ok);
  if (!adv.ok) return;
  const own = base.inputs.months;
  const following = { ...base.inputs, follow: { months: own } };
  // The analysis' own scope keeps the analysis' months, and is the analysis' deal.
  const start = advisorLive(adv.base, following, defaultAdvisor(adv.base), report.deal.purchasePrice);
  assert.equal(start.inputs.months, own);
  assert.equal(followedWeight(adv.base, following, adv.base.advised), null);
  near(start.live.deal.profit, report.deal.profit);
  const cards = approaches(adv.base, following, adv.base.crew, report.deal.purchasePrice);
  for (const card of cards) {
    const state = applyWholeScope(adv.base, defaultAdvisor(adv.base), card.choices);
    const used = advisorLive(adv.base, following, state, report.deal.purchasePrice);
    // What the card says is what the scope gives once it is in use (on the card's own resale).
    near(used.live.deal.profit, card.live.deal.profit, 0.01);
    assert.equal(used.inputs.months, card.live.deal.terms?.holdingMonths);
    const weight = followedWeight(adv.base, following, card.choices);
    assert.equal(used.inputs.months, weight ? person.money.months[weight] : own, card.id);
    assert.equal(scopeInputs(adv.base, following, card.choices).months, used.inputs.months);
  }
  // Cosmetic and Premium are not the analysis' scope here, so they take their own kind's months.
  const cosmetic = approachChoices(adv.base, "cosmetic");
  const premium = approachChoices(adv.base, "premium");
  assert.ok(followedWeight(adv.base, following, cosmetic) !== null || followedWeight(adv.base, following, premium) !== null, "at least one approach is another scope");
  // The best scope is found and shown with its own months too.
  const best = highestProfit(adv.base, following, defaultAdvisor(adv.base), report.deal.purchasePrice);
  const bestUsed = advisorLive(adv.base, following, applyWholeScope(adv.base, defaultAdvisor(adv.base), best.choices), report.deal.purchasePrice);
  near(best.live.deal.profit, bestUsed.live.deal.profit, 0.01);
  for (const card of cards) assert.ok(best.live.deal.profit >= card.live.deal.profit - 0.01, `the best scope is at least as good as ${card.id}`);
  // Once the person has set the timeline themselves, nothing follows: every scope is worked out with their months.
  const fixed = { ...base.inputs, months: 11 };
  for (const card of approaches(adv.base, fixed, adv.base.crew)) assert.equal(card.live.deal.terms?.holdingMonths, 11);
  // A deal worked out with the six rough numbers never follows, whatever the screen asks.
  const rough = await rig({ numbers: null }).analyze(HOUSE);
  const rb = studioBase(rough.body.report);
  assert.ok(rb.editable);
  if (rb.editable) {
    const ra = advisorBase(rough.body.report, rough.body.plan, rb);
    assert.ok(ra.ok);
    if (ra.ok) for (const card of approaches(ra.base, { ...rb.inputs, follow: { months: rb.inputs.months } }, 0)) assert.equal(card.live.deal.terms?.holdingMonths, rb.inputs.months);
  }
});

test("whose numbers a deal shows is carried through: taken over, changed here, in the deal and in the export", async () => {
  // A deal worked out with the six rough numbers, then taken over to the person's own.
  const rough = await rig({ numbers: null }).analyze(HOUSE);
  const report = rough.body.report;
  const base = studioBase(report);
  assert.ok(base.editable);
  if (!base.editable) return;
  assert.equal(moneyWhose(base.inputs), null, "the rough numbers have no itemised lines");
  const person = mine((m) => (m.lender.rate = 0.09));
  const taken = withMoney(base.inputs, person.money, undefined, "mine");
  assert.equal(moneyWhose(taken), "mine");
  const live = liveNumbers(base.rehab, base.resale, taken, report.deal.purchasePrice);
  assert.equal(live.deal.terms?.moneyFrom, "mine", "the live deal's terms say whose numbers they are");
  const exportOf = (inputs: typeof taken, l: typeof live) =>
    buildDealExport({ title: "t", source: null, report, demo: true, demoKind: "analysis", untested: false, analysisEstimate: false, scenario: { inputs, live: l, shown: liveReport(report, l.deal, { demo: true }).deal, advisor: null }, exportedAt: new Date("2026-11-30T00:00:00Z") });
  const out = exportOf(taken, live);
  assert.equal(out.scenario?.numbers.numbers, "mine");
  assert.equal(out.analysis.numbers, null);
  assert.ok(out.marks.some((m) => /are the person's own \(My numbers\)/.test(m)), out.marks.join(" | "));
  // A line changed for this one deal: no longer the person's as a whole.
  const takenMoney = taken.money!;
  const { moneyFrom: _f, ...changedBare } = { ...taken, money: { ...takenMoney, lender: { ...takenMoney.lender, rate: 0.12 } } };
  void _f;
  const changedLive = liveNumbers(base.rehab, base.resale, changedBare, report.deal.purchasePrice);
  assert.equal(moneyWhose(changedBare), "deal");
  const changedOut = exportOf(changedBare, changedLive);
  assert.equal(changedOut.scenario?.numbers.numbers, "deal");
  assert.ok(changedOut.marks.some((m) => /as changed for this deal/.test(m)));
  // A deal worked out with the person's numbers says so in the analysis part too.
  const own = await rig({ numbers: person }).analyze(HOUSE);
  const ownOut = buildDealExport({ title: "t", source: null, report: own.body.report, demo: true, demoKind: "analysis", untested: false, analysisEstimate: false, scenario: null, exportedAt: new Date() });
  assert.equal(ownOut.analysis.numbers, "mine");
  // The partner's share is a flat field of its own (0 without one), so resale - total - share = profit in the file too.
  assert.equal(ownOut.analysis.partnerCut, own.body.report.deal.partnerCut ?? 0);
  const partnered = await rig({ numbers: mine((m) => ((m.pay = "partner"), (m.partnerShare = 0.5))) }).analyze(HOUSE);
  const partneredOut = buildDealExport({ title: "t", source: null, report: partnered.body.report, demo: true, demoKind: "analysis", untested: false, analysisEstimate: false, scenario: null, exportedAt: new Date() });
  if (partnered.body.report.deal.profit > 0) {
    // (The export's figures are null only on a result with no resale value yet: lib/engine/own-resale.ts.)
    const a = partneredOut.analysis;
    assert.ok(a.partnerCut !== null && a.resale !== null && a.totalProjectCost !== null && a.profit !== null);
    assert.ok(a.partnerCut! > 0);
    near(a.resale! - a.totalProjectCost! - a.partnerCut!, a.profit!);
  }
  // A saved scenario keeps the label it was sent with, and nothing else of it.
  const saved = scenarioFor(report, { inputs: taken }, { demo: true, now: new Date(), plan: rough.body.plan });
  assert.ok(saved.ok && saved.scenario);
  if (saved.ok && saved.scenario) assert.equal(saved.scenario.inputs.moneyFrom, "mine");
});

test("a Washington house is read as one when its address has no zip code, whatever the person's own setting", async () => {
  const listing = (address: string) => ({ listing: { url: "", fetched: true, address, price: 640_000, beds: 3, baths: 2, sqft: 1_840, photos: [] as string[] }, photos: HOUSE.photos });
  const outside = mine((m) => ((m.sell.washington = false), (m.sell.transferTax = 0)));
  // The re-check: a street line ending in a street's word that is also a state's code ("NE", "Ct") is not that state:
  // the record's address decides.
  for (const address of ["12345 NE 85th St, Kirkland, WA", "16404 SE 260th St, Covington WA", "12345 NE 85th St, Kirkland, Washington", "8512 20th Ave NE", "123 Maple Ct"]) {
    const res = await rig({ numbers: outside }).analyze(listing(address));
    assert.equal(res.status, 200, address);
    const lines = res.body.report.deal.lines!;
    assert.equal(lines.sell.excise.washington, true, address);
    assert.ok(lines.sell.excise.state > 0, `${address}: the state's excise tax is counted`);
  }
  // A house in another state, though its house number looks like a Washington zip code, and the person flips in Washington.
  const oregon = await rig({ numbers: mine() }).analyze(listing("98101 Main St, Portland, OR"));
  assert.equal(oregon.body.report.deal.lines!.sell.excise.washington, false);
});

test("the months a result says came from the rule, and a partner's share after the costs, in the analysis", async () => {
  const res = await rig({ numbers: mine((m) => ((m.pay = "partner"), (m.partnerShare = 0.5))) }).analyze(HOUSE);
  const { deal, narrative } = res.body.report;
  assert.ok(deal.terms?.monthsRule, "the months came from the rule and the terms say so");
  assert.equal(deal.terms!.holdingMonths, (mine().money.months as Record<string, number>)[deal.terms!.monthsRule!.weight]);
  if (deal.profit > 0) {
    assert.ok(deal.partnerCut! > 0);
    near(deal.profit, deal.arv - deal.totalCost - deal.partnerCut!);
    const sum = narrative.find((l) => l.startsWith("Deal: "))!;
    const parts = [...sum.split(" = ")[0].matchAll(/\$([\d,]+)/g)].map((m) => Number(m[1].replace(/,/g, "")));
    const total = Number(/= \$([\d,]+) all-in/.exec(sum)![1].replace(/,/g, ""));
    assert.equal(parts.reduce((a, b) => a + b, 0), total, `the parts add up to the total, to the dollar: ${sum}`);
    assert.match(sum, /The partner's 50% of what is left, \$[\d,]+, comes off after the costs\./);
  }
});

test("the price list and the save (#25): a result priced from the list with My numbers' crew holds together, its seal covers the terms, and a scope with a person's count is worked again on the server", async () => {
  const { dealHoldsTogether, reportToStore } = await import("../deals.ts");
  const { resultDigest, resultSealed, sealResult } = await import("./result-seal.ts");
  const { cleanAdvisor } = await import("../engine/advisor.ts");
  const res = await rig({ numbers: mine((m) => (m.crew = 0.15)) }).analyze(HOUSE);
  const report = res.body.report as Report;
  const plan = res.body.plan as RenovationPlan;
  assert.ok(plan.basis?.prices, "the plan is priced from the list");
  assert.equal(report.deal.terms?.crew, 0.15);
  // The deal is the engine's own for its resale, price and terms: it holds together, and is stored as it is.
  assert.ok(dealHoldsTogether(report.deal));
  assert.ok(reportToStore(report, { real: true, sealed: true }).ok);
  // The seal covers the terms: the renovation (priced from the list, the crew on its labor) and the crew it carries.
  const key = "k".repeat(43);
  const seal = sealResult(key, "user_1", report)!;
  assert.ok(resultSealed([key], "user_1", report, seal));
  const withTerms = (t: Partial<NonNullable<Report["deal"]["terms"]>>): Report => ({ ...report, deal: { ...report.deal, terms: { ...report.deal.terms!, ...t } } });
  assert.notEqual(resultDigest(withTerms({ rehab: report.deal.terms!.rehab + 1 })), resultDigest(report));
  assert.equal(resultSealed([key], "user_1", withTerms({ rehab: report.deal.terms!.rehab + 1 }), seal), false);
  assert.equal(resultSealed([key], "user_1", withTerms({ crew: 0 }), seal), false);
  // A scope with the person's own count (eight new windows), saved: worked out again on the server from the deal's own
  // kept prices, to the cent of what the browser shows.
  const base = studioBase(report);
  assert.ok(base.editable);
  if (!base.editable) return;
  const ab = advisorBase(report, plan, base);
  assert.ok(ab.ok, ab.ok ? "" : ab.why);
  if (!ab.ok) return;
  const choices = { ...ab.base.advised, windows: "replace" as const };
  const counts = [{ key: "windows" as const, unit: "window" as const, qty: 8 }];
  const sent = { choices: Object.entries(choices).map(([k, option]) => ({ key: k, option })), costs: [], crewPct: 0.15, counts, resale: { basis: "analysis", value: 0 }, reviewOpen: false };
  const kept = scenarioFor(report, { inputs: base.inputs, advisor: sent }, { demo: false, now: new Date(), plan });
  assert.ok(kept.ok && kept.scenario, kept.ok ? "" : kept.error);
  if (!kept.ok || !kept.scenario) return;
  assert.deepEqual(kept.scenario.advisor?.counts, counts);
  const state = cleanAdvisor(ab.base, { ...defaultAdvisor(ab.base), choices, counts, crewPct: 0.15 });
  const browser = advisorLive(ab.base, base.inputs, state, report.deal.purchasePrice);
  near(kept.scenario.snapshot.rehab!, browser.cost.rehab);
  near(kept.scenario.snapshot.profit, browser.live.deal.profit);
  const windows = browser.cost.lines.find((l) => l.key === "windows")!;
  near(windows.listed, 8 * plan.basis!.prices!.windows.replace.price);
  // The crew on the count's labor share only.
  near(windows.standard, windows.listed * (1 - 0.15 * plan.basis!.prices!.windows.replace.labor));
});

test("Quick numbers and the finder: My numbers' crew moves the labor share of the list's repair, never the whole of it", async () => {
  const { RESEARCHED_LIST, rehabLaborFor, rehabPerSqftFor, repairLabor, priceHouse } = await import("../engine/prices.ts");
  const { evaluate, DEFAULT_MARKET_CONFIG } = await import("../engine/index.ts");
  const { screenListing } = await import("../engine/screen.ts");
  const { RELAXATION_TIERS } = await import("../engine/comps.ts");
  const { generateMarketData } = await import("../engine/synthetic.ts");
  const { subject, sales } = generateMarketData({ seed: 11, asOf: "2026-09-01" });
  const labor = rehabLaborFor(RESEARCHED_LIST, subject);
  assert.ok(labor.dated > 0.3 && labor.dated < 0.8, `a medium repair's labor share: ${labor.dated}`);
  near(labor.dated, repairLabor("dated", priceHouse(RESEARCHED_LIST, subject)), 1e-9);
  const config = { ...DEFAULT_MARKET_CONFIG, rehabPerSqft: rehabPerSqftFor(RESEARCHED_LIST, subject), rehabLabor: labor };
  const at = (crew: number) => evaluate({ subject, sales, asOf: "2026-09-01", config, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 400_000, crew } }).deal.terms!.rehab;
  near(at(0.2), at(0) * (1 - 0.2 * labor[subject.condition]), 0.01);
  near(at(-0.1), at(0) * (1 + 0.1 * labor[subject.condition]), 0.01);
  // Without the list's shares (a repair not priced from the list) the crew moves the whole repair, as before.
  const before = evaluate({ subject, sales, asOf: "2026-09-01", config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 400_000, crew: 0.2 } }).deal.terms!.rehab;
  const typical = evaluate({ subject, sales, asOf: "2026-09-01", config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 400_000 } }).deal.terms!.rehab;
  near(before, typical * 0.8, 0.01);
  // The finder's first look: the same rule.
  const screen = (crew: number) => screenListing({ subject, askingPrice: 400_000, sales, asOf: "2026-09-01", config, tiers: RELAXATION_TIERS, terms: DEFAULT_DEAL_TERMS, crew }).rehab.likely;
  near(screen(0.2), screen(0) * (1 - 0.2 * labor[subject.condition]), 0.01);
});

test("the review of 2026-12-01: a house that does not say its state follows the person's current state, and a save keeps the figures it was last kept with", async () => {
  const { evaluateDeal } = await import("../engine/deal.ts");
  const { stateCostsFor } = await import("../engine/states.ts");
  const inState = (code: string) => mine((m) => ((m.sell.state = code), (m.sell.washington = false))).money;
  const res = await rig({ numbers: mine() }).analyze(HOUSE);
  const report = res.body.report;
  // The same deal as it would have been kept for a house that says nothing of its state, analysed while the person flipped in New York.
  const unknown = { asOf: report.asOf, stateCosts: stateCostsFor("NY", "mine") };
  const worked = evaluateDeal(report.deal.arv, { ...report.deal.terms!, askingPrice: report.deal.purchasePrice, money: inState("NY"), house: unknown });
  const elsewhere: Report = { ...report, deal: { ...report.deal, ...worked } };
  const base = studioBase(elsewhere);
  assert.ok(base.editable, JSON.stringify(base));
  if (!base.editable) return;
  assert.equal(base.inputs.house?.stateCosts?.code, "NY");
  // "Work it again with my current numbers", the person now flipping in Ohio: the server follows, whatever house is sent.
  const sent = { ...base.inputs, money: inState("OH"), moneyFrom: "mine" as const, house: { state: "TX" } };
  const first = scenarioFor(elsewhere, { inputs: sent }, { demo: true, now: new Date("2026-12-01T00:00:00Z"), plan: res.body.plan });
  assert.ok(first.ok && first.scenario, first.ok ? "" : first.error);
  if (!first.ok || !first.scenario) return;
  const kept = first.scenario.inputs.house!;
  assert.equal(kept.state, undefined, "what the browser sent as the house's facts was dropped");
  assert.equal(kept.stateCosts?.code, "OH");
  assert.equal(kept.stateCosts?.from, "mine");
  near(first.scenario.snapshot.profit, liveNumbers(base.rehab, base.resale, withMoney(base.inputs, inState("OH"))).deal.profit);
  // Saved again: the figures it was kept with stand (marked here with an insurance figure no table has), not today's.
  const marked = { ...kept, stateCosts: { ...kept.stateCosts!, insurance: { ...kept.stateCosts!.insurance!, monthly: 987 } } };
  const again = scenarioFor(elsewhere, { inputs: { ...sent, purchase: sent.purchase - 5_000 } }, { demo: true, now: new Date("2026-12-02T00:00:00Z"), plan: res.body.plan, keptHouse: marked });
  assert.ok(again.ok && again.scenario);
  if (again.ok && again.scenario) assert.equal(again.scenario.inputs.house?.stateCosts?.insurance?.monthly, 987);
  // Unless the person has changed state since: then that state's, as the tables have it now.
  const moved = scenarioFor(elsewhere, { inputs: { ...sent, money: inState("TX") } }, { demo: true, now: new Date(), plan: res.body.plan, keptHouse: marked });
  assert.ok(moved.ok && moved.scenario);
  if (moved.ok && moved.scenario) assert.equal(moved.scenario.inputs.house?.stateCosts?.code, "TX");
  // A house that says its own state is never moved: neither by what was kept nor by the person's state.
  const own = studioBase(report);
  assert.ok(own.editable);
  if (!own.editable) return;
  const fixed = scenarioFor(report, { inputs: { ...own.inputs, money: inState("OH"), purchase: own.inputs.purchase - 5_000 } }, { demo: true, now: new Date(), plan: res.body.plan, keptHouse: marked });
  assert.ok(fixed.ok && fixed.scenario);
  if (fixed.ok && fixed.scenario) assert.deepEqual(fixed.scenario.inputs.house, report.deal.terms?.house);
});

test("analyze: a home sent with its search's profit target (the audit of 2026-12-02, RF-01) is held to it, and to nothing else of the search: the rest is the person's own numbers", async () => {
  const person = mine((m) => ((m.lender.rate = 0.09), (m.target.dollars = 60_000), (m.reserve = 0.1)));
  // As the page sends a home opened from a $45,000 setup in Find deals: the asking price and that target.
  const fromSetup = await rig({ numbers: person }).analyze({ ...HOUSE, deal: { askingPrice: 640_000, targetProfit: 45_000 } });
  const own = await rig({ numbers: person }).analyze(HOUSE);
  assert.deepEqual([fromSetup.status, own.status], [200, 200]);
  const [a, b] = [fromSetup.body.report.deal, own.body.report.deal];
  assert.deepEqual([a.targetProfit, a.terms?.targetProfit, b.targetProfit, b.terms?.targetProfit], [45_000, 45_000, 60_000, 60_000]);
  // Still worked out from the person's own numbers, line by line: only the target differs, so the profit is the same
  // and the most to pay is higher by what a lower target leaves room for.
  assert.deepEqual([a.terms?.moneyFrom, a.terms?.money, a.terms?.hiddenRiskReserve], ["mine", person.money, 0.1]);
  near(a.profit, b.profit);
  assert.ok(a.maxAllowableOffer > b.maxAllowableOffer);
});
