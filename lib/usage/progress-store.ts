import { db } from "@/lib/db";
import { NOTHING_DONE, type Done } from "./progress";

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

/** How many of a person's latest deals Home looks into for their scenarios (see scenarioFacts). */
export const SCENARIOS_READ = 40;

/**
 * The scenarios of a person's latest saved deals, for Home: which deals hold one, whose resale is still to confirm,
 * and what verdict each scenario's own numbers came to. One question to the database, which picks the three small
 * values out of each payload itself (the payload is JSON text of up to about 900,000 characters: none of it is read
 * into the app). Bounded: the latest SCENARIOS_READ deals only, so opening Home costs the database at most that many
 * payloads to look through, whatever the number of deals saved. A deal past that, or a read that fails, says nothing.
 */
export async function scenarioFacts(userId: string, most = SCENARIOS_READ): Promise<Map<string, ScenarioFacts>> {
  const out = new Map<string, ScenarioFacts>();
  try {
    const rows = await db.$queryRaw<{ id: string; scenario: boolean | null; review: string | null; verdict: string | null }[]>`
      select d.id,
             (d.payload::jsonb ? 'scenario') as scenario,
             d.payload::jsonb #>> '{scenario,advisor,reviewOpen}' as review,
             d.payload::jsonb #>> '{scenario,snapshot,verdict}' as verdict
      from (select id, payload from "Deal" where "userId" = ${userId} order by "createdAt" desc limit ${most}) d`;
    for (const r of rows) out.set(r.id, { scenario: r.scenario === true, reviewOpen: r.review === "true", verdict: r.verdict });
  } catch (err) {
    console.error("[home] the scenarios could not be read", err instanceof Error ? err.name : err);
  }
  return out;
}

/**
 * What a person has done so far, for Home's four steps (progress.ts), from the rows the app already keeps: the note
 * of a search of theirs that was answered (noteSearched), their runs (UsageRun) and their saved deals. Three small
 * questions, each answered by one row at most; `saved` is the number of saved deals the page has already counted,
 * `scenario` whether one of their latest deals holds a scenario (scenarioFacts, which the page has asked already). A
 * question that cannot be answered counts as "not done": Home then offers the step again, and never claims one that
 * was not taken.
 */
export async function readDone(userId: string, saved: number, scenario: boolean): Promise<Done> {
  const one = async (ask: () => Promise<unknown>): Promise<boolean> => {
    try {
      return (await ask()) !== null;
    } catch (err) {
      console.error("[home] a step could not be read", err instanceof Error ? err.name : err);
      return false;
    }
  };
  const [searched, analysed, pictured] = await Promise.all([
    one(() => db.dataCache.findUnique({ where: { key: SEARCHED(userId) }, select: { key: true } })),
    one(() => db.usageRun.findFirst({ where: { userId, kind: { in: ["analyze", "quick"] }, status: "ok" }, select: { id: true } })),
    one(() => db.usageRun.findFirst({ where: { userId, kind: { in: ["picture", "stage"] }, status: "ok" }, select: { id: true } })),
  ]);
  return { ...NOTHING_DONE, searched, analysed, pictured, scenario, saved };
}
