import { marketOfHome } from "@/lib/listing/listing-market";
import { sealMarket } from "@/lib/listing/market-seal";
import { REPAIR_LEVELS, type RepairLevel } from "@/lib/engine";
import { HOME_TYPES_SEARCHED, MAX_CHECK, MAX_ZIPS, type DealFinder, type DealSearch, type DealSearchAnswer, type HomeType } from "@/lib/data/deal-finder";
import { checksStand, type CheckGate, type CheckHeld, type TookPass, type ZipGate } from "@/lib/billing/zip-gate";
import { json } from "./analyze";

/**
 * POST /api/v1/deals/find and POST /api/v1/deals/check: the deal finder
 * (lib/data/deal-finder.ts) behind sign-in.
 *
 * find   { zips: string[], price: { min, max }, targetProfit, repair, propertyType }
 *        with { estimate: true }: what the search may cost, from what is kept, asking nothing
 * check  the same, and { ids: string[] }: up to MAX_CHECK homes of the search, as it was kept, looked at one by one
 * compare { zips: string[], setups: [{ price: { min, max }, targetProfit, repair, propertyType }] }: up to three
 *         searches of the same ZIP codes (a person's setups, lib/finder/setups.ts), answered together from one read
 *         with { estimate: true }: what that may cost, asking nothing
 *         with { free: true }: answered only from what is kept (a reload brings the lists back with it): a setup all
 *         of whose ZIP codes are kept has its answer, any other null, with what the missing ones may cost; nothing is
 *         asked of the provider, and nothing is noted as a search
 *
 * Since 2026-12-02 a ZIP code has to be open to the person where ZIP codes are on sale (lib/billing/zip-gate.ts): a
 * search or a closer look of one that is not answers 402 with `zipGate` (what each ZIP code needs: the free one, with
 * { freeZip: "98000" } sent back to use it, or a purchase), and nothing is searched, looked up or charged.
 *
 * Neither asks the AI or counts against the month's analyses. Both spend
 * real sold-price lookups, within the same budget and share as an analysis.
 * Every answer is marked untested: a home found here is a home to look at,
 * never a verdict.
 */

export interface DealsDeps {
  userId: () => Promise<string | null>;
  finder: DealFinder;
  /**
   * Called once a search of this person's was answered with at least one zip code read (from the provider or from
   * what was kept): Home's first step is marked from it (lib/usage/progress-store.ts). Not for an estimate, a search
   * that failed, or one where no zip code could be read. What it does may fail without failing the search.
   */
  searched?: (userId: string) => Promise<void>;
  /** The key a home's market is sealed with for its full analysis (lib/listing/market-seal.ts). Absent: no seals, and no market is carried. */
  marketKey?: () => Promise<string>;
  /** The door on ZIP codes (lib/billing/zip-gate.ts). Absent: none (a test, a deployment that sells nothing). */
  zipGate?: (q: { userId: string; zips: string[]; freeZip?: string | null; use?: string[]; take: boolean }) => Promise<ZipGate>;
  /** After a search through the door: the ZIP codes whose homes were read, and the passes it took (zip-gate.ts zipSearched). */
  zipSearched?: (q: { userId: string; read: string[]; failed?: string[]; took?: TookPass[] }) => Promise<{ returnedFree: boolean; returned: string[] }>;
  /** Check homes as an allowance (zip-gate.ts zipChecks, zipChecked). Absent: a closer look is held back by the lookups alone. */
  zipChecks?: (q: { userId: string; homes: { id: string; zip: string | null }[] }) => Promise<CheckGate>;
  zipChecked?: (q: { userId: string; held: CheckHeld; done: string[]; failed: string[] }) => Promise<void>;
}

/**
 * Could this search run right now, by the sold-price lookups left (the review of 2026-12-02: a ZIP code was sold, or
 * the free one taken, for a search that then answered "lookups are used up")? What it may cost against what is left
 * for everyone and for the person. Null: it can; else the words to say in place of a way to buy.
 */
