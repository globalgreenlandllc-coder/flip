import { db } from "@/lib/db";
import { NOTHING_DONE, type Done } from "./progress";

/**
 * What a person has done so far, for Home's four steps (progress.ts), from the rows the app already keeps: their runs
 * (UsageRun), their sold-price lookups (DataRequest) and their saved deals. Four small questions, each answered by one
 * row at most; `saved` is the number of saved deals the page has already counted. A question that cannot be answered
 * counts as "not done": Home then offers the step again, and never claims one that was not taken.
 */
export async function readDone(userId: string, saved: number): Promise<Done> {
  const one = async (ask: () => Promise<unknown>): Promise<boolean> => {
    try {
      return (await ask()) !== null;
    } catch (err) {
      console.error("[home] a step could not be read", err instanceof Error ? err.name : err);
      return false;
    }
  };
  const [searched, analysed, pictured, scenario] = await Promise.all([
    // A deal-finder search that reached the sold-price service (lib/data/deal-finder.ts asks for "listings").
    one(() => db.dataRequest.findFirst({ where: { userId, kind: "listings" }, select: { id: true } })),
    one(() => db.usageRun.findFirst({ where: { userId, kind: { in: ["analyze", "quick"] }, status: "ok" }, select: { id: true } })),
    one(() => db.usageRun.findFirst({ where: { userId, kind: { in: ["picture", "stage"] }, status: "ok" }, select: { id: true } })),
    // A kept scenario is the payload's top-level "scenario" object (lib/deal-scenarios.ts reads it the same way).
    saved > 0 ? one(() => db.deal.findFirst({ where: { userId, payload: { contains: '"scenario":{' } }, select: { id: true } })) : Promise.resolve(false),
  ]);
  return { ...NOTHING_DONE, searched, analysed, pictured, scenario, saved };
}
