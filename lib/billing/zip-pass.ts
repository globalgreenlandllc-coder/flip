/**
 * ZIP codes on sale in Find deals (2026-12-02, the owner: "$15 per zip code", asked because "there is no option to pay
 * for it"; his choices the same day):
 *
 *   - $15 opens ONE ZIP code to one account for ZIP_PASS_DAYS (7): search it as often as they like, with any criteria;
 *   - the first ZIP code is free, once per account, for the same 7 days;
 *   - the monthly plan includes some in each billing cycle (plan.zips, 5 since his package of 2026-12-02); past them,
 *     and without a plan, each is bought separately. Nothing is ever charged by itself;
 *   - each open ZIP code lets zip.checks (5) of its homes be looked at closer (Check homes).
 *
 * A pass is that: one account, one ZIP code, from `startsAt` until `until`. A ZIP code paid for again while it is still
 * open runs on from where the open one ends (nothing paid for is lost). A refund or a dispute of the purchase ends its
 * passes. A pass bought with a TEST key opens nothing where a LIVE key is connected.
 *
 * Who needs one: whoever buying is open to as the public (rules.ts buying: a LIVE key and the owner's switch on) and is
 * not an admin. With selling off, or no key, Find deals is free as it was; an admin always searches free.
 *
 * Pure: the rules and the words. The records are the store's (store.ts).
 */
import type { StripeMode } from "./rules";

/** How long a ZIP code stays open, bought or free. */
export const ZIP_PASS_DAYS = 7;
/** Free ZIP codes, once per account. */
export const FREE_ZIPS = 1;
/** The most ZIP codes one purchase opens (a search holds five at most: lib/data/deal-finder.ts MAX_ZIPS). */
export const MAX_ZIPS_BOUGHT = 5;

const DAY_MS = 86_400_000;

export interface ZipPass {
  id: string;
  userId: string;
  /** The Stripe mode a bought one was paid in; "free" for the free one. */
  mode: StripeMode | "free";
  zip: string;
  /** "free": the account's free one; "purchase": bought; "plan": one of the ZIP codes the monthly plan includes each billing cycle. */
  source: "free" | "purchase" | "plan";
  purchaseId: string | null;
  startsAt: Date;
  until: Date;
  endedAt: Date | null;
  /** The first search that read its homes; null: never searched. */
  searchedAt: Date | null;
  /**
   * The last search of it that could not read its homes (an error, the lookups used up); null: none failed. The Refund
   * Policy (the owner, 2026-12-02: "if search worked but no deals still pays; if error then refund"): refunded where a
   * search failed and none ever worked.
   */
  failedAt: Date | null;
}

/** By the owner's rule: a pass whose search failed and never worked is one a refund is owed for. */
export const refundOwed = (p: Pick<ZipPass, "source" | "searchedAt" | "failedAt" | "endedAt">) => p.source === "purchase" && !p.endedAt && !p.searchedAt && p.failedAt !== null;

/** A five-digit ZIP code, as Find deals takes them. */
export const isZip = (v: unknown): v is string => typeof v === "string" && /^\d{5}$/.test(v);

/** The ZIP codes of a list, each once, in the order given; null when one is not a ZIP code or there are none or too many. */
export function cleanZips(value: unknown, most = MAX_ZIPS_BOUGHT): string[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const out: string[] = [];
  for (const v of value) {
    if (!isZip(v)) return null;
    if (!out.includes(v)) out.push(v);
  }
  return out.length <= most ? out : null;
}

/** Does this pass count where `mode` is the key connected? The free one always; a bought one in its own mode only. */
const counts = (p: Pick<ZipPass, "mode" | "endedAt">, mode: StripeMode | null) => !p.endedAt && (p.mode === "free" || p.mode === mode);

/** Open at this moment. */
export const passOpen = (p: Pick<ZipPass, "mode" | "endedAt" | "startsAt" | "until">, at: Date, mode: StripeMode | null) => counts(p, mode) && p.startsAt.getTime() <= at.getTime() && p.until.getTime() > at.getTime();

/** Until when a ZIP code is open to the person, counting passes that follow on from one another; null: not open now. */
export function openUntil(passes: ZipPass[], zip: string, at: Date, mode: StripeMode | null): Date | null {
  const mine = passes.filter((p) => p.zip === zip && counts(p, mode) && p.until.getTime() > at.getTime()).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  let until: Date | null = null;
  for (const p of mine) {
    if (until === null) {
      if (p.startsAt.getTime() > at.getTime()) break;
      until = p.until;
    } else if (p.startsAt.getTime() <= until.getTime()) {
      if (p.until.getTime() > until.getTime()) until = p.until;
    } else break;
  }
  return until;
}