async function lookupsShort(deps: DealsDeps, search: DealSearch, userId: string): Promise<string | null> {
  try {
    const estimate = await deps.finder.estimate(search, userId);
    const l = estimate.lookups;
    if (!estimate.connected || !l || estimate.upTo === 0) return null;
    const left = Math.max(0, Math.min(l.of - l.used, l.myShare - l.mine));
    if (estimate.upTo <= left) return null;
    return `Find deals cannot run this search right now: it may need ${estimate.upTo} sold-price lookup${estimate.upTo === 1 ? "" : "s"} and ${left === 0 ? "none are" : `only ${left} ${left === 1 ? "is" : "are"}`} left for now. Nothing can be opened or bought until it can run; try fewer ZIP codes, or again later.`;
  } catch {
    // The estimate could not be had: the door says what the ZIP codes need, as it would have.
    return null;
  }
}

/** The ZIP codes' door for this request: null where it lets the search through, the 402 answer where it does not. */
async function gateOf(deps: DealsDeps, q: { userId: string; search: DealSearch; freeZip?: string | null; use?: string[]; take: boolean }): Promise<{ stop: Response | null; open: { zip: string; until: string }[] | null; took?: TookPass[]; plan?: { left: number; of: number } }> {
  if (!deps.zipGate) return { stop: null, open: null };
  const gate = await deps.zipGate({ userId: q.userId, zips: q.search.zips, freeZip: q.freeZip ?? null, use: q.use ?? [], take: q.take });
  if (!gate.gated) return { stop: null, open: null };
  if (!gate.ok) {
    // Nothing is sold, and the free one is not offered, for a search that could not run now.
    const blocked = await lookupsShort(deps, q.search, q.userId);
    return { stop: json({ search: q.search, zipGate: blocked ? { ...gate, blocked } : gate }, 402), open: gate.open };
  }
  return { stop: null, open: gate.open, ...(gate.took?.length ? { took: gate.took } : {}), ...(gate.plan ? { plan: gate.plan } : {}) };
}

/**
 * Each home's market sealed for this person (2026-12-01): its full analysis keeps the market only where the seal checks
 * out (lib/api/analyze.ts). The key not to be had: the answer goes out without seals, and the analyses without markets.
 */
async function withMarketSeals(answer: DealSearchAnswer, userId: string, deps: DealsDeps): Promise<DealSearchAnswer> {
  if (!deps.marketKey || !answer.homes?.length) return answer;
  let key: string;
  try {
    key = await deps.marketKey();
  } catch (err) {
    console.error("[deals] the market seal key could not be had", err instanceof Error ? err.name : typeof err);
    return answer;
  }
  const homes = answer.homes.map((h) => {
    const market = marketOfHome(h.listing, h.market, answer.asOf);
    const seal = market ? sealMarket(key, userId, h.listing.address, market) : null;
    return seal ? { ...h, marketSeal: seal } : h;
  });
  return { ...answer, homes };
}

class BadSearch extends Error {}

const whole = (v: unknown, label: string, min: number, max: number): number => {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new BadSearch(`${label} must be a number from ${min.toLocaleString("en-US")} to ${max.toLocaleString("en-US")}.`);
  return Math.round(v);
};

/** A search as the person set it, checked before anything is asked. */
export function readSearch(raw: unknown): DealSearch {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new BadSearch("Body must be a JSON object.");
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.zips) || r.zips.length === 0) throw new BadSearch("Give at least one zip code.");
  const zips = [...new Set(r.zips.map((z) => (typeof z === "string" ? z.trim() : "")))];
  if (zips.some((z) => !/^\d{5}$/.test(z))) throw new BadSearch("A zip code is five digits.");
  if (zips.length > MAX_ZIPS) throw new BadSearch(`Search at most ${MAX_ZIPS} zip codes at a time.`);
  const price = r.price && typeof r.price === "object" ? (r.price as Record<string, unknown>) : {};
  const min = whole(price.min, "The lowest price", 0, 20_000_000);
  const max = whole(price.max, "The highest price", 10_000, 20_000_000);
  if (min > max) throw new BadSearch("The lowest price is above the highest.");
  // A profit wanted of nothing would call a home that breaks even hot.
  const targetProfit = whole(r.targetProfit, "The profit you want", 1_000, 5_000_000);
  if (!REPAIR_LEVELS.includes(r.repair as RepairLevel)) throw new BadSearch("The repair is light, medium or heavy.");
  if (!HOME_TYPES_SEARCHED.includes(r.propertyType as HomeType)) throw new BadSearch(`The kind of home is one of: ${HOME_TYPES_SEARCHED.join(", ")}.`);
  return { zips, price: [min, max], targetProfit, repair: r.repair as RepairLevel, propertyType: r.propertyType as HomeType };
}

