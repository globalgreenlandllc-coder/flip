import { test } from "node:test";
import assert from "node:assert/strict";
import { FACT_FIELDS, PIPELINE, STAGES, STAGE_TABS, checkFacts, howItWent, isStage, moveStage, readDay, readMoney, readStageFacts, stageCounts, stageCountsFrom, stageOf, stageTabOf, withFacts, type StageStore } from "./deal-stages.ts";
import { firstWebPhoto, parseList } from "./deal-cover-photo.ts";

const TODAY = new Date("2026-12-01T18:00:00Z");

test("the stages: the design's five in order, then passed; anything else reads as saved", () => {
  assert.deepEqual([...PIPELINE], ["saved", "offer-planned", "offer-made", "renovating", "completed"]);
  assert.deepEqual(STAGES, [...PIPELINE, "passed"]);
  assert.equal(isStage("renovating"), true);
  assert.equal(isStage("sold"), false);
  assert.equal(isStage(undefined), false);
  assert.equal(stageOf("completed"), "completed");
  assert.equal(stageOf("nonsense"), "saved");
  assert.equal(stageOf(null), "saved");
  assert.deepEqual(STAGE_TABS, ["all", ...PIPELINE, "passed"]);
  assert.equal(stageTabOf("renovating"), "renovating");
  assert.equal(stageTabOf("passed"), "passed");
  assert.equal(stageTabOf("nonsense"), "all");
  assert.equal(stageTabOf(["saved"]), "all");
  assert.equal(stageTabOf(undefined), "all");
});

test("money and days are read strictly: whole dollars 0 to 100 million; real days from 2000, not ahead of what the field allows", () => {
  assert.equal(readMoney("$425,000"), 425000);
  assert.equal(readMoney(425000.4), 425000);
  assert.equal(readMoney("0"), 0);
  assert.equal(readMoney(-1), null);
  assert.equal(readMoney("lots"), null);
  assert.equal(readMoney(100_000_001), null);
  assert.equal(readMoney(Number.NaN), null);
  assert.equal(readDay("2026-11-30", TODAY, 1), "2026-11-30");
  assert.equal(readDay("2026-12-02", TODAY, 1), "2026-12-02");
  assert.equal(readDay("2026-12-03", TODAY, 1), null);
  assert.equal(readDay("2027-06-01", TODAY, 366), "2027-06-01");
  assert.equal(readDay("2026-02-30", TODAY, 1), null);
  assert.equal(readDay("1999-12-31", TODAY, 1), null);
  assert.equal(readDay("12/01/2026", TODAY, 1), null);
  assert.equal(readDay(20261201, TODAY, 1), null);
});

test("the facts sent with a move: only the stage's own fields, empty ones left out, a bad one refuses the move", () => {
  assert.deepEqual(checkFacts("offer-made", { offer: "$410,000", date: "2026-11-28", paid: 5 }, TODAY), { ok: true, facts: { offer: 410000, date: "2026-11-28" } });
  assert.deepEqual(checkFacts("completed", { sale: "", cost: "  ", date: null }, TODAY), { ok: true, facts: {} });
  assert.deepEqual(checkFacts("saved", { offer: 1 }, TODAY), { ok: true, facts: {} });
  assert.deepEqual(checkFacts("passed", undefined, TODAY), { ok: true, facts: {} });
  const bad = checkFacts("completed", { sale: "-5" }, TODAY);
  assert.equal(bad.ok, false);
  assert.match(!bad.ok ? bad.error : "", /price it sold for/);
  const future = checkFacts("completed", { date: "2027-01-01" }, TODAY);
  assert.equal(future.ok, false);
  assert.match(!future.ok ? future.error : "", /not in the future/);
  assert.deepEqual(checkFacts("renovating", { start: "2027-01-15" }, TODAY), { ok: true, facts: { start: "2027-01-15" } });
  assert.deepEqual(checkFacts("completed", { sale: "655000", cost: "82,000", paid: "$445,000", date: "2026-11-30" }, TODAY), { ok: true, facts: { sale: 655000, cost: 82000, paid: 445000, date: "2026-11-30" } });
  assert.equal(checkFacts("offer-planned", ["x"], TODAY).ok, true);
  // Every stage's fields are money or days with a label.
  for (const s of STAGES) for (const f of FACT_FIELDS[s]) assert.ok(f.label && f.short && (f.kind === "money" || f.kind === "date"));
});

