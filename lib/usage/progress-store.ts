import { db } from "@/lib/db";
import type { Done } from "./progress";

/** Where "this person has run a search in Find deals" is kept: a row of its own in DataCache, one per person. No new table. */
const SEARCHED = (userId: string) => `home:searched:${userId}`;
const NEVER = new Date("9999-01-01T00:00:00Z");

/**
 * A search of this person's in Find deals was answered (app/api/v1/deals/find, lib/api/deals.ts `searched`): noted,
 * so Home's first step is done whether the answer came from the provider or from what was kept that day, and never
 * for a search that failed. One row per person, written again harmlessly by each later search.
 */
export async function noteSearched(userId: string): Promise<void> {
  const now = new Date();
  await db.dataCache.upsert({ where: { key: SEARCHED(userId) }, create: { key: SEARCHED(userId), provider: "home", fetchedAt: now, expiresAt: NEVER, payload: "1" }, update: {} });
}

/** What Home needs to know about one saved deal's scenario, read without its payload leaving the database. */
export interface ScenarioFacts {
  /** The deal holds a Deal Studio scenario. */
  scenario: boolean;
  /** The scenario changed the work and its resale has not been confirmed for it. */
  reviewOpen: boolean;
  /** The verdict the scenario's own numbers came to, when it says one. */
  verdict: string | null;
}

/** The most deals one question asks about: the deals Home reads (app/app/page.tsx, 200). */
export const SCENARIOS_READ = 200;

/** A kept scenario is the payload's top-level "scenario" object (lib/deals.ts DealPayload, lib/deal-scenarios.ts). */
const HAS_SCENARIO = '"scenario":{';
/**
 * A NUL written into the JSON text (JSON.stringify of a scraped description can hold one). Postgres's jsonb holds no
 * NUL, so the cast of such a payload throws, and one such payload used to fail the whole question: every badge, the
 * third step and the scenarios in "To check" went with it (the re-check of 2026-11-30). Such a payload is passed over.
 */
const NUL_IN_JSON = "\\u0000";

/**
 * The scenarios of the deals Home shows and looks through (`ids`: its list, the latest it reads), for Home: which
 * hold one, whose resale is still to confirm, and what verdict each scenario's own numbers came to.
 *
 * One question to the database, which picks the three small values out of each payload itself (a payload is JSON
 * text of up to about 900,000 characters: none of it is read into the app). Only the payloads that hold a scenario
 * are parsed at all, each once (OFFSET 0 keeps the database from parsing it again for each value); the rest are only
 * searched for the word, which is fast. A payload the database cannot parse is passed over (a NUL in it), and says
 * nothing; so does a deal not asked about. A question that fails says nothing for all of them.
 */
export async function scenarioFacts(userId: string, ids: string[]): Promise<Map<string, ScenarioFacts>> {
  const out = new Map<string, ScenarioFacts>();
  const asked = [...new Set(ids)].slice(0, SCENARIOS_READ);
  if (asked.length === 0) return out;
  try {
    const rows = await db.$queryRaw<{ id: string; scenario: boolean | null; review: string | null; verdict: string | null }[]>`
      select d.id,
             (d.j ? 'scenario') as scenario,
             d.j #>> '{scenario,advisor,reviewOpen}' as review,
             d.j #>> '{scenario,snapshot,verdict}' as verdict
      from (
        select id, payload::jsonb as j
        from "Deal"
        where "userId" = ${userId}
          and id = any(${asked})
          and strpos(payload, ${HAS_SCENARIO}) > 0
          and strpos(payload, ${NUL_IN_JSON}) = 0
        offset 0
      ) d`;
    for (const r of rows) out.set(r.id, { scenario: r.scenario === true, reviewOpen: r.review === "true", verdict: r.verdict });
  } catch (err) {
    console.error("[home] the scenarios could not be read", err instanceof Error ? err.name : err);
  }
  return out;
}

/**
 * What a person has done so far, for Home's four steps (progress.ts), from the rows the app already keeps, in small
 * questions answered by one row at most. `saved` is the number of saved deals the page has already counted; whether a
 * deal holds a scenario is scenarioFacts', asked beside this one (the page puts the two together). A question that
 * cannot be answered counts as "not done": Home then offers the step again, and never claims one that was not taken.
 *
 *   searched   the note of a search of theirs that was answered (noteSearched); or, for searches made before that
 *              note was kept (2026-11-30), a lookup of theirs for homes for sale that the provider answered
 *              (DataRequest, kind "listings", billed: answered 200). The finder keeps no search per person, so that
 *              row is what there is; a lookup that failed or was refused is not one.
 *   analysed   a finished analysis or Quick numbers run
 *   pictured   a picture made for them
 */
export async function readDone(userId: string, saved: number): Promise<Omit<Done, "scenario">> {
  const one = async (ask: () => Promise<unknown>): Promise<boolean> => {
    try {
      return (await ask()) !== null;
    } catch (err) {
      console.error("[home] a step could not be read", err instanceof Error ? err.name : err);
      return false;
    }
  };
  const [noted, answered, analysed, pictured] = await Promise.all([
    one(() => db.dataCache.findUnique({ where: { key: SEARCHED(userId) }, select: { key: true } })),
    one(() => db.dataRequest.findFirst({ where: { userId, kind: "listings", status: "billed" }, select: { id: true } })),
    one(() => db.usageRun.findFirst({ where: { userId, kind: { in: ["analyze", "quick"] }, status: "ok" }, select: { id: true } })),
    one(() => db.usageRun.findFirst({ where: { userId, kind: { in: ["picture", "stage"] }, status: "ok" }, select: { id: true } })),
  ]);
  return { searched: noted || answered, analysed, pictured, saved };
}
