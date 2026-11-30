"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { NEEDS_RESALE, isDemoProvider, isNoSalesProvider, providerToSave } from "@/lib/data/demo";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { MAX_SAVED_DEALS, dealColumns, dealReport, dealTitle, reportToStore, type DealPayload } from "@/lib/deals";
import { validOwnResale } from "@/lib/engine/own-resale";
import { resultSealed } from "@/lib/api/result-seal";
import { resultSealKey } from "@/lib/api/result-seal-store";
import type { Report } from "@/lib/engine/types";
import { scenarioFor } from "@/lib/api/scenario";
import { priceListAt } from "@/lib/pricing/store";
import { prismaPriceDb } from "@/lib/pricing/prisma-price-db";
import type { PriceList } from "@/lib/engine/prices";
import type { RenovationPlan } from "@/lib/engine/renovation";

/**
 * The price list a deal's plan names, as it stood at that version (lib/pricing/store.ts priceListAt): the server prices
 * the plan again from it for a scenario, never from the prices the browser sent back (lib/pricing/plan-check.ts). Null
 * when the plan names none, or the list cannot be read (the scenario is then refused in words, not priced from the
 * browser's numbers).
 */
async function listOfPlan(plan: RenovationPlan | null | undefined): Promise<PriceList | null> {
  const version = plan?.basis?.priceList?.version;
  if (typeof version !== "number" || version === 0) return null;
  try {
    return await priceListAt(prismaPriceDb, version);
  } catch (err) {
    console.error("[deals] could not read the price list a plan names", err);
    return null;
  }
}
import { cleanPictureRefs } from "@/lib/api/pictures";
import { isResultId } from "@/lib/pictures/result-id";
import { changePayload } from "@/lib/api/deal-payload";
import { dealPayloadStore, deletePicturesOf, type DealColumnsChange } from "@/lib/pictures/deal-pictures";
import { cleanPhotoSources, type PhotoSource } from "@/lib/pictures/listing-photo";
import { verifiedPhotoSources } from "@/lib/pictures/listing-photo-sign";
import { listingPhotoKey } from "@/lib/pictures/listing-photo-store";
const MAX_PAYLOAD_CHARS = 900_000;

/**
 * The photo sources a deal keeps (verifiedPhotoSources): checked with the key this server holds and, should any address
 * not check out with it, with the database's own as well (the key may have been made again since).
 */
/**
 * Whether the analysis' seal on a result checks out for this person (lib/api/result-seal.ts): with the key this copy
 * of the server holds, and again with the key read fresh where it does not. No key to be had: not sealed.
 */
async function sealedFor(userId: string, report: Report, seal: unknown): Promise<boolean> {
  try {
    if (resultSealed([await resultSealKey()], userId, report, seal)) return true;
    return resultSealed([await resultSealKey({ fresh: true })], userId, report, seal);
  } catch (err) {
    console.error("[deals] the result seal key could not be had; no GO is stored", err instanceof Error ? err.name : err);
    return false;
  }
}

async function keptPhotoSources(userId: string, sent: unknown): Promise<PhotoSource[] | undefined> {
  const keys: string[] = [];
  const addressed = (list: PhotoSource[] | undefined) => (list ?? []).filter((s) => s.from !== "upload" && s.url).length;
  try {
    keys.push(await listingPhotoKey());
    if (addressed(verifiedPhotoSources(keys, userId, sent)) < addressed(cleanPhotoSources(sent))) keys.push(await listingPhotoKey({ fresh: true }));
  } catch (err) {
    console.error("[deals] the photo key could not be had; no listing photo address is kept", err instanceof Error ? err.name : err);
  }
  return verifiedPhotoSources(keys, userId, sent);
}

/**
 * A result, not a throw: in a production build the message of an error thrown
 * from a server action never reaches the browser (it gets a digest), so
 * anything the person should read has to come back as a value.
 */
export type SaveDealResult = { ok: true; id: string } | { ok: false; error: string };

/**
 * Save a result as a deal. `scenario`: the person's Deal Studio inputs, when they changed any; the server works their
 * numbers out again and keeps those with the deal (lib/api/scenario.ts). The deal's columns stay the analysis'.
 */
