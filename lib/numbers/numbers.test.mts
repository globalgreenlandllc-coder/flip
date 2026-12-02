/**
 * "My numbers" outside the engine: what the server accepts as a person's numbers, whose they are, what a stored
 * document opens as, and which terms a new deal gets (the person's, the typical ones, or the old rough ones a caller
 * of the API still sends).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { TYPICAL_FOR_EVERYONE, TYPICAL_MONEY, type MoneyTerms } from "@/lib/engine/money";
import { DEFAULT_DEAL_TERMS } from "@/lib/engine/defaults";
import { MONEY_FIELDS, MONEY_GROUPS, moneyAt, typicalAt, withMoneyAt } from "./fields";
import { readMoney } from "./schema";
import { TYPICAL_NUMBERS, crewOf, dealTermsFor, houseMoney, personFromStored, sentRoughTerms, usesMoney, type PersonNumbers } from "./terms";
import { forgetNumbers, numbersOf, saveNumbers, type NumbersStore } from "./store";
import { createNumbersHandlers } from "@/lib/api/numbers";
import { stateCostsFor } from "@/lib/engine/states";

const mine = (over: (m: MoneyTerms) => void = () => {}): MoneyTerms => {
  const m = structuredClone(TYPICAL_MONEY);
  over(m);
  return m;
};
const saved = (over?: (m: MoneyTerms) => void): PersonNumbers => ({ money: mine(over), saved: true });

/** A store in memory that remembers every id it was asked about. */
function memory(): NumbersStore & { rows: Map<string, string>; asked: string[] } {
  const rows = new Map<string, string>();
  const asked: string[] = [];
  return {
    rows,
    asked,
    async read(userId) {
      asked.push(userId);
      return rows.get(userId) ?? null;
    },
    async write(userId, data) {
      asked.push(userId);
      rows.set(userId, data);
    },
    async remove(userId) {
      asked.push(userId);
      rows.delete(userId);
    },
  };
}

test("every field of the list is a number of the document, inside the bounds it names, with a typical value", () => {
  const seen = new Set<string>();
  for (const f of MONEY_FIELDS) {
    assert.ok(!seen.has(f.path), `${f.path} is listed twice`);
    seen.add(f.path);
    const typical = typicalAt(f.path);
    if (f.auto) assert.ok(typical === null || typeof typical === "number", f.path);
    else assert.equal(typeof typical, "number", `${f.path} has no typical value`);
    if (typeof typical === "number") assert.ok(typical >= f.min && typical <= f.max, `${f.path}: typical ${typical} is outside ${f.min}..${f.max}`);
    assert.ok(f.label.length > 3 && f.help.length > 20, `${f.path} needs a label and a line of help`);
  }
  assert.equal(MONEY_GROUPS.length, 6);
  // Reading and writing by path.
  assert.equal(moneyAt(TYPICAL_MONEY, "lender.rate"), 0.105);
  assert.equal(moneyAt(TYPICAL_MONEY, "buy.escrow"), null);
  assert.equal(moneyAt(withMoneyAt(TYPICAL_MONEY, "lender.rate", 0.12), "lender.rate"), 0.12);
  assert.equal(moneyAt(withMoneyAt(TYPICAL_MONEY, "crew", 0.15), "crew"), 0.15);
  assert.equal(TYPICAL_MONEY.lender.rate, 0.105, "writing by path copies, never changes the typical numbers");
});

test("the typical numbers pass the server's own check", () => {
  const read = readMoney(structuredClone(TYPICAL_MONEY));
  assert.ok(read.ok);
  if (read.ok) assert.deepEqual(read.money, TYPICAL_MONEY);
});

