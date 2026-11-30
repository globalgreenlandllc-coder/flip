import { db } from "@/lib/db";
import { scenarioVerdictToday, verdictToday, type DealPayload, type ScenarioCheckWhy } from "@/lib/deals";

/**
 * Which of a person's saved deals hold a Deal Studio scenario (payload.scenario, lib/deals.ts), for the "Scenario
 * saved" badge on the deal cards. Only the ids are read, never the payloads: the payload is the JSON text the deal was
 * saved as, and a kept scenario is its top-level "scenario" object. A read that fails leaves the badges off.
 */
export async function dealsWithScenario(userId: string, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  try {
    const rows = await db.deal.findMany({ where: { userId, id: { in: ids }, payload: { contains: '"scenario":{' } }, select: { id: true } });
    return new Set(rows.map((r) => r.id));
  } catch (err) {
    console.error("[deals] could not tell which deals hold a scenario", err);
    return new Set();
  }
}

/**
 * The verdict each deal saved under the old rule shows today, by id (lib/deals.ts verdictToday). Until 2026-11-30 a
 * GO on real sold prices was stored as CHECK FIRST; those rows alone are read with their payload (no deal saved since
 * gets that verdict in its column), so the list costs nothing more for anyone who has none. A read that fails leaves
 * the cards as saved.
 */
export async function verdictsToday(userId: string, rows: { id: string; verdict: string; provider: string | null }[]): Promise<Map<string, string>> {
  const ids = rows.filter((r) => r.provider === "rentcast" && r.verdict === "CHECK FIRST").map((r) => r.id);
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  try {
    const found = await db.deal.findMany({ where: { userId, id: { in: ids } }, select: { id: true, payload: true } });
    for (const r of found) {
      const verdict = verdictToday(r.payload);
      if (verdict) out.set(r.id, verdict);
    }
  } catch (err) {
    console.error("[deals] could not read the deals saved under the old rule", err);
  }
  return out;
}

/**
 * What the scenarios that came to CHECK FIRST come to today, with why where it is known (lib/deals.ts
 * scenarioVerdictToday), by id. Only those deals are read with their payload (Home asks for the latest few). A read
 * that fails gives nothing: Home then says the scenario says check first, with no reason.
 */
export async function scenarioVerdictsToday(userId: string, ids: string[]): Promise<Map<string, { verdict: string | null; why: ScenarioCheckWhy }>> {
  const out = new Map<string, { verdict: string | null; why: ScenarioCheckWhy }>();
  if (ids.length === 0) return out;
  try {
    const found = await db.deal.findMany({ where: { userId, id: { in: ids } }, select: { id: true, payload: true } });
    for (const r of found) {
      try {
        out.set(r.id, scenarioVerdictToday(JSON.parse(r.payload) as DealPayload));
      } catch {
        // A payload that does not read: nothing is said of it here.
      }
    }
  } catch (err) {
    console.error("[deals] could not read the scenarios that say check first", err);
  }
  return out;
}