/** When a pass taken at `at` for a ZIP code runs: on from the one still open, or from now. */
export function passPeriod(passes: ZipPass[], zip: string, at: Date, mode: StripeMode | null): { startsAt: Date; until: Date } {
  const open = openUntil(passes, zip, at, mode);
  const startsAt = open ?? at;
  return { startsAt, until: new Date(startsAt.getTime() + ZIP_PASS_DAYS * DAY_MS) };
}

/**
 * Passes of one account and one ZIP code after one of them has ended (a refund, a dispute): the ones still to come are
 * pulled forward so the ZIP code is not left closed while a payment for it stands (the review of 2026-12-02: the first
 * of two payments refunded as a double charge left the second one's days a week away). Each keeps its length; the
 * first that is not open yet starts now, or where the one open now ends. Returns only the ones that move.
 */
export function pulledForward(passes: ZipPass[], zip: string, at: Date, mode: StripeMode | null): { id: string; startsAt: Date; until: Date }[] {
  const live = passes.filter((p) => p.zip === zip && counts(p, mode) && p.until.getTime() > at.getTime()).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const moved: { id: string; startsAt: Date; until: Date }[] = [];
  let cursor = at.getTime();
  for (const p of live) {
    if (p.startsAt.getTime() <= cursor) {
      cursor = Math.max(cursor, p.until.getTime());
      continue;
    }
    const length = p.until.getTime() - p.startsAt.getTime();
    moved.push({ id: p.id, startsAt: new Date(cursor), until: new Date(cursor + length) });
    cursor += length;
  }
  return moved;
}

export interface ZipNeed {
  zip: string;
  /** "free": the account's free ZIP code can open it; "plan": one of the ZIP codes their monthly plan still includes this billing cycle can; "buy": it has to be bought. */
  how: "free" | "plan" | "buy";
}

/** How many of the plan's ZIP codes a subscriber has opened in the billing cycle that began at `periodStart`. */
export const planZipsUsed = (passes: ZipPass[], periodStart: Date, mode: StripeMode | null) => passes.filter((p) => p.source === "plan" && p.mode === mode && p.startsAt.getTime() >= periodStart.getTime()).length;

/** A reservation of a closer look counts for this long: a check that never came back does not hold a place for ever. */
export const CHECK_RESERVED_MS = 10 * 60_000;

export interface ZipCheck {
  id: string;
  passId: string;
  userId: string;
  zip: string;
  listingId: string;
  status: "reserved" | "done";
  at: Date;
}

/** A home a closer look may go ahead with: the pass it counts on, and whether this request reserved its place. */
export interface CheckPlace {
  id: string;
  passId: string;
  zip: string;
  own: boolean;
}

/** The pass a ZIP code is open on right now (the one whose days are running), or null. */
export function openPass(passes: ZipPass[], zip: string, at: Date, mode: StripeMode | null): ZipPass | null {
  return passes.filter((p) => p.zip === zip && passOpen(p, at, mode)).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0] ?? null;
}

/**
 * Which homes of a closer look may go ahead (Check homes): each open ZIP code lets `perPass` of its homes be checked. A
 * home already checked on that pass is checked again for nothing; the rest take the places left, in the order asked.
 * A home whose ZIP code is not open to the person is not allowed. Returns the homes allowed, the new ones among them
 * (to reserve), and where each ZIP code stands afterwards.
 */
export function checksAllowed(q: { homes: { id: string; zip: string | null }[]; passes: ZipPass[]; checks: ZipCheck[]; at: Date; mode: StripeMode | null; perPass: number }): {
  allowed: string[];
  reserve: { passId: string; zip: string; listingId: string }[];
  /** Every home allowed, with the pass it counts on; `own`: its place is reserved by this very request (not one it had already). */
  places: CheckPlace[];
  refused: string[];
  zips: { zip: string; used: number; of: number }[];
} {
  const allowed: string[] = [];
  const places: CheckPlace[] = [];
  const reserve: { passId: string; zip: string; listingId: string }[] = [];
  const refused: string[] = [];
  const used = new Map<string, { zip: string; count: number }>();
  const live = (c: ZipCheck) => c.status === "done" || q.at.getTime() - c.at.getTime() < CHECK_RESERVED_MS;
  for (const home of q.homes) {
    const pass = home.zip ? openPass(q.passes, home.zip, q.at, q.mode) : null;
    if (!pass) {
      refused.push(home.id);
      continue;
    }
    const mine = q.checks.filter((c) => c.passId === pass.id && live(c));
    if (!used.has(pass.id)) used.set(pass.id, { zip: pass.zip, count: mine.length });
    const state = used.get(pass.id)!;
    if (mine.some((c) => c.listingId === home.id)) {
      allowed.push(home.id);
      places.push({ id: home.id, passId: pass.id, zip: pass.zip, own: false });
    } else if (state.count < q.perPass) {
      state.count += 1;
      allowed.push(home.id);
      reserve.push({ passId: pass.id, zip: pass.zip, listingId: home.id });
      places.push({ id: home.id, passId: pass.id, zip: pass.zip, own: true });
    } else refused.push(home.id);
  }
  return { allowed, reserve, places, refused, zips: [...used.values()].map((u) => ({ zip: u.zip, used: u.count, of: q.perPass })) };
}

