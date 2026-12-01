/**
 * Saving a result as a deal, for one person (2026-12-01: moved here from app/app/deals/actions.ts). Two callers, one
 * path: the Save button (the saveDeal action, after the sign-in check) and the analysis itself, which keeps the report
 * of a run that used the person's free analysis as a deal by itself, before it answers (lib/api/analyze.ts keepFree),
 * so a free report is never lost to a reload. Every rule is the same for both: the deal is the engine's own, worked out
 * again here; a GO only where the analysis' seal checks out for this person; a demo and a result with no sold prices
 * marked as what they are; the no-photos mark kept.
 */
import { cleanZipSignals, type ZipSignals } from "@/lib/data/zip-stats";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { NEEDS_RESALE, isDemoProvider, providerToSave } from "@/lib/data/demo";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { MAX_SAVED_DEALS, dealColumns, dealReport, dealTitle, reportToStore, type DealPayload } from "@/lib/deals";
import { resultSealed } from "@/lib/api/result-seal";
import { resultSealKey } from "@/lib/api/result-seal-store";
import type { Report } from "@/lib/engine/types";
import { scenarioFor } from "@/lib/api/scenario";
import { priceListAt } from "@/lib/pricing/store";
import { prismaPriceDb } from "@/lib/pricing/prisma-price-db";
import type { PriceList } from "@/lib/engine/prices";
import type { RenovationPlan } from "@/lib/engine/renovation";
import { cleanPictureRefs } from "@/lib/api/pictures";
import { isResultId } from "@/lib/pictures/result-id";
import { cleanHistory } from "@/lib/api/inputs";
import { cleanMarket, cleanMarketLeft, type ListingMarket } from "@/lib/listing/listing-market";
import { marketSealed, zipMarketSealed } from "@/lib/listing/market-seal";
import { cleanPhotoSources, type PhotoSource } from "@/lib/pictures/listing-photo";
import { verifiedPhotoSources } from "@/lib/pictures/listing-photo-sign";
import { listingPhotoKey } from "@/lib/pictures/listing-photo-store";
import { keepDealRow } from "@/lib/api/deal-row";
import { firstWebPhoto } from "@/lib/deal-cover-photo";

export const MAX_PAYLOAD_CHARS = 900_000;

/**
 * The price list a deal's plan names, as it stood at that version (lib/pricing/store.ts priceListAt): the server prices
 * the plan again from it for a scenario, never from the prices the browser sent back (lib/pricing/plan-check.ts). Null
 * when the plan names none, or the list cannot be read (the scenario is then refused in words, not priced from the
 * browser's numbers).
 */
export async function listOfPlan(plan: RenovationPlan | null | undefined): Promise<PriceList | null> {
  const version = plan?.basis?.priceList?.version;
  if (typeof version !== "number" || version === 0) return null;
  try {
    return await priceListAt(prismaPriceDb, version);
  } catch (err) {
    console.error("[deals] could not read the price list a plan names", err);
    return null;
  }
}

/** Whether zip code statistics carry this person's seal, under the key held or, failing that, a fresh read of it. */
async function zipSealedFor(userId: string, address: string | undefined, z: ZipSignals): Promise<boolean> {
  try {
    if (zipMarketSealed([await resultSealKey()], userId, address, z)) return true;
    return zipMarketSealed([await resultSealKey({ fresh: true })], userId, address, z);
  } catch {
    return false;
  }
}

/** Whether a market's seal is this person's for this home and these figures, under the key held or, failing that, a fresh read of it. */
async function marketSealedFor(userId: string, address: string | undefined, market: ListingMarket): Promise<boolean> {
  try {
    if (marketSealed([await resultSealKey()], userId, address, market)) return true;
    return marketSealed([await resultSealKey({ fresh: true })], userId, address, market);
  } catch {
    return false;
  }
}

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

/**
 * The photo sources a deal keeps (verifiedPhotoSources): checked with the key this server holds and, should any address
 * not check out with it, with the database's own as well (the key may have been made again since).
 */