test("kept facts are read again safely: bad values and unknown stages dropped; a broken text is none", () => {
  const kept = JSON.stringify({ "offer-made": { offer: 400000, date: "2026-11-02" }, completed: { sale: "x", cost: 90000 }, nope: { a: 1 }, saved: { offer: 3 } });
  assert.deepEqual(readStageFacts(kept, TODAY), { "offer-made": { offer: 400000, date: "2026-11-02" } });
  assert.deepEqual(readStageFacts("{broken", TODAY), {});
  assert.deepEqual(readStageFacts(null, TODAY), {});
  assert.deepEqual(readStageFacts("[1,2]", TODAY), {});
  // A day kept long ago is still read (it was accepted when entered).
  assert.deepEqual(readStageFacts(JSON.stringify({ renovating: { start: "2027-11-30" } }), TODAY), { renovating: { start: "2027-11-30" } });
});

test("withFacts replaces one stage's facts when some were entered, and keeps them when none were", () => {
  const kept = { "offer-planned": { offer: 390000 } };
  assert.deepEqual(withFacts(kept, "offer-made", { offer: 400000 }), { "offer-planned": { offer: 390000 }, "offer-made": { offer: 400000 } });
  assert.deepEqual(withFacts(kept, "offer-planned", {}), kept);
  assert.deepEqual(withFacts(kept, "offer-planned", { offer: 395000 }), { "offer-planned": { offer: 395000 } });
});

test("the counts: every stage, and All deals as the pipeline (passed left out)", () => {
  const c = stageCounts([{ stage: "saved" }, { stage: "saved" }, { stage: "renovating" }, { stage: "passed" }, { stage: null }, { stage: "weird" }]);
  assert.equal(c.saved, 4);
  assert.equal(c.renovating, 1);
  assert.equal(c.passed, 1);
  assert.equal(c.completed, 0);
  assert.equal(c.all, 5);
  const g = stageCountsFrom([{ stage: "saved", _count: { _all: 3 } }, { stage: "passed", _count: { _all: 2 } }, { stage: "completed", _count: { _all: 1 } }]);
  assert.equal(g.all, 4);
  assert.equal(g.passed, 2);
  assert.equal(g["offer-made"], 0);
});

test("how it went: only what was entered is compared; the spread only with all three; what is missing is named", () => {
  const est = { resale: 640000, price: 450000, renovation: 70000 };
  const none = howItWent(est, {});
  assert.deepEqual(none.rows.map((r) => [r.key, r.actual]), [["resale", null], ["price", null], ["renovation", null]]);
  assert.equal(none.missing.length, 3);
  const some = howItWent(est, { completed: { sale: 655000 } });
  assert.equal(some.rows.find((r) => r.key === "resale")?.actual, 655000);
  assert.equal(some.rows.some((r) => r.key === "spread"), false);
  assert.deepEqual(some.missing, ["what the renovation cost", "the price you paid"]);
  assert.deepEqual(none.missing, ["the sale price", "what the renovation cost", "the price you paid"]);
  const all = howItWent(est, { completed: { sale: 655000, cost: 82000 }, renovating: { paid: 440000 } });
  const spread = all.rows.find((r) => r.key === "spread");
  assert.deepEqual(spread && [spread.estimate, spread.actual], [120000, 133000]);
  assert.deepEqual(all.missing, []);
  // The price paid noted at Completed is the one compared (a deal moved straight there); else Renovating's.
  const direct = howItWent(est, { completed: { sale: 655000, cost: 82000, paid: 445000 }, renovating: { paid: 440000 } });
  assert.deepEqual(direct.rows.find((r) => r.key === "price")?.actual, 445000);
  assert.deepEqual(direct.rows.find((r) => r.key === "spread")?.actual, 128000);
});

test("a card's photo: the first web address among the kept sources; uploads and unknown addresses passed over", () => {
  assert.equal(firstWebPhoto([{ from: "upload", n: 0 }, { from: "listing", url: "" }, { from: "listing", url: "https://photos.example/a.jpg" }]), "https://photos.example/a.jpg");
  assert.equal(firstWebPhoto([{ from: "upload", n: 0 }]), null);
  assert.equal(firstWebPhoto(undefined), null);
  assert.equal(firstWebPhoto([{ from: "listing", url: "javascript:alert(1)" }]), null);
  assert.deepEqual(parseList('[{"from":"listing","url":"https://x.example/1.jpg"}]'), [{ from: "listing", url: "https://x.example/1.jpg" }]);
  assert.equal(parseList("[{broken"), undefined);
  assert.equal(parseList(null), undefined);
});

/** A store in memory, with deals by owner. */
function memoryStore(rows: Record<string, { userId: string; stage: string; stageFacts: string | null }>) {
  const events: { dealId: string; from: string; to: string; facts: unknown }[] = [];
  const store: StageStore = {
    async read(userId, dealId) {
      const r = rows[dealId];
      return r && r.userId === userId ? { stage: r.stage, stageFacts: r.stageFacts } : null;
    },
    async write({ userId, dealId, from, to, stageFacts, facts }) {
      const r = rows[dealId];
      if (!r || r.userId !== userId || r.stage !== from) return false;
      r.stage = to;
      r.stageFacts = stageFacts;
      events.push({ dealId, from, to, facts });
      return true;
    },
  };
  return { store, events, rows };
}

