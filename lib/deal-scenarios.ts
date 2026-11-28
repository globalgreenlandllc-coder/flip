import { db } from "@/lib/db";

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