async function keptPhotoSources(userId: string, sent: unknown): Promise<PhotoSource[] | undefined> {
  const keys: string[] = [];
  const addressed = (list: PhotoSource[] | undefined) => (list ?? []).filter((s) => s.from !== "upload" && s.url).length;
  // No listing photo address to check (the person's own uploads, or none): no key is asked for, so none is made and
  // nothing is written for it. A save writes the deal and nothing else.
  if (addressed(cleanPhotoSources(sent)) === 0) return verifiedPhotoSources(keys, userId, sent);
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
 * Save a result as one of this person's deals. `scenario`: the person's Deal Studio inputs, when they changed any; the
 * server works their numbers out again and keeps those with the deal (lib/api/scenario.ts). The deal's columns stay the
 * analysis'. The caller has made sure who `userId` is. A result already saved (its result id) is that deal, never a
 * second copy. `freeRun`: the analysis keeping the report of a run on the free analysis; the deal, that free analysis
 * marked used and the run marked "ok" are written together, or none of them (lib/api/deal-row.ts).
 */
export async function storeDeal(userId: string, payload: DealPayload, scenario?: unknown, opts: { freeRun?: string } = {}): Promise<SaveDealResult> {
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
  // The card's photo in My deals: the first of those addresses (checked just above), kept in its own column so the list
  // never reads it out of the payload, where the browser's own keys are too.
  const coverUrl = firstWebPhoto(photoSources);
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
  // The listing's price history, held to the shape the reader makes (lib/api/inputs.ts cleanHistory): a malformed one is
  // none, never a saved deal whose page cannot be shown.
  // Find deals' market of the home, as the analysis kept it: only where its seal is this person's for this home and these
  // figures (lib/listing/market-seal.ts), whatever the browser put there.
  const market = noPictures.listing && typeof noPictures.listing === "object" ? cleanMarket(noPictures.listing.market) : undefined;
  const sealedMarket = market && (await marketSealedFor(userId, noPictures.listing?.address, market)) ? market : undefined;
  const left = noPictures.listing && typeof noPictures.listing === "object" ? cleanMarketLeft(noPictures.listing.marketLeft) : undefined;
  const listing = noPictures.listing && typeof noPictures.listing === "object" ? { ...noPictures.listing, history: cleanHistory(noPictures.listing.history), market: sealedMarket, marketLeft: sealedMarket ? undefined : left } : noPictures.listing;
  // The zip code's statistics: held to their shape (lib/data/zip-stats.ts cleanZipSignals), and only where the analysis'
  // seal on them is this person's (lib/listing/market-seal.ts); whatever else the browser put there is not kept.
  const zipShaped = cleanZipSignals(noPictures.zipMarket);
  const zipMarket = zipShaped && (await zipSealedFor(userId, noPictures.listing?.address, zipShaped)) ? zipShaped : null;
  const base: DealPayload = { ...noPictures, listing, zipMarket: zipMarket ?? undefined, ...core, provider, ...(ofResult.length ? { pictures: ofResult } : {}), ...(photoSources ? { photoSources } : {}), ...(resultId ? { resultId } : {}) };
  let toStore: DealPayload = base;
  // A scenario needs a deal to be a scenario of: one with no resale value yet has none.
  if (scenario !== undefined && scenario !== null && !waiting) {
    const kept = scenarioFor(report, scenario, { demo: isDemoProvider(provider), now: new Date(), plan: worked.plan, list: await listOfPlan(worked.plan) });
    if (!kept.ok) return { ok: false, error: kept.error };
    if (kept.scenario) toStore = { ...base, scenario: kept.scenario };
  }
  const stored = JSON.stringify(toStore);
  if (stored.length > MAX_PAYLOAD_CHARS) return { ok: false, error: "That result is too large to save." };

  const kept = await keepDealRow(db, {
    userId,
    resultId,
    maxDeals: MAX_SAVED_DEALS,
    full: `You have ${MAX_SAVED_DEALS} saved deals, the most an account keeps. Delete some to save more.`,
    freeRun: opts.freeRun,
    row: {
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
      coverUrl,
    },
  });
  if (!kept.ok) return { ok: false, error: kept.error };
  if (!kept.existed) revalidatePath("/app/deals");
  return { ok: true, id: kept.id };
}