test("moving a deal: its owner moves it, with facts or without; another person cannot; a stale page is told, nothing written", async () => {
  const { store, events, rows } = memoryStore({ d1: { userId: "ann", stage: "saved", stageFacts: null }, d2: { userId: "bob", stage: "saved", stageFacts: null } });
  // Signed out, someone else's deal, a stage that does not exist: refused.
  assert.equal((await moveStage(store, null, { dealId: "d1", from: "saved", to: "offer-planned" }, TODAY)).ok, false);
  const other = await moveStage(store, "ann", { dealId: "d2", from: "saved", to: "offer-planned" }, TODAY);
  assert.deepEqual(other, { ok: false, error: "That deal could not be found." });
  assert.equal(rows.d2.stage, "saved");
  assert.equal((await moveStage(store, "ann", { dealId: "d1", from: "saved", to: "sold" }, TODAY)).ok, false);
  // Without facts.
  const m1 = await moveStage(store, "ann", { dealId: "d1", from: "saved", to: "offer-planned" }, TODAY);
  assert.deepEqual(m1, { ok: true, stage: "offer-planned", facts: {} });
  // With facts: kept, and the earlier stage's kept beside them.
  await moveStage(store, "ann", { dealId: "d1", from: "offer-planned", to: "offer-planned", facts: { offer: "$390,000" } }, TODAY);
  const m2 = await moveStage(store, "ann", { dealId: "d1", from: "offer-planned", to: "offer-made", facts: { offer: 400000, date: "2026-11-29" } }, TODAY);
  assert.deepEqual(m2, { ok: true, stage: "offer-made", facts: { "offer-planned": { offer: 390000 }, "offer-made": { offer: 400000, date: "2026-11-29" } } });
  // A page drawn before that move tries to move it from saved: refused, and nothing written.
  const before = events.length;
  const stale = await moveStage(store, "ann", { dealId: "d1", from: "saved", to: "passed" }, TODAY);
  assert.equal(stale.ok, false);
  assert.match(!stale.ok ? stale.error : "", /moved to Offer made in another tab/);
  assert.equal(events.length, before);
  assert.equal(rows.d1.stage, "offer-made");
  // A bad fact refuses the move, nothing written.
  const bad = await moveStage(store, "ann", { dealId: "d1", from: "offer-made", to: "completed", facts: { sale: "a lot" } }, TODAY);
  assert.equal(bad.ok, false);
  assert.equal(rows.d1.stage, "offer-made");
  // Staying put with nothing entered writes nothing.
  const n = events.length;
  assert.equal((await moveStage(store, "ann", { dealId: "d1", from: "offer-made", to: "offer-made" }, TODAY)).ok, true);
  assert.equal(events.length, n);
  // Passed and back.
  assert.equal((await moveStage(store, "ann", { dealId: "d1", from: "offer-made", to: "passed" }, TODAY)).ok, true);
  assert.equal((await moveStage(store, "ann", { dealId: "d1", from: "passed", to: "saved" }, TODAY)).ok, true);
  assert.equal(rows.d1.stage, "saved");
  // The facts kept through it all.
  assert.deepEqual(JSON.parse(rows.d1.stageFacts ?? "{}")["offer-made"], { offer: 400000, date: "2026-11-29" });
});

test("a move between the read and the write (another tab at the same moment) is refused with where the deal now is", async () => {
  const rows: Record<string, { userId: string; stage: string; stageFacts: string | null }> = { d1: { userId: "ann", stage: "saved", stageFacts: null } };
  const store: StageStore = {
    async read(userId, dealId) {
      const r = rows[dealId];
      return r && r.userId === userId ? { stage: r.stage, stageFacts: r.stageFacts } : null;
    },
    async write() {
      // Someone else moved it just before this write.
      rows.d1.stage = "renovating";
      return false;
    },
  };
  const r = await moveStage(store, "ann", { dealId: "d1", from: "saved", to: "offer-planned" }, TODAY);
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.error : "", /moved to Renovating in another tab/);
});

/**
 * Against a real Postgres (opt-in, as the other database tests): the conditional update and the history row in one
 * transaction; another person's deal untouched; the analysis' columns and payload never changed by a move.
 */