export async function saveDeal(payload: DealPayload, scenario?: unknown): Promise<SaveDealResult> {
  const { userId } = await auth();
  if (!userId) return { ok: false, error: "Sign in to save deals." };

  // The payload comes from the browser: hold it to the shape of a report before it is stored. A result with no sold
  // prices behind it sends no report at all: it is worked out here, from its base and the resale value the person
  // entered (lib/deals.ts dealReport), so its figures are the engine's whatever the browser showed.
  const sent = dealReport(payload?.noSales ? { ...payload, provider: "none" } : payload);
  if (!sent) return { ok: false, error: "That result could not be saved. Run the analysis again." };
  // What is stored is decided here, not by the browser (lib/deals.ts reportToStore). The deal must be the engine's own
  // for its resale, price and terms, worked out again here (else the save is refused). A result on real sold prices may
  // be a GO where its comparable sales are solid by their own figures (the gate runs again on them), and only where the
  // analysis' seal on it checks out for this person: a GO cannot be made in a browser. The seal is checked whatever the
  // verdict: a result whose seal does not check out is stored marked, and is not a GO when it is worked again either
  // (Deal Studio, a kept scenario). A demo's verdict is its own, and marked DEMO. A result with no sold prices behind it
  // is worked out here from its base (dealReport), never sent.
  const realDataOn = rentcastFromEnv() !== null;
  let storedReport = sent.report;
  if (!sent.own) {
    const real = realDataOn && payload.provider === "rentcast";
    const sealed = real ? await sealedFor(userId, sent.report, payload.seal) : false;
    const check = reportToStore(sent.report, { real, sealed });
    if (!check.ok) return { ok: false, error: check.error };
    storedReport = check.report;
  }
  const worked = { ...sent, report: storedReport };
  const { report } = worked;
  const deal = report.deal;
  // No resale value yet: the deal is kept with its price and its renovation, and no offer, profit or verdict.
  const waiting = !!worked.own && worked.own.resale === null;
  const columns = waiting ? { askingPrice: deal.purchasePrice, verdict: NEEDS_RESALE, arv: 0, maxOffer: 0, profit: 0 } : dealColumns(report);
  if (!columns || !deal) return { ok: false, error: "That result could not be saved. Run the analysis again." };
  // What it is saved as is decided here, not by the browser (lib/data/demo.ts providerToSave): a demo, a result on
  // real sold prices (through the gate, above), or one with no sold prices behind it (never a bare GO). Nothing else,
  // so nothing saved is ever shown without saying what it rests on.
  // Before a deal can be shared with anyone else, the result itself must be re-derived on the server.
  const provider = providerToSave(worked.own ? "none" : payload.provider, deal.verdict, realDataOn);
  if (provider === null || (worked.own ? provider !== "none" : provider === "none")) return { ok: false, error: "That result could not be saved. Run the analysis again." };

  // Whatever scenario the browser put inside the payload is not taken; only the one worked out here, as what the deal
  // is saved as (demo or real sold prices) says.
  const { scenario: _ignored, ...rest } = payload;
  void _ignored;
  // The pictures the person made before saving: only refs that read as refs are kept (their files are the person's own).
  const pictures = cleanPictureRefs(rest.pictures);
  // Where the photos came from: addresses only, and only those an analysis of this person's read (the signature the
  // server gave them checks out), the signatures dropped. Anything else the browser put there keeps its place, empty.
  const photoSources = await keptPhotoSources(userId, rest.photoSources);
  const { pictures: _sent, photoSources: _sources, report: _report, noSales: _noSales, ownResale: _ownResale, resultId: _result, seal: _seal, ...noPictures } = rest;
  void _seal;
  void _sent;
  void _sources;
  void _report;
  void _noSales;
  void _ownResale;
  void _result;
  // A result with no sold prices keeps its base as read here (held to its shape) and the resale value, never a report.
  const core: Pick<DealPayload, "report" | "noSales" | "ownResale"> = worked.own
    ? { noSales: { why: worked.own.why ? { code: String(payload.noSales?.why?.code ?? "").slice(0, 40), message: worked.own.why } : null, base: worked.own.base }, ...(worked.own.resale !== null ? { ownResale: worked.own.resale } : {}) }
    : { report };
  // The result's id is kept only when it reads as one (lib/pictures/result-id.ts); a picture of another result is not
  // kept with the deal.
  const resultId = isResultId(rest.resultId) ? rest.resultId : undefined;
  const ofResult = resultId ? pictures.filter((p) => !p.result || p.result === resultId) : pictures;
  const base: DealPayload = { ...noPictures, ...core, provider, ...(ofResult.length ? { pictures: ofResult } : {}), ...(photoSources ? { photoSources } : {}), ...(resultId ? { resultId } : {}) };
  let toStore: DealPayload = base;
  // A scenario needs a deal to be a scenario of: one with no resale value yet has none.
  if (scenario !== undefined && scenario !== null && !waiting) {
    const kept = scenarioFor(report, scenario, { demo: isDemoProvider(provider), now: new Date(), plan: worked.plan, list: await listOfPlan(worked.plan) });
    if (!kept.ok) return { ok: false, error: kept.error };
    if (kept.scenario) toStore = { ...base, scenario: kept.scenario };
  }
  const stored = JSON.stringify(toStore);
  if (stored.length > MAX_PAYLOAD_CHARS) return { ok: false, error: "That result is too large to save." };
  if ((await db.deal.count({ where: { userId } })) >= MAX_SAVED_DEALS) return { ok: false, error: `You have ${MAX_SAVED_DEALS} saved deals, the most an account keeps. Delete some to save more.` };

  const row = await db.deal.create({
    data: {
      userId,
      title: dealTitle(base).slice(0, 300),
      source: typeof payload.listing?.url === "string" ? payload.listing.url.slice(0, 2_000) : null,
      askingPrice: columns.askingPrice,
      verdict: columns.verdict,
      // The resale the deal was worked out on, so the card's margin is the result page's (lib/deals.ts dealColumns).
      arv: columns.arv,
      maxOffer: columns.maxOffer,
      profit: columns.profit,
      provider,
      payload: stored,
    },
  });
  revalidatePath("/app/deals");
  return { ok: true, id: row.id };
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
    const kept = scenarioFor(worked.report, inputs, { demo: isDemoProvider(deal.provider), now: new Date(), plan: worked.plan, list: await listOfPlan(worked.plan) });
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
        const again = scenarioFor(worked.report, old.advisor ? { inputs: old.inputs, advisor: old.advisor } : old.inputs, { demo: false, now: new Date(), plan: worked.plan, list: await listOfPlan(worked.plan) });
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
