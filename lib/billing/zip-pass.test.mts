import { test } from "node:test";
import assert from "node:assert/strict";
import { CHECK_RESERVED_MS, checksAllowed, cleanZips, needsWords, openPass, openUntil, passOpen, passPeriod, planZipsUsed, pulledForward, refundOwed, searchNeeds, untilWords, ZIP_PASS_DAYS, type ZipCheck, type ZipPass } from "./zip-pass.ts";

const T = new Date("2026-12-02T12:00:00Z");
const days = (n: number) => new Date(T.getTime() + n * 86_400_000);
let n = 0;
const pass = (over: Partial<ZipPass>): ZipPass => ({ id: `p${++n}`, userId: "ann", mode: "live", zip: "98000", source: "purchase", purchaseId: "pur1", startsAt: T, until: days(ZIP_PASS_DAYS), endedAt: null, searchedAt: null, failedAt: null, ...over });

test("a pass is open from its start until its end, in the mode it was paid in; the free one in any", () => {
  assert.equal(passOpen(pass({}), T, "live"), true);
  assert.equal(passOpen(pass({}), days(7), "live"), false);
  assert.equal(passOpen(pass({}), days(6.99), "live"), true);
  assert.equal(passOpen(pass({ startsAt: days(1) }), T, "live"), false);
  // Paid with a test key: nothing where a live key is connected; ended by a refund: nothing.
  assert.equal(passOpen(pass({ mode: "test" }), T, "live"), false);
  assert.equal(passOpen(pass({ endedAt: T }), days(1), "live"), false);
  for (const mode of ["live", "test", null] as const) assert.equal(passOpen(pass({ mode: "free", source: "free", purchaseId: null }), T, mode), true);
});

test("until when a ZIP code is open: passes that follow on are one stretch; a gap, an ended one or another ZIP code is not", () => {
  const first = pass({});
  const next = pass({ startsAt: days(7), until: days(14) });
  assert.deepEqual(openUntil([first, next], "98000", T, "live"), days(14));
  assert.deepEqual(openUntil([first, pass({ startsAt: days(8), until: days(15) })], "98000", T, "live"), days(7));
  assert.deepEqual(openUntil([first, { ...next, endedAt: T }], "98000", T, "live"), days(7));
  assert.equal(openUntil([first], "98001", T, "live"), null);
  assert.equal(openUntil([pass({ startsAt: days(1), until: days(8) })], "98000", T, "live"), null);
  assert.equal(openUntil([first], "98000", days(8), "live"), null);
});

test("a ZIP code paid for again while it is open runs on from where it ends: nothing paid for is lost", () => {
  assert.deepEqual(passPeriod([], "98000", T, "live"), { startsAt: T, until: days(7) });
  assert.deepEqual(passPeriod([pass({})], "98000", days(2), "live"), { startsAt: days(7), until: days(14) });
  // Run out, or another ZIP code: from now.
  assert.deepEqual(passPeriod([pass({})], "98000", days(9), "live"), { startsAt: days(9), until: days(16) });
  assert.deepEqual(passPeriod([pass({})], "98001", days(2), "live"), { startsAt: days(2), until: days(9) });
});

test("what a search needs: the open ones, then the free ZIP code on the first that is not, and the rest bought", () => {
  const fresh = searchNeeds({ zips: ["98000", "98001", "98002"], passes: [], at: T, mode: "live" });
  assert.deepEqual(fresh, { open: [], needs: [{ zip: "98000", how: "free" }, { zip: "98001", how: "buy" }, { zip: "98002", how: "buy" }] });
  // The free one used (even run out): everything new is bought. An open one needs nothing.
  const free = pass({ mode: "free", source: "free", purchaseId: null, zip: "98000" });
  assert.deepEqual(searchNeeds({ zips: ["98000", "98001"], passes: [free], at: T, mode: "live" }), { open: [{ zip: "98000", until: days(7) }], needs: [{ zip: "98001", how: "buy" }] });
  assert.deepEqual(searchNeeds({ zips: ["98000"], passes: [free], at: days(8), mode: "live" }), { open: [], needs: [{ zip: "98000", how: "buy" }] });
  // A bought one open, the free one still unused: the free one goes to the first ZIP code that is not open.
  assert.deepEqual(searchNeeds({ zips: ["98000", "98001"], passes: [pass({})], at: T, mode: "live" }), { open: [{ zip: "98000", until: days(7) }], needs: [{ zip: "98001", how: "free" }] });
});

test("the words before anything is searched or charged: which are free, which are bought, and the sum", () => {
  assert.deepEqual(needsWords([{ zip: "98000", how: "free" }], 1500), {
    title: "Use your free ZIP code on 98000",
    lines: ["98000: your free ZIP code. It stays open for 7 days.", "An open ZIP code can be searched as often as you like, with any price range, target or repair level, in three setups you can compare. Listing analyses are separate."],
    totalCents: 0,
  });
  const one = needsWords([{ zip: "98001", how: "buy" }], 1500);
  assert.equal(one.title, "Open ZIP code 98001 for $15");
  assert.equal(one.lines[0], "98001: $15. It stays open for 7 days.");
  const mixed = needsWords([{ zip: "98000", how: "free" }, { zip: "98001", how: "buy" }, { zip: "98002", how: "buy" }], 1550);
  assert.equal(mixed.title, "Open 2 ZIP codes for $31");
  assert.equal(mixed.lines[0], "98000: your free ZIP code. It stays open for 7 days.");
  assert.equal(mixed.lines[1], "98001 and 98002: $15.50 each, $31 together. Each stays open for 7 days.");
  assert.equal(mixed.totalCents, 3100);
  assert.equal(untilWords(days(7)), "Dec 9");
});

