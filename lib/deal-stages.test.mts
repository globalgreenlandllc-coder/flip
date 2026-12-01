import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FACT_FIELDS, PIPELINE, STAGES, STAGE_TABS, checkFacts, howItWent, isStage, keptFor, moveStage, readDay, readMoney, readStageFacts, stageCounts, stageCountsFrom, stageOf, stageTabOf, withFacts, type StageStore } from "./deal-stages.ts";
import { firstWebPhoto } from "./deal-cover-photo.ts";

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

test("kept facts are read again safely: bad values and unknown stages dropped; a stage saved empty stays so; a broken text is none", () => {
  const kept = JSON.stringify({ "offer-made": { offer: 400000, date: "2026-11-02" }, completed: { sale: "x", cost: 90000 }, nope: { a: 1 }, saved: { offer: 3 }, "offer-planned": {}, renovating: [1] });
  assert.deepEqual(readStageFacts(kept, TODAY), { "offer-made": { offer: 400000, date: "2026-11-02" }, "offer-planned": {} });
  assert.deepEqual(readStageFacts("{broken", TODAY), {});
  assert.deepEqual(readStageFacts(null, TODAY), {});
  assert.deepEqual(readStageFacts("[1,2]", TODAY), {});
  // A day kept long ago is still read (it was accepted when entered).
  assert.deepEqual(readStageFacts(JSON.stringify({ renovating: { start: "2027-11-30" } }), TODAY), { renovating: { start: "2027-11-30" } });
});

test("withFacts: a form sent replaces that stage's figures (an emptied field is gone); no form keeps them", () => {
  const kept = { "offer-planned": { offer: 390000 }, completed: { sale: 650000, paid: 440000 } };
  assert.deepEqual(withFacts(kept, "offer-made", { offer: 400000 }), { ...kept, "offer-made": { offer: 400000 } });
  assert.deepEqual(withFacts(kept, "offer-planned", null), kept);
  assert.deepEqual(withFacts(kept, "offer-planned", { offer: 395000 }), { ...kept, "offer-planned": { offer: 395000 } });
  // Clearing: the price paid emptied at Completed is no longer kept; an emptied form keeps the stage, saved with nothing.
  assert.deepEqual(withFacts(kept, "completed", { sale: 650000 }), { ...kept, completed: { sale: 650000 } });
  assert.deepEqual(withFacts(kept, "offer-planned", {}), { ...kept, "offer-planned": {} });
  // A stage with no fields keeps nothing.
  assert.deepEqual(withFacts(kept, "passed", {}), kept);
});

