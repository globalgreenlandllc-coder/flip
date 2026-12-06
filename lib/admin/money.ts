/**
 * Admin → Users & money (2026-12-04, the owner: "add financial statistics: if people paid for something, that the
 * money came already; how users are paying, what they are paying for, and how much", and then: "check if they were
 * paying or not, if they were using something, a clear statistic of what they did, each user … how many users, what
 * they did, and how much they pay. But it should be really short and understandable"). The rules only: nothing here
 * touches Stripe, the database or a page (lib/admin/money-read.ts reads; app/app/admin/money/page.tsx shows).
 *
 * The money is read from Stripe, not from RenoFlip's own records: Stripe is where a payment is real, where a refund
 * and a fee are taken, and where it is known whether the money has reached the balance. RenoFlip's records say whose a
 * payment is (BillingCustomer) and what it bought (BillingPurchase, BillingSubscription).
 *
 * Every amount is in cents, in US dollars (the only currency RenoFlip sells in; a charge in another is left out and
 * counted as such).
 */
import { isAsking, isRunWhy, whyHelp, whyWords } from "../usage/why";

/** One payment as Stripe has it (a charge), cut down to what the page says of it. */
export interface Payment {
  id: string;
  at: Date;
  /** Stripe's customer, by which the person is known; null for a payment made without one. */
  customer: string | null;
  paymentIntent: string | null;
  /** Cents asked for and, when it went through, taken. */
  amount: number;
  /** Cents given back since, in all. */
  refunded: number;
  /** Stripe's fee for it, in cents; null while Stripe has not worked it out (or did not say). */
  fee: number | null;
  /** "paid": it went through; "failed": it did not; "pending": not settled either way yet. */
  status: "paid" | "failed" | "pending";
  /**
   * The person's bank was asked to take it back: "open" while the bank has not decided (Stripe holds the money),
   * "lost" (the money went back), "won" (it stayed). Null: never disputed. Read as "open" until the outcome is known.
   */
  dispute: "open" | "lost" | "won" | null;
  /** Stripe's own line for it ("Subscription creation", "Subscription update"), where it has one. */
  description: string | null;
  /** What RenoFlip's checkout marked the payment as ("report", "zip"), where it did: a plan's payments carry no mark. */
  marked: string | null;
  /** How it was paid, in words: "Visa card", "Apple Pay (Visa)", "Cash App Pay". Never a card's digits. */
  way: string | null;
  /** The money is in the Stripe balance (true), still on its way there (false), or not known (null). */
  arrived: boolean | null;
  /** When money still on its way reaches the balance. */
  arrivesOn: Date | null;
}

type O = Record<string, unknown>;
const o = (v: unknown): O | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as O) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const idOf = (v: unknown): string | null => str(v) ?? str(o(v)?.id);
const int = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : 0);
const when = (v: unknown): Date | null => (typeof v === "number" && v > 0 ? new Date(v * 1000) : null);

const CARD_BRANDS: Record<string, string> = { visa: "Visa", mastercard: "Mastercard", amex: "American Express", discover: "Discover", diners: "Diners Club", jcb: "JCB", unionpay: "UnionPay", eftpos_au: "eftpos", cartes_bancaires: "Cartes Bancaires" };
const WALLETS: Record<string, string> = { apple_pay: "Apple Pay", google_pay: "Google Pay", samsung_pay: "Samsung Pay", link: "Link", amex_express_checkout: "Amex Express Checkout", masterpass: "Masterpass", visa_checkout: "Visa Checkout" };
const WAYS: Record<string, string> = { cashapp: "Cash App Pay", amazon_pay: "Amazon Pay", klarna: "Klarna", affirm: "Affirm", link: "Link", us_bank_account: "Bank account", paypal: "PayPal", afterpay_clearpay: "Afterpay" };

