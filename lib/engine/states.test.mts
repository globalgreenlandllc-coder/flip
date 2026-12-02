/**
 * Every state (2026-12-01): where a house is, what its state changes in the money (the tax on the sale and on the
 * purchase, insurance, the property tax where there is no record, who pays the owner's title policy), renovation
 * prices by area, and above all that a Washington house and every deal saved before work out exactly as they did.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { TYPICAL_INSURANCE, TYPICAL_MONEY, clampMoney, moneyCosts, solveOffer, isWashingtonZip, type HouseMoney, type MoneyTerms } from "./money";
import { RESEARCHED_LIST, priceHouse } from "./prices";
import {
  STATE_CODES,
  STATE_TABLES,
  areaByCode,
  areaFor,
  readStateCosts,
  scheduleTax,
  stateCostsFor,
  stateOf,
  stateOfPlace,
  stateOfZip,
  timeZoneOfState,
  type StateTables,
} from "./states";
import { houseMoney } from "../numbers/terms";
import { readMoney } from "../numbers/schema";

const near = (a: number, b: number, eps = 0.005) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);
const T = TYPICAL_MONEY;
const money = (over: (m: MoneyTerms) => void = () => {}): MoneyTerms => {
  const m = structuredClone(T);
  over(m);
  return m;
};
/** A new deal's house in a state, as an analysis keeps it. */
const houseIn = (code: string, extra: HouseMoney = {}): HouseMoney => ({ state: code, washington: code === "WA", stateCosts: stateCostsFor(code, "house"), asOf: "2026-12-01", ...extra });

test("where a house is: a state's code or name where a city part ends, else a ZIP code by its prefix", () => {
  assert.equal(stateOfPlace("123 Main St, Columbus, OH 43215"), "OH");
  assert.equal(stateOfPlace("123 Main St, Austin, Texas"), "TX");
  assert.equal(stateOfPlace("1 Main St, Albany, New York 12207"), "NY");
  assert.equal(stateOfPlace("1600 Pennsylvania Ave NW, Washington, DC 20500"), "DC");
  assert.equal(stateOfPlace("43215"), "OH");
  assert.equal(stateOfPlace("10007"), "NY");
  assert.equal(stateOfPlace("78205"), "TX");
  assert.equal(stateOfPlace("98103"), "WA");
  assert.equal(stateOfPlace("99501"), "AK");
  assert.equal(stateOfPlace("00901"), undefined, "Puerto Rico is no state of the fifty-one");
  assert.equal(stateOfPlace("1 Calle Luna, San Juan, PR 00901"), undefined);
  assert.equal(stateOfPlace("8512 20th Ave NE"), undefined, "a street's NE is not Nebraska");
  assert.equal(stateOfPlace("12345 Washington St"), undefined);
  assert.equal(stateOfPlace(null), undefined);
  // Washington's ZIP codes only from 98001 to 99403, as money.ts has always read them: the two never disagree.
  assert.equal(stateOfPlace("98000"), undefined);
  assert.equal(isWashingtonZip("98000"), false);
  // The first place that says for certain decides.
  assert.equal(stateOf("zip not on record", "1 Main St, Dallas, TX 75201", "98103"), "TX");
  // Every prefix run lands on a state, and the runs' edges are right.
  for (const [zip, code] of [["01001", "MA"], ["02801", "RI"], ["03031", "NH"], ["05501", "MA"], ["06001", "CT"], ["07001", "NJ"], ["15001", "PA"], ["19701", "DE"], ["20001", "DC"], ["20101", "VA"], ["20601", "MD"], ["24701", "WV"], ["27006", "NC"], ["29001", "SC"], ["30002", "GA"], ["32003", "FL"], ["35004", "AL"], ["37010", "TN"], ["38601", "MS"], ["39813", "GA"], ["40003", "KY"], ["43001", "OH"], ["46001", "IN"], ["48001", "MI"], ["50001", "IA"], ["53001", "WI"], ["55001", "MN"], ["57001", "SD"], ["58001", "ND"], ["59001", "MT"], ["60001", "IL"], ["63001", "MO"], ["66002", "KS"], ["68001", "NE"], ["70001", "LA"], ["71601", "AR"], ["73001", "OK"], ["73301", "TX"], ["75001", "TX"], ["80001", "CO"], ["82001", "WY"], ["83201", "ID"], ["84001", "UT"], ["85001", "AZ"], ["87001", "NM"], ["88510", "TX"], ["88901", "NV"], ["90001", "CA"], ["96701", "HI"], ["97001", "OR"], ["99501", "AK"]] as const) {
    assert.equal(stateOfZip(zip), code, zip);
  }
  assert.equal(timeZoneOfState("NY"), "America/New_York");
  assert.equal(timeZoneOfState(undefined), "America/Los_Angeles");
});