test("Completed's form starts from Renovating's price paid only until Completed's details are first saved", () => {
  assert.deepEqual(keptFor("completed", { renovating: { paid: 398500, start: "2026-11-01" } }), { paid: 398500 });
  assert.deepEqual(keptFor("completed", { renovating: { paid: 398500 }, completed: { sale: 650000 } }), { sale: 650000 });
  // Saved with the price paid cleared: it stays cleared, not filled again.
  assert.deepEqual(keptFor("completed", { renovating: { paid: 398500 }, completed: {} }), {});
  assert.equal(keptFor("completed", {}), undefined);
  assert.deepEqual(keptFor("offer-made", { "offer-made": { offer: 1 } }), { offer: 1 });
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

test("how it went: only Completed's own figures are compared, against the asking price and the renovation with reserve", () => {
  const est = { resale: 640000, price: 450000, renovation: 77000 };
  const none = howItWent(est, {});
  assert.deepEqual(none.rows.map((r) => [r.key, r.label, r.estimate, r.actual]), [["resale", "Sold for", 640000, null], ["price", "Asking price", 450000, null], ["renovation", "Renovation, with reserve", 77000, null]]);
  assert.deepEqual(none.missing, ["the sale price", "what the renovation cost", "the price you paid"]);
  const some = howItWent(est, { completed: { sale: 655000 } });
  assert.equal(some.rows.find((r) => r.key === "resale")?.actual, 655000);
  assert.equal(some.rows.some((r) => r.key === "spread"), false);
  assert.deepEqual(some.missing, ["what the renovation cost", "the price you paid"]);
  // Renovating's price paid is never taken: it only fills Completed's form.
  const renovatingOnly = howItWent(est, { completed: { sale: 655000, cost: 82000 }, renovating: { paid: 440000 } });
  assert.equal(renovatingOnly.rows.find((r) => r.key === "price")?.actual, null);
  assert.deepEqual(renovatingOnly.missing, ["the price you paid"]);
  const all = howItWent(est, { completed: { sale: 655000, cost: 82000, paid: 440000 }, renovating: { paid: 1 } });
  const spread = all.rows.find((r) => r.key === "spread");
  assert.deepEqual(spread && [spread.estimate, spread.actual, spread.note], [113000, 133000, "Before the costs of buying, holding, financing and selling"]);
  assert.deepEqual(all.missing, []);
});

test("how it went on a deal saved without some estimate: that row says so (null), the others compare, nothing is asked of a field that is not there", () => {
  const older = howItWent({ resale: 600000, price: 400000, renovation: null }, { completed: { sale: 650000, cost: 80000, paid: 390000 } });
  assert.deepEqual(older.rows.map((r) => [r.key, r.estimate, r.actual]), [["resale", 600000, 650000], ["price", 400000, 390000], ["renovation", null, 80000], ["spread", null, 180000]]);
  const waiting = howItWent({ resale: null, price: 400000, renovation: 90000 }, {});
  assert.equal(waiting.rows[0].estimate, null);
  assert.deepEqual(waiting.missing, ["the sale price", "what the renovation cost", "the price you paid"]);
});

test("a card's photo: the first web address among the kept sources; uploads and unknown addresses passed over", () => {
  assert.equal(firstWebPhoto([{ from: "upload", n: 0 }, { from: "listing", url: "" }, { from: "listing", url: "https://photos.example/a.jpg" }]), "https://photos.example/a.jpg");
  assert.equal(firstWebPhoto([{ from: "link", url: "http://photos.example/b.jpg" }]), "http://photos.example/b.jpg");
  assert.equal(firstWebPhoto([{ from: "upload", n: 0 }]), null);
  assert.equal(firstWebPhoto(undefined), null);
  assert.equal(firstWebPhoto([{ from: "listing", url: "javascript:alert(1)" }]), null);
  assert.equal(firstWebPhoto([{ from: "listing", url: null }]), null);
});

type Row = { userId: string; stage: string; stageFacts: string | null; stageVersion: number };
/** A store in memory, with deals by owner, as the database's conditional write behaves. */
function memoryStore(rows: Record<string, Row>) {
  const events: { dealId: string; from: string; to: string; facts: unknown }[] = [];
  const store: StageStore = {
    async read(userId, dealId) {
      const r = rows[dealId];
      return r && r.userId === userId ? { stage: r.stage, stageFacts: r.stageFacts, stageVersion: r.stageVersion } : null;
    },
    async write({ userId, dealId, from, to, version, stageFacts, facts }) {
      const r = rows[dealId];
      if (!r || r.userId !== userId || r.stage !== from || r.stageVersion !== version) return false;
      r.stage = to;
      r.stageFacts = stageFacts;
      r.stageVersion++;
      events.push({ dealId, from, to, facts });
      return true;
    },
  };
  return { store, events, rows };
}

test("moving a deal: its owner moves it, with facts or without; another person cannot; a stale page is told, nothing written", async () => {
  const { store, events, rows } = memoryStore({ d1: { userId: "ann", stage: "saved", stageFacts: null, stageVersion: 0 }, d2: { userId: "bob", stage: "saved", stageFacts: null, stageVersion: 0 } });
  const v = () => rows.d1.stageVersion;
  // Signed out, someone else's deal, a stage that does not exist, a page with no version: refused.
  assert.equal((await moveStage(store, null, { dealId: "d1", from: "saved", to: "offer-planned", version: 0 }, TODAY)).ok, false);
  const other = await moveStage(store, "ann", { dealId: "d2", from: "saved", to: "offer-planned", version: 0 }, TODAY);
  assert.deepEqual(other, { ok: false, error: "That deal could not be found." });
  assert.equal(rows.d2.stage, "saved");
  assert.equal((await moveStage(store, "ann", { dealId: "d1", from: "saved", to: "sold", version: 0 }, TODAY)).ok, false);
  assert.match((await moveStage(store, "ann", { dealId: "d1", from: "saved", to: "offer-planned" }, TODAY) as { error: string }).error, /out of date/);
  // Without facts (Skip): nothing kept for the stage.
  assert.deepEqual(await moveStage(store, "ann", { dealId: "d1", from: "saved", to: "offer-planned", version: 0 }, TODAY), { ok: true, stage: "offer-planned", facts: {}, version: 1 });
  // Its details, saved; then the next stage with its own, the earlier stage's kept beside them.
  await moveStage(store, "ann", { dealId: "d1", from: "offer-planned", to: "offer-planned", facts: { offer: "$390,000" }, version: v() }, TODAY);
  const m2 = await moveStage(store, "ann", { dealId: "d1", from: "offer-planned", to: "offer-made", facts: { offer: 400000, date: "2026-11-29" }, version: v() }, TODAY);
  assert.deepEqual(m2, { ok: true, stage: "offer-made", facts: { "offer-planned": { offer: 390000 }, "offer-made": { offer: 400000, date: "2026-11-29" } }, version: 3 });
  // A page drawn before that move tries to move it from saved: refused, and nothing written.
  const before = events.length;
  const stale = await moveStage(store, "ann", { dealId: "d1", from: "saved", to: "passed", version: 0 }, TODAY);
  assert.match(!stale.ok ? stale.error : "", /moved to Offer made in another tab/);
  assert.equal(events.length, before);
  assert.equal(rows.d1.stage, "offer-made");
  // A bad fact refuses the move, nothing written.
  assert.equal((await moveStage(store, "ann", { dealId: "d1", from: "offer-made", to: "completed", facts: { sale: "a lot" }, version: v() }, TODAY)).ok, false);
  assert.equal(rows.d1.stage, "offer-made");
  // Staying put with no form sent writes nothing; Skip on a move keeps that stage's earlier figures.
  const n = events.length;
  assert.equal((await moveStage(store, "ann", { dealId: "d1", from: "offer-made", to: "offer-made", version: v() }, TODAY)).ok, true);
  assert.equal(events.length, n);
  assert.equal((await moveStage(store, "ann", { dealId: "d1", from: "offer-made", to: "offer-planned", version: v() }, TODAY)).ok, true);
  assert.deepEqual(JSON.parse(rows.d1.stageFacts ?? "{}")["offer-planned"], { offer: 390000 });
  // Clearing: the planned offer's form sent empty removes the figure.
  const cleared = await moveStage(store, "ann", { dealId: "d1", from: "offer-planned", to: "offer-planned", facts: { offer: "" }, version: v() }, TODAY);
  assert.equal(cleared.ok, true);
  assert.deepEqual(JSON.parse(rows.d1.stageFacts ?? "{}")["offer-planned"], {});
  assert.deepEqual(events.at(-1)?.facts, {});
  // Passed and back: nothing of its figures lost.
  assert.equal((await moveStage(store, "ann", { dealId: "d1", from: "offer-planned", to: "passed", version: v() }, TODAY)).ok, true);
  assert.equal((await moveStage(store, "ann", { dealId: "d1", from: "passed", to: "saved", version: v() }, TODAY)).ok, true);
  assert.equal(rows.d1.stage, "saved");
  assert.deepEqual(JSON.parse(rows.d1.stageFacts ?? "{}")["offer-made"], { offer: 400000, date: "2026-11-29" });
});

test("two tabs on the same stage: the second save, drawn before the first, is told and writes nothing over the newer figures", async () => {
  const { store, rows, events } = memoryStore({ d1: { userId: "ann", stage: "completed", stageFacts: JSON.stringify({ completed: { sale: 600000 } }), stageVersion: 4 } });
  // Tab A saves the cost; tab B, still showing version 4, saves only the sale price.
  const a = await moveStage(store, "ann", { dealId: "d1", from: "completed", to: "completed", facts: { sale: "600000", cost: "80000" }, version: 4 }, TODAY);
  assert.deepEqual(a.ok && [a.version, a.facts.completed], [5, { sale: 600000, cost: 80000 }]);
  const b = await moveStage(store, "ann", { dealId: "d1", from: "completed", to: "completed", facts: { sale: "610000" }, version: 4 }, TODAY);
  assert.deepEqual(b, { ok: false, error: "This deal's details were changed in another tab or window. Reload the page to see them." });
  assert.deepEqual(JSON.parse(rows.d1.stageFacts ?? "{}").completed, { sale: 600000, cost: 80000 });
  assert.equal(events.length, 1);
});

test("a write that loses the race (another tab between the read and the write) is told where the deal now is", async () => {
  const rows: Record<string, Row> = { d1: { userId: "ann", stage: "saved", stageFacts: null, stageVersion: 0 } };
  let moveTo: string | null = "renovating";
  const store: StageStore = {
    async read(userId, dealId) {
      const r = rows[dealId];
      return r && r.userId === userId ? { ...r } : null;
    },
    async write() {
      // Someone else wrote just before this write: a move, or (moveTo null) a save of the same stage's details.
      if (moveTo) rows.d1.stage = moveTo;
      rows.d1.stageVersion++;
      return false;
    },
  };
  const r = await moveStage(store, "ann", { dealId: "d1", from: "saved", to: "offer-planned", version: 0 }, TODAY);
  assert.match(!r.ok ? r.error : "", /moved to Renovating in another tab/);
  rows.d1 = { userId: "ann", stage: "completed", stageFacts: null, stageVersion: 0 };
  moveTo = null;
  const s = await moveStage(store, "ann", { dealId: "d1", from: "completed", to: "completed", facts: { sale: "1" }, version: 0 }, TODAY);
  assert.match(!s.ok ? s.error : "", /details were changed in another tab/);
});

/**
 * Against a real Postgres (opt-in, as the other database tests): the conditional update and the history row in one
 * transaction; another person's deal untouched; the analysis' columns and payload never changed by a move; the history
 * kept to its latest rows; the cards' photos signed as covers; the migration's backfill of the cover column.
 */
const url = process.env.FLIP_TEST_DATABASE_URL;
const local = url ? ["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(url).hostname) : false;
const skip = !url ? "FLIP_TEST_DATABASE_URL is not set" : !local ? "FLIP_TEST_DATABASE_URL must be a database on this machine" : false;

test("the database store: moves, history, owner only, stale refused, the analysis untouched, the history kept short and gone with the deal", { skip }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const { prismaStageStore, stageCountsOf, HISTORY_KEPT } = await import("./deal-stages-store.ts");
  const { dealCovers } = await import("./deal-covers.ts");
  const { photoUrlSigned } = await import("./pictures/listing-photo-sign.ts");
  const { listingPhotoKey } = await import("./pictures/listing-photo-store.ts");
  const { db } = await import("./db.ts");
  const user = `test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const payload = JSON.stringify({ report: { deal: { verdict: "GO" } } });
  const version = async (id: string) => (await db.deal.findUnique({ where: { id }, select: { stageVersion: true } }))?.stageVersion ?? -1;
  try {
    await db.deal.createMany({
      data: [
        { id: `${user}_a`, userId: user, title: "a", askingPrice: 1, verdict: "GO", arv: 2, maxOffer: 3, profit: 4, payload },
        { id: `${user}_b`, userId: `${user}_other`, title: "b", askingPrice: 1, verdict: "GO", arv: 2, maxOffer: 3, profit: 4, payload },
      ],
    });
    const store = prismaStageStore();
    const fresh = await db.deal.findUnique({ where: { id: `${user}_a` } });
    assert.deepEqual([fresh?.stage, fresh?.stageVersion, fresh?.coverUrl], ["saved", 0, null]);
    const m = await moveStage(store, user, { dealId: `${user}_a`, from: "saved", to: "offer-made", facts: { offer: 400000, date: "2026-11-29" }, version: 0 }, TODAY);
    assert.equal(m.ok, true);
    const a = await db.deal.findUnique({ where: { id: `${user}_a` } });
    assert.deepEqual([a?.stage, a?.stageVersion], ["offer-made", 1]);
    assert.ok(a?.stageChangedAt);
    assert.deepEqual(JSON.parse(a?.stageFacts ?? "{}"), { "offer-made": { offer: 400000, date: "2026-11-29" } });
    // The analysis: the payload and the columns as they were.
    assert.equal(a?.payload, payload);
    assert.deepEqual([a?.verdict, a?.arv, a?.maxOffer, a?.profit], ["GO", 2, 3, 4]);
    const events = await db.dealStageEvent.findMany({ where: { dealId: `${user}_a` } });
    assert.deepEqual(events.map((e) => [e.from, e.to, JSON.parse(e.facts ?? "null")]), [["saved", "offer-made", { offer: 400000, date: "2026-11-29" }]]);
    // A details save keeps when the stage changed; a save from a page showing an older version writes nothing.
    const changedAt = a?.stageChangedAt?.getTime();
    assert.equal((await moveStage(store, user, { dealId: `${user}_a`, from: "offer-made", to: "offer-made", facts: { offer: "405000", date: "" }, version: 1 }, new Date(TODAY.getTime() + 60_000))).ok, true);
    const a2 = await db.deal.findUnique({ where: { id: `${user}_a` } });
    assert.deepEqual([a2?.stageVersion, a2?.stageChangedAt?.getTime(), JSON.parse(a2?.stageFacts ?? "{}")["offer-made"]], [2, changedAt, { offer: 405000 }]);
    assert.equal((await moveStage(store, user, { dealId: `${user}_a`, from: "offer-made", to: "offer-made", facts: { offer: "1" }, version: 1 }, TODAY)).ok, false);
    assert.equal(JSON.parse((await db.deal.findUnique({ where: { id: `${user}_a` } }))?.stageFacts ?? "{}")["offer-made"].offer, 405000);
    // Stale stage: nothing written, no history row.
    assert.equal((await moveStage(store, user, { dealId: `${user}_a`, from: "saved", to: "passed", version: 2 }, TODAY)).ok, false);
    assert.equal(await db.dealStageEvent.count({ where: { dealId: `${user}_a` } }), 2);
    // Another person's deal: not found, untouched.
    assert.equal((await moveStage(store, user, { dealId: `${user}_b`, from: "saved", to: "completed", version: 0 }, TODAY)).ok, false);
    assert.equal((await db.deal.findUnique({ where: { id: `${user}_b` } }))?.stage, "saved");
    // The counts.
    const counts = await stageCountsOf(user);
    assert.equal(counts?.["offer-made"], 1);
    assert.equal(counts?.all, 1);
    // The history keeps the latest rows only: saved over and over, it stops growing, and the newest are the ones kept.
    for (let i = 0; i < HISTORY_KEPT + 5; i++) {
      const r = await moveStage(store, user, { dealId: `${user}_a`, from: "offer-made", to: "offer-made", facts: { offer: String(500000 + i) }, version: await version(`${user}_a`) }, new Date(TODAY.getTime() + (i + 2) * 1000));
      assert.equal(r.ok, true);
    }
    assert.equal(await db.dealStageEvent.count({ where: { dealId: `${user}_a` } }), HISTORY_KEPT);
    const newest = await db.dealStageEvent.findFirst({ where: { dealId: `${user}_a` }, orderBy: { at: "desc" } });
    assert.deepEqual(JSON.parse(newest?.facts ?? "{}"), { offer: 500000 + HISTORY_KEPT + 4 });
    // The cards' photos: from the cover column, signed as a cover (never usable as a room's), for this person only.
    const photo = "https://photos.example/house-1.jpg";
    const covers = await dealCovers(user, [{ id: `${user}_a`, coverUrl: photo }, { id: "none", coverUrl: null }, { id: "bad", coverUrl: "javascript:alert(1)" }]);
    assert.deepEqual([...covers.keys()], [`${user}_a`]);
    const cover = new URL(covers.get(`${user}_a`) ?? "", "https://renoflip.test");
    const sig = cover.searchParams.get("s") ?? "";
    assert.deepEqual([cover.searchParams.get("u"), cover.searchParams.get("k")], [photo, "cover"]);
    const key = await listingPhotoKey();
    assert.equal(photoUrlSigned(key, user, photo, sig, "cover"), true);
    assert.equal(photoUrlSigned(key, user, photo, sig, "room"), false);
    assert.equal(photoUrlSigned(key, `${user}_other`, photo, sig, "cover"), false);
    // Deleting the deal takes its history with it.
    await db.deal.deleteMany({ where: { id: `${user}_a`, userId: user } });
    assert.equal(await db.dealStageEvent.count({ where: { dealId: `${user}_a` } }), 0);
  } finally {
    await db.deal.deleteMany({ where: { userId: { in: [user, `${user}_other`] } } });
    await db.$disconnect();
  }
});

test("the migration's backfill of the cover column: the TOP-LEVEL photoSources only, the first web photo, unreadable payloads passed over", { skip }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const { db } = await import("./db.ts");
  // The backfill as the migration has it, run on a table of its own in a schema of its own (nothing else is touched).
  const sql = readFileSync(new URL("../prisma/migrations/20261202020000_deal_stages/migration.sql", import.meta.url), "utf8");
  const backfill = sql.slice(sql.indexOf("DO $$"));
  assert.match(backfill, /^DO \$\$[\s\S]*END \$\$;\s*$/);
  const schema = `backfill_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const rows: [string, string][] = [
    ["a", JSON.stringify({ report: {}, photoSources: [{ from: "upload", n: 0 }, { from: "listing", url: "https://photos.example/a.jpg" }] })],
    ["b", JSON.stringify({ report: {}, listing: { photoSources: [{ from: "listing", url: "https://evil.example/b.jpg" }] } })],
    ["c", JSON.stringify({ report: { note: "a\u0000b \ud83d" }, photoSources: [{ from: "listing", url: "https://photos.example/c.jpg" }] })],
    ["d", JSON.stringify({ photoSources: [{ from: "upload", n: 0 }] })],
    ["e", JSON.stringify({ photoSources: [{ from: "listing", url: "javascript:alert(1)" }, { from: "listing", url: "" }, { from: "link", url: `https://x.example/${"y".repeat(2100)}` }] })],
    ["f", JSON.stringify({ listing: { photoSources: [{ from: "listing", url: "https://evil.example/f.jpg" }] }, photoSources: [{ from: "link", url: "http://photos.example/f.jpg" }] })],
    ["g", "not json at all, \"photoSources\": [1]"],
  ];
  try {
    const found = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
      await tx.$executeRawUnsafe(`SET LOCAL search_path TO "${schema}"`);
      await tx.$executeRawUnsafe(`CREATE TABLE "Deal" ("id" TEXT PRIMARY KEY, "payload" TEXT NOT NULL, "coverUrl" TEXT)`);
      for (const [id, payload] of rows) await tx.$executeRawUnsafe(`INSERT INTO "Deal" ("id", "payload") VALUES ($1, $2)`, id, payload);
      await tx.$executeRawUnsafe(backfill);
      return tx.$queryRawUnsafe<{ id: string; coverUrl: string | null }[]>(`SELECT "id", "coverUrl" FROM "Deal" ORDER BY "id"`);
    });
    assert.deepEqual(Object.fromEntries(found.map((r) => [r.id, r.coverUrl])), { a: "https://photos.example/a.jpg", b: null, c: null, d: null, e: null, f: "http://photos.example/f.jpg", g: null });
  } finally {
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await db.$disconnect();
  }
});