async function body(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new BadSearch("Body must be JSON.");
  }
}

export function createFindHandler(deps: DealsDeps) {
  return async function POST(req: Request): Promise<Response> {
    const userId = await deps.userId();
    if (!userId) return json({ error: "Sign in to use the API." }, 401);
    let search: DealSearch;
    let estimateOnly = false;
    let freeZip: string | null = null;
    let use: string[] = [];
    try {
      const raw = await body(req);
      search = readSearch(raw);
      estimateOnly = (raw as Record<string, unknown>).estimate === true;
      const free = (raw as Record<string, unknown>).freeZip;
      freeZip = typeof free === "string" && /^\d{5}$/.test(free) ? free : null;
      // "Open these with what I already have" (the free one, the plan's): ZIP codes of this search, nothing else.
      const given = (raw as Record<string, unknown>).use;
      use = Array.isArray(given) ? given.filter((z): z is string => typeof z === "string" && /^\d{5}$/.test(z) && search.zips.includes(z)) : [];
    } catch (err) {
      if (err instanceof BadSearch) return json({ error: err.message }, 400);
      throw err;
    }
    // What this request took at the door and has not yet settled: given back if the search fails before it is.
    let unsettled: TookPass[] | undefined;
    try {
      // The ZIP codes' door first: nothing is estimated, searched or looked up for one that is not open.
      const gate = await gateOf(deps, { userId, search, freeZip, use, take: !estimateOnly });
      if (gate.stop) return gate.stop;
      unsettled = gate.took;
      if (estimateOnly) return json({ search, estimate: await deps.finder.estimate(search, userId), ...(gate.open ? { zipsOpen: gate.open } : {}) });
      const answer = await withMarketSeals(await deps.finder.find(search, userId), userId, deps);
      if (deps.searched && answer.connected && answer.areas.some((a) => a.status === "ok")) {
        await deps.searched(userId).catch((err) => console.error("[deals] the search could not be noted", err instanceof Error ? err.name : typeof err));
      }
      // Through the door: the ZIP codes whose homes were read are marked searched; a free pass taken for a search that
      // read nothing (the lookups ran out, the provider did not answer) is given back, and the answer no longer lists it.
      let open = gate.open;
      let returned: { zips: string[]; free: boolean } | null = null;
      let zipPlan = gate.plan ?? null;
      if (gate.open && deps.zipSearched) {
        const read = answer.connected ? answer.areas.filter((a) => a.status === "ok").map((a) => a.zip) : [];
        // The ones that could not be read (an error, the lookups used up): noted on the pass, for the refund the policy owes.
        const failed = search.zips.filter((zip) => !read.includes(zip));
        const after = await deps.zipSearched({ userId, read, failed, ...(gate.took ? { took: gate.took } : {}) }).catch((err) => (console.error("[deals] the ZIP codes searched could not be noted", err instanceof Error ? err.name : typeof err), { returnedFree: false, returned: [] as string[] }));
        unsettled = undefined;
        if (after.returned.length) {
          open = gate.open.filter((o) => !after.returned.includes(o.zip));
          returned = { zips: after.returned, free: after.returnedFree };
          // An included ZIP code given back is the plan's again: the count the page shows says so.
          const back = (gate.took ?? []).filter((t) => t.source === "plan" && after.returned.includes(t.zip)).length;
          if (zipPlan && back) zipPlan = { ...zipPlan, left: Math.min(zipPlan.of, zipPlan.left + back) };
        }
      }
      return json({ untested: true, search, ...answer, ...(open ? { zipsOpen: open } : {}), ...(zipPlan ? { zipPlan } : {}), ...(returned ? { zipsReturned: returned.zips, ...(returned.free ? { freeZipReturned: true } : {}) } : {}) });
    } catch (err) {
      console.error("[deals] find failed", err instanceof Error ? err.name : typeof err);
      // The search failed after the door (the review of 2026-12-02): what it took there read nothing, and goes back.
      if (unsettled?.length && deps.zipSearched) await deps.zipSearched({ userId, read: [], took: unsettled }).catch((e) => console.error("[deals] what the failed search took could not be given back", e instanceof Error ? e.name : typeof e));
      return json({ error: "The search failed. Try again in a minute." }, 500);
    }
  };
}