/** How a payment was made, from Stripe's own description of it. The card's brand, never its digits. */
export function wayWords(details: unknown): string | null {
  const d = o(details);
  const type = str(d?.type);
  if (!d || !type) return null;
  if (type === "card") {
    const card = o(d.card);
    const brandKey = str(card?.brand);
    const brand = brandKey ? (CARD_BRANDS[brandKey] ?? null) : null;
    const walletKey = str(o(card?.wallet)?.type);
    const wallet = walletKey ? (WALLETS[walletKey] ?? null) : null;
    if (wallet) return brand ? `${wallet} (${brand})` : wallet;
    return brand ? `${brand} card` : "Card";
  }
  return WAYS[type] ?? type.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

/**
 * A charge from Stripe's list, read as it is (an object of unknown shape): the payment, or null for what is not one
 * RenoFlip counts (no id, no time, or not in US dollars). `otherCurrency` tells the last apart, for the page to say.
 */
export function paymentFromCharge(raw: unknown): { payment: Payment | null; otherCurrency: boolean } {
  const c = o(raw);
  const id = str(c?.id);
  const at = when(c?.created);
  if (!c || !id || !at) return { payment: null, otherCurrency: false };
  if ((str(c.currency) ?? "usd").toLowerCase() !== "usd") return { payment: null, otherCurrency: true };
  const bt = o(c.balance_transaction);
  const stripeStatus = str(c.status);
  const status: Payment["status"] = stripeStatus === "succeeded" && c.paid !== false ? "paid" : stripeStatus === "failed" ? "failed" : "pending";
  const btStatus = str(bt?.status);
  return {
    otherCurrency: false,
    payment: {
      id,
      at,
      customer: idOf(c.customer),
      paymentIntent: idOf(c.payment_intent),
      amount: Math.max(0, int(c.amount)),
      refunded: Math.max(0, int(c.amount_refunded)),
      fee: bt && typeof bt.fee === "number" ? Math.max(0, int(bt.fee)) : null,
      status,
      dispute: c.disputed === true ? "open" : null,
      description: str(c.description),
      marked: str(o(c.metadata)?.kind),
      way: wayWords(c.payment_method_details),
      arrived: btStatus === "available" ? true : btStatus === "pending" ? false : null,
      arrivesOn: btStatus === "pending" ? when(bt?.available_on) : null,
    },
  };
}

/**
 * A dispute's outcome from Stripe's own word for its state: "won" and the states where no money was taken back
 * (an inquiry that was closed, a dispute prevented) leave the payment as it was; "lost" took it back; any other is
 * still open.
 */
export function disputeOutcome(status: unknown): "open" | "lost" | "won" {
  if (status === "won" || status === "warning_closed" || status === "prevented") return "won";
  if (status === "lost") return "lost";
  return "open";
}

/** What a payment was for. */
export const WHATS = ["plan", "report", "zip", "other"] as const;
export type What = (typeof WHATS)[number];
export const WHAT_LABEL: Record<What, string> = { plan: "Monthly plan", report: "Single listing analysis", zip: "ZIP-code search", other: "Other" };

/** A one-time purchase as RenoFlip recorded it (BillingPurchase), by the payment that paid for it. */
export interface PurchaseSeen {
  kind: string;
  /** Analyses, or ZIP codes, it bought. */
  credits: number;
}

/** What RenoFlip's own records say, to tell whose a payment is and what it bought. */
export interface Records {
  /** Stripe customer → the account (BillingCustomer, this mode). */
  customers: ReadonlyMap<string, string>;
  /** Payment intent → the purchase it paid (BillingPurchase). */
  purchases: ReadonlyMap<string, PurchaseSeen>;
  /** The Stripe customers that have, or had, a monthly plan (BillingSubscription). */
  planCustomers: ReadonlySet<string>;
  /** The admins' own accounts: listed, never counted. */
  ownIds: ReadonlySet<string>;
}

/** A payment with whose it is and what it was for. */
export interface Line extends Payment {
  userId: string;
  what: What;
  /** "Monthly plan", "Single listing analysis", "ZIP-code search (3 ZIP codes)". */
  whatWords: string;
  /** An admin's own payment. */
  own: boolean;
}

/**
 * What a payment bought. The purchase RenoFlip recorded for it says so exactly. Without one, the mark RenoFlip's
 * checkout put on the payment does. Without either it is a month of the plan when Stripe's own line says it is a
 * subscription's, or the customer has (or had) a plan: nothing else is sold. A payment with none of these is "Other".
 */
export function whatFor(p: Pick<Payment, "paymentIntent" | "customer" | "description" | "marked">, records: Pick<Records, "purchases" | "planCustomers">): { what: What; whatWords: string } {
  const bought = p.paymentIntent ? records.purchases.get(p.paymentIntent) : undefined;
  if (bought) {
    if (bought.kind === "zip") return { what: "zip", whatWords: `${WHAT_LABEL.zip} (${bought.credits} ZIP ${bought.credits === 1 ? "code" : "codes"})` };
    if (bought.kind === "report") return { what: "report", whatWords: bought.credits > 1 ? `${WHAT_LABEL.report} (${bought.credits})` : WHAT_LABEL.report };
    return { what: "other", whatWords: WHAT_LABEL.other };
  }
  // No purchase recorded (a try that was declined, or one whose record has not arrived yet): the checkout's own mark
  // on the payment says what was being bought, so a subscriber's ZIP codes are never read as a month of the plan.
  if (p.marked === "zip" || p.marked === "report") return { what: p.marked, whatWords: WHAT_LABEL[p.marked] };
  if (/^subscription\b/i.test(p.description ?? "") || (p.customer !== null && records.planCustomers.has(p.customer))) return { what: "plan", whatWords: WHAT_LABEL.plan };
  return { what: "other", whatWords: WHAT_LABEL.other };
}

/**
 * The payments that are RenoFlip's: those of a Stripe customer RenoFlip made (BillingCustomer). The others (another
 * product on the same Stripe account, a payment made by hand in Stripe) are left out and counted, for the page to say.
 * Newest first.
 */
export function lineUp(payments: readonly Payment[], records: Records): { lines: Line[]; notOurs: number } {
  const lines: Line[] = [];
  let notOurs = 0;
  for (const p of payments) {
    const userId = p.customer ? records.customers.get(p.customer) : undefined;
    if (!userId) {
      notOurs++;
      continue;
    }
    lines.push({ ...p, userId, ...whatFor(p, records), own: records.ownIds.has(userId) });
  }
  return { lines: lines.sort((a, b) => b.at.getTime() - a.at.getTime()), notOurs };
}

/** A payment's money, once it went through: what was paid, given back, taken back by a dispute, Stripe's fee, and what is left. */
export function moneyOf(p: Pick<Payment, "amount" | "refunded" | "fee" | "status" | "dispute">): { paid: number; refunded: number; disputed: number; fees: number; kept: number } {
  if (p.status !== "paid") return { paid: 0, refunded: 0, disputed: 0, fees: 0, kept: 0 };
  const refunded = Math.min(p.refunded, p.amount);
  // A dispute holds what was not already given back, until the bank decides; one that was lost took it; one that was
  // won holds nothing.
  const disputed = p.dispute === "open" || p.dispute === "lost" ? p.amount - refunded : 0;
  const fees = p.fee ?? 0;
  return { paid: p.amount, refunded, disputed, fees, kept: p.amount - refunded - disputed - fees };
}

export interface Totals {
  /** Payments that went through. */
  payments: number;
  /** People who paid. */
  payers: number;
  paid: number;
  refunded: number;
  disputed: number;
  fees: number;
  /** paid − refunded − disputed − fees. */
  kept: number;
  /** Of what is kept (so after refunds, disputes and fees): already in the Stripe balance, and still on its way to it. */
  arrived: number;
  onItsWay: number;
  /** Payments whose fee Stripe has not said yet (so `fees` and `kept` are short of them). */
  feesUnknown: number;
  /** Tries that did not go through, and those not settled yet. Never money. */
  failed: number;
  pending: number;
}

const ZERO: Totals = { payments: 0, payers: 0, paid: 0, refunded: 0, disputed: 0, fees: 0, kept: 0, arrived: 0, onItsWay: 0, feesUnknown: 0, failed: 0, pending: 0 };

/** The sums of some payments. */
export function totalsOf(lines: readonly Line[]): Totals {
  const t = { ...ZERO };
  const payers = new Set<string>();
  for (const l of lines) {
    if (l.status === "failed") t.failed++;
    else if (l.status === "pending") t.pending++;
    if (l.status !== "paid") continue;
    const m = moneyOf(l);
    t.payments++;
    payers.add(l.userId);
    t.paid += m.paid;
    t.refunded += m.refunded;
    t.disputed += m.disputed;
    t.fees += m.fees;
    t.kept += m.kept;
    if (l.fee === null) t.feesUnknown++;
    // What is kept of the payment is what is in, or on its way to, the balance (Stripe takes its fee before it gets there).
    if (l.arrived === false) t.onItsWay += m.kept;
    else if (l.arrived === true) t.arrived += m.kept;
  }
  t.payers = payers.size;
  return t;
}

/** The customers' payments (the admins' own left out), and the admins' own apart. */
export function split(lines: readonly Line[]): { customers: Line[]; own: Line[] } {
  return { customers: lines.filter((l) => !l.own), own: lines.filter((l) => l.own) };
}

export interface WhatRow extends Pick<Totals, "payments" | "payers" | "paid" | "refunded" | "disputed" | "fees" | "kept"> {
  what: What;
}

/** What people paid for: a row for each thing sold that was paid for at least once, in the order they are sold. */
export function byWhat(lines: readonly Line[]): WhatRow[] {
  return WHATS.map((what) => {
    const t = totalsOf(lines.filter((l) => l.what === what));
    return { what, payments: t.payments, payers: t.payers, paid: t.paid, refunded: t.refunded, disputed: t.disputed, fees: t.fees, kept: t.kept };
  }).filter((r) => r.payments > 0);
}

export interface PersonRow extends Pick<Totals, "payments" | "paid" | "refunded" | "disputed" | "fees" | "kept"> {
  userId: string;
  /** What they paid for, each with how many times: "Monthly plan × 2", "ZIP-code search". */
  whats: { what: What; times: number }[];
  /** The ways they paid, most used first. */
  ways: string[];
  lastAt: Date;
}

/** Who paid: a row a person with at least one payment that went through, the one who paid most first. */
export function byPerson(lines: readonly Line[]): PersonRow[] {
  const groups = new Map<string, Line[]>();
  for (const l of lines) if (l.status === "paid") groups.set(l.userId, [...(groups.get(l.userId) ?? []), l]);
  const rows: PersonRow[] = [];
  for (const [userId, mine] of groups) {
    const t = totalsOf(mine);
    const ways = new Map<string, number>();
    for (const l of mine) if (l.way) ways.set(l.way, (ways.get(l.way) ?? 0) + 1);
    rows.push({
      userId,
      payments: t.payments,
      paid: t.paid,
      refunded: t.refunded,
      disputed: t.disputed,
      fees: t.fees,
      kept: t.kept,
      whats: WHATS.map((what) => ({ what, times: mine.filter((l) => l.what === what).length })).filter((w) => w.times > 0),
      ways: [...ways].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([w]) => w),
      lastAt: new Date(Math.max(...mine.map((l) => l.at.getTime()))),
    });
  }
  return rows.sort((a, b) => b.paid - a.paid || b.lastAt.getTime() - a.lastAt.getTime());
}

