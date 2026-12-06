/**
 * Admin → Users & money: a payment read from Stripe as it is, whose it is and what it bought, the sums (what was paid,
 * went back, Stripe took, is kept, has arrived), what each account did and how its analyses ended, and the page's
 * one-sentence summary.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { NOTHING_DONE, balanceOf, byPerson, byWhat, didAnything, didOf, didWords, disputeOutcome, dollars, failuresByWhy, lineUp, moneyOf, monthlyNow, paymentFromCharge, payoutFrom, payoutWords, runKindWords, runResult, runsWords, split, stateOf, summaryWords, totalsOf, userCounts, userRows, wayWords, whatFor, whereWords, type Line, type Payment, type Records, type Run } from "./money.ts";

const T = Date.parse("2026-12-04T18:00:00Z");
const unix = (ms: number) => Math.floor(ms / 1000);
const DAY = 86_400_000;

const charge = (over: Record<string, unknown> = {}) => ({
  id: "ch_1",
  object: "charge",
  created: unix(T),
  currency: "usd",
  amount: 12_900,
  amount_refunded: 0,
  status: "succeeded",
  paid: true,
  disputed: false,
  customer: "cus_dana",
  payment_intent: "pi_1",
  description: "Subscription creation",
  metadata: {},
  payment_method_details: { type: "card", card: { brand: "visa", last4: "4242", wallet: null } },
  balance_transaction: { id: "txn_1", fee: 404, net: 12_496, status: "available", available_on: unix(T) },
  ...over,
});

test("how it was paid: the card's brand or the wallet, never the card's digits", () => {
  assert.equal(wayWords({ type: "card", card: { brand: "visa", last4: "4242" } }), "Visa card");
  assert.equal(wayWords({ type: "card", card: { brand: "mastercard", last4: "4444", wallet: { type: "apple_pay" } } }), "Apple Pay (Mastercard)");
  assert.equal(wayWords({ type: "card", card: { brand: "unknown" } }), "Card");
  assert.equal(wayWords({ type: "card", card: { wallet: { type: "google_pay" } } }), "Google Pay");
  assert.equal(wayWords({ type: "cashapp", cashapp: {} }), "Cash App Pay");
  assert.equal(wayWords({ type: "klarna" }), "Klarna");
  assert.equal(wayWords({ type: "some_new_way" }), "Some new way");
  for (const none of [null, undefined, "card", {}, { type: 5 }]) assert.equal(wayWords(none), null);
  for (const d of [{ type: "card", card: { brand: "visa", last4: "4242" } }, { type: "card", card: { brand: "amex", last4: "0005", wallet: { type: "apple_pay" } } }]) assert.ok(!/\d/.test(wayWords(d) ?? ""));
});

test("a payment is read from Stripe's charge as it is: the money, the fee, and whether it has reached the balance", () => {
  const { payment, otherCurrency } = paymentFromCharge(charge());
  assert.equal(otherCurrency, false);
  assert.deepEqual(payment, { id: "ch_1", at: new Date(unix(T) * 1000), customer: "cus_dana", paymentIntent: "pi_1", amount: 12_900, refunded: 0, fee: 404, status: "paid", dispute: null, description: "Subscription creation", marked: null, way: "Visa card", arrived: true, arrivesOn: null });
  // A disputed charge is "open" until its outcome is read; the checkout's own mark is kept.
  assert.equal(paymentFromCharge(charge({ disputed: true })).payment?.dispute, "open");
  assert.equal(paymentFromCharge(charge({ metadata: { app: "renoflip", kind: "zip", userId: "user_x" } })).payment?.marked, "zip");
  // Objects where ids could be, money still on its way, a fee not known yet.
  const p2 = paymentFromCharge(charge({ customer: { id: "cus_eli" }, payment_intent: { id: "pi_2" }, balance_transaction: { fee: 59, status: "pending", available_on: unix(T + 2 * DAY) } })).payment;
  assert.equal(p2?.customer, "cus_eli");
  assert.equal(p2?.paymentIntent, "pi_2");
  assert.equal(p2?.arrived, false);
  assert.equal(p2?.arrivesOn?.getTime(), unix(T + 2 * DAY) * 1000);
  const p3 = paymentFromCharge(charge({ balance_transaction: "txn_not_expanded" })).payment;
  assert.equal(p3?.fee, null);
  assert.equal(p3?.arrived, null);
  assert.equal(paymentFromCharge(charge({ status: "failed", paid: false, balance_transaction: null })).payment?.status, "failed");
  assert.equal(paymentFromCharge(charge({ status: "pending", paid: false })).payment?.status, "pending");
  assert.equal(paymentFromCharge(charge({ customer: null })).payment?.customer, null);
});

test("what is not a payment RenoFlip counts is none, and another currency is told apart", () => {
  for (const junk of [null, undefined, "ch_1", 5, [], {}, { id: "ch_1" }, { created: unix(T) }]) assert.deepEqual(paymentFromCharge(junk), { payment: null, otherCurrency: false });
  assert.deepEqual(paymentFromCharge(charge({ currency: "eur" })), { payment: null, otherCurrency: true });
  assert.equal(paymentFromCharge(charge({ currency: "USD" })).payment?.amount, 12_900);
  // Nonsense numbers do not become money.
  const odd = paymentFromCharge(charge({ amount: -5, amount_refunded: "x" })).payment;
  assert.equal(odd?.amount, 0);
  assert.equal(odd?.refunded, 0);
});

const RECORDS: Records = {
  customers: new Map([["cus_dana", "user_dana"], ["cus_eli", "user_eli"], ["cus_owner", "user_owner"]]),
  purchases: new Map([["pi_report", { kind: "report", credits: 1 }], ["pi_zip", { kind: "zip", credits: 3 }], ["pi_zip1", { kind: "zip", credits: 1 }], ["pi_odd", { kind: "gift", credits: 1 }]]),
  planCustomers: new Set(["cus_dana"]),
  ownIds: new Set(["user_owner"]),
};

test("what a payment was for: the purchase recorded for it, else a month of the plan, else Other", () => {
  assert.deepEqual(whatFor({ paymentIntent: "pi_report", customer: "cus_eli", description: null, marked: null }, RECORDS), { what: "report", whatWords: "Single listing analysis" });
  assert.deepEqual(whatFor({ paymentIntent: "pi_zip", customer: "cus_eli", description: null, marked: null }, RECORDS), { what: "zip", whatWords: "ZIP-code search (3 ZIP codes)" });
  assert.deepEqual(whatFor({ paymentIntent: "pi_zip1", customer: "cus_eli", description: null, marked: null }, RECORDS), { what: "zip", whatWords: "ZIP-code search (1 ZIP code)" });
  // A purchase wins over the customer having a plan: someone on the plan can buy ZIP codes too.
  assert.equal(whatFor({ paymentIntent: "pi_zip", customer: "cus_dana", description: null, marked: null }, RECORDS).what, "zip");
  assert.deepEqual(whatFor({ paymentIntent: "pi_x", customer: "cus_eli", description: "Subscription update", marked: null }, RECORDS), { what: "plan", whatWords: "Monthly plan" });
  assert.equal(whatFor({ paymentIntent: "pi_y", customer: "cus_dana", description: null, marked: null }, RECORDS).what, "plan");
  assert.equal(whatFor({ paymentIntent: "pi_z", customer: "cus_eli", description: "A payment made by hand", marked: null }, RECORDS).what, "other");
  assert.equal(whatFor({ paymentIntent: null, customer: null, description: null, marked: null }, RECORDS).what, "other");
  assert.equal(whatFor({ paymentIntent: "pi_odd", customer: "cus_eli", description: null, marked: null }, RECORDS).what, "other");
  // No purchase recorded yet (or the try was declined): the checkout's own mark says what was being bought, so a
  // subscriber's ZIP codes are never read as a month of the plan (the review of 2026-12-04).
  assert.deepEqual(whatFor({ paymentIntent: "pi_new", customer: "cus_dana", description: null, marked: "zip" }, RECORDS), { what: "zip", whatWords: "ZIP-code search" });
  assert.deepEqual(whatFor({ paymentIntent: "pi_new", customer: "cus_dana", description: null, marked: "report" }, RECORDS), { what: "report", whatWords: "Single listing analysis" });
  assert.equal(whatFor({ paymentIntent: "pi_new", customer: "cus_dana", description: null, marked: "plan" }, RECORDS).what, "plan");
  assert.equal(whatFor({ paymentIntent: "pi_new", customer: "cus_eli", description: null, marked: "something" }, RECORDS).what, "other");
});

test("a dispute's outcome: won (or never a chargeback) leaves the money; lost took it; anything else is still open", () => {
  assert.equal(disputeOutcome("won"), "won");
  assert.equal(disputeOutcome("warning_closed"), "won");
  assert.equal(disputeOutcome("prevented"), "won");
  assert.equal(disputeOutcome("lost"), "lost");
  for (const open of ["needs_response", "under_review", "warning_needs_response", "something_new", undefined, null]) assert.equal(disputeOutcome(open), "open");
});

const pay = (over: Partial<Payment> = {}): Payment => ({ id: "ch", at: new Date(T), customer: "cus_dana", paymentIntent: "pi", amount: 12_900, refunded: 0, fee: 404, status: "paid", dispute: null, description: "Subscription creation", marked: null, way: "Visa card", arrived: true, arrivesOn: null, ...over });

test("only the payments of RenoFlip's own customers are lined up, newest first, the admins' own marked", () => {
  const { lines, notOurs } = lineUp(
    [pay({ id: "a", at: new Date(T - DAY) }), pay({ id: "b", customer: "cus_stranger" }), pay({ id: "c", customer: null }), pay({ id: "d", customer: "cus_owner", at: new Date(T) }), pay({ id: "e", customer: "cus_eli", paymentIntent: "pi_report", description: null, amount: 1_000, at: new Date(T - 2 * DAY) })],
    RECORDS,
  );
  assert.equal(notOurs, 2);
  assert.deepEqual(lines.map((l) => [l.id, l.userId, l.what, l.own]), [["d", "user_owner", "plan", true], ["a", "user_dana", "plan", false], ["e", "user_eli", "report", false]]);
  const parts = split(lines);
  assert.deepEqual(parts.customers.map((l) => l.id), ["a", "e"]);
  assert.deepEqual(parts.own.map((l) => l.id), ["d"]);
});

test("one payment's money: paid, given back, held by a dispute, Stripe's fee, and what is kept", () => {
  assert.deepEqual(moneyOf(pay()), { paid: 12_900, refunded: 0, disputed: 0, fees: 404, kept: 12_496 });
  assert.deepEqual(moneyOf(pay({ refunded: 12_900 })), { paid: 12_900, refunded: 12_900, disputed: 0, fees: 404, kept: -404 });
  assert.deepEqual(moneyOf(pay({ refunded: 2_900 })), { paid: 12_900, refunded: 2_900, disputed: 0, fees: 404, kept: 9_596 });
  // A dispute holds what was not already given back, while the bank decides and when it is lost; a won one holds nothing.
  assert.deepEqual(moneyOf(pay({ dispute: "open", refunded: 2_900 })), { paid: 12_900, refunded: 2_900, disputed: 10_000, fees: 404, kept: -404 });
  assert.deepEqual(moneyOf(pay({ dispute: "lost" })), { paid: 12_900, refunded: 0, disputed: 12_900, fees: 404, kept: -404 });
  assert.deepEqual(moneyOf(pay({ dispute: "won" })), { paid: 12_900, refunded: 0, disputed: 0, fees: 404, kept: 12_496 });
  assert.deepEqual(moneyOf(pay({ fee: null })), { paid: 12_900, refunded: 0, disputed: 0, fees: 0, kept: 12_900 });
  // More given back than paid cannot be: it is held to the payment.
  assert.equal(moneyOf(pay({ refunded: 99_999 })).refunded, 12_900);
  for (const status of ["failed", "pending"] as const) assert.deepEqual(moneyOf(pay({ status })), { paid: 0, refunded: 0, disputed: 0, fees: 0, kept: 0 });
});

const line = (over: Partial<Line> = {}): Line => ({ ...pay(), userId: "user_dana", what: "plan", whatWords: "Monthly plan", own: false, ...over });

test("the sums: payments that went through are money; tries that did not are counted and are none", () => {
  const lines = [
    line({ id: "1" }),
    line({ id: "2", userId: "user_eli", what: "zip", amount: 1_500, fee: 74, arrived: false, arrivesOn: new Date(T + DAY) }),
    line({ id: "3", userId: "user_eli", what: "report", amount: 1_000, fee: null, refunded: 1_000, arrived: null }),
    line({ id: "4", userId: "user_fay", status: "failed", fee: null, arrived: null }),
    line({ id: "5", userId: "user_fay", status: "pending", fee: null, arrived: null }),
    line({ id: "6", userId: "user_gus", amount: 12_900, fee: 404, dispute: "open" }),
  ];
  const t = totalsOf(lines);
  // What reached the balance, and what is on its way, are after Stripe's fee: the plan 12,496, the disputed one -404,
  // the ZIP codes 1,426 on their way; the refunded one's whereabouts Stripe did not say.
  assert.deepEqual(t, { payments: 4, payers: 3, paid: 28_300, refunded: 1_000, disputed: 12_900, fees: 882, kept: 13_518, arrived: 12_092, onItsWay: 1_426, feesUnknown: 1, failed: 1, pending: 1 });
  assert.equal(t.kept, t.paid - t.refunded - t.disputed - t.fees);
  // With every payment's whereabouts known, what arrived and what is on its way add up to what is kept.
  const placed = totalsOf(lines.filter((l) => l.arrived !== null));
  assert.equal(placed.arrived + placed.onItsWay, placed.kept);
  assert.deepEqual(totalsOf([]), { payments: 0, payers: 0, paid: 0, refunded: 0, disputed: 0, fees: 0, kept: 0, arrived: 0, onItsWay: 0, feesUnknown: 0, failed: 0, pending: 0 });
});

test("what people paid for, and who paid: only what went through, the most first", () => {
  const lines = [
    line({ id: "1", at: new Date(T - 30 * DAY) }),
    line({ id: "2", at: new Date(T) }),
    line({ id: "3", what: "zip", amount: 1_500, fee: 74, way: "Cash App Pay" }),
    line({ id: "4", userId: "user_eli", what: "report", amount: 1_000, fee: 59, way: "Klarna", at: new Date(T - DAY) }),
    line({ id: "5", userId: "user_eli", what: "report", status: "failed", fee: null }),
    line({ id: "6", userId: "user_fay", status: "failed", fee: null }),
  ];
  assert.deepEqual(byWhat(lines).map((w) => [w.what, w.payments, w.payers, w.paid, w.kept]), [["plan", 2, 1, 25_800, 24_992], ["report", 1, 1, 1_000, 941], ["zip", 1, 1, 1_500, 1_426]]);
  const people = byPerson(lines);
  assert.deepEqual(people.map((p) => [p.userId, p.payments, p.paid, p.kept]), [["user_dana", 3, 27_300, 26_418], ["user_eli", 1, 1_000, 941]]);
  assert.deepEqual(people[0].whats, [{ what: "plan", times: 2 }, { what: "zip", times: 1 }]);
  assert.deepEqual(people[0].ways, ["Visa card", "Cash App Pay"]);
  assert.equal(people[0].lastAt.getTime(), T);
  // Someone whose every try failed paid nothing: no line.
  assert.ok(!people.some((p) => p.userId === "user_fay"));
});

test("money and states in words", () => {
  assert.equal(dollars(0), "$0.00");
  assert.equal(dollars(123_450), "$1,234.50");
  assert.equal(dollars(-404), "-$4.04");
  assert.deepEqual(stateOf(pay()), { words: "Paid", look: "good" });
  assert.deepEqual(stateOf(pay({ refunded: 12_900 })), { words: "Refunded", look: "back" });
  assert.deepEqual(stateOf(pay({ refunded: 500 })), { words: "Partly refunded ($5.00 back)", look: "back" });
  assert.deepEqual(stateOf(pay({ dispute: "open" })), { words: "Disputed: the bank is deciding", look: "bad" });
  assert.deepEqual(stateOf(pay({ dispute: "lost" })), { words: "Dispute lost: the money went back", look: "bad" });
  assert.deepEqual(stateOf(pay({ dispute: "won" })), { words: "Paid (a dispute was won)", look: "good" });
  assert.deepEqual(stateOf(pay({ status: "failed" })), { words: "Did not go through", look: "bad" });
  assert.deepEqual(stateOf(pay({ status: "pending" })), { words: "Not settled yet", look: "wait" });
  const day = (d: Date) => d.toISOString().slice(5, 10);
  assert.equal(whereWords(pay(), day), "In your Stripe balance");
  assert.equal(whereWords(pay({ arrived: false, arrivesOn: new Date("2026-12-06T12:00:00Z") }), day), "On its way (12-06)");
  assert.equal(whereWords(pay({ arrived: false }), day), "On its way");
  assert.equal(whereWords(pay({ arrived: null }), day), null);
  assert.equal(whereWords(pay({ status: "failed" }), day), null);
});

test("every month as things stand, the Stripe balance, and a payout to the bank", () => {
  // A plan set to stop is not next month's money; an admin's own plan is nobody's.
  assert.deepEqual(monthlyNow([{ userId: "a", priceCents: 12_900, stopping: false }, { userId: "b", priceCents: 9_900, stopping: false }, { userId: "user_owner", priceCents: 12_900, stopping: false }, { userId: "c", priceCents: null, stopping: false }, { userId: "d", priceCents: 12_900, stopping: true }], new Set(["user_owner"])), { people: 3, cents: 22_800, stopping: 1 });
  assert.deepEqual(monthlyNow([], new Set()), { people: 0, cents: 0, stopping: 0 });
  assert.deepEqual(balanceOf({ available: [{ amount: 5_000, currency: "usd" }, { amount: 900, currency: "eur" }], pending: [{ amount: 1_500, currency: "usd" }, { amount: 250, currency: "USD" }] }), { available: 5_000, pending: 1_750 });
  assert.deepEqual(balanceOf({}), { available: 0, pending: 0 });
  assert.equal(balanceOf(null), null);
  assert.deepEqual(payoutFrom({ id: "po_1", amount: 12_000, currency: "usd", arrival_date: unix(T), status: "paid" }), { id: "po_1", amount: 12_000, arrival: new Date(unix(T) * 1000), status: "paid" });
  assert.equal(payoutFrom({ id: "po_2", amount: 1, currency: "eur", arrival_date: unix(T) }), null);
  assert.equal(payoutFrom({ amount: 1 }), null);
  assert.equal(payoutWords("paid"), "In your bank");
  assert.equal(payoutWords("in_transit"), "On its way to your bank");
  assert.equal(payoutWords("something_new"), "something_new");
});

test("what each account did, from the records' counts: a run that gave a result worked, the rest failed", () => {
  const did = didOf({
    ended: [
      { userId: "a", kind: "analyze", status: "ok", n: 2 },
      { userId: "a", kind: "analyze", status: "failed", n: 1 },
      { userId: "a", kind: "analyze", status: "free", n: 1 },
      { userId: "a", kind: "quick", status: "ok", n: 4 },
      { userId: "b", kind: "quick", status: "failed", n: 1 },
      { userId: "b", kind: "mystery", status: "ok", n: 9 },
      { userId: "b", kind: "picture", status: "ok", n: 2 },
      { userId: "b", kind: "stage", status: "ok", n: 1 },
      { userId: "b", kind: "picture", status: "failed", n: 4 },
      { userId: "b", kind: "analyze", status: "started", n: 5 },
    ],
    stuck: [{ userId: "a", kind: "analyze", n: 1 }, { userId: "c", kind: "quick", n: 2 }],
    // Runs that stopped to ask the person how to go on (a link its site refused): counted apart, never as failed.
    asked: [{ userId: "a", n: 2 }, { userId: "f", n: 1 }],
    deals: [{ userId: "a", n: 3 }],
    zips: [{ userId: "d", n: 1 }],
    messages: [{ userId: "a", n: 1 }, { userId: "e", n: 2 }],
  });
  assert.deepEqual(did.get("a"), { analyses: 2, analysesFailed: 3, analysesAsked: 2, quick: 4, quickFailed: 0, deals: 3, zips: 0, pictures: 0, messages: 1 });
  // Someone who only ever reached the question came to use RenoFlip, and did not fail.
  assert.deepEqual(did.get("f"), { ...NOTHING_DONE, analysesAsked: 1 });
  assert.equal(didAnything({ ...NOTHING_DONE, analysesAsked: 1 }), true);
  // A picture drawn counts; a picture that failed is not an analysis that failed.
  assert.deepEqual(did.get("b"), { ...NOTHING_DONE, quickFailed: 1, pictures: 3 });
  assert.deepEqual(did.get("c"), { ...NOTHING_DONE, quickFailed: 2 });
  assert.deepEqual(did.get("d"), { ...NOTHING_DONE, zips: 1 });
  assert.equal(did.get("nobody"), undefined);
  assert.equal(didAnything(NOTHING_DONE), false);
  // Someone whose only analysis failed still came to use it.
  assert.equal(didAnything({ ...NOTHING_DONE, analysesFailed: 1 }), true);
  assert.deepEqual(didWords({ ...NOTHING_DONE, deals: 1, zips: 2, pictures: 3, messages: 1 }), ["1 deal saved", "2 ZIP codes searched", "3 AI pictures", "1 message to us"]);
  assert.deepEqual(didWords(NOTHING_DONE), []);
  assert.deepEqual(runsWords(2, 1), { worked: "2 worked", failed: "1 failed", asked: null });
  assert.deepEqual(runsWords(0, 3), { worked: null, failed: "3 failed", asked: null });
  assert.equal(runsWords(0, 0), null);
  // Where someone stopped who never got a result; someone who got one answered the question, and it is not said again.
  assert.deepEqual(runsWords(0, 0, 2), { worked: null, failed: null, asked: "2 stopped at a question" });
  assert.deepEqual(runsWords(0, 1, 1), { worked: null, failed: "1 failed", asked: "1 stopped at a question" });
  assert.deepEqual(runsWords(1, 0, 3), { worked: "1 worked", failed: null, asked: null });
});

test("an analysis, one by one: what kind it was, where it began, how it ended", () => {
  assert.equal(runKindWords({ kind: "analyze", source: "zillow.com", photos: 12 }), "Full analysis · from zillow.com · 12 photos");
  assert.equal(runKindWords({ kind: "analyze", source: null, photos: 1 }), "Full analysis · 1 photo");
  assert.equal(runKindWords({ kind: "quick", source: null, photos: 0 }), "Quick numbers");
  assert.equal(runKindWords({ kind: "quick", source: "redfin.com", photos: 7 }), "Quick numbers · from redfin.com");
  assert.equal(runKindWords({ kind: "new-kind", source: null, photos: 0 }), "new-kind");
  const now = new Date(T);
  const run = (over: Partial<Run> = {}): Run => ({ id: "r", userId: "u", at: now, kind: "analyze", status: "free", source: "zillow.com", photos: 0, why: null, ...over });
  assert.deepEqual(runResult(run({ status: "ok" }), now), { words: "Worked", look: "good" });
  assert.deepEqual(runResult(run({ status: "started", at: new Date(T - 60_000) }), now), { words: "Running now", look: "wait" });
  assert.deepEqual(runResult(run({ status: "started", at: new Date(T - 10 * 60_000) }), now), { words: "Failed: it never finished (it ran out of time, or the page was closed)", look: "bad" });
  // A run that failed says why, from the reason it kept (2026-12-05).
  assert.deepEqual(runResult(run({ why: "blocked-not-found" }), now), { words: "Failed: zillow.com would not let RenoFlip read the listing page, and the home was not found on the sites RenoFlip can read", look: "bad" });
  assert.equal(runResult(run({ why: "blocked-no-address", source: null }), now).words, "Failed: The listing site would not let RenoFlip read the listing page, and the link does not say the home's address, so it could not be looked for elsewhere");
  assert.equal(runResult(run({ why: "no-price" }), now).words, "Failed: no asking price: the listing did not give one");
  assert.equal(runResult(run({ status: "failed", why: "ai-unusable", photos: 9 }), now).words, "Failed: the AI's answer could not be used");
  // A run from before reasons were kept says what its record still tells: whether any photo was read.
  assert.equal(runResult(run({ why: null, photos: 0 }), now).words, "Failed before any photo was read (it started from zillow.com); the reason was not kept then");
  assert.equal(runResult(run({ why: null, photos: 0, source: null }), now).words, "Failed before any photo was read; the reason was not kept then");
  assert.equal(runResult(run({ why: null, photos: 9 }), now).words, "Failed: the AI service did not answer");
  assert.equal(runResult(run({ status: "failed", why: null, photos: 9 }), now).words, "Failed: something went wrong after the AI answered");
  // A run that stopped to ask how to go on did not fail (2026-12-05: a link its site refused).
  assert.deepEqual(runResult(run({ why: "needs-choice" }), now), { words: "Stopped to ask: zillow.com would not let RenoFlip read the listing page, so the person was asked how much work the house needs", look: "wait" });
  assert.equal(runResult(run({ why: "needs-address", source: "redf.in" }), now).look, "wait");
  // A reason this does not know is not shown as words of its own.
  assert.equal(runResult(run({ why: "<script>", photos: 0, source: null }), now).words, "Failed before any photo was read; the reason was not kept then");
});

test("why they failed, summed: the most frequent first; runs that worked or are running are not in it", () => {
  const now = new Date(T);
  const run = (over: Partial<Run>): Run => ({ id: "r", userId: "u", at: now, kind: "analyze", status: "free", source: "zillow.com", photos: 0, why: "blocked-not-found", ...over });
  const sums = failuresByWhy([run({}), run({}), run({ source: "redfin.com" }), run({ why: "no-price" }), run({ status: "ok", why: null }), run({ status: "started", why: null })], now);
  assert.deepEqual(sums, [
    { words: "zillow.com would not let RenoFlip read the listing page, and the home was not found on the sites RenoFlip can read", n: 2, help: "The person pasted a link the site does not let a server open. They can use the browser button, paste the page, or drag the photos in." },
    { words: "no asking price: the listing did not give one", n: 1, help: null },
    { words: "redfin.com would not let RenoFlip read the listing page, and the home was not found on the sites RenoFlip can read", n: 1, help: "The person pasted a link the site does not let a server open. They can use the browser button, paste the page, or drag the photos in." },
  ]);
  assert.deepEqual(failuresByWhy([run({ status: "ok", why: null })], now), []);
  // A run that stopped to ask is not a failure, and is not summed among them.
  assert.deepEqual(failuresByWhy([run({ why: "needs-choice" }), run({ why: "needs-address" }), run({ why: "needs-price" })], now), []);
});

test("each user: who paid first, then who used it most, then the newest; the admins' own nowhere; a payer no longer listed still has a line", () => {
  const accounts = [
    { id: "user_new", name: "Nia New", email: "nia@example.com", createdAt: new Date(T) },
    { id: "user_busy", name: "Bo Busy", email: "bo@example.com", createdAt: new Date(T - 5 * DAY) },
    { id: "user_dana", name: "Dana", email: "dana@example.com", createdAt: new Date(T - 9 * DAY) },
    { id: "user_owner", name: "Owner", email: "owner@example.com", createdAt: new Date(T - 30 * DAY) },
    { id: "user_plan", name: null, email: "plan@example.com", createdAt: new Date(T - 2 * DAY) },
    { id: "user_back", name: "Rae Refunded", email: "rae@example.com", createdAt: new Date(T - 3 * DAY) },
  ];
  const lines = [line({ id: "1" }), line({ id: "2", userId: "user_gone", what: "zip", amount: 1_500, fee: 74 }), line({ id: "3", userId: "user_owner", own: true }), line({ id: "4", userId: "user_new", status: "failed", fee: null }), line({ id: "5", userId: "user_back", what: "report", amount: 1_000, fee: 59, refunded: 1_000 })];
  const rows = userRows({
    accounts,
    did: new Map([["user_busy", { ...NOTHING_DONE, analyses: 3, deals: 1 }], ["user_dana", { ...NOTHING_DONE, analyses: 1 }], ["user_owner", { ...NOTHING_DONE, analyses: 50 }]]),
    lastSeen: new Map([["user_busy", new Date(T - DAY)]]),
    lines,
    plans: [{ userId: "user_dana", priceCents: 12_900, stopping: false }, { userId: "user_plan", priceCents: 12_900, stopping: true }],
    ownIds: new Set(["user_owner"]),
  });
  // Someone refunded in full is not ahead of someone on a plan or someone who uses RenoFlip.
  assert.deepEqual(rows.map((r) => r.account.id), ["user_dana", "user_gone", "user_plan", "user_busy", "user_back", "user_new"]);
  assert.deepEqual([rows[0].paid, rows[0].back, rows[0].kept, rows[0].payments, rows[0].plan], [12_900, 0, 12_496, 1, { priceCents: 12_900, stopping: false }]);
  assert.deepEqual(rows[1].account, { id: "user_gone", name: null, email: null, createdAt: null });
  assert.deepEqual(rows[2].plan, { priceCents: 12_900, stopping: true });
  assert.equal(rows[3].lastSeenAt?.getTime(), T - DAY);
  assert.deepEqual([rows[4].paid, rows[4].back, rows[4].kept, rows[4].payments], [1_000, 1_000, -59, 1]);
  // A try that failed is not a payment.
  assert.equal(rows[5].payments, 0);
  // "Paid" is money that stayed: the one refunded in full is not counted.
  assert.deepEqual(userCounts(rows), { users: 6, used: 2, paid: 2 });
});

test("the page in a sentence", () => {
  assert.equal(summaryWords({ users: 0, used: 0, paid: 0 }, { paid: 0, kept: 0 }), "Nobody has signed up yet.");
  assert.equal(summaryWords({ users: 6, used: 4, paid: 1 }, { paid: 12_900, kept: 12_496 }), "6 people signed up. 4 used RenoFlip. 1 paid: $129.00 in all, $124.96 kept after refunds and Stripe's fees.");
  assert.equal(summaryWords({ users: 1, used: 0, paid: 0 }, { paid: 0, kept: 0 }), "1 person signed up. Nobody has used RenoFlip yet. Nobody has paid yet.");
  assert.equal(summaryWords({ users: 3, used: 3, paid: 0 }, { paid: 0, kept: 0 }), "3 people signed up. All of them used RenoFlip. Nobody has paid yet.");
  assert.equal(summaryWords({ users: 1, used: 1, paid: 0 }, { paid: 0, kept: 0 }), "1 person signed up. They used RenoFlip. Nobody has paid yet.");
  assert.equal(summaryWords({ users: 2, used: 1, paid: 0 }, null), "2 people signed up. 1 used RenoFlip. What they paid could not be read from Stripe just now.");
  // What could not be read is said, never a zero (the review of 2026-12-04).
  assert.equal(summaryWords({ users: 4, used: 0, paid: 1 }, { paid: 12_900, kept: 12_496 }, { didRead: false }), "4 people signed up. What they did could not be read just now. 1 paid: $129.00 in all, $124.96 kept after refunds and Stripe's fees.");
  // More accounts than the page reads: the count is of those it has.
  assert.equal(summaryWords({ users: 498, used: 120, paid: 9 }, { paid: 100_000, kept: 95_000 }, { newest: 500 }), "Of the newest 500 accounts: 120 used RenoFlip. 9 paid: $1,000.00 in all, $950.00 kept after refunds and Stripe's fees.");
  // Money came in and all of it went back.
  assert.equal(summaryWords({ users: 2, used: 2, paid: 0 }, { paid: 1_000, kept: -59 }), "2 people signed up. All of them used RenoFlip. Nobody's payment stayed: $10.00 in all, -$0.59 kept after refunds and Stripe's fees.");
});
