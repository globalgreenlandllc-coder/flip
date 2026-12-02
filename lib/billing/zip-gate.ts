/**
 * The door on Find deals (zip-pass.ts): before a search (or a closer look) is run, are its ZIP codes open to the
 * person? Open ones are searched; for the rest the answer says what each needs (the free one, or a purchase) and what
 * it costs, and nothing is searched or charged.
 *
 * No door at all ("gated: false") where buying is not open to the public (no LIVE key, or the owner's switch off:
 * Find deals is free as it was) and for an admin.
 *
 * The free ZIP code is taken only when the person says so (`freeZip`), only for a search that needs nothing else, and
 * only when the search is really run (`take`): asking what a search would cost takes nothing.
 *
 * The records are handed in (the store), so the rules are tested without a database.
 */
import type { PlanSettings } from "../plans/settings";
import { buying, type StripeMode } from "./rules";
import type { BillingStore } from "./store";
import { needsWords, searchNeeds, ZIP_PASS_DAYS, type ZipNeed } from "./zip-pass";

export interface ZipGateDeps {
  settings(): Promise<PlanSettings>;
  mode(): StripeMode | null;
  isAdmin(userId: string): Promise<boolean>;
  store: Pick<BillingStore, "zipPassesOf" | "takeFreeZip" | "returnFreeZip" | "markZipsSearched" | "markZipsFailed">;
  now(): Date;
}

export type ZipGate =
  /** No door here: Find deals is free (selling is not open to the public), or the person is an admin. */
  | { gated: false }
  /** Every ZIP code of the search is open to the person, each until then. `tookFree`: the free pass this very request took (given back if the search reads nothing). */
  | { gated: true; ok: true; open: { zip: string; until: string }[]; tookFree?: string }
  /** Some are not: what each needs, what it costs, in words too. Nothing was searched or charged. */
  | { gated: true; ok: false; open: { zip: string; until: string }[]; needs: ZipNeed[]; priceCents: number; days: number; totalCents: number; title: string; lines: string[]; /** The search could not run right now (the lookups left): why, in words; nothing is offered to buy or to take. Set by the route (lib/api/deals.ts). */ blocked?: string };

export async function zipGate(deps: ZipGateDeps, q: { userId: string; zips: string[]; /** "Use my free ZIP code on this one." */ freeZip?: string | null; /** The search is really run (not an estimate): the free one may be taken. */ take: boolean }): Promise<ZipGate> {
  const settings = await deps.settings();
  const mode = deps.mode();
  if (!buying({ mode, selling: settings.selling, admin: false }).public) return { gated: false };
  if (await deps.isAdmin(q.userId)) return { gated: false };
  const read = async () => {
    const at = deps.now();
    const found = searchNeeds({ zips: q.zips, passes: await deps.store.zipPassesOf(q.userId), at, mode });
    return { at, open: found.open.map((o) => ({ zip: o.zip, until: o.until.toISOString() })), needs: found.needs };
  };
  let now = await read();
  // The free ZIP code, where it is all this search still needs.
  if (now.needs.length === 1 && now.needs[0].how === "free" && q.freeZip === now.needs[0].zip) {
    if (!q.take) return { gated: true, ok: true, open: now.open };
    const pass = await deps.store.takeFreeZip({ userId: q.userId, zip: q.freeZip, at: now.at, mode });
    // Taken by another request of theirs meanwhile: read again, and say what it needs now.
    now = await read();
    // `tookFree`: the free pass, while it was never searched; given back if this search reads nothing either.
    if (pass && now.needs.length === 0) return { gated: true, ok: true, open: now.open, ...(!pass.searchedAt ? { tookFree: pass.id } : {}) };
  }
  if (now.needs.length === 0) return { gated: true, ok: true, open: now.open };
  const words = needsWords(now.needs, settings.zip.priceCents);
  return { gated: true, ok: false, open: now.open, needs: now.needs, priceCents: settings.zip.priceCents, days: ZIP_PASS_DAYS, totalCents: words.totalCents, title: words.title, lines: words.lines };
}

/**
 * After a search of open ZIP codes: the ones whose homes were read say they were searched; the ones that could not be
 * read say that (the Refund Policy refunds a paid ZIP code whose search failed and never worked); a free pass taken for
 * a search that read nothing is given back.
 */
export async function zipSearched(deps: ZipGateDeps, q: { userId: string; read: string[]; failed?: string[]; tookFree?: string }): Promise<{ returnedFree: boolean }> {
  if (q.read.length) await deps.store.markZipsSearched({ userId: q.userId, zips: q.read, at: deps.now(), mode: deps.mode() });
  if (q.failed?.length) await deps.store.markZipsFailed({ userId: q.userId, zips: q.failed, at: deps.now(), mode: deps.mode() });
  if (q.tookFree && q.read.length === 0) {
    await deps.store.returnFreeZip({ userId: q.userId, passId: q.tookFree });
    return { returnedFree: true };
  }
  return { returnedFree: false };
}

/** What Find deals shows of a person's ZIP codes before any search: the ones open now, and whether the free one is left. */
export async function zipStanding(deps: ZipGateDeps, userId: string): Promise<{ gated: false } | { gated: true; open: { zip: string; until: string }[]; freeLeft: boolean; priceCents: number; days: number }> {
  const settings = await deps.settings();
  const mode = deps.mode();
  if (!buying({ mode, selling: settings.selling, admin: false }).public || (await deps.isAdmin(userId))) return { gated: false };
  const passes = await deps.store.zipPassesOf(userId);
  const at = deps.now();
  const zips = [...new Set(passes.map((p) => p.zip))];
  const found = searchNeeds({ zips, passes, at, mode });
  return { gated: true, open: found.open.map((o) => ({ zip: o.zip, until: o.until.toISOString() })), freeLeft: !passes.some((p) => p.source === "free"), priceCents: settings.zip.priceCents, days: ZIP_PASS_DAYS };
}
