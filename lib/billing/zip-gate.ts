/**
 * The door on Find deals (zip-pass.ts): before a search (or a closer look) is run, are its ZIP codes open to the
 * person? Open ones are searched; for the rest the answer says what each needs (the account's free one, one of the ZIP
 * codes their monthly plan includes this billing cycle, or a purchase) and what it costs, and nothing is searched or
 * charged.
 *
 * No door at all ("gated: false") where buying is not open to the public (no LIVE key, or the owner's switch off:
 * Find deals is free as it was) and for an admin.
 *
 * A free or an included ZIP code is taken only when the person says so (`use`, or `freeZip` for the free one alone),
 * only for a search that needs nothing bought, and only when the search is really run (`take`): asking what a search
 * would cost takes nothing. The order of use is the free one, then the plan's, then a purchase.
 *
 * Check homes (the closer look): each open ZIP code lets `zip.checks` of its homes be checked (the owner's package of
 * 2026-12-02: one batch with each open ZIP code, up to 5 homes). A home is reserved before its check and kept only
 * when the check gave a result, so one that failed can be tried again for nothing.
 *
 * The records are handed in (the store), so the rules are tested without a database.
 */
import type { PlanSettings } from "../plans/settings";
import { buying, type StripeMode } from "./rules";
import type { BillingStore } from "./store";
import { needsWords, planZipsUsed, searchNeeds, ZIP_PASS_DAYS, type CheckPlace, type ZipNeed } from "./zip-pass";

export interface ZipGateDeps {
  settings(): Promise<PlanSettings>;
  mode(): StripeMode | null;
  isAdmin(userId: string): Promise<boolean>;
  /** The person's monthly plan, where they are on it now: the billing cycle its allowances are counted over. Absent or null: no plan. */
  plan?(userId: string): Promise<{ periodStart: Date } | null>;
  store: Pick<BillingStore, "zipPassesOf" | "takeFreeZip" | "takePlanZips" | "returnFreeZip" | "markZipsSearched" | "markZipsFailed" | "reserveZipChecks" | "finishZipChecks">;
  now(): Date;
}

/** A pass this very request took (the free one, or included ones): given back if the search reads nothing of its ZIP code. */
export interface TookPass {
  id: string;
  zip: string;
  source: "free" | "plan";
}

export type ZipGate =
  /** No door here: Find deals is free (selling is not open to the public), or the person is an admin. */
  | { gated: false }
  /** Every ZIP code of the search is open to the person, each until then. */
  | { gated: true; ok: true; open: { zip: string; until: string }[]; /** What this very request took to open them. */ took?: TookPass[]; /** A subscriber's included ZIP codes this billing cycle, after this request. */ plan?: { left: number; of: number } }
  /** Some are not: what each needs, what it costs, in words too. Nothing was searched or charged. */
  | {
      gated: true;
      ok: false;
      open: { zip: string; until: string }[];
      needs: ZipNeed[];
      priceCents: number;
      days: number;
      totalCents: number;
      title: string;
      lines: string[];
      /** A subscriber's included ZIP codes this billing cycle: how many are left, of how many. */
      plan?: { left: number; of: number };
      /** The search could not run right now (the lookups left): why, in words; nothing is offered to buy or to take. Set by the route (lib/api/deals.ts). */
      blocked?: string;
    };

/** Is the door on for this person? And what their plan includes, where they have one. */
async function doorFor(deps: ZipGateDeps, userId: string): Promise<{ settings: PlanSettings; mode: StripeMode; plan: { periodStart: Date } | null } | null> {
  const settings = await deps.settings();
  const mode = deps.mode();
  if (!mode || !buying({ mode, selling: settings.selling, admin: false }).public) return null;
  if (await deps.isAdmin(userId)) return null;
  const plan = deps.plan ? await deps.plan(userId) : null;
  return { settings, mode, plan };
}