test("ZIP codes handed in: five digits, each once, five at most; anything else is none", () => {
  assert.deepEqual(cleanZips(["98000", "98001", "98000"]), ["98000", "98001"]);
  for (const bad of [null, "98000", [], ["9800"], ["98000", 98001], ["98000", "<script>"], ["1", "2", "3", "4", "5", "6"].map((d) => `9800${d}`)]) assert.equal(cleanZips(bad), null, JSON.stringify(bad));
});

test("an earlier pass ended (its payment refunded): the ones that were to follow are pulled forward, each keeping its length", () => {
  // Paid twice: A open Dec 2 to 9, B to follow Dec 9 to 16. A is refunded on day 2: B starts then, for its 7 days.
  const a = pass({ endedAt: days(2) });
  const b = pass({ startsAt: days(7), until: days(14) });
  assert.deepEqual(pulledForward([a, b], "98000", days(2), "live"), [{ id: b.id, startsAt: days(2), until: days(9) }]);
  // A third behind it follows on; one already open, or of another ZIP code, does not move.
  const c = pass({ startsAt: days(14), until: days(21) });
  assert.deepEqual(pulledForward([a, b, c], "98000", days(2), "live"), [{ id: b.id, startsAt: days(2), until: days(9) }, { id: c.id, startsAt: days(9), until: days(16) }]);
  assert.deepEqual(pulledForward([pass({}), b], "98000", days(2), "live"), []);
  assert.deepEqual(pulledForward([a, pass({ zip: "98001", startsAt: days(7), until: days(14) })], "98000", days(2), "live"), []);
});

test("the owner's refund rule: a search that worked is paid for, even with no deals; one that failed and never worked is owed a refund", () => {
  // Never tried: nothing is owed by the rule. Worked: paid for, whatever it found, and whatever failed before or after.
  assert.equal(refundOwed(pass({})), false);
  assert.equal(refundOwed(pass({ searchedAt: T })), false);
  assert.equal(refundOwed(pass({ searchedAt: T, failedAt: days(1) })), false);
  // Failed, and none ever worked: owed.
  assert.equal(refundOwed(pass({ failedAt: T })), true);
  // Already refunded (closed), or the free one: nothing to refund.
  assert.equal(refundOwed(pass({ failedAt: T, endedAt: days(1) })), false);
  assert.equal(refundOwed(pass({ failedAt: T, source: "free", mode: "free", purchaseId: null })), false);
});

test("on the monthly plan: after the free one, the ZIP codes the plan still includes this billing cycle, then a purchase", () => {
  const spent = pass({ mode: "free", source: "free", purchaseId: null, zip: "98009", startsAt: days(-30), until: days(-23) });
  assert.deepEqual(searchNeeds({ zips: ["98000", "98001", "98002", "98003"], passes: [], at: T, mode: "live", planLeft: 2 }).needs, [{ zip: "98000", how: "free" }, { zip: "98001", how: "plan" }, { zip: "98002", how: "plan" }, { zip: "98003", how: "buy" }]);
  assert.deepEqual(searchNeeds({ zips: ["98000", "98001"], passes: [spent], at: T, mode: "live", planLeft: 1 }).needs, [{ zip: "98000", how: "plan" }, { zip: "98001", how: "buy" }]);
  // No plan, or nothing left of it: bought, as for anyone.
  assert.deepEqual(searchNeeds({ zips: ["98000"], passes: [spent], at: T, mode: "live", planLeft: 0 }).needs, [{ zip: "98000", how: "buy" }]);
  assert.deepEqual(searchNeeds({ zips: ["98000"], passes: [spent], at: T, mode: "live", planLeft: -3 }).needs, [{ zip: "98000", how: "buy" }]);
  // Counted over the billing cycle: the plan's passes that began in it, in the mode of the key connected. Not the free
  // one, not a bought one, not one of the cycle before, not a test key's.
  const mine = [
    pass({ source: "plan", purchaseId: null, zip: "98001", startsAt: days(-2), until: days(5) }),
    pass({ source: "plan", purchaseId: null, zip: "98002", startsAt: days(-20), until: days(-13) }),
    spent,
    pass({}),
    pass({ source: "plan", mode: "test", purchaseId: null, zip: "98003" }),
  ];
  assert.deepEqual([planZipsUsed(mine, days(-10), "live"), planZipsUsed(mine, days(-30), "live"), planZipsUsed(mine, days(1), "live"), planZipsUsed(mine, days(-10), "test")], [1, 2, 0, 1]);
  // One opened late in a cycle stays open for its days, past the cycle's end.
  assert.deepEqual(openUntil(mine, "98001", days(4), "live"), days(5));
});