/** The most searches one comparison answers: a person's setups (lib/finder/setups.ts SETUPS). */
export const MAX_COMPARED = 3;

/** The setups of a comparison as searches of the same ZIP codes, each checked as a search is. */
export function readCompared(raw: unknown): DealSearch[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new BadSearch("Body must be a JSON object.");
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.setups) || r.setups.length === 0) throw new BadSearch("Give the setups to compare.");
  if (r.setups.length > MAX_COMPARED) throw new BadSearch(`Compare at most ${MAX_COMPARED} setups at a time.`);
  return r.setups.map((one) => readSearch({ ...(one && typeof one === "object" && !Array.isArray(one) ? (one as Record<string, unknown>) : {}), zips: r.zips }));
}

/**
 * A person's setups worked out together (2026-12-02): the same ZIP codes under up to three sets of numbers, from one
 * read (lib/data/deal-finder.ts findMany), so setups of one kind of home cost the lookups of one search. The ZIP codes
 * have to be open already: a comparison opens none, takes no free one and none of a plan's (a search does that, on the
 * person's yes). Each answer is the answer its own search would have had.
 */
export function createCompareHandler(deps: DealsDeps) {
  return async function POST(req: Request): Promise<Response> {
    const userId = await deps.userId();
    if (!userId) return json({ error: "Sign in to use the API." }, 401);
    let searches: DealSearch[];
    let estimateOnly = false;
    let freeOnly = false;
    try {
      const raw = await body(req);
      searches = readCompared(raw);
      estimateOnly = (raw as Record<string, unknown>).estimate === true;
      freeOnly = (raw as Record<string, unknown>).free === true;
    } catch (err) {
      if (err instanceof BadSearch) return json({ error: err.message }, 400);
      throw err;
    }
    try {
      const gate = await gateOf(deps, { userId, search: searches[0], take: false });
      if (gate.stop) return gate.stop;
      if (estimateOnly) return json({ estimate: await deps.finder.estimateMany(searches, userId), ...(gate.open ? { zipsOpen: gate.open } : {}) });
      // Only what is free (the audit of 2026-12-02, RF-05: the lists after a reload). Worked out from what is kept and
      // nothing else: the provider cannot be asked on this path, whatever has become of what was kept since it was
      // counted (the review of 2026-12-02). Each setup by itself: one all of whose ZIP codes are kept has its answer,
      // any other none, with what those may cost. A reload is not a search the person made: nothing is noted on their
      // ZIP codes (a paid one whose own search failed is not turned into a searched one) or on their progress.
      if (freeOnly) {
        const kept = await deps.finder.findMany(searches, userId, true);
        const whole = (a: DealSearchAnswer) => a.connected && a.areas.length > 0 && a.areas.every((area) => area.status === "ok");
        const sealed = await Promise.all(kept.map((a) => (whole(a) ? withMarketSeals(a, userId, deps) : null)));
        const missing = searches.filter((_, i) => sealed[i] === null);
        const estimate = missing.length ? await deps.finder.estimateMany(missing, userId) : null;
        return json({ untested: true, answers: sealed.map((a, i) => (a ? { untested: true, search: searches[i], ...a } : null)), ...(estimate ? { estimate } : {}), ...(gate.open ? { zipsOpen: gate.open } : {}) });
      }
      const found = await deps.finder.findMany(searches, userId);
      const answers = await Promise.all(found.map((a) => withMarketSeals(a, userId, deps)));
      // A ZIP code was read when any setup read it (setups of one kind of home share the read).
      const zips = searches[0].zips;
      const read = zips.filter((zip) => answers.some((a) => a.connected && a.areas.some((area) => area.zip === zip && area.status === "ok")));
      if (deps.searched && read.length > 0) {
        await deps.searched(userId).catch((err) => console.error("[deals] the search could not be noted", err instanceof Error ? err.name : typeof err));
      }
      if (gate.open && deps.zipSearched) {
        await deps.zipSearched({ userId, read, failed: zips.filter((zip) => !read.includes(zip)) }).catch((err) => console.error("[deals] the ZIP codes searched could not be noted", err instanceof Error ? err.name : typeof err));
      }
      return json({ untested: true, answers: answers.map((a, i) => ({ untested: true, search: searches[i], ...a })), ...(gate.open ? { zipsOpen: gate.open } : {}) });
    } catch (err) {
      console.error("[deals] compare failed", err instanceof Error ? err.name : typeof err);
      return json({ error: "The comparison failed. Try again in a minute." }, 500);
    }
  };
}