const url = process.env.FLIP_TEST_DATABASE_URL;
const local = url ? ["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(url).hostname) : false;
const skip = !url ? "FLIP_TEST_DATABASE_URL is not set" : !local ? "FLIP_TEST_DATABASE_URL must be a database on this machine" : false;

test("the database store: moves, history, owner only, stale refused, the analysis untouched, the history goes with the deal", { skip }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const { prismaStageStore, stageCountsOf } = await import("./deal-stages-store.ts");
  const { dealCovers } = await import("./deal-covers.ts");
  const { db } = await import("./db.ts");
  const user = `test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const payload = JSON.stringify({ report: { deal: { verdict: "GO" } }, seal: "s" });
  try {
    await db.deal.createMany({
      data: [
        { id: `${user}_a`, userId: user, title: "a", askingPrice: 1, verdict: "GO", arv: 2, maxOffer: 3, profit: 4, payload },
        { id: `${user}_b`, userId: `${user}_other`, title: "b", askingPrice: 1, verdict: "GO", arv: 2, maxOffer: 3, profit: 4, payload },
      ],
    });
    const store = prismaStageStore();
    assert.equal((await db.deal.findUnique({ where: { id: `${user}_a` } }))?.stage, "saved");
    const m = await moveStage(store, user, { dealId: `${user}_a`, from: "saved", to: "offer-made", facts: { offer: 400000, date: "2026-11-29" } }, TODAY);
    assert.equal(m.ok, true);
    const a = await db.deal.findUnique({ where: { id: `${user}_a` } });
    assert.equal(a?.stage, "offer-made");
    assert.ok(a?.stageChangedAt);
    assert.deepEqual(JSON.parse(a?.stageFacts ?? "{}"), { "offer-made": { offer: 400000, date: "2026-11-29" } });
    // The analysis: the payload and the columns as they were.
    assert.equal(a?.payload, payload);
    assert.deepEqual([a?.verdict, a?.arv, a?.maxOffer, a?.profit], ["GO", 2, 3, 4]);
    const events = await db.dealStageEvent.findMany({ where: { dealId: `${user}_a` } });
    assert.deepEqual(events.map((e) => [e.from, e.to, JSON.parse(e.facts ?? "null")]), [["saved", "offer-made", { offer: 400000, date: "2026-11-29" }]]);
    // Stale: nothing written, no history row.
    assert.equal((await moveStage(store, user, { dealId: `${user}_a`, from: "saved", to: "passed" }, TODAY)).ok, false);
    assert.equal(await db.dealStageEvent.count({ where: { dealId: `${user}_a` } }), 1);
    // Another person's deal: not found, untouched.
    assert.equal((await moveStage(store, user, { dealId: `${user}_b`, from: "saved", to: "completed" }, TODAY)).ok, false);
    assert.equal((await db.deal.findUnique({ where: { id: `${user}_b` } }))?.stage, "saved");
    // The counts.
    const counts = await stageCountsOf(user);
    assert.equal(counts?.["offer-made"], 1);
    assert.equal(counts?.all, 1);
    // The cards' photos: the first listing photo of a deal whose payload jsonb would refuse (an escaped NUL and half an
    // emoji, as lib/usage/progress-store.ts met), none for a deal without one, none for another person's.
    const photo = "https://photos.example/house-1.jpg";
    const odd = JSON.stringify({ report: { note: "a\u0000b \ud83d" }, photoSources: [{ from: "upload", n: 0 }, { from: "listing", url: photo }] });
    await db.deal.createMany({
      data: [
        { id: `${user}_c`, userId: user, title: "c", askingPrice: 1, verdict: "GO", arv: 2, maxOffer: 3, profit: 4, payload: odd },
        { id: `${user}_d`, userId: `${user}_other`, title: "d", askingPrice: 1, verdict: "GO", arv: 2, maxOffer: 3, profit: 4, payload: odd },
      ],
    });
    await assert.rejects(db.$queryRaw`SELECT "payload"::jsonb FROM "Deal" WHERE "id" = ${`${user}_c`}`);
    // And one rewritten by the database (its text has a space after each colon).
    await db.deal.create({ data: { id: `${user}_e`, userId: user, title: "e", askingPrice: 1, verdict: "GO", arv: 2, maxOffer: 3, profit: 4, payload: JSON.stringify({ photoSources: [{ from: "link", url: photo }] }).replace(/":/g, '": ') } });
    const covers = await dealCovers(user, [`${user}_a`, `${user}_c`, `${user}_d`, `${user}_e`]);
    assert.deepEqual([...covers.keys()].sort(), [`${user}_c`, `${user}_e`]);
    const cover = new URL(covers.get(`${user}_c`) ?? "", "https://renoflip.test");
    assert.equal(cover.searchParams.get("u"), photo);
    assert.ok((cover.searchParams.get("s") ?? "").length > 10);
    // Deleting the deal takes its history with it.
    await db.deal.deleteMany({ where: { id: `${user}_a`, userId: user } });
    assert.equal(await db.dealStageEvent.count({ where: { dealId: `${user}_a` } }), 0);
  } finally {
    await db.deal.deleteMany({ where: { userId: { in: [user, `${user}_other`] } } });
    await db.$disconnect();
  }
});