test("a number out of range is answered in words that name the field, never moved quietly", () => {
  const cases: [(m: MoneyTerms) => void, RegExp][] = [
    [(m) => (m.lender.rate = 0.9), /^Interest rate, a year cannot be above 40%\.$/],
    [(m) => (m.lender.points = -0.01), /^Points cannot be below 0%\.$/],
    [(m) => (m.sell.commission = 0.5), /^Agents' commission cannot be above 10%\.$/],
    [(m) => (m.buy.title = 99_999_999), /^Title and recording cannot be above \$50,000\.$/],
    [(m) => (m.lender.draws = 2.5), /^Number of draws must be a whole number\.$/],
    [(m) => (m.crew = 0.8), /^My crew's labor against typical cannot be above 50%\.$/],
    [(m) => ((m as unknown as { pay: string }).pay = "barter"), /^Choose how you pay for a flip\.$/],
    [(m) => ((m.lender as unknown as { rate: string }).rate = "10"), /^Interest rate, a year must be a number\.$/],
    [(m) => (m.months.sell = 3), /^The months on the market must be fewer than the months of each kind of work\.$/],
  ];
  for (const [change, words] of cases) {
    const read = readMoney(mine(change));
    assert.equal(read.ok, false);
    if (!read.ok) assert.match(read.error, words);
  }
});

test("nothing but the document's own fields is accepted", () => {
  for (const odd of [null, undefined, "x", 3, [], {}, { ...TYPICAL_MONEY, v: 2 }, { ...TYPICAL_MONEY, extra: 1 }, { ...TYPICAL_MONEY, lender: { ...TYPICAL_MONEY.lender, secret: 1 } }, { ...TYPICAL_MONEY, userId: "someone-else" }]) {
    const read = readMoney(odd);
    assert.equal(read.ok, false, JSON.stringify(odd)?.slice(0, 60));
    if (!read.ok) assert.equal(read.error, "Those numbers could not be read. Check the fields and try again.");
  }
  // Empty where the field allows it: the typical value for the house is used.
  const auto = readMoney(mine((m) => ((m.buy.escrow = null), (m.sell.escrow = null), (m.hold.tax = null))));
  assert.ok(auto.ok);
  // …and nowhere else.
  assert.equal(readMoney({ ...TYPICAL_MONEY, lender: { ...TYPICAL_MONEY.lender, rate: null } }).ok, false);
});

test("a stored document opens as the person's numbers; a broken one as the typical ones, never as an error", () => {
  assert.equal(personFromStored(null), TYPICAL_NUMBERS);
  assert.equal(personFromStored(""), TYPICAL_NUMBERS);
  assert.equal(personFromStored("{not json"), TYPICAL_NUMBERS);
  assert.equal(personFromStored("42"), TYPICAL_NUMBERS);
  const opened = personFromStored(JSON.stringify(mine((m) => (m.lender.rate = 0.09))));
  assert.equal(opened.saved, true);
  assert.equal(opened.money.lender.rate, 0.09);
  // A document from an older or a newer version: what it has is taken, what it lacks is typical, what is out of range is held.
  const older = personFromStored(JSON.stringify({ v: 1, pay: "cash", lender: { rate: 7 }, hobby: "sailing" }));
  assert.equal(older.saved, true);
  assert.equal(older.money.pay, "cash");
  assert.equal(older.money.lender.rate, 0.4);
  assert.equal(older.money.sell.commission, TYPICAL_MONEY.sell.commission);
  assert.equal("hobby" in older.money, false);
  // A document of a version this one does not know is not read as version 1: the typical numbers stand in, and it is said in the log.
  const quiet = console.error;
  const said: unknown[] = [];
  console.error = (...a: unknown[]) => void said.push(a);
  try {
    assert.equal(personFromStored(JSON.stringify({ ...TYPICAL_MONEY, v: 2, lender: { ...TYPICAL_MONEY.lender, rate: 0.05 } })), TYPICAL_NUMBERS);
    assert.equal(personFromStored(JSON.stringify({ pay: "cash" })), TYPICAL_NUMBERS);
  } finally {
    console.error = quiet;
  }
  assert.equal(said.length, 2);
});

test("a person's numbers are read and written under their own id, and no other", async () => {
  const store = memory();
  await saveNumbers("user_a", mine((m) => (m.lender.rate = 0.09)), store);
  await saveNumbers("user_b", mine((m) => (m.lender.rate = 0.13)), store);
  assert.equal((await numbersOf("user_a", store)).money.lender.rate, 0.09);
  assert.equal((await numbersOf("user_b", store)).money.lender.rate, 0.13);
  assert.deepEqual(await numbersOf("user_c", store), TYPICAL_NUMBERS);
  assert.deepEqual(await numbersOf(null, store), TYPICAL_NUMBERS);
  await forgetNumbers("user_a", store);
  assert.deepEqual(await numbersOf("user_a", store), TYPICAL_NUMBERS);
  assert.equal((await numbersOf("user_b", store)).saved, true);
  // A database out of reach: the typical numbers for that request, not a failed page.
  const down: NumbersStore = { read: async () => Promise.reject(new Error("down")), write: async () => {}, remove: async () => {} };
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await numbersOf("user_a", down), TYPICAL_NUMBERS);
  } finally {
    console.error = quiet;
  }
});