export async function zipGate(
  deps: ZipGateDeps,
  q: { userId: string; zips: string[]; /** "Use my free ZIP code on this one." */ freeZip?: string | null; /** "Open these with what I already have": the free one, or ones the plan includes. */ use?: string[]; /** The search is really run (not an estimate): passes may be taken. */ take: boolean },
): Promise<ZipGate> {
  const door = await doorFor(deps, q.userId);
  if (!door) return { gated: false };
  const { settings, mode, plan } = door;
  const of = plan ? settings.plan.zips : 0;
  const read = async () => {
    const at = deps.now();
    const passes = await deps.store.zipPassesOf(q.userId);
    const left = plan ? Math.max(0, of - planZipsUsed(passes, plan.periodStart, mode)) : 0;
    const found = searchNeeds({ zips: q.zips, passes, at, mode, planLeft: left });
    return { at, left, open: found.open.map((o) => ({ zip: o.zip, until: o.until.toISOString() })), needs: found.needs };
  };
  let now = await read();
  // What the plan has left, where it includes any (a plan that includes none says nothing of them).
  const planNow = () => (plan && of > 0 ? { plan: { left: now.left, of } } : {});
  const agreed = new Set([...(q.use ?? []), ...(q.freeZip ? [q.freeZip] : [])]);
  // Everything this search still needs is something the person already has (their free one, their plan's), and they
  // said to use it: taken now, where the search is really run.
  if (now.needs.length > 0 && now.needs.every((n) => n.how !== "buy" && agreed.has(n.zip))) {
    if (!q.take) return { gated: true, ok: true, open: now.open, ...planNow() };
    const took: TookPass[] = [];
    for (const need of now.needs) {
      if (need.how === "free") {
        const pass = await deps.store.takeFreeZip({ userId: q.userId, zip: need.zip, at: now.at, mode });
        if (pass && !pass.searchedAt) took.push({ id: pass.id, zip: pass.zip, source: "free" });
      }
    }
    const included = now.needs.filter((n) => n.how === "plan").map((n) => n.zip);
    if (included.length && plan) {
      const made = await deps.store.takePlanZips({ userId: q.userId, mode, zips: included, at: now.at, periodStart: plan.periodStart, allowance: of });
      for (const pass of made) took.push({ id: pass.id, zip: pass.zip, source: "plan" });
    }
    // Taken by another request of theirs meanwhile: read again, and say what it needs now.
    now = await read();
    if (now.needs.length === 0) return { gated: true, ok: true, open: now.open, ...(took.length ? { took } : {}), ...planNow() };
    // Something could not be taken after all: what was taken for this search goes back, and the answer says what it needs.
    for (const t of took) await deps.store.returnFreeZip({ userId: q.userId, passId: t.id });
    now = await read();
  }
  if (now.needs.length === 0) return { gated: true, ok: true, open: now.open, ...planNow() };
  const words = needsWords(now.needs, settings.zip.priceCents, plan && of > 0 ? { left: now.left, of } : null);
  return { gated: true, ok: false, open: now.open, needs: now.needs, priceCents: settings.zip.priceCents, days: ZIP_PASS_DAYS, totalCents: words.totalCents, title: words.title, lines: words.lines, ...planNow() };
}

/**
 * After a search of open ZIP codes: the ones whose homes were read say they were searched; the ones that could not be
 * read say that (the Refund Policy refunds a paid ZIP code whose search failed and never worked); a free or an included
 * pass this request took for a ZIP code that was not read is given back.
 */
export async function zipSearched(deps: ZipGateDeps, q: { userId: string; read: string[]; failed?: string[]; took?: TookPass[] }): Promise<{ returnedFree: boolean; returned: string[] }> {
  if (q.read.length) await deps.store.markZipsSearched({ userId: q.userId, zips: q.read, at: deps.now(), mode: deps.mode() });
  if (q.failed?.length) await deps.store.markZipsFailed({ userId: q.userId, zips: q.failed, at: deps.now(), mode: deps.mode() });
  const returned: string[] = [];
  let returnedFree = false;
  for (const t of q.took ?? []) {
    if (q.read.includes(t.zip)) continue;
    await deps.store.returnFreeZip({ userId: q.userId, passId: t.id });
    returned.push(t.zip);
    if (t.source === "free") returnedFree = true;
  }
  return { returnedFree, returned };
}