test("the words for a subscriber: the included ZIP codes are named as the plan's, with what is left after them; only what is bought is charged", () => {
  const one = needsWords([{ zip: "98001", how: "plan" }], 1500, { left: 5, of: 5 });
  assert.deepEqual([one.title, one.lines[0], one.totalCents], ["Use an included ZIP code on 98001", "98001: one of the ZIP codes your monthly plan includes (4 of 5 left this billing month after it). It stays open for 7 days.", 0]);
  const two = needsWords([{ zip: "98001", how: "plan" }, { zip: "98002", how: "plan" }], 1500, { left: 2, of: 5 });
  assert.deepEqual([two.title, two.lines[0]], ["Use 2 included ZIP codes on 98001 and 98002", "98001 and 98002: 2 of the ZIP codes your monthly plan includes (0 of 5 left this billing month after them). Each stays open for 7 days."]);
  assert.equal(needsWords([{ zip: "98000", how: "free" }, { zip: "98001", how: "plan" }], 1500, { left: 5, of: 5 }).title, "Open 98000 and 98001 with your free and included ZIP codes");
  const over = needsWords([{ zip: "98001", how: "plan" }, { zip: "98002", how: "buy" }], 1500, { left: 1, of: 5 });
  assert.deepEqual([over.title, over.totalCents, over.lines[1]], ["Open ZIP code 98002 for $15", 1500, "98002: $15. It stays open for 7 days."]);
});

test("Check homes: each open ZIP code lets so many of its homes be checked; one checked before goes again for nothing; a place held too long is let go", () => {
  const open = pass({ id: "a", zip: "98000" });
  const next = pass({ id: "b", zip: "98000", startsAt: days(7), until: days(14) });
  // The pass whose days are running, not the one that follows it.
  assert.deepEqual([openPass([next, open], "98000", T, "live")?.id, openPass([next, open], "98000", days(8), "live")?.id, openPass([open], "98001", T, "live"), openPass([open], "98000", T, "test")], ["a", "b", null, null]);
  const check = (listingId: string, status: "reserved" | "done", at = T, passId = "a"): ZipCheck => ({ id: `c-${listingId}`, passId, userId: "ann", zip: "98000", listingId, status, at });
  const homes = (...ids: string[]) => ids.map((id) => ({ id, zip: "98000" }));
  const q = { passes: [open, next], at: T, mode: "live" as const, perPass: 3 };
  // Three places: the first three, in the order asked.
  assert.deepEqual(checksAllowed({ ...q, homes: homes("h1", "h2", "h3", "h4"), checks: [] }), {
    allowed: ["h1", "h2", "h3"],
    reserve: ["h1", "h2", "h3"].map((listingId) => ({ passId: "a", zip: "98000", listingId })),
    places: ["h1", "h2", "h3"].map((id) => ({ id, passId: "a", zip: "98000", own: true })),
    refused: ["h4"],
    zips: [{ zip: "98000", used: 3, of: 3 }],
  });
  // Two done: one of them goes again for nothing, and one place is left.
  const had = [check("h1", "done"), check("h2", "done")];
  const again = checksAllowed({ ...q, homes: homes("h1", "h5", "h6"), checks: had });
  assert.deepEqual([again.allowed, again.reserve.map((r) => r.listingId), again.refused, again.zips], [["h1", "h5"], ["h5"], ["h6"], [{ zip: "98000", used: 3, of: 3 }]]);
  // Each home let through says the pass it counts on, and whether its place is this request's own to give back.
  assert.deepEqual(again.places, [{ id: "h1", passId: "a", zip: "98000", own: false }, { id: "h5", passId: "a", zip: "98000", own: true }]);
  // A home another look has reserved right now goes ahead on that place: it is not this request's own.
  assert.deepEqual(checksAllowed({ ...q, homes: homes("h7"), checks: [...had, check("h7", "reserved")] }).places, [{ id: "h7", passId: "a", zip: "98000", own: false }]);
  // A place reserved counts for ten minutes (a look still running), then no longer.
  const held = [...had, check("h7", "reserved")];
  assert.deepEqual(checksAllowed({ ...q, homes: homes("h8"), checks: held }).refused, ["h8"]);
  assert.deepEqual(checksAllowed({ ...q, at: new Date(T.getTime() + CHECK_RESERVED_MS), homes: homes("h8"), checks: held }).allowed, ["h8"]);
  // The pass that follows has places of its own.
  assert.deepEqual(checksAllowed({ ...q, at: days(8), homes: homes("h9"), checks: [check("h1", "done"), check("h2", "done"), check("h3", "done")] }).zips, [{ zip: "98000", used: 1, of: 3 }]);
  // A home whose ZIP code is not open to the person, or that names none, is not allowed.
  assert.deepEqual(checksAllowed({ ...q, homes: [{ id: "x", zip: "98001" }, { id: "y", zip: null }], checks: [] }), { allowed: [], reserve: [], places: [], refused: ["x", "y"], zips: [] });
});