/**
 * What a search of these ZIP codes needs: the ones open now (and until when), and the ones that are not, in the order
 * given. The free ZIP code, where the account still has it, is the FIRST of those; the rest are bought.
 */
export function searchNeeds(q: { zips: string[]; passes: ZipPass[]; at: Date; mode: StripeMode | null; /** ZIP codes the person's monthly plan still includes this billing cycle (0: none, or no plan). */ planLeft?: number }): { open: { zip: string; until: Date }[]; needs: ZipNeed[] } {
  const open: { zip: string; until: Date }[] = [];
  const needs: ZipNeed[] = [];
  // The order of use: the account's free one first, then the plan's, then a purchase.
  let free = FREE_ZIPS - q.passes.filter((p) => p.source === "free").length;
  let plan = Math.max(0, q.planLeft ?? 0);
  for (const zip of q.zips) {
    const until = openUntil(q.passes, zip, q.at, q.mode);
    if (until) open.push({ zip, until });
    else if (free > 0) {
      free -= 1;
      needs.push({ zip, how: "free" });
    } else if (plan > 0) {
      plan -= 1;
      needs.push({ zip, how: "plan" });
    } else needs.push({ zip, how: "buy" });
  }
  return { open, needs };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 9": the day a pass runs to (UTC, as every day RenoFlip names). */
export const untilWords = (until: Date) => `${MONTHS[until.getUTCMonth()]} ${until.getUTCDate()}`;

const list = (items: string[]) => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
const dollars = (cents: number) => (cents % 100 === 0 ? `$${(cents / 100).toLocaleString("en-US")}` : `$${(cents / 100).toFixed(2)}`);

/**
 * What a search that needs ZIP codes says before anything is searched or charged: which are free and which are bought,
 * what they cost together, and what a ZIP code opened gives.
 */
export function needsWords(needs: ZipNeed[], priceCents: number, plan?: { left: number; of: number } | null): { title: string; lines: string[]; totalCents: number } {
  const free = needs.filter((n) => n.how === "free").map((n) => n.zip);
  const included = needs.filter((n) => n.how === "plan").map((n) => n.zip);
  const buy = needs.filter((n) => n.how === "buy").map((n) => n.zip);
  const totalCents = buy.length * priceCents;
  const lines: string[] = [];
  if (free.length) lines.push(`${list(free)}: your free ZIP code. It stays open for ${ZIP_PASS_DAYS} days.`);
  if (included.length) {
    const after = plan ? Math.max(0, plan.left - included.length) : null;
    lines.push(`${list(included)}: ${included.length === 1 ? "one" : included.length} of the ZIP codes your monthly plan includes${plan ? ` (${after} of ${plan.of} left this billing month after ${included.length === 1 ? "it" : "them"})` : ""}. ${included.length > 1 ? "Each stays" : "It stays"} open for ${ZIP_PASS_DAYS} days.`);
  }
  if (buy.length) lines.push(`${list(buy)}: ${dollars(priceCents)}${buy.length > 1 ? ` each, ${dollars(totalCents)} together` : ""}. ${buy.length > 1 ? "Each stays" : "It stays"} open for ${ZIP_PASS_DAYS} days.`);
  lines.push(`An open ZIP code can be searched as often as you like, with any price range, target or repair level, in three setups you can compare. Listing analyses are separate.`);
  const title = buy.length
    ? buy.length === 1
      ? `Open ZIP code ${buy[0]} for ${dollars(priceCents)}`
      : `Open ${buy.length} ZIP codes for ${dollars(totalCents)}`
    : included.length
      ? free.length
        ? `Open ${list([...free, ...included])} with your free and included ZIP codes`
        : included.length === 1
          ? `Use an included ZIP code on ${included[0]}`
          : `Use ${included.length} included ZIP codes on ${list(included)}`
      : `Use your free ZIP code on ${free[0]}`;
  return { title, lines, totalCents };
}