test("the tables: every state but Washington has its tax on a sale, insurance, a tax rate and a title custom, each with its source", () => {
  assert.equal(STATE_CODES.length, 51);
  for (const c of STATE_CODES) {
    if (c !== "WA") assert.ok(STATE_TABLES.transfer[c], `${c} transfer`);
    assert.ok(STATE_TABLES.insurance[c]?.source && STATE_TABLES.insurance[c]!.annual > 0, `${c} insurance`);
    assert.ok(STATE_TABLES.taxRate[c]?.source, `${c} tax rate`);
    assert.ok(STATE_TABLES.title[c]?.source, `${c} title`);
  }
  assert.equal(STATE_TABLES.transfer.WA, undefined, "Washington keeps its own dated tables");
  // No area factors yet: the Army Corps table has not been read.
  assert.equal(STATE_TABLES.area.seattle, null);
  assert.deepEqual(STATE_TABLES.area.states, {});
});

test("Washington: a new deal works out to the cent as the same deal did before every state", () => {
  for (const [p, resale, rehab, months] of [[400_000, 650_000, 60_000, 5], [900_000, 1_600_000, 150_000, 7], [250_000, 400_000, 20_000, 3]] as const) {
    const before = moneyCosts(p, resale, rehab, months, T, { washington: true, asOf: "2026-12-01", taxAnnual: 4_800 }, { reserve: 0.12 });
    const now = moneyCosts(p, resale, rehab, months, T, houseIn("WA", { taxAnnual: 4_800 }), { reserve: 0.12 });
    assert.deepEqual({ ...now.sell, excise: { ...now.sell.excise } }, { ...before.sell, excise: { ...before.sell.excise } });
    assert.equal(now.profit, before.profit);
    assert.equal(now.buy.total, before.buy.total);
    assert.equal(now.hold.total, before.hold.total);
    assert.equal(now.sell.excise.kind, "wa");
    assert.equal(now.buy.transfer.amount, 0);
    assert.equal(now.buy.ownerTitle, 0);
    assert.equal(now.hold.insurance, 150);
    // No record: the typical 1% stands in Washington.
    const noRecord = moneyCosts(p, resale, rehab, months, T, houseIn("WA"));
    near(noRecord.hold.tax, (0.01 * p) / 12);
  }
});

test("a document saved before every state opens as it meant then, and works out the same", () => {
  // Saved by an older version: no state, the typical figures the setup filled in as numbers.
  const old = { ...structuredClone(T) } as unknown as Record<string, Record<string, unknown>>;
  delete old.sell.state;
  delete old.buy.transferTax;
  old.sell.transferTax = 0;
  old.hold.insurance = 150;
  old.hold.taxShare = 0.01;
  const read = clampMoney(old);
  assert.equal(read.sell.state, "WA");
  assert.equal(read.sell.transferTax, null);
  assert.equal(read.hold.insurance, null);
  assert.equal(read.hold.taxShare, null);
  assert.equal(read.buy.transferTax, null);
  // "Another state" with the person's own figures: theirs stay.
  const other = structuredClone(old);
  other.sell.washington = false;
  other.sell.transferTax = 0.015;
  other.hold.insurance = 175;
  other.hold.taxShare = 0.012;
  const theirs = clampMoney(other);
  assert.equal(theirs.sell.state, null);
  assert.equal(theirs.sell.washington, false);
  assert.equal(theirs.sell.transferTax, 0.015);
  assert.equal(theirs.hold.insurance, 175);
  assert.equal(theirs.hold.taxShare, 0.012);
  // A deal saved before (its house has no state of its own) works out with the old formula, line for line.
  const saved = moneyCosts(300_000, 500_000, 40_000, 5, theirs, { washington: false, asOf: "2026-11-20" });
  near(saved.sell.excise.state, 0.015 * 500_000);
  near(saved.hold.insurance, 175);
  near(saved.hold.tax, (0.012 * 300_000) / 12);
  assert.equal(saved.buy.transfer.amount, 0);
  assert.equal(saved.buy.ownerTitle, 0);
  const plain = clampMoney({ ...old, sell: { ...old.sell, washington: false } });
  const zero = moneyCosts(300_000, 500_000, 40_000, 5, plain, { washington: false });
  assert.equal(zero.sell.excise.state, 0);
  near(zero.hold.insurance, TYPICAL_INSURANCE);
  near(zero.hold.tax, (0.01 * 300_000) / 12);
  // The server reads a page's old document the same way.
  const sent = readMoney(old);
  assert.ok(sent.ok);
  if (sent.ok) assert.equal(sent.money.hold.insurance, null);
});