/** "$1,234.50"; "-$5.00". */
export function dollars(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** A payment's state, in words, and how it should look: good (money kept), back (money gone back), bad (no money), or waiting. */
export function stateOf(p: Pick<Payment, "status" | "amount" | "refunded" | "dispute">): { words: string; look: "good" | "back" | "bad" | "wait" } {
  if (p.status === "failed") return { words: "Did not go through", look: "bad" };
  if (p.status === "pending") return { words: "Not settled yet", look: "wait" };
  if (p.dispute === "open") return { words: "Disputed: the bank is deciding", look: "bad" };
  if (p.dispute === "lost") return { words: "Dispute lost: the money went back", look: "bad" };
  if (p.refunded >= p.amount && p.amount > 0) return { words: "Refunded", look: "back" };
  if (p.refunded > 0) return { words: `Partly refunded (${dollars(p.refunded)} back)`, look: "back" };
  return { words: p.dispute === "won" ? "Paid (a dispute was won)" : "Paid", look: "good" };
}

/** Where a paid payment's money is: "In your Stripe balance", "On its way (Dec 6)", or nothing known. */
export function whereWords(p: Pick<Payment, "status" | "arrived" | "arrivesOn">, day: (at: Date) => string): string | null {
  if (p.status !== "paid") return null;
  if (p.arrived === true) return "In your Stripe balance";
  if (p.arrived === false) return p.arrivesOn ? `On its way (${day(p.arrivesOn)})` : "On its way";
  return null;
}

/** A plan as RenoFlip records it now, for "paid every month". */
export interface PlanNow {
  userId: string;
  priceCents: number | null;
  /** Set to stop at the end of the month it is in: not next month's money. */
  stopping: boolean;
}

/**
 * What the monthly plans bring in a month as things stand: the people on a paid plan that goes on (the admins' own
 * left out) and the sum of what they pay; and, apart, how many plans are set to stop at the end of their month.
 */
export function monthlyNow(plans: readonly PlanNow[], ownIds: ReadonlySet<string>): { people: number; cents: number; stopping: number } {
  const mine = plans.filter((p) => !ownIds.has(p.userId));
  const going = mine.filter((p) => !p.stopping);
  return { people: new Set(going.map((p) => p.userId)).size, cents: going.reduce((n, p) => n + (p.priceCents ?? 0), 0), stopping: mine.length - going.length };
}

/** The Stripe balance, in US dollars: what can be paid out, and what is still on its way to it. */
export function balanceOf(raw: unknown): { available: number; pending: number } | null {
  const b = o(raw);
  if (!b) return null;
  const usd = (list: unknown) => (Array.isArray(list) ? list : []).reduce((n: number, x) => ((str(o(x)?.currency) ?? "").toLowerCase() === "usd" ? n + int(o(x)?.amount) : n), 0);
  return { available: usd(b.available), pending: usd(b.pending) };
}

/** A payout from Stripe to the bank. */
export interface Payout {
  id: string;
  amount: number;
  /** When it reaches, or reached, the bank. */
  arrival: Date;
  /** "paid" | "in_transit" | "pending" | "failed" | "canceled" */
  status: string;
}

export function payoutFrom(raw: unknown): Payout | null {
  const p = o(raw);
  const id = str(p?.id);
  const arrival = when(p?.arrival_date) ?? when(p?.created);
  if (!p || !id || !arrival || (str(p.currency) ?? "usd").toLowerCase() !== "usd") return null;
  return { id, amount: int(p.amount), arrival, status: str(p.status) ?? "pending" };
}

const PAYOUT_WORDS: Record<string, string> = { paid: "In your bank", in_transit: "On its way to your bank", pending: "Being prepared", failed: "Failed: the bank sent it back", canceled: "Canceled" };
export const payoutWords = (status: string): string => PAYOUT_WORDS[status] ?? status;

/** What one account did in RenoFlip, as its own records count it. */
export interface Did {
  /** Full analyses (the photos read by the AI) that gave a result, and those that did not. */
  analyses: number;
  analysesFailed: number;
  /**
   * Times a full analysis stopped to ask the person how to go on (a link its site refused: how much work the house
   * needs, its address or its price; lib/usage/why.ts isAsking). Not a failure, and not a result either: said only for
   * someone who never got a result, as where they stopped.
   */
  analysesAsked: number;
  /** Quick numbers worked out, and tries that did not finish. */
  quick: number;
  quickFailed: number;
  /** Deals saved (those it still has). */
  deals: number;
  /** ZIP codes searched in Find deals (the free one too). */
  zips: number;
  /** AI pictures drawn (a room renovated, a room staged). */
  pictures: number;
  /** Messages sent from Contact us. */
  messages: number;
}

export const NOTHING_DONE: Did = { analyses: 0, analysesFailed: 0, analysesAsked: 0, quick: 0, quickFailed: 0, deals: 0, zips: 0, pictures: 0, messages: 0 };
/** Tried anything at all: a run that failed is still someone who came to use it. */
export const didAnything = (d: Did): boolean => d.analyses + d.analysesFailed + d.analysesAsked + d.quick + d.quickFailed + d.deals + d.zips + d.pictures + d.messages > 0;

/** A count from the records: so many of one account's runs of a kind ended one way; so many deals, ZIP codes, messages. */
export interface Counted {
  userId: string;
  n: number;
}

/**
 * What each account did, from the records' counts. A run that gave a result worked; one that ended "failed" (went wrong
 * after the AI answered) or "free" (the AI gave no answer), or was left at "started" long after it began (`stuck`),
 * did not. A kind of run this does not know is not counted.
 */
export function didOf(o: { ended: readonly (Counted & { kind: string; status: string })[]; stuck: readonly (Counted & { kind: string })[]; asked?: readonly Counted[]; deals: readonly Counted[]; zips: readonly Counted[]; messages: readonly Counted[] }): Map<string, Did> {
  const out = new Map<string, Did>();
  const of = (id: string): Did => {
    let d = out.get(id);
    if (!d) {
      d = { ...NOTHING_DONE };
      out.set(id, d);
    }
    return d;
  };
  const run = (userId: string, kind: string, worked: boolean, n: number) => {
    // A picture drawn counts as one; a picture that failed is not an analysis that failed, and is left out.
    if (kind === "picture" || kind === "stage") {
      if (worked) of(userId).pictures += n;
      return;
    }
    if (kind !== "analyze" && kind !== "quick") return;
    const d = of(userId);
    if (kind === "analyze") {
      if (worked) d.analyses += n;
      else d.analysesFailed += n;
    } else if (worked) d.quick += n;
    else d.quickFailed += n;
  };
  for (const r of o.ended) if (r.status === "ok" || r.status === "failed" || r.status === "free") run(r.userId, r.kind, r.status === "ok", r.n);
  for (const r of o.stuck) run(r.userId, r.kind, false, r.n);
  for (const r of o.asked ?? []) of(r.userId).analysesAsked += r.n;
  for (const r of o.deals) of(r.userId).deals += r.n;
  for (const r of o.zips) of(r.userId).zips += r.n;
  for (const r of o.messages) of(r.userId).messages += r.n;
  return out;
}

const times = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** The other things an account did besides its analyses, in a few plain pieces; none when there is nothing. */
export function didWords(d: Did): string[] {
  return [
    d.deals > 0 && times(d.deals, "deal saved", "deals saved"),
    d.zips > 0 && times(d.zips, "ZIP code searched", "ZIP codes searched"),
    d.pictures > 0 && times(d.pictures, "AI picture", "AI pictures"),
    d.messages > 0 && times(d.messages, "message to us", "messages to us"),
  ].filter((w): w is string => typeof w === "string");
}

/**
 * One kind of run's count for a person: "2 worked", "1 worked, 1 failed", "1 failed"; null when they never tried.
 * `asked`: times a run stopped at a question to the person. Said only for someone with no result at all ("1 stopped at
 * a question"): that is where they left. Someone who got a result answered the question, and it is not counted again.
 */
export function runsWords(worked: number, failed: number, asked = 0): { worked: string | null; failed: string | null; asked: string | null } | null {
  const left = worked === 0 ? asked : 0;
  if (worked + failed + left === 0) return null;
  return {
    worked: worked > 0 ? `${worked.toLocaleString("en-US")} worked` : null,
    failed: failed > 0 ? `${failed.toLocaleString("en-US")} failed` : null,
    asked: left > 0 ? `${left.toLocaleString("en-US")} stopped at a question` : null,
  };
}

/** One run of an analysis, as RenoFlip records it (UsageRun). */
export interface Run {
  id: string;
  userId: string;
  at: Date;
  /** "analyze" (a full analysis: the photos read by the AI) or "quick" (Quick numbers: numbers only). */
  kind: string;
  /** "started" | "ok" | "failed" | "free" */
  status: string;
  /** The listing site it started from, if any. */
  source: string | null;
  photos: number;
  /** Why it gave no result, as the run kept it (lib/usage/why.ts); null on a run that worked, and on runs from before reasons were kept (2026-12-05). */
  why: string | null;
}

/** A run still "started" this soon after it began may simply be running (an analysis' request lives two minutes at most). */
export const RUN_IN_FLIGHT_MS = 3 * 60_000;

export const RUN_KIND: Record<string, string> = { analyze: "Full analysis", quick: "Quick numbers" };

/** What kind of run it was, with where it began: "Full analysis · from zillow.com · 12 photos", "Quick numbers". */
export function runKindWords(r: Pick<Run, "kind" | "source" | "photos">): string {
  const parts = [RUN_KIND[r.kind] ?? r.kind];
  if (r.source) parts.push(`from ${r.source}`);
  if (r.kind === "analyze" && r.photos > 0) parts.push(`${r.photos} ${r.photos === 1 ? "photo" : "photos"}`);
  return parts.join(" · ");
}

/**
 * How a run ended, in words, and how it should look. A run that failed says why: the reason it kept, or, for a run
 * from before reasons were kept, what its record still tells (whether any photo was read).
 */
export function runResult(r: Pick<Run, "status" | "at" | "why" | "source" | "photos">, now: Date): { words: string; look: "good" | "bad" | "wait" } {
  if (r.status === "ok") return { words: "Worked", look: "good" };
  if (r.status === "started") return now.getTime() - r.at.getTime() < RUN_IN_FLIGHT_MS ? { words: "Running now", look: "wait" } : { words: "Failed: it never finished (it ran out of time, or the page was closed)", look: "bad" };
  if (r.status !== "failed" && r.status !== "free") return { words: r.status, look: "wait" };
  // Not a failure: the run stopped to ask the person how to go on (a link its site refused). What they did next is a
  // run of its own, just above this one; no run above it means they left at the question.
  if (isRunWhy(r.why) && isAsking(r.why)) return { words: `Stopped to ask: ${whyWords(r.why, r.source)}`, look: "wait" };
  if (isRunWhy(r.why)) return { words: `Failed: ${whyWords(r.why, r.source)}`, look: "bad" };
  // From before reasons were kept.
  if (r.status === "failed") return { words: "Failed: something went wrong after the AI answered", look: "bad" };
  return r.photos > 0 ? { words: "Failed: the AI service did not answer", look: "bad" } : { words: `Failed before any photo was read${r.source ? ` (it started from ${r.source})` : ""}; the reason was not kept then`, look: "bad" };
}

/**
 * The runs that failed, by why, the most frequent first: "6 × zillow.com would not let RenoFlip read the listing
 * page…", each with what would help where there is something to do about it.
 */
export function failuresByWhy(runs: readonly Run[], now: Date): { words: string; n: number; help: string | null }[] {
  const sums = new Map<string, { n: number; help: string | null }>();
  for (const r of runs) {
    const result = runResult(r, now);
    if (result.look !== "bad") continue;
    const words = result.words.replace(/^Failed:? ?/, "");
    const sum = sums.get(words) ?? { n: 0, help: isRunWhy(r.why) ? whyHelp(r.why) : null };
    sum.n++;
    sums.set(words, sum);
  }
  return [...sums].map(([words, s]) => ({ words, n: s.n, help: s.help })).sort((a, b) => b.n - a.n || a.words.localeCompare(b.words));
}

/** An account, as the sign-in service has it. `createdAt` null: one that paid and is no longer among the accounts read. */
export interface Account {
  id: string;
  name: string | null;
  email: string | null;
  createdAt: Date | null;
}

/** One account's line on the page: who, what they did, what they paid. */
export interface UserRow {
  account: Account;
  did: Did;
  /** The newest page counted while signed in. */
  lastSeenAt: Date | null;
  /** Payments that went through, and their sums: paid, what went back (refunds, disputes), kept. */
  payments: number;
  paid: number;
  back: number;
  kept: number;
  /** What was paid for, each with how many times. */
  whats: { what: What; times: number }[];
  /** On a paid monthly plan now, what it pays a month, and whether it is set to stop. */
  plan: { priceCents: number | null; stopping: boolean } | null;
}

/**
 * Every account with what it did and what it paid, the admins' own left out. Those who paid come first (the most
 * first), then those who used RenoFlip (the most first), then the rest, the newest first. Someone who paid and is not
 * among the accounts read (a closed account, or one older than the accounts the page reads) still has a line.
 */
export function userRows(o: { accounts: readonly Account[]; did: ReadonlyMap<string, Did>; lastSeen: ReadonlyMap<string, Date>; lines: readonly Line[]; plans: readonly PlanNow[]; ownIds: ReadonlySet<string> }): UserRow[] {
  const paidBy = new Map(byPerson(o.lines.filter((l) => !l.own)).map((p) => [p.userId, p]));
  const known = new Set(o.accounts.map((a) => a.id));
  const accounts: Account[] = [...o.accounts, ...[...paidBy.keys()].filter((id) => !known.has(id)).map((id) => ({ id, name: null, email: null, createdAt: null }))];
  const rows = accounts
    .filter((a) => !o.ownIds.has(a.id))
    .map((account): UserRow => {
      const p = paidBy.get(account.id);
      const plan = o.plans.find((x) => x.userId === account.id);
      return { account, did: o.did.get(account.id) ?? NOTHING_DONE, lastSeenAt: o.lastSeen.get(account.id) ?? null, payments: p?.payments ?? 0, paid: p?.paid ?? 0, back: (p?.refunded ?? 0) + (p?.disputed ?? 0), kept: p?.kept ?? 0, whats: p?.whats ?? [], plan: plan ? { priceCents: plan.priceCents, stopping: plan.stopping } : null };
    });
  const used = (r: UserRow) => r.did.analyses * 5 + r.did.deals * 3 + r.did.zips * 3 + r.did.pictures + r.did.quick + r.did.messages + (r.did.analysesFailed + r.did.quickFailed) * 0.5 + r.payments * 0.25;
  // By the money that stayed: someone refunded in full is not ahead of someone who uses RenoFlip.
  const stayed = (r: UserRow) => r.paid - r.back;
  return rows.sort((a, b) => stayed(b) - stayed(a) || Number(b.plan !== null) - Number(a.plan !== null) || used(b) - used(a) || (b.account.createdAt?.getTime() ?? 0) - (a.account.createdAt?.getTime() ?? 0));
}

/** The page's first line: how many signed up, used RenoFlip, and paid (money that stayed: someone refunded in full did not). */
export function userCounts(rows: readonly UserRow[]): { users: number; used: number; paid: number } {
  return { users: rows.length, used: rows.filter((r) => didAnything(r.did)).length, paid: rows.filter((r) => r.paid - r.back > 0).length };
}

const people = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "person" : "people"}`;

/**
 * The whole page in one or two sentences, for someone who reads nothing else: "6 people signed up. 4 used RenoFlip.
 * 1 paid: $129.00 in all, $124.96 kept after refunds and Stripe's fees." What could not be read is said as that,
 * never as a zero: `didRead` false (what the accounts did), `totals` null (Stripe). `newest`: only so many of the
 * accounts are on the page (there are more), so the count is of those.
 */
export function summaryWords(counts: { users: number; used: number; paid: number }, totals: Pick<Totals, "paid" | "kept"> | null, o: { didRead?: boolean; newest?: number | null } = {}): string {
  if (counts.users === 0) return "Nobody has signed up yet.";
  const whom = o.newest ? `Of the newest ${o.newest.toLocaleString("en-US")} accounts` : null;
  const signed = whom ? `${whom}:` : `${people(counts.users)} signed up.`;
  const used = o.didRead === false ? "What they did could not be read just now." : `${counts.used === 0 ? "Nobody has used RenoFlip yet" : counts.used === counts.users ? (counts.users === 1 ? "They used RenoFlip" : "All of them used RenoFlip") : `${counts.used.toLocaleString("en-US")} used RenoFlip`}.`;
  const first = `${signed} ${whom ? used.replace(/^./, (c) => c.toLowerCase()) : used}`;
  if (!totals) return `${first} What they paid could not be read from Stripe just now.`;
  if (totals.paid === 0) return `${first} Nobody has paid yet.`;
  return `${first} ${counts.paid === 0 ? "Nobody's payment stayed" : `${counts.paid.toLocaleString("en-US")} paid`}: ${dollars(totals.paid)} in all, ${dollars(totals.kept)} kept after refunds and Stripe's fees.`;
}
