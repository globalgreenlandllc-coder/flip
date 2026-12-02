/**
 * ZIP codes on sale in Find deals (2026-12-02, the owner: "$15 per zip code", asked because "there is no option to pay
 * for it"; his choices the same day):
 *
 *   - $15 opens ONE ZIP code to one account for ZIP_PASS_DAYS (7): search it as often as they like, with any criteria;
 *   - the first ZIP code is free, once per account, for the same 7 days;
 *   - the monthly plan does not include them: always bought separately.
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
  source: "free" | "purchase";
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
  /** "free": the account's free ZIP code can open it; "buy": it has to be bought. */
  how: "free" | "buy";
}

/**
 * What a search of these ZIP codes needs: the ones open now (and until when), and the ones that are not, in the order
 * given. The free ZIP code, where the account still has it, is the FIRST of those; the rest are bought.
 */
export function searchNeeds(q: { zips: string[]; passes: ZipPass[]; at: Date; mode: StripeMode | null }): { open: { zip: string; until: Date }[]; needs: ZipNeed[] } {
  const open: { zip: string; until: Date }[] = [];
  const needs: ZipNeed[] = [];
  let free = FREE_ZIPS - q.passes.filter((p) => p.source === "free").length;
  for (const zip of q.zips) {
    const until = openUntil(q.passes, zip, q.at, q.mode);
    if (until) open.push({ zip, until });
    else needs.push({ zip, how: free-- > 0 ? "free" : "buy" });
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
export function needsWords(needs: ZipNeed[], priceCents: number): { title: string; lines: string[]; totalCents: number } {
  const free = needs.filter((n) => n.how === "free").map((n) => n.zip);
  const buy = needs.filter((n) => n.how === "buy").map((n) => n.zip);
  const totalCents = buy.length * priceCents;
  const lines: string[] = [];
  if (free.length) lines.push(`${list(free)}: your free ZIP code. It stays open for ${ZIP_PASS_DAYS} days.`);
  if (buy.length) lines.push(`${list(buy)}: ${dollars(priceCents)}${buy.length > 1 ? ` each, ${dollars(totalCents)} together` : ""}. ${buy.length > 1 ? "Each stays" : "It stays"} open for ${ZIP_PASS_DAYS} days.`);
  lines.push(`An open ZIP code can be searched as often as you like, with any price range, target or repair level. Listing analyses are separate.`);
  return { title: buy.length ? (buy.length === 1 ? `Open ZIP code ${buy[0]} for ${dollars(priceCents)}` : `Open ${buy.length} ZIP codes for ${dollars(totalCents)}`) : `Use your free ZIP code on ${free[0]}`, lines, totalCents };
}