test("the tax on the sale and on the purchase, by each state's table and custom", () => {
  const at = (code: string, purchase: number, resale: number, m: MoneyTerms = T) => moneyCosts(purchase, resale, 30_000, 5, m, houseIn(code));
  // The seller's: Ohio 0.10%.
  const oh = at("OH", 200_000, 300_000);
  assert.equal(oh.sell.excise.kind, "table");
  near(oh.sell.excise.state, 300);
  assert.equal(oh.sell.excise.verified, "secondary");
  assert.equal(oh.buy.transfer.amount, 0);
  // New York: the seller's 0.4% (official), the buyer's mansion tax from $1M.
  near(at("NY", 900_000, 1_300_000).sell.excise.state, 5_200);
  assert.equal(at("NY", 900_000, 1_300_000).buy.transfer.amount, 0);
  near(at("NY", 1_000_000, 1_300_000).buy.transfer.amount, 10_000);
  assert.equal(at("NY", 1_000_000, 1_300_000).buy.transfer.name, "mansion tax");
  // Split: Delaware's 4% half on each side, Pennsylvania's 2%.
  near(at("DE", 300_000, 400_000).sell.excise.state, 8_000);
  near(at("DE", 300_000, 400_000).buy.transfer.amount, 6_000);
  near(at("PA", 300_000, 400_000).sell.excise.state, 4_000);
  near(at("PA", 300_000, 400_000).buy.transfer.amount, 3_000);
  // New Hampshire: 0.75% from each.
  near(at("NH", 300_000, 400_000).sell.excise.state, 3_000);
  near(at("NH", 300_000, 400_000).buy.transfer.amount, 2_250);
  // The buyer's: Tennessee and Vermont pay nothing on the sale.
  assert.equal(at("TN", 300_000, 400_000).sell.excise.state, 0);
  near(at("TN", 300_000, 400_000).buy.transfer.amount, 1_110);
  near(at("VT", 300_000, 400_000).buy.transfer.amount, 10_860);
  // Connecticut's bands, each rate on its part.
  near(at("CT", 500_000, 1_000_000).sell.excise.state, 800_000 * 0.0075 + 200_000 * 0.0125);
  near(at("CT", 500_000, 3_000_000).sell.excise.state, 6_000 + 1_700_000 * 0.0125 + 500_000 * 0.0225);
  // The District: one rate on the whole price, by the price.
  near(at("DC", 300_000, 399_999).sell.excise.state, 399_999 * 0.011);
  near(at("DC", 300_000, 400_000).sell.excise.state, 400_000 * 0.0145);
  near(at("DC", 300_000, 400_000).buy.transfer.amount, 300_000 * 0.011);
  // Hawaii: up to $2M; past it the person's own rate, and none without one.
  near(at("HI", 300_000, 500_000).sell.excise.state, 500);
  near(at("HI", 300_000, 700_000).sell.excise.state, 1_400);
  near(at("HI", 300_000, 1_500_000).sell.excise.state, 4_500);
  assert.equal(at("HI", 300_000, 2_000_000).sell.excise.kind, "over");
  assert.equal(at("HI", 300_000, 2_000_000).sell.excise.state, 0);
  near(at("HI", 300_000, 2_000_000, money((m) => (m.sell.transferTax = 0.004))).sell.excise.state, 8_000);
  // New Jersey: 0.80%, and 1.80% above $1M to $2M (that included); past it, no table.
  near(at("NJ", 300_000, 1_000_000).sell.excise.state, 8_000);
  near(at("NJ", 300_000, 1_500_000).sell.excise.state, 27_000);
  near(at("NJ", 300_000, 2_000_000).sell.excise.state, 36_000);
  assert.equal(at("NJ", 300_000, 2_000_001).sell.excise.kind, "over");
  // No tax: Texas.
  const tx = at("TX", 200_000, 300_000);
  assert.equal(tx.sell.excise.kind, "table");
  assert.equal(tx.sell.excise.custom, "none");
  assert.equal(tx.sell.excise.state, 0);
  // Custom varies (the sources disagree): counted in full on the seller's side.
  near(at("FL", 200_000, 300_000).sell.excise.state, 2_100);
  assert.equal(at("FL", 200_000, 300_000).sell.excise.custom, "varies");
  // The person's own rate always wins, on both sides.
  const own = money((m) => ((m.sell.transferTax = 0.02), (m.buy.transferTax = 0.01)));
  const ny = at("NY", 1_200_000, 1_500_000, own);
  assert.equal(ny.sell.excise.kind, "mine");
  near(ny.sell.excise.state, 30_000);
  near(ny.buy.transfer.amount, 12_000);
  // In Washington the own rates do nothing (its own tables), as before.
  const wa = moneyCosts(400_000, 650_000, 30_000, 5, own, houseIn("WA"));
  assert.equal(wa.sell.excise.kind, "wa");
  assert.equal(wa.buy.transfer.amount, 0);
});

