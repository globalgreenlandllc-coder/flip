import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanZips, needsWords, openUntil, passOpen, passPeriod, pulledForward, refundOwed, searchNeeds, untilWords, ZIP_PASS_DAYS, type ZipPass } from "./zip-pass.ts";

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
    lines: ["98000: your free ZIP code. It stays open for 7 days.", "An open ZIP code can be searched as often as you like, with any price range, target or repair level. Listing analyses are separate."],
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