test("the API: signed out is turned away; a person reads, saves and resets their own row only", async () => {
  const store = memory();
  let who: string | null = null;
  const api = createNumbersHandlers({ userId: async () => who, store });
  const put = (body: unknown) => api.PUT(new Request("http://x/api/v1/numbers", { method: "PUT", body: typeof body === "string" ? body : JSON.stringify(body) }));

  for (const res of [await api.GET(), await put({ money: TYPICAL_MONEY }), await api.DELETE()]) assert.equal(res.status, 401);
  assert.deepEqual(store.asked, [], "nothing was read or written for a signed-out caller");

  who = "user_a";
  assert.deepEqual(await (await api.GET()).json(), { money: TYPICAL_MONEY, saved: false });
  // An id in the body is not a field of the document: the request is refused, and nothing is written.
  const sneaky = await put({ money: { ...TYPICAL_MONEY, userId: "user_b" }, userId: "user_b" });
  assert.equal(sneaky.status, 400);
  assert.equal(store.rows.size, 0);
  const bad = await put({ money: mine((m) => (m.lender.rate = 2)) });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, "Interest rate, a year cannot be above 40%.");
  assert.equal((await put("{")).status, 400);
  assert.equal((await put("x".repeat(30_000))).status, 400);

  const good = await put({ money: mine((m) => (m.lender.rate = 0.0925)) });
  assert.equal(good.status, 200);
  assert.equal(good.headers.get("cache-control"), "private, no-store");
  assert.deepEqual([...store.rows.keys()], ["user_a"]);
  assert.equal(((await (await api.GET()).json()) as PersonNumbers).money.lender.rate, 0.0925);

  who = "user_b";
  assert.equal(((await (await api.GET()).json()) as PersonNumbers).saved, false, "another person does not see them");
  await api.DELETE();
  assert.deepEqual([...store.rows.keys()], ["user_a"], "another person's reset does not touch them");

  who = "user_a";
  assert.deepEqual(await (await api.DELETE()).json(), { money: TYPICAL_MONEY, saved: false });
  assert.equal(store.rows.size, 0);
  assert.ok(store.asked.every((id) => id === "user_a" || id === "user_b"));
});

test("what a house says about its costs is kept in the shape a deal keeps", () => {
  // Every state (2026-12-01): a house whose place says its state keeps it, with the state's figures (Washington's are its own).
  const WA = { washington: true, state: "WA", stateCosts: { code: "WA", from: "house" } };
  assert.deepEqual(houseMoney({ places: ["4803 College Ave, Everett, WA 98203"], asOf: "2026-11-30", taxAnnual: 6_589, taxYear: 2025, hoaMonthly: 0 }), { ...WA, asOf: "2026-11-30", taxAnnual: 6_589, taxYear: 2025, hoaMonthly: 0 });
  assert.deepEqual(houseMoney({ places: ["97201"], taxAnnual: 0, hoaMonthly: null }), { washington: false, state: "OR", stateCosts: stateCostsFor("OR", "house") });
  assert.deepEqual(houseMoney({ places: ["zip not on record"] }), {});
  // The first place that says for certain decides; an address with no zip code says by its state.
  assert.deepEqual(houseMoney({ places: ["12345 NE 85th St, Kirkland, WA", "98033"] }), WA);
  assert.deepEqual(houseMoney({ places: ["16404 SE 260th St, Covington WA", undefined, "zip not on record"] }), WA);
  assert.deepEqual(houseMoney({ places: ["12345 NE 85th St, Kirkland", null, "98033"] }), WA);
  assert.deepEqual(houseMoney({ places: ["98765 Some Rd, Somewhere", null, "zip not on record"] }), {}, "nothing certain: the person's own setting decides");
  assert.deepEqual(houseMoney({ places: ["98101"], taxAnnual: 5_000, taxSource: "listing" }), { ...WA, taxAnnual: 5_000, taxSource: "listing" });
  // Nothing certain, and the person flips in another state: that state's figures, said to be theirs.
  assert.deepEqual(houseMoney({ places: ["98765 Some Rd, Somewhere"] }, "OH"), { stateCosts: stateCostsFor("OH", "mine") });
});