test("insurance and the property tax where the record gives none, by the state; the person's own always win", () => {
  const oh = moneyCosts(200_000, 300_000, 30_000, 5, T, houseIn("OH"));
  assert.equal(oh.hold.insurance, Math.round((150 * 2109) / 1766));
  assert.equal(oh.hold.insuranceFrom, "state");
  assert.match(oh.hold.insuranceSource, /Insurance\.com/);
  near(oh.hold.tax, (0.0123 * 200_000) / 12);
  assert.equal(oh.hold.taxFrom, "state");
  // The record's tax is the house's own.
  assert.equal(moneyCosts(200_000, 300_000, 30_000, 5, T, houseIn("OH", { taxAnnual: 3_600 })).hold.tax, 300);
  const theirs = moneyCosts(200_000, 300_000, 30_000, 5, money((m) => ((m.hold.insurance = 99), (m.hold.taxShare = 0.02))), houseIn("OH"));
  assert.equal(theirs.hold.insurance, 99);
  assert.equal(theirs.hold.insuranceFrom, "mine");
  near(theirs.hold.tax, (0.02 * 200_000) / 12);
  assert.equal(theirs.hold.taxFrom, "share");
  assert.equal(stateCostsFor("FL")!.insurance!.monthly, Math.round((150 * 8471) / 1766));
});

test("the owner's title policy follows the state's custom: the seller's, the buyer's, half each, or the seller's where it varies", () => {
  const at = (code: string) => moneyCosts(300_000, 500_000, 30_000, 5, T, houseIn(code));
  const ny = at("NY");
  assert.equal(ny.sell.title, 0);
  assert.equal(ny.sell.titlePayer, "buyer");
  near(ny.buy.ownerTitle, 0.004 * 300_000);
  const ne = at("NE");
  near(ne.sell.title, (0.004 * 500_000) / 2);
  near(ne.buy.ownerTitle, (0.004 * 300_000) / 2);
  const oh = at("OH");
  near(oh.sell.title, 0.004 * 500_000);
  assert.equal(oh.sell.titleVaries, true);
  assert.equal(oh.buy.ownerTitle, 0);
  const tx = at("TX");
  near(tx.sell.title, 0.004 * 500_000);
  assert.equal(tx.sell.titleVaries, false);
});

test("the most to offer still makes exactly the target where a purchase tax jumps at a price (New York's mansion tax)", () => {
  const house = houseIn("NY");
  const offer = solveOffer(1_500_000, 100_000, 5, T, house, 60_000);
  const at = moneyCosts(offer, 1_500_000, 100_000, 5, T, house).profit;
  assert.ok(at >= 60_000 - 0.01, `${at}`);
  assert.ok(moneyCosts(offer + 1, 1_500_000, 100_000, 5, T, house).profit < 60_000);
});

test("a deal's state figures survive being saved as JSON and read back; anything else is dropped", () => {
  const ct = stateCostsFor("CT")!;
  const back = readStateCosts(JSON.parse(JSON.stringify(ct)));
  assert.deepEqual(back, ct);
  const deal = moneyCosts(500_000, 3_000_000, 50_000, 5, T, { state: "CT", stateCosts: back });
  near(deal.sell.excise.state, 6_000 + 1_700_000 * 0.0125 + 500_000 * 0.0225);
  assert.equal(readStateCosts({ code: "XX", from: "house" }), undefined);
  assert.equal(readStateCosts({ code: "OH", from: "house", transfer: { name: "x", custom: "seller", sell: { schedule: { mode: "whole", brackets: [{ from: 0, rate: 0.5 }] }, share: 1, verified: "secondary" }, source: "s", asOf: "2026-12-01" } })?.transfer, undefined, "a rate out of range is not taken");
  assert.equal(scheduleTax(0, { mode: "whole", brackets: [{ from: 0, rate: 0.01 }] }), 0);
});

