"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isDemoProvider, isNoSalesProvider } from "@/lib/data/demo";
import { dealColumns, dealReport, type DealPayload } from "@/lib/deals";
import { validOwnResale } from "@/lib/engine/own-resale";
import { scenarioFor } from "@/lib/api/scenario";
import { cleanPictureRefs } from "@/lib/api/pictures";
import { changePayload } from "@/lib/api/deal-payload";
import { dealPayloadStore, deletePicturesOf, type DealColumnsChange } from "@/lib/pictures/deal-pictures";
import { MAX_PAYLOAD_CHARS, listOfPlan, storeDeal, type SaveDealResult } from "@/lib/api/save-deal";
import { moveStage, type MoveResult } from "@/lib/deal-stages";
import { prismaStageStore } from "@/lib/deal-stages-store";

export type { SaveDealResult };

/**
 * Save a result as a deal. `scenario`: the person's Deal Studio inputs, when they changed any; the server works their
 * numbers out again and keeps those with the deal (lib/api/scenario.ts). The deal's columns stay the analysis'. The rules
 * are lib/api/save-deal.ts storeDeal's, which the analysis also uses to keep a free report by itself.
 */
export async function saveDeal(payload: DealPayload, scenario?: unknown): Promise<SaveDealResult> {
  const { userId } = await auth();
  if (!userId) return { ok: false, error: "Sign in to save deals." };
  return storeDeal(userId, payload, scenario);
}

export type SaveScenarioResult = { ok: true; kept: boolean } | { ok: false; error: string };

/**
 * Keep the person's Deal Studio scenario with one of their saved deals, replacing the one kept before (one per deal).
 * The inputs are checked and the numbers worked out here, with the same engine; the analysis' own inputs remove the
 * scenario. Only the payload changes: the verdict, resale, maximum offer, profit and provider columns stay the
 * analysis'. Nothing here counts against the month, asks a data provider or the AI.
 */
export async function saveScenario(id: string, inputs: unknown): Promise<SaveScenarioResult> {
  const { userId } = await auth();
  if (!userId) return { ok: false, error: "Sign in to save a scenario." };
  if (typeof id !== "string" || id.length === 0 || id.length > 100) return { ok: false, error: "That deal could not be found." };
  const deal = await db.deal.findFirst({ where: { id, userId }, select: { id: true, provider: true } });
  if (!deal) return { ok: false, error: "That deal could not be found." };
  // The scenario is put into the payload as it stands when it is written (lib/api/deal-payload.ts): a picture added to
  // the deal between this action's read and its write is not written over.
  let keptScenario = false;
  let error = "That deal could not be read.";
  const done = await changePayload(dealPayloadStore(userId, deal.id), async (text) => {
    let payload: DealPayload;
    try {
      payload = JSON.parse(text) as DealPayload;
    } catch {
      return { ok: false, why: (error = "That deal could not be read.") };
    }
    // Demo or not is the column's word, not the payload's (as the deal page reads it). A deal with no sold prices
    // behind it is worked from its base and the person's resale value; without one there is no deal to keep a scenario of.
    const worked = dealReport(isNoSalesProvider(deal.provider) ? payload : { ...payload, noSales: undefined });
    if (!worked) return { ok: false, why: (error = "That deal could not be read.") };
    if (worked.own && worked.own.resale === null) return { ok: false, why: (error = "Enter the resale value first: without it there is no deal to keep a scenario of.") };
    // The scenario kept before, if any: its house facts stand (lib/api/scenario.ts heldInputs), so a save never moves them.
    const keptHouse = (payload.scenario as { inputs?: { house?: unknown } } | undefined)?.inputs?.house;
    const kept = scenarioFor(worked.report, inputs, { demo: isDemoProvider(deal.provider), now: new Date(), plan: worked.plan, list: await listOfPlan(worked.plan), keptHouse });
    if (!kept.ok) return { ok: false, why: (error = kept.error) };
    const { scenario: _old, ...rest } = payload;
    void _old;
    const next = JSON.stringify(kept.scenario ? { ...rest, scenario: kept.scenario } : rest);
    if (next.length > MAX_PAYLOAD_CHARS) return { ok: false, why: (error = "That scenario is too large to save.") };
    keptScenario = kept.scenario !== null;
    return { ok: true, next };
  });
  if (done.result === "missing") return { ok: false, error: "That deal could not be found." };
  if (done.result === "refused") return { ok: false, error };
  if (done.result === "busy") return { ok: false, error: "The deal was being changed at the same moment. Save the scenario again." };
  revalidatePath(`/app/deals/${deal.id}`);
  return { ok: true, kept: keptScenario };
}

export type SaveOwnResaleResult = { ok: true } | { ok: false; error: string };