test("a new deal gets the person's own numbers, itemised, with the months that fit the work", () => {
  const person = saved((m) => ((m.lender.rate = 0.09), (m.target.dollars = 45_000), (m.reserve = 0.1), (m.months.heavy = 9)));
  const house = { places: ["98203"], asOf: "2026-11-30" };
  const light = dealTermsFor(person, { rehab: 25 * 1_800, sqft: 1_800, house });
  assert.equal(light.money?.lender.rate, 0.09);
  assert.equal(light.moneyFrom, "mine");
  assert.equal(light.holdingMonths, 3);
  assert.deepEqual(light.monthsRule, { weight: "cosmetic", perSqft: 25 }, "the months from the rule are said with it");
  assert.equal(light.targetProfit, 45_000);
  assert.equal(light.hiddenRiskReserve, 0.1);
  assert.deepEqual(light.house, { washington: true, state: "WA", stateCosts: { code: "WA", from: "house" }, asOf: "2026-11-30" });
  assert.equal(dealTermsFor(person, { rehab: 45 * 1_800, sqft: 1_800, house }).holdingMonths, 5);
  assert.equal(dealTermsFor(person, { rehab: 80 * 1_800, sqft: 1_800, house }).holdingMonths, 9);
  // The deal finder knows the kind of work from its repair level.
  assert.equal(dealTermsFor(person, { rehab: 0, sqft: 1_800, house, weight: "heavy" }).holdingMonths, 9);
  // What a caller sends for this one deal stands over the person's.
  const over = dealTermsFor(person, { rehab: 25 * 1_800, sqft: 1_800, house, overrides: { holdingMonths: 8, targetProfit: 70_000, hiddenRiskReserve: 0.2 } });
  assert.equal(over.holdingMonths, 8);
  assert.equal(over.monthsRule, undefined, "months the caller gave are not the rule's");
  assert.equal(dealTermsFor(person, { rehab: 0, sqft: 1_800, house, weight: "heavy" }).monthsRule, undefined, "the deal finder's months come from its repair level, not the rule");
  assert.equal(over.targetProfit, 70_000);
  assert.equal(over.hiddenRiskReserve, 0.2);
  assert.ok(over.money);
});

test("a caller who sends the old rough terms is answered with the old model, exactly", () => {
  const person = saved();
  for (const overrides of [{ financing: { rate: 0.12 } }, { closingBuyPct: 0.02 }, { closingSellPct: 0.06 }, { monthlyHolding: 900 }]) {
    assert.equal(sentRoughTerms(overrides), true);
    const t = dealTermsFor(person, { rehab: 50_000, sqft: 1_800, house: { places: ["98203"] }, overrides });
    assert.equal(t.money, undefined);
    assert.equal(t.holdingMonths, DEFAULT_DEAL_TERMS.holdingMonths);
    assert.equal(crewOf(saved((m) => (m.crew = 0.15)), overrides), 0);
  }
  const lone = dealTermsFor(person, { rehab: 50_000, sqft: 1_800, house: {}, overrides: { financing: { rate: 0.12 } } });
  assert.deepEqual(lone.financing, { rate: 0.12, ltc: 0.85, points: 0.02 });
  assert.equal(sentRoughTerms({ targetProfit: 1, holdingMonths: 4, hiddenRiskReserve: 0.1, askingPrice: 1, rehab: 1 }), false);
});

test("a person who has saved nothing gets the typical numbers or the rough ones, by the one switch", () => {
  const t = dealTermsFor(TYPICAL_NUMBERS, { rehab: 45 * 1_800, sqft: 1_800, house: { places: ["98203"] } });
  assert.equal(usesMoney(TYPICAL_NUMBERS), TYPICAL_FOR_EVERYONE);
  if (TYPICAL_FOR_EVERYONE) {
    assert.deepEqual(t.money, TYPICAL_MONEY);
    assert.equal(t.moneyFrom, "typical");
    assert.equal(t.holdingMonths, 5);
  } else {
    assert.equal(t.money, undefined);
    assert.equal(t.financing.ltc, 0.85);
  }
  assert.equal(usesMoney(saved()), true);
  assert.equal(crewOf(saved((m) => (m.crew = 0.15))), 0.15);
  assert.equal(crewOf(TYPICAL_NUMBERS), 0);
});