export function createCheckHandler(deps: DealsDeps) {
  return async function POST(req: Request): Promise<Response> {
    const userId = await deps.userId();
    if (!userId) return json({ error: "Sign in to use the API." }, 401);
    let search: DealSearch;
    let ids: string[];
    try {
      const raw = await body(req);
      search = readSearch(raw);
      const given = (raw as Record<string, unknown>).ids;
      if (!Array.isArray(given) || given.length === 0 || !given.every((id) => typeof id === "string" && id.length > 0 && id.length <= 200)) throw new BadSearch("Choose the homes to look at.");
      ids = [...new Set(given as string[])];
      if (ids.length > MAX_CHECK) throw new BadSearch(`Look at ${MAX_CHECK} homes at most at a time.`);
    } catch (err) {
      if (err instanceof BadSearch) return json({ error: err.message }, 400);
      throw err;
    }
    try {
      // A closer look spends lookups on the search's ZIP codes: they have to be open (no free one is taken here).
      const gate = await gateOf(deps, { userId, search, take: false });
      if (gate.stop) return gate.stop;
      // Check homes as an allowance: each open ZIP code lets so many of its homes be checked; asked before any lookup.
      let stand: { zip: string; used: number; of: number }[] | null = null;
      let held: CheckHeld | null = null;
      // A found home whose listing names no ZIP code (or one outside the search) is counted on the search's first.
      const zipOf = (zip: string | null) => (zip && search.zips.includes(zip) ? zip : search.zips[0]);
      const hooks =
        deps.zipChecks && deps.zipChecked
          ? {
              before: async (homes: { id: string; zip: string | null }[]) => {
                const answer = await deps.zipChecks!({ userId, homes: homes.map((h) => ({ id: h.id, zip: zipOf(h.zip) })) });
                if (!answer.gated) return null;
                held = answer;
                stand = answer.zips;
                return {
                  allowed: answer.allowed,
                  message: (zip: string | null) =>
                    answer.zips.some((z) => z.zip === zipOf(zip))
                      ? `${answer.of === 1 ? "The one home" : `The ${answer.of} homes`} you can check in ZIP code ${zipOf(zip)} ${answer.of === 1 ? "is" : "are"} used. A full analysis of this home is separate.`
                      : `ZIP code ${zipOf(zip)} is not open to you right now, so this home was not checked.`,
                };
              },
              after: async (result: { done: string[]; failed: string[] }) => {
                if (!held) return;
                // A home whose look gave no result gave its place back: the count says so.
                stand = checksStand(held, result.failed);
                // The looks are done and their lookups spent: a record that cannot be written just now does not lose
                // the answer (a place left reserved is let go by itself after its ten minutes).
                await deps.zipChecked!({ userId, held, ...result }).catch((e) => console.error("[deals] the checked homes could not be noted", e instanceof Error ? e.name : typeof e));
              },
            }
          : undefined;
      const checked = await withMarketSeals(await deps.finder.check(search, ids, userId, hooks), userId, deps);
      return json({ untested: true, search, ...checked, ...(gate.open ? { zipsOpen: gate.open } : {}), ...(stand ? { zipChecks: stand } : {}) });
    } catch (err) {
      console.error("[deals] check failed", err instanceof Error ? err.name : typeof err);
      return json({ error: "The closer look failed. Try again in a minute." }, 500);
    }
  };
}