/**
 * Keep the resale value the person entered for one of their saved deals that has no sold prices behind it
 * (lib/engine/own-resale.ts). The deal is worked out again here from its saved base and that value: the columns (the
 * verdict, never a bare GO; the resale; the most to offer; the profit) become that deal's, and a scenario kept before is
 * worked out again on the new value from the person's own inputs (dropped if it no longer reads). Nothing here counts
 * against the month, asks a data provider or the AI.
 */
export async function saveOwnResale(id: string, value: unknown): Promise<SaveOwnResaleResult> {
  const { userId } = await auth();
  if (!userId) return { ok: false, error: "Sign in to save the resale value." };
  if (typeof id !== "string" || id.length === 0 || id.length > 100) return { ok: false, error: "That deal could not be found." };
  if (!validOwnResale(value)) return { ok: false, error: "Enter the resale value as a number of dollars." };
  const deal = await db.deal.findFirst({ where: { id, userId }, select: { id: true, provider: true } });
  if (!deal || !isNoSalesProvider(deal.provider)) return { ok: false, error: "That deal could not be found." };
  const resale = Math.round(value);
  // The value is put into the payload as it stands when it is written, with the columns worked out from it, in one
  // statement (lib/api/deal-payload.ts): a picture added to the deal between this action's read and its write is kept.
  let columns: DealColumnsChange | null = null;
  let error = "That deal could not be read.";
  const done = await changePayload(
    dealPayloadStore(userId, deal.id, () => columns),
    async (text) => {
      let payload: DealPayload;
      try {
        payload = JSON.parse(text) as DealPayload;
      } catch {
        return { ok: false, why: (error = "That deal could not be read.") };
      }
      const worked = dealReport({ ...payload, ownResale: resale });
      const made = worked?.own ? dealColumns(worked.report) : null;
      if (!worked || !worked.own || !made) return { ok: false, why: (error = "That deal could not be read.") };
      const { scenario: old, report: _report, ...rest } = payload;
      void _report;
      let next: DealPayload = { ...rest, ownResale: worked.own.resale };
      if (old) {
        // The person's own inputs, worked again on the new value; the numbers kept with them are never carried over.
        const again = scenarioFor(worked.report, old.advisor ? { inputs: old.inputs, advisor: old.advisor } : old.inputs, { demo: false, now: new Date(), plan: worked.plan, list: await listOfPlan(worked.plan), keptHouse: (old.inputs as { house?: unknown } | undefined)?.house });
        if (again.ok && again.scenario) next = { ...next, scenario: again.scenario };
      }
      const stored = JSON.stringify(next);
      if (stored.length > MAX_PAYLOAD_CHARS) return { ok: false, why: (error = "That result is too large to save.") };
      columns = { verdict: made.verdict, arv: made.arv, maxOffer: made.maxOffer, profit: made.profit };
      return { ok: true, next: stored };
    },
  );
  if (done.result === "missing") return { ok: false, error: "That deal could not be found." };
  if (done.result === "refused") return { ok: false, error };
  if (done.result === "busy") return { ok: false, error: "The deal was being changed at the same moment. Save the resale value again." };
  revalidatePath(`/app/deals/${deal.id}`);
  revalidatePath("/app/deals");
  return { ok: true };
}

export type MoveStageResult = MoveResult;

/**
 * Move one of the person's saved deals to another stage (lib/deal-stages.ts moveStage), or keep it where it is and update
 * that stage's facts. `from` and `version`: the stage and the version of its figures the page showed, so a move or a
 * save made since in another tab is never written over. `facts`: the stage's form as sent (undefined: none sent). The
 * analysis is not touched.
 */
export async function moveDealStage(dealId: string, from: string, to: string, facts: unknown, version: number): Promise<MoveStageResult> {
  const { userId } = await auth();
  const moved = await moveStage(prismaStageStore(), userId, { dealId, from, to, facts, version });
  if (moved.ok) {
    revalidatePath(`/app/deals/${dealId}`);
    revalidatePath("/app/deals");
    revalidatePath("/app");
  }
  return moved;
}

export async function deleteDeal(id: string): Promise<void> {
  const { userId } = await auth();
  if (!userId) throw new Error("Sign in first.");
  // The deal's pictures go with it (and the photos they were made from).
  const deal = await db.deal.findFirst({ where: { id, userId }, select: { payload: true } });
  let refs: ReturnType<typeof cleanPictureRefs> = [];
  try {
    refs = deal ? cleanPictureRefs((JSON.parse(deal.payload) as DealPayload).pictures) : [];
  } catch {
    refs = [];
  }
  await deletePicturesOf(userId, id, refs);
  await db.deal.deleteMany({ where: { id, userId } });
  revalidatePath("/app/deals");
  redirect("/app/deals");
}