/** What Find deals shows of a person's ZIP codes before any search: the ones open now, whether the free one is left, and their plan's included ones. */
export async function zipStanding(
  deps: ZipGateDeps,
  userId: string,
): Promise<{ gated: false } | { gated: true; open: { zip: string; until: string }[]; freeLeft: boolean; priceCents: number; days: number; checks: number; plan: { left: number; of: number } | null }> {
  const door = await doorFor(deps, userId);
  if (!door) return { gated: false };
  const { settings, mode, plan } = door;
  const passes = await deps.store.zipPassesOf(userId);
  const at = deps.now();
  const zips = [...new Set(passes.map((p) => p.zip))];
  const found = searchNeeds({ zips, passes, at, mode });
  const of = settings.plan.zips;
  return {
    gated: true,
    open: found.open.map((o) => ({ zip: o.zip, until: o.until.toISOString() })),
    freeLeft: !passes.some((p) => p.source === "free"),
    priceCents: settings.zip.priceCents,
    days: ZIP_PASS_DAYS,
    checks: settings.zip.checks,
    plan: plan && of > 0 ? { left: Math.max(0, of - planZipsUsed(passes, plan.periodStart, mode)), of } : null,
  };
}

export type CheckGate =
  /** No door: a closer look is held back by nothing but the lookups, as it was. */
  | { gated: false }
  /** The homes that may be checked now (reserved), the ones that may not, and where each ZIP code stands. */
  | { gated: true; allowed: string[]; refused: string[]; places: CheckPlace[]; zips: { zip: string; used: number; of: number }[]; of: number };

/** What a closer look was let through with (zipChecks): handed back to zipChecked, so each home is settled on its own pass. */
export type CheckHeld = Extract<CheckGate, { gated: true }>;

/**
 * Where each ZIP code's checked homes stand once the look is over: a home reserved for it whose check gave no result
 * gave its place back (zipChecked), so it is not counted.
 */
export function checksStand(held: CheckHeld, failed: string[]): { zip: string; used: number; of: number }[] {
  return held.zips.map((z) => ({ ...z, used: Math.max(0, z.used - held.places.filter((p) => p.own && p.zip === z.zip && failed.includes(p.id)).length) }));
}

/** Before a closer look (Check homes): which of these homes may go ahead, by what their ZIP codes still allow. Reserves them. */
export async function zipChecks(deps: ZipGateDeps, q: { userId: string; homes: { id: string; zip: string | null }[] }): Promise<CheckGate> {
  const door = await doorFor(deps, q.userId);
  if (!door) return { gated: false };
  const perPass = door.settings.zip.checks;
  const reserved = await deps.store.reserveZipChecks({ userId: q.userId, mode: door.mode, at: deps.now(), homes: q.homes, perPass });
  return { gated: true, ...reserved, of: perPass };
}

/**
 * After a closer look: the homes whose check gave a result hold their place; of the ones that did not, the places this
 * very request reserved are given back (a home let through on a place it had already, or on another request's
 * reservation, gives nothing back: that place is not this request's to give).
 */
export async function zipChecked(deps: ZipGateDeps, q: { userId: string; held: CheckHeld; done: string[]; failed: string[] }): Promise<void> {
  const done = q.held.places.filter((p) => q.done.includes(p.id)).map((p) => ({ id: p.id, passId: p.passId, zip: p.zip }));
  const failed = q.held.places.filter((p) => p.own && q.failed.includes(p.id)).map((p) => ({ id: p.id, passId: p.passId }));
  if (!done.length && !failed.length) return;
  await deps.store.finishZipChecks({ userId: q.userId, at: deps.now(), done, failed });
}