test("a new deal's house: its state and the state's figures, or the person's state where the house does not say", () => {
  const h = houseMoney({ places: ["123 Main St, Columbus, OH 43215"], asOf: "2026-12-01" }, "WA");
  assert.equal(h.state, "OH");
  assert.equal(h.washington, false);
  assert.equal(h.stateCosts?.code, "OH");
  assert.equal(h.stateCosts?.from, "house");
  const unknown = houseMoney({ places: ["zip not on record"], asOf: "2026-12-01" }, "NY");
  assert.equal(unknown.state, undefined);
  assert.equal(unknown.stateCosts?.code, "NY");
  assert.equal(unknown.stateCosts?.from, "mine");
  const wa = houseMoney({ places: ["4803 College Ave, Everett, WA 98203"], asOf: "2026-12-01" });
  assert.equal(wa.state, "WA");
  assert.equal(wa.washington, true);
  assert.deepEqual(wa.stateCosts, { code: "WA", from: "house" });
});

test("renovation prices by area: none yet, so every house keeps the list's prices; with a factor, the list's prices times it", () => {
  assert.equal(areaFor({ zip: "43215" }), null);
  assert.equal(areaFor({ zip: "98103" }), null);
  const fixture: StateTables = { ...STATE_TABLES, area: { seattle: { factor: 1.2, source: "fixture", asOf: "2026-12-01" }, states: { OH: { factor: 0.96, source: "fixture", asOf: "2026-12-01" } }, places: [{ name: "Columbus, OH", state: "OH", zip3: ["432"], factor: 1.02, source: "fixture", asOf: "2026-12-01" }] } };
  const oh = areaFor({ zip: "44101" }, fixture)!;
  assert.equal(oh.code, "OH");
  assert.equal(oh.multiplier, 0.8);
  const columbus = areaFor({ zip: "43215" }, fixture)!;
  assert.equal(columbus.code, "OH:432");
  assert.equal(columbus.multiplier, 0.85);
  assert.equal(areaFor({ zip: "98103" }, fixture), null, "Seattle–Tacoma: the list's own prices");
  assert.equal(areaFor({ state: "TX" }, fixture), null, "no factor for the state: the list's own prices");
  assert.deepEqual(areaByCode("OH:432", fixture), columbus);
  const facts = { sqft: 1_800, baths: 2, yearBuilt: 1975 };
  const plain = priceHouse(RESEARCHED_LIST, facts, "44101");
  const priced = priceHouse(RESEARCHED_LIST, facts, "44101", { area: oh });
  near(priced.prices.kitchen.replace.likely, plain.prices.kitchen.replace.likely * 0.8, 0.01);
  assert.equal(priced.list.area?.code, "OH");
  assert.equal(plain.list.area, undefined);
  assert.equal(plain.list.inRegion, false);
  // Seattle–Tacoma: nothing changes at all.
  assert.deepEqual(priceHouse(RESEARCHED_LIST, facts, "98103", { area: null }), priceHouse(RESEARCHED_LIST, facts, "98103"));
});

test("a real deal saved on 2026-11-30 (Washington, the typical numbers as an older version stored them) works out to the cent as saved", async () => {
  const { readFileSync } = await import("node:fs");
  const { studioBase, dealInputs } = await import("./studio");
  const { evaluateDeal } = await import("./deal");
  const saved = JSON.parse(readFileSync(new URL("./old-deal-2026-11-30.fixture.json", import.meta.url), "utf8"));
  assert.equal(saved.deal.terms.money.sell.state, undefined, "stored before every state");
  const base = studioBase(saved);
  assert.ok(base.editable, JSON.stringify(base));
  if (!base.editable) return;
  const again = evaluateDeal(saved.deal.arv, dealInputs(base.rehab, base.inputs));
  near(again.profit, saved.deal.profit, 1e-6);
  near(again.maxAllowableOffer, saved.deal.maxAllowableOffer, 1e-6);
  near(again.closingSell, saved.deal.closingSell, 1e-6);
  near(again.holdingCost, saved.deal.holdingCost, 1e-6);
});
