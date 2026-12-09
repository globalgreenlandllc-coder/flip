import { test } from "node:test";
import { olderCopyWords } from "../listing/older-copy.ts";
import type { PhotoSource } from "../pictures/listing-photo.ts";
import { signPhotoUrl } from "../pictures/listing-photo-sign.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createAnalyzeHandler, recordDiffers, type AnalyzeDeps } from "./analyze.ts";
import { createEvaluateHandler, type EvaluateDeps } from "./evaluate.ts";
import { ownResaleReport, type NoSalesBase } from "../engine/own-resale.ts";
import { InputError, readListing, readPhotos } from "./inputs.ts";
import { sealMarket, zipMarketSealed } from "../listing/market-seal.ts";
import { zipStatsFrom } from "../data/zip-stats.ts";
import { marketsAnswer } from "../data/rentcast-fixtures.mts";
import { analyzeHref } from "../../components/finder/shared.ts";
import { prefillFromParams } from "../listing/prefill.ts";
import { formFromPrefill, listingToSend } from "../listing/form.ts";
import { demoProviders } from "../data/index.ts";
import { MemoryDataStore, type DataBudget } from "../data/budget.ts";
import { createHouseData, type DataSource, type HouseAsk, type RentcastSettings } from "../data/house-data.ts";
import type { Fetcher } from "../data/rentcast.ts";
import { SUBJECT_ADDRESS, fakeRentcast, soldHomes, subjectRecord } from "../data/rentcast-fixtures.mts";
import { DEFAULT_DEAL_TERMS, evaluateDeal } from "../engine/index.ts";
import { studioBase } from "../engine/studio.ts";
import { DEFAULT_ADMIN_MONTHLY_ANALYSES, DEFAULT_LIMITS, MemoryUsageStore, limitsFor, usageSummary, type UsageLimits, type UsageStore } from "../usage/limits.ts";

/**
 * A person with room for a few analyses in a period (a plan's billing cycle): what most tests here run on. Since
 * 2026-12-01 someone with no plan has no month at all, only the free first analysis (tested on its own below).
 */
const ROOM_LIMITS: UsageLimits = { ...DEFAULT_LIMITS, monthlyAnalyses: 5 };
import { isAdminId } from "../admin/who.ts";
import { rememberedAdminIds } from "../admin/admin-ids.ts";
import { PhotoReadError, tidyAssessment, type PhotoContext, type PhotoInput, type PhotoReading } from "../vision/analyze-photos.ts";
import type { PhotoAssessment } from "../vision/schema.ts";
import type { Report } from "../engine/types.ts";
import type { ListingInfo } from "../listing/fetch-listing.ts";

/** The fields a reply can carry; each test reads the ones its case returns. */
interface Reply {
  error: string;
  /** A refused link: what the form still needs to go on (lib/api/analyze.ts). */
  goOn?: { address: boolean; found: boolean };
  limit: string;
  provider: string;
  demo: boolean;
  untested: boolean;
  fallback: { code: string; message: string };
  data: DataSource;
  warning: string;
  usage: { used: number; limit: number; resetsOn: string; usedFirst?: true };
  report: Report;
  /** A run on the free analysis: the deal its report was kept as (lib/api/analyze.ts keptFree). */
  saved?: { dealId: string };
  /** The zip code's market statistics (lib/data/zip-stats.ts). */
  zipMarket?: unknown;
  resultId?: string;
  /** No sold prices could be had: this, and `base` in place of `report`. */
  noSales: boolean;
  base: NoSalesBase;
  /** The numbers-only route on the person's own figures: the resale value they sent. */
  resale: number;
  assessment: PhotoAssessment;
  plan: { totals: { costLikely: number }; rehab: { likely: number }; items: { valueAdded: number }[] };
  listing: ListingInfo;
  blocked: boolean;
  subjectSources: Record<string, string>;
  photosUsed: { uploaded: number; fromListing: number; failed: number; leftOut: number };
  photoSources: PhotoSource[];
  /** A deal finder home none of whose photos could be had: the repair it was worked on, why, and the note said. */
  noPhotos: { repair: string; why: string | null; note: string };
  seal: string;
}

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]).toString("base64");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1]).toString("base64");
const TEXT = Buffer.from("just some text, not an image at all").toString("base64");

const ASSESSMENT: PhotoAssessment = {
  overallCondition: "dated",
  summary: "Dated but solid.",
  rooms: [{ room: "kitchen", label: "Kitchen", condition: 2, finishLevel: "dated", issues: ["oak cabinets"], keep: ["layout"], photoIndexes: [1] }],
  categoryNeeds: { kitchen: "replace", baths: "refresh", flooring: "refresh", paint: "refresh", exterior: "none", landscaping: "none", windows: "none", roof: "unknown", electrical: "unknown", plumbing: "unknown", hvac: "unknown", basement: "none" },
  redFlags: ["water stain on the hall ceiling"],
  unknowns: ["roof age"],
};

/** A handler wired to stand-ins, and a record of what it asked of them. */
function rig(
  over: {
    limits?: Partial<UsageLimits>;
    /** The accounts that are admins': their month is their own (limitsFor). */
    admins?: string[];
    /** The asking of the sign-in service for the admins, in place of the list above (a test makes it hang). */
    adminIds?: () => Promise<Set<string> | null>;
    userId?: string | null;
    usage?: UsageStore;
    readPhotos?: AnalyzeDeps["readPhotos"];
    fetchListing?: AnalyzeDeps["fetchListing"];
    fetchPhotos?: AnalyzeDeps["fetchPhotos"];
    resolveByAddress?: AnalyzeDeps["resolveByAddress"];
    forSale?: AnalyzeDeps["forSale"];
    /** RentCast as connected (a key and a budget), with `rentcastFetch` standing in for its API. Left out: not connected, the demo. */
    rentcast?: RentcastSettings;
    rentcastFetch?: Fetcher;
    photoKey?: AnalyzeDeps["photoKey"];
    keepFree?: AnalyzeDeps["keepFree"];
    sealKey?: AnalyzeDeps["sealKey"];
    zipStats?: AnalyzeDeps["zipStats"];
  } = {},
) {
  const store = new MemoryUsageStore();
  const data = new MemoryDataStore();
  const seen = { ai: [] as PhotoInput[][], told: [] as PhotoContext[], listings: [] as string[], photoFetches: [] as string[][], houses: [] as HouseAsk[], resolved: [] as string[] };
  const clock = { now: new Date("2026-11-10T10:00:00.000Z"), user: over.userId === undefined ? "ann" : over.userId };
  const realHouse = createHouseData({ rentcast: () => over.rentcast ?? null, store: data, now: () => clock.now, fetcher: over.rentcastFetch });
  const house = (ask: HouseAsk) => {
    seen.houses.push(ask);
    return realHouse(ask);
  };
  const deps: AnalyzeDeps & EvaluateDeps = {
    userId: async () => clock.user,
    usage: over.usage ?? store,
    // Quick numbers' limits (no month, so nobody's is different).
    limits: () => ({ ...ROOM_LIMITS, ...over.limits }),
    now: () => clock.now,
    providers: demoProviders,
    houseData: (ask) => house(ask),
    fetchListing: async (url) => {
      seen.listings.push(url);
      return over.fetchListing ? over.fetchListing(url) : { url, host: new URL(url).hostname, fetched: false, note: "blocked", photos: [] };
    },
    resolveByAddress: async (address, blockedHost) => {
      seen.resolved.push(address);
      return over.resolveByAddress ? over.resolveByAddress(address, blockedHost) : null;
    },
    fetchPhotos: async (urls) => {
      seen.photoFetches.push(urls);
      return over.fetchPhotos ? over.fetchPhotos(urls) : { photos: [], failed: urls };
    },
    forSale: over.forSale,
    photoKey: over.photoKey,
    keepFree: over.keepFree,
    sealKey: over.sealKey,
    zipStats: over.zipStats,
    readPhotos:
      over.readPhotos ??
      (async (photos, context): Promise<PhotoReading> => {
        seen.ai.push(photos);
        seen.told.push(context);
        return { assessment: ASSESSMENT, model: "claude-test", inputTokens: 21_000, outputTokens: 1_800 };
      }),
  };
  const post = (handler: (req: Request) => Promise<Response>) => async (body: unknown) => {
    const res = await handler(new Request("http://flip.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) }));
    return { status: res.status, retryAfter: res.headers.get("retry-after"), body: (await res.json()) as Reply };
  };
  // As the app's route has it (app/api/v1/analyze/route.ts): who is an admin is asked, and the asking may take time.
  const analyzeDeps: AnalyzeDeps = { ...deps, limits: async (userId) => limitsFor(deps.limits(), await isAdminId(userId, over.adminIds ?? (async () => new Set(over.admins ?? []))), {}) };
  return { store, data, seen, clock, deps, analyze: post(createAnalyzeHandler(analyzeDeps)), evaluate: post(createEvaluateHandler(deps)) };
}

const HOUSE = { photos: [{ base64: JPEG, mediaType: "image/jpeg" }], deal: { askingPrice: 640_000 } };
const DEFAULT_TARGET = DEFAULT_DEAL_TERMS.targetProfit;

/** A store whose database is down. */
const BROKEN_STORE: UsageStore = {
  start: async () => {
    throw new Error("db down");
  },
  counts: async () => ({ month: 0, windowPaid: 0, windowAll: 0, dayAll: 0 }),
  monthUsed: async () => 0,
  finish: async () => {},
  discard: async () => {},
};

/** A person with no plan: their first full analysis free, once (2026-12-01). */
const NO_PLAN: Partial<UsageLimits> = { monthlyAnalyses: 0, first: 1 };

test("analyze: a run on the free analysis keeps its report as a deal before it answers, with what the Save button sends; the answer names the deal", async () => {
  const kept: { userId: string; payload: Record<string, unknown> }[] = [];
  const runIds: string[] = [];
  const r = rig({ limits: NO_PLAN, keepFree: async (userId, payload, runId) => (kept.push({ userId, payload: payload as unknown as Record<string, unknown> }), runIds.push(runId), { ok: true, id: "deal_free_1" }) });
  const res = await r.analyze(HOUSE);
  assert.equal(res.status, 200);
  assert.equal(res.body.usage.usedFirst, true);
  assert.deepEqual(res.body.saved, { dealId: "deal_free_1" });
  assert.equal(kept.length, 1);
  assert.equal(kept[0].userId, "ann");
  // The run it was kept for: the store marks that run's free analysis used in the same transaction (lib/api/deal-row.ts).
  assert.deepEqual(runIds, [r.store.runs[0].id]);
  // The payload is the one the analyzer's Save button sends (components/analyzer.tsx), as the browser would have it.
  const p = kept[0].payload;
  // (A demo has no data source and no seal: those come with a result on real sold prices, as on a Save.)
  assert.deepEqual(Object.keys(p).sort(), ["assessment", "listing", "photoSources", "plan", "provider", "report", "resultId", "subjectSources"]);
  assert.deepEqual(p.photoSources, res.body.photoSources);
  assert.equal(p.provider, "synthetic");
  assert.equal(p.resultId, res.body.resultId);
  assert.deepEqual(p.report, res.body.report);
  assert.deepEqual(p.plan, res.body.plan);
  // Kept: the free analysis is used.
  assert.deepEqual(r.store.firsts.map((f) => f.status), ["used"]);
  assert.equal(r.store.runs[0].outcome.status, "ok");
  assert.equal(r.store.runs[0].outcome.why, undefined);
});

test("analyze: a free report that cannot be kept ends the run without a result: the free analysis is given back, and the person is told why", async () => {
  const r = rig({ limits: NO_PLAN, keepFree: async () => ({ ok: false, error: "You have 100 saved deals, the most an account keeps. Delete some to save more." }) });
  const res = await r.analyze(HOUSE);
  assert.equal(res.status, 500);
  assert.equal(res.body.error, "Your report could not be kept in My deals just now. You have 100 saved deals, the most an account keeps. Delete some to save more. This run did not use your free analysis: run it again.");
  assert.equal(res.body.report, undefined);
  assert.deepEqual(r.store.firsts, []);
  // The AI was asked: RenoFlip's cost, not the person's.
  assert.equal(r.store.runs[0].outcome.status, "failed");
  assert.deepEqual((await usageSummary(r.store, { ...ROOM_LIMITS, ...NO_PLAN }, "ann", r.clock.now)).first, { allowance: 1, used: 0 });
  // A save that throws is the same.
  const t = rig({ limits: NO_PLAN, keepFree: async () => { throw new Error("db down"); } });
  const thrown = await t.analyze(HOUSE);
  assert.equal(thrown.status, 500);
  assert.match(thrown.body.error, /^Your report could not be kept in My deals just now\. This run did not use your free analysis: run it again\.$/);
  assert.deepEqual(t.store.firsts, []);
});

test("analyze: photo links the listing reading filled in are said to be the listing's, in the answer and in the report kept by itself (as the browser marks them)", async () => {
  const photo: PhotoInput = { base64: JPEG, mediaType: "image/jpeg" };
  const kept: { photoSources?: { from: string; url?: string }[] }[] = [];
  const r = rig({ limits: NO_PLAN, fetchPhotos: async (urls) => ({ photos: urls.map(() => photo), failed: [] }), keepFree: async (_u, payload) => (kept.push(payload as never), { ok: true, id: "deal_marked" }) });
  const fromListing = "https://photos.example.com/listing/1.jpg";
  const ownLink = "https://photos.example.com/mine/2.jpg";
  const res = await r.analyze({ photos: [{ url: fromListing }, { url: ownLink }], listingPhotos: [fromListing], deal: { askingPrice: 640_000 } });
  assert.equal(res.status, 200);
  const said = (list: { from: string; url?: string }[] | undefined) => (list ?? []).map((x) => `${x.from} ${x.url}`);
  assert.deepEqual(said(res.body.photoSources), [`listing ${fromListing}`, `link ${ownLink}`]);
  // The kept deal holds the same marks the browser's Save would have sent (components/analyzer.tsx markListingLinks).
  assert.deepEqual(said(kept[0].photoSources), said(res.body.photoSources));
  // Anything but a list of links is refused before a run starts.
  const bad = await r.analyze({ photos: [{ url: ownLink }], listingPhotos: "all of them", deal: { askingPrice: 640_000 } });
  assert.equal(bad.status, 400);
});

test("analyze: a run not on the free analysis (a plan's, an admin's) keeps nothing by itself: Save is the person's", async () => {
  let asked = 0;
  const r = rig({ keepFree: async () => (asked++, { ok: true, id: "x" }) });
  const res = await r.analyze(HOUSE);
  assert.equal(res.status, 200);
  assert.equal(res.body.saved, undefined);
  assert.equal(asked, 0);
});

test("analyze: a signed-out caller gets 401 and nothing is recorded", async () => {
  const r = rig({ userId: null });
  const res = await r.analyze(HOUSE);
  assert.equal(res.status, 401);
  assert.equal(r.store.runs.length, 0);
  assert.equal(r.seen.ai.length, 0);
});

test("analyze: a good request is analysed, marked as a demo, and the run is recorded with what it cost", async () => {
  const r = rig();
  r.deps.now = () => r.clock.now;
  const res = await r.analyze(HOUSE);
  assert.equal(res.status, 200);
  assert.equal(res.body.provider, "synthetic");
  assert.equal(res.body.demo, true);
  assert.match(res.body.warning, /^Demo numbers\./);
  assert.ok(["GO", "TIGHT", "PASS"].includes(res.body.report.deal.verdict));
  assert.equal(res.body.report.deal.purchasePrice, 640_000);
  assert.deepEqual(res.body.usage, { used: 1, limit: ROOM_LIMITS.monthlyAnalyses, resetsOn: "2026-12-01" });
  assert.equal(r.seen.ai.length, 1);
  assert.equal(r.seen.ai[0].length, 1);
  assert.equal(r.store.runs.length, 1);
  const run = r.store.runs[0];
  assert.equal(run.userId, "ann");
  assert.equal(run.kind, "analyze");
  assert.deepEqual({ ...run.outcome, ms: undefined }, { status: "ok", photos: 1, model: "claude-test", inputTokens: 21_000, outputTokens: 1_800, ms: undefined });
});

test("analyze: the result carries the terms its deal was worked out with, so Deal Studio can work it again in the browser", async () => {
  const r = rig();
  const res = await r.analyze(HOUSE);
  assert.equal(res.status, 200);
  const { deal } = res.body.report;
  assert.ok(deal.terms, "deal.terms is in the answer");
  assert.equal(deal.terms.rehab, (res.body.plan as unknown as { rehab: { likely: number } }).rehab.likely, "the base renovation is the plan's");
  assert.equal(deal.terms.holdingMonths, DEFAULT_DEAL_TERMS.holdingMonths);
  assert.equal(deal.terms.targetProfit, DEFAULT_DEAL_TERMS.targetProfit);
  assert.deepEqual(deal.terms.financing, DEFAULT_DEAL_TERMS.financing);
  assert.equal((deal.terms as Record<string, unknown>).askingPrice, undefined, "the price is the deal's purchasePrice, not a term");
  const base = studioBase(res.body.report);
  assert.equal(base.editable, true, "the terms give back the result's own profit");
});

test("analyze: a request that is not well-formed is refused before a run is started or anything is fetched", async () => {
  const r = rig();
  const cases: [unknown, RegExp][] = [
    ["{not json", /Body must be JSON/],
    [[1, 2], /Body must be a JSON object/],
    [{ ...HOUSE, photos: [{ base64: TEXT, mediaType: "image/jpeg" }] }, /Photo 1 is not a JPEG, PNG, WebP or GIF image/],
    [{ ...HOUSE, photos: [{ base64: JPEG, mediaType: "application/pdf" }] }, /Photo 1 must be a JPEG, PNG, WebP or GIF image/],
    [{ ...HOUSE, photos: "nope" }, /`photos` must be a list/],
    [{ ...HOUSE, deal: { askingPrice: "640000" } }, /Asking price must be a number/],
    [{ ...HOUSE, deal: { askingPrice: -5 } }, /Asking price must be above 0/],
    [{ ...HOUSE, deal: { askingPrice: 640_000, holdingMonths: 900 } }, /Hold \(months\) cannot be above 60/],
    [{ ...HOUSE, deal: { askingPrice: 640_000, financing: { rate: 11 } } }, /Loan rate cannot be above 1/],
    [{ ...HOUSE, asOf: "next tuesday" }, /Dates are written YYYY-MM-DD/],
    [{ ...HOUSE, listingUrl: "http://169.254.169.254/latest/meta-data/" }, /That listing link cannot be read/],
    [{ ...HOUSE, listingUrl: "http://localhost:3000/admin" }, /That listing link cannot be read/],
    [{ ...HOUSE, listingUrl: "file:///etc/passwd" }, /That listing link cannot be read/],
    [{ ...HOUSE, listing: { url: "not a link", photos: [] } }, /`listing.url` must be the listing's web address/],
    [{ ...HOUSE, listing: "https://www.zillow.com/homedetails/x/1_zpid/" }, /`listing` must be an object/],
  ];
  for (const [body, message] of cases) {
    const res = await r.analyze(body);
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
    assert.match(res.body.error, message);
  }
  assert.equal(r.store.runs.length, 0);
  assert.equal(r.seen.ai.length, 0);
  assert.equal(r.seen.listings.length, 0);
  assert.equal(r.seen.photoFetches.length, 0);
});

test("analyze: location, id and condition cannot be set by the caller", async () => {
  const r = rig();
  const res = await r.analyze({ ...HOUSE, subject: { sqft: 2_000, lat: 1, lng: 2, id: "mine", condition: "renovated", submarket: "Elsewhere" } });
  assert.equal(res.status, 200);
  const base = await demoProviders().parcels.lookup("demo");
  assert.equal(res.body.report.subject.sqft, 2_000);
  assert.equal(res.body.report.subject.lat, base!.lat);
  assert.equal(res.body.report.subject.id, base!.id);
  assert.equal(res.body.report.subject.submarket, base!.submarket);
  // Condition comes from the photos.
  assert.equal(res.body.report.subject.condition, "dated");
});

test("analyze: what a parser read off a page is kept when sane and left out when not, never thrown back at the person", async () => {
  const r = rig();
  const base = await demoProviders().parcels.lookup("demo");
  // A lot size mistaken for the living area, a bedroom count that is not a number.
  const odd = await r.analyze({ ...HOUSE, subject: { sqft: 87_120, beds: "three", baths: 2.5 } });
  assert.equal(odd.status, 200);
  assert.equal(odd.body.report.subject.sqft, base!.sqft);
  assert.equal(odd.body.report.subject.beds, base!.beds);
  assert.equal(odd.body.report.subject.baths, 2.5);

  // A listing the browser read: an endless title, a silly price, a photo "link" that is not one.
  const listing = { url: "https://www.zillow.com/homedetails/1-Main-St-Graham-WA-98338/1_zpid/", fetched: true, title: "x".repeat(5_000), address: "1 Main St, Graham, WA 98338", price: -1, beds: 3, sqft: 12, photos: ["javascript:alert(1)", 42] };
  const res = await r.analyze({ listing, photos: HOUSE.photos, deal: { askingPrice: 640_000 } });
  assert.equal(res.status, 200);
  assert.equal(res.body.listing.title?.length, 500);
  assert.equal(res.body.listing.price, undefined);
  assert.equal(res.body.listing.beds, 3);
  assert.equal(res.body.listing.sqft, undefined);
  assert.deepEqual(res.body.listing.photos, []);
  assert.equal(res.body.listing.host, "zillow.com");
  assert.equal(res.body.report.subject.beds, 3);
  // The server did not go and read the page itself: the browser already had.
  assert.equal(r.seen.listings.length, 0);
});

test("analyze: the monthly allowance stops the AI from being asked again", async () => {
  const r = rig({ limits: { monthlyAnalyses: 2, analysesPerWindow: 99 } });
  assert.equal((await r.analyze(HOUSE)).status, 200);
  assert.equal((await r.analyze(HOUSE)).body.usage.used, 2);
  const third = await r.analyze(HOUSE);
  assert.equal(third.status, 429);
  assert.equal(third.body.limit, "monthly");
  assert.match(third.body.error, /You have used all 2 analyses for this month/);
  assert.deepEqual(third.body.usage, { used: 2, limit: 2, resetsOn: "2026-12-01" });
  assert.ok(Number(third.retryAfter) > 86_400);
  assert.equal(r.seen.ai.length, 2);
  // Turned away, it left no row behind.
  assert.equal(r.store.runs.length, 2);
  // A new month, a new allowance.
  r.clock.now = new Date("2026-12-01T00:00:05.000Z");
  assert.equal((await r.analyze(HOUSE)).status, 200);
});

test("analyze: the free plan's month is each person's; an admin's month is their own", async () => {
  const r = rig({ limits: { monthlyAnalyses: 2, analysesPerWindow: 99 }, admins: ["boss"] });
  // Ann, on the free plan: two, and the third is turned away.
  assert.equal((await r.analyze(HOUSE)).status, 200);
  assert.equal((await r.analyze(HOUSE)).status, 200);
  assert.equal((await r.analyze(HOUSE)).status, 429);
  // The admin's third goes through, and their usage is counted against their own month.
  r.clock.user = "boss";
  for (let i = 0; i < 2; i++) assert.equal((await r.analyze(HOUSE)).status, 200);
  const third = await r.analyze(HOUSE);
  assert.equal(third.status, 200);
  assert.deepEqual(third.body.usage, { used: 3, limit: DEFAULT_ADMIN_MONTHLY_ANALYSES, resetsOn: "2026-12-01" });
  // Ann is still at her limit: one person's month is not another's.
  r.clock.user = "ann";
  assert.equal((await r.analyze(HOUSE)).status, 429);
  assert.equal(r.seen.ai.length, 5);
});

test("analyze: a sign-in service that never says who the admins are does not hold an analysis up, and nobody gets an admin's month", async () => {
  let asked = 0;
  const hung = rememberedAdminIds(() => new Promise<Set<string>>(() => void asked++), { timeoutMs: 40 });
  const r = rig({ limits: { monthlyAnalyses: 1, analysesPerWindow: 99 }, adminIds: hung, userId: "boss" });
  const error = console.error;
  console.error = () => {};
  try {
    const began = performance.now();
    const first = await r.analyze(HOUSE);
    assert.equal(first.status, 200);
    assert.ok(performance.now() - began < 2_000, "the analysis did not wait on the sign-in service");
    assert.deepEqual(first.body.usage, { used: 1, limit: 1, resetsOn: "2026-12-01" });
    // Treated as anyone else: the second of the month is turned away, at once (the service is not asked again).
    const again = performance.now();
    assert.equal((await r.analyze(HOUSE)).status, 429);
    assert.ok(performance.now() - again < 30);
    assert.equal(asked, 1);
  } finally {
    console.error = error;
  }
});

test("analyze: one person cannot run analyses faster than the short window allows", async () => {
  const r = rig({ limits: { analysesPerWindow: 2 } });
  assert.equal((await r.analyze(HOUSE)).status, 200);
  assert.equal((await r.analyze(HOUSE)).status, 200);
  const fast = await r.analyze(HOUSE);
  assert.equal(fast.status, 429);
  assert.equal(fast.body.limit, "window");
  assert.equal(fast.retryAfter, "600");
  // Turned away, it is not one of theirs: the month still reads two.
  assert.equal(fast.body.usage.used, 2);
  assert.equal(r.seen.ai.length, 2);
  r.clock.now = new Date(r.clock.now.getTime() + 11 * 60_000);
  assert.equal((await r.analyze(HOUSE)).status, 200);
});

test("analyze: everyone together stops at the daily ceiling, whoever asks", async () => {
  const r = rig({ limits: { dailyAnalysesAll: 2 } });
  assert.equal((await r.analyze(HOUSE)).status, 200);
  r.clock.user = "bob";
  assert.equal((await r.analyze(HOUSE)).status, 200);
  r.clock.user = "cy";
  const res = await r.analyze(HOUSE);
  assert.equal(res.status, 429);
  assert.equal(res.body.limit, "daily");
  assert.equal(r.seen.ai.length, 2);
});

test("analyze: an attempt that ends before the AI is asked costs the person nothing", async () => {
  const r = rig();
  // A blocked listing and no photos: nothing to look at.
  const blocked = await r.analyze({ listingUrl: "https://www.zillow.com/homedetails/1-Main-St-Graham-WA-98338/1_zpid/" });
  assert.equal(blocked.status, 400);
  assert.match(blocked.body.error, /would not let us read the page/);
  assert.deepEqual(r.seen.listings, ["https://www.zillow.com/homedetails/1-Main-St-Graham-WA-98338/1_zpid/"]);
  // Photos but no price.
  const noPrice = await r.analyze({ photos: HOUSE.photos });
  assert.equal(noPrice.status, 400);
  assert.match(noPrice.body.error, /Enter the asking price/);
  assert.deepEqual(r.store.runs.map((x) => x.outcome.status), ["free", "free"]);
  assert.equal(r.store.runs[0].source, "zillow.com");
  // Why each gave no result is kept with the run, as a code, for the admins to read (2026-12-05: until then a run
  // said only that it failed, and nobody could tell a new user's blocked link from a fault of RenoFlip's).
  // (Since that evening the run does not end at a refused link: the person is asked how much work the house needs.)
  assert.deepEqual(r.store.runs.map((x) => x.outcome.why), ["needs-choice", "no-price"]);
  // Nothing at all sent with it: no photos.
  await r.analyze({ deal: { askingPrice: 300_000 } });
  assert.equal(r.store.runs[2].outcome.why, "no-photos");
  assert.equal(r.seen.ai.length, 0);
  assert.equal((await usageSummary(r.store, ROOM_LIMITS, "ann", r.clock.now)).used, 0);
});

test("analyze: an answer that was generated and then unusable is RenoFlip's cost, not the person's (2026-12-01); a service that never answered costs nobody", async () => {
  const cutOff = rig({ readPhotos: async () => { throw new PhotoReadError("Assessment was cut off. Try fewer photos.", true); } });
  const a = await cutOff.analyze(HOUSE);
  assert.equal(a.status, 502);
  assert.equal(a.body.error, "Photo analysis failed: Assessment was cut off. Try fewer photos.");
  assert.equal(cutOff.store.runs[0].outcome.status, "failed");
  assert.equal(cutOff.store.runs[0].outcome.why, "ai-unusable");
  // Not against the person's allowance: trying again is not a second charge.
  assert.equal((await usageSummary(cutOff.store, ROOM_LIMITS, "ann", cutOff.clock.now)).used, 0);
  // Still counted where RenoFlip's own bill is bounded: the day's ceiling for everyone.
  const now = cutOff.clock.now;
  assert.equal((await cutOff.store.counts({ userId: "ann", kind: "analyze", monthStart: new Date(0), windowStart: new Date(now.getTime() - 600_000), dayStart: new Date(now.getTime() - 86_400_000), startedSince: new Date(now.getTime() - 900_000) })).dayAll, 1);

  const down = rig({ readPhotos: async () => { throw new PhotoReadError("The photo reading service did not answer. Try again in a minute.", false, new Error('401 {"error":{"message":"invalid x-api-key sk-secret"}}')); } });
  const b = await down.analyze(HOUSE);
  assert.equal(b.status, 502);
  // The service's own words stay in the log.
  assert.doesNotMatch(JSON.stringify(b.body), /x-api-key|sk-secret|401/);
  assert.equal(down.store.runs[0].outcome.status, "free");
  assert.equal(down.store.runs[0].outcome.why, "ai-no-answer");
  assert.equal((await usageSummary(down.store, ROOM_LIMITS, "ann", down.clock.now)).used, 0);

  const odd = rig({ readPhotos: async () => { throw new Error("socket hang up at 10.0.0.12"); } });
  const c = await odd.analyze(HOUSE);
  assert.equal(c.status, 502);
  assert.doesNotMatch(JSON.stringify(c.body), /10\.0\.0\.12/);
  assert.equal(odd.store.runs[0].outcome.status, "failed");
  assert.equal(odd.store.runs[0].outcome.why, "error");
});

test("analyze: when usage cannot be counted, the AI is not asked", async () => {
  const r = rig({ usage: BROKEN_STORE });
  const res = await r.analyze(HOUSE);
  assert.equal(res.status, 503);
  assert.match(res.body.error, /could not check your usage/);
  assert.equal(r.seen.ai.length, 0);
});

test("analyze: a database that fails between writing the run down and counting it costs nobody anything", async () => {
  const r = rig({ limits: { monthlyAnalyses: 5 } });
  const counts = r.store.counts.bind(r.store);
  r.store.counts = async () => {
    throw new Error("db hiccup");
  };
  for (let i = 0; i < 6; i++) assert.equal((await r.analyze(HOUSE)).status, 503);
  r.store.counts = counts;
  // Six "try again in a minute" answers later, trying again works, and the month is untouched.
  const res = await r.analyze(HOUSE);
  assert.equal(res.status, 200);
  assert.equal(res.body.usage.used, 1);
  assert.equal(r.seen.ai.length, 1);
});

test("analyze: while the property record is made up, the AI is told only what the listing gave", async () => {
  const r = rig();
  const told = (i: number) => Object.fromEntries(Object.entries(r.seen.told[i]).filter(([, v]) => v !== undefined));
  await r.analyze(HOUSE);
  // Nothing from the made-up record: no year, no neighbourhood, no size.
  assert.deepEqual(told(0), {});
  const listing = { url: "https://www.zillow.com/homedetails/1-Main-St-Graham-WA-98338/1_zpid/", fetched: true, address: "1 Main St, Graham, WA 98338", sqft: 2_150, beds: 4, photos: [], facts: { yearBuilt: { value: 1987, source: "data" } } };
  await r.analyze({ ...HOUSE, listing, subject: { baths: 2.5 } });
  assert.deepEqual(told(1), { address: "1 Main St, Graham, WA 98338", sqft: 2_150, beds: 4, baths: 2.5, yearBuilt: 1987 });
});

/** A listing as a browser reads it off a page: description, facts with their sources, detail lines. Written by hand. */
const READ_LISTING = {
  url: "https://www.zillow.com/homedetails/13013-224th-St-E-Graham-WA-98338/1_zpid/",
  fetched: true,
  address: "13013 224th St E, Graham, WA 98338",
  price: 549_000,
  beds: 4,
  baths: 3,
  sqft: 2_340,
  photos: [] as string[],
  description: { text: "Sold as-is. Cash or rehab loan only: the septic system failed inspection in 2025.", source: "data" },
  facts: {
    yearBuilt: { value: 1955, source: "data" },
    lotSqft: { value: 44_431, source: "data" },
    garage: { value: 2, source: "text", seen: "Garage spaces: 2" },
    hoaMonthly: { value: 35, source: "text", seen: "HOA dues: $35/mo" },
    mlsId: { value: "2301234", source: "meta" },
  },
  details: [{ label: "Sewer", value: "Septic Tank" }, { label: "Listing terms", value: "Cash, Rehab Loan" }],
  // Five minutes before the clock of these tests.
  read: { at: "2026-11-10T09:55:00.000Z", via: "paste" },
};

test("analyze: what the listing said is kept and comes back with the result", async () => {
  const r = rig();
  const res = await r.analyze({ photos: HOUSE.photos, listing: READ_LISTING });
  assert.equal(res.status, 200);
  // The asking price came from the listing; nobody typed it.
  assert.equal(res.body.report.deal.purchasePrice, 549_000);
  assert.deepEqual(res.body.listing.description, READ_LISTING.description);
  assert.deepEqual(res.body.listing.details, READ_LISTING.details);
  assert.deepEqual(res.body.listing.facts, READ_LISTING.facts);
  assert.deepEqual(res.body.listing.read, READ_LISTING.read);
  assert.equal(r.store.runs[0].source, "zillow.com");
  // With photos beside it, the server did not read the link itself.
  assert.equal(r.seen.listings.length, 0);
});

test("analyze: the house's facts come from the listing where it gives them, and the result says which came from where", async () => {
  const r = rig();
  const base = await demoProviders().parcels.lookup("demo");
  const res = await r.analyze({ photos: HOUSE.photos, listing: READ_LISTING });
  const { subject } = res.body.report;
  // Size, rooms and year from the listing. Its lot and garage are kept and shown, and are not yet the valuation's to use.
  assert.deepEqual([subject.sqft, subject.beds, subject.baths, subject.yearBuilt, subject.lotSqft, subject.garage], [2_340, 4, 3, 1955, base!.lotSqft, base!.garage]);
  assert.deepEqual(res.body.subjectSources, { sqft: "listing", lotSqft: "record", beds: "listing", baths: "listing", yearBuilt: "listing", garage: "record" });
  assert.deepEqual([res.body.listing.facts?.lotSqft?.value, res.body.listing.facts?.garage?.value], [44_431, 2]);
  // Where the house is still comes from the (made-up) record.
  assert.deepEqual([subject.lat, subject.submarket], [base!.lat, base!.submarket]);

  // The age flags follow the year built: read off the listing here, so they are not demo flags.
  const basis = (code: string) => res.body.report.riskFlags.filter((f) => f.code === code).map((f) => f.basis);
  assert.deepEqual(basis("PRE_1978"), ["listing"]);
  assert.deepEqual(basis("OLD_SYSTEMS"), ["listing"]);
  assert.deepEqual(basis("PHOTO_RED_FLAG"), ["photos"]);
  assert.deepEqual(basis("VERIFY_ON_SITE"), ["photos"]);
  assert.ok(res.body.report.riskFlags.filter((f) => !["PRE_1978", "OLD_SYSTEMS", "PHOTO_RED_FLAG", "VERIFY_ON_SITE"].includes(f.code)).every((f) => f.basis === "sales"));

  // With nothing from a listing, everything is the record's, the age flags included.
  const bare = await r.analyze(HOUSE);
  assert.deepEqual(bare.body.subjectSources, { sqft: "record", lotSqft: "record", beds: "record", baths: "record", yearBuilt: "record", garage: "record" });
  assert.deepEqual(bare.body.report.riskFlags.filter((f) => f.code === "PRE_1978").map((f) => f.basis), ["record"]);
  // What the caller sends wins over the listing, and is said to be the caller's.
  const corrected = await r.analyze({ photos: HOUSE.photos, listing: READ_LISTING, subject: { yearBuilt: 1999 } });
  assert.equal(corrected.body.report.subject.yearBuilt, 1999);
  assert.equal(corrected.body.subjectSources.yearBuilt, "caller");
  assert.equal(corrected.body.report.riskFlags.some((f) => f.code === "PRE_1978"), false);
  // ...its age flags included: a year the caller sent is not "from the listing".
  const old = await r.analyze({ ...HOUSE, subject: { yearBuilt: 1950 } });
  assert.deepEqual(old.body.report.riskFlags.filter((f) => f.code === "PRE_1978" || f.code === "OLD_SYSTEMS").map((f) => f.basis), ["caller", "caller"]);
});

test("analyze: a year found in a sentence is kept with the listing and is not the house's", async () => {
  const r = rig();
  const loose = { ...READ_LISTING, facts: { yearBuilt: { value: 2019, source: "text", seen: "Detached shop built in 2019", loose: true } } };
  const res = await r.analyze({ photos: HOUSE.photos, listing: loose });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.listing.facts?.yearBuilt, loose.facts.yearBuilt);
  assert.equal(res.body.subjectSources.yearBuilt, "record");
  assert.notEqual(res.body.report.subject.yearBuilt, 2019);
  // And the AI is not told a year nobody stated.
  assert.equal(r.seen.told[0].yearBuilt, undefined);
});

test("analyze: one house per request: a reading of one page is not taken with the link of another", async () => {
  const r = rig();
  const other = await r.analyze({ listingUrl: "https://b.example/other-house", listing: READ_LISTING });
  assert.equal(other.status, 400);
  assert.match(other.body.error, /two different pages/);
  // Refused before a run is started or anything is read.
  assert.equal(r.store.runs.length, 0);
  assert.equal(r.seen.listings.length, 0);
  // The same page with something added to its link on the way is the same page.
  const shared = await r.analyze({ ...HOUSE, listingUrl: `${READ_LISTING.url}?utm_source=share`, listing: READ_LISTING });
  assert.equal(shared.status, 200);
});

test("analyze: a page the browser read and a link that turns out to be another house are not made into one listing", async () => {
  const photo: PhotoInput = { base64: JPEG, mediaType: "image/jpeg" };
  // A link that does not say its address; the server reads it and finds 9 Other Rd. The page that was pasted is 13013 224th St E.
  const r = rig({
    fetchListing: async (url) => ({ url, host: "windfall.example", fetched: true, address: "9 Other Rd, Tacoma, WA 98402", price: 310_000, photos: ["https://photos.example.com/other/1.jpg"], read: { at: "2026-11-10T09:59:00.000Z", via: "server" } }),
    fetchPhotos: async (urls) => ({ photos: urls.map(() => photo), failed: [] }),
  });
  const link = "https://www.windfall.example/listing/2301234";
  const res = await r.analyze({ listingUrl: link, listing: { ...READ_LISTING, url: link } });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /page that was read is for 13013 224th St E, Graham, WA 98338, and the link is for 9 Other Rd, Tacoma, WA 98402/);
  // The other house's photos were not fetched, the AI was not asked, and it cost nothing.
  assert.deepEqual([r.seen.photoFetches.length, r.seen.ai.length, r.store.runs[0].outcome.status], [0, 0, "free"]);
  // The same house read both ways is one listing.
  const same = rig({
    fetchListing: async (url) => ({ url, host: "windfall.example", fetched: true, address: "13013 224th St E Graham, WA 98338", photos: ["https://photos.example.com/p/1.jpg"], read: { at: "2026-11-10T09:59:00.000Z", via: "server" } }),
    fetchPhotos: async (urls) => ({ photos: urls.map(() => photo), failed: [] }),
  });
  assert.equal((await same.analyze({ listingUrl: link, listing: { ...READ_LISTING, url: link } })).status, 200);
});

test("analyze: a house nothing can be compared to ends before the AI is asked, and costs nothing", async () => {
  const r = rig();
  // Forty acres: every sold home nearby is too different to be a comp.
  const res = await r.analyze({ ...HOUSE, subject: { lotSqft: 1_742_400 } });
  assert.equal(res.status, 422);
  assert.match(res.body.error, /No usable comps/);
  assert.equal(r.seen.ai.length, 0);
  assert.equal(r.store.runs[0].outcome.status, "free");
  assert.equal((await usageSummary(r.store, ROOM_LIMITS, "ann", r.clock.now)).used, 0);
});

test("analyze: when the site turns the server away, that is said even if the person's browser had read the page", async () => {
  const r = rig();
  // A page pasted as text only (no photos came through), and a link the server is blocked on.
  const res = await r.analyze({ listingUrl: READ_LISTING.url, listing: READ_LISTING });
  assert.equal(res.status, 400);
  assert.equal(res.body.blocked, true);
  assert.match(res.body.error, /zillow\.com would not let us read the page for 13013 224th St E/);
  // What the browser read is not lost with it.
  assert.equal(res.body.listing.description?.text, READ_LISTING.description.text);
  // With no link at all there was nobody to be turned away.
  const none = await r.analyze({ listing: READ_LISTING });
  assert.equal(none.status, 400);
  assert.equal(none.body.blocked, false);
  assert.match(none.body.error, /No photos/);
});

test("analyze: a listing's reading is kept when sane and left out when not, field by field", async () => {
  const r = rig();
  const listing = {
    ...READ_LISTING,
    description: { text: "d".repeat(9_000), source: "data" },
    facts: {
      yearBuilt: { value: 3000, source: "data" },
      lotSqft: { value: "big", source: "data" },
      garage: { value: 2, source: "a hunch" },
      hoaMonthly: { value: 35, source: "text", seen: "s".repeat(500) },
      favoriteColor: { value: "blue", source: "text" },
      status: { value: "x".repeat(500), source: "text" },
    },
    details: [{ label: "Sewer", value: "v".repeat(500) }, { label: 7, value: "x" }, "nonsense", { label: "Roof" }],
    read: { at: "not a date", via: "server" },
  };
  const res = await r.analyze({ photos: HOUSE.photos, listing });
  assert.equal(res.status, 200);
  const kept = res.body.listing;
  assert.equal(kept.description?.text.length, 6_000);
  assert.deepEqual(Object.keys(kept.facts ?? {}).sort(), ["hoaMonthly", "status"]);
  assert.equal(kept.facts?.hoaMonthly?.seen?.length, 120);
  assert.equal(String(kept.facts?.status?.value).length, 160);
  assert.deepEqual(kept.details, [{ label: "Sewer", value: "v".repeat(160) }]);
  // Only the server's own read is "server"; a caller cannot claim it.
  assert.equal(kept.read, undefined);
  // When the browser read the page is believed only if it can be so: a full timestamp from the last week, not ahead of the clock.
  const now = r.clock.now;
  const at = (claimed: unknown) => readListing({ url: "", photos: [], read: { at: claimed, via: "paste" } }, 16, now).read?.at;
  assert.equal(at("2026-11-10T09:00:00.000Z"), "2026-11-10T09:00:00.000Z");
  assert.equal(at("2026-11-10T23:00:00+14:00"), "2026-11-10T09:00:00.000Z");
  for (const claimed of ["2099-01-01T00:00:00.000Z", "2026-11-10T10:30:00.000Z", "2020-01-01T00:00:00.000Z", "2026-11-09", "1", "0", "Tue", "Jan 1 2026 garbage", "+275760-09-13T00:00:00.000Z", 5, null]) assert.equal(at(claimed), now.toISOString(), String(claimed));
  // The other ways it was read are kept when they are ways a browser reads; "server" cannot be claimed there either.
  assert.deepEqual(readListing({ url: "", photos: [], read: { at: "x", via: "paste", with: ["browser", "server", "paste", "browser", "nonsense"] } }, 16, now).read, { at: now.toISOString(), via: "paste", with: ["browser"] });
  // A description is told to be cut when it was; the two flags a reader sets are kept, and nothing else rides along.
  assert.deepEqual(readListing({ url: "", photos: [], description: { text: "d".repeat(9_000), source: "data", unsure: true, extra: "x" } }, 16, now).description, { text: "d".repeat(6_000), source: "data", cut: true, unsure: true });
  assert.deepEqual(readListing({ url: "", photos: [], facts: { yearBuilt: { value: 1987, source: "text", loose: true, extra: 1 } } }, 16, now).facts, { yearBuilt: { value: 1987, source: "text", loose: true } });
  // A price history: kept as the reader makes one, a price that is not sane as no price, nothing else riding along.
  const sent = { source: "data", events: [{ date: "2019-06-02", kind: "sold", price: 402_000 }, { date: "2026-09-14", kind: "listed", price: 569_000.4 }, { date: "2026-10-20", kind: "pending", price: null, extra: 1 }, { date: "2026-11-03", kind: "price", price: 5 }, { date: "2026-11-04", kind: "price", price: 2_000_000_000 }] };
  assert.deepEqual(readListing({ url: "", photos: [], history: sent }, 16, now).history, { source: "data", events: [{ date: "2019-06-02", kind: "sold", price: 402_000 }, { date: "2026-09-14", kind: "listed", price: 569_000 }, { date: "2026-10-20", kind: "pending", price: null }, { date: "2026-11-03", kind: "price", price: null }, { date: "2026-11-04", kind: "price", price: null }] });
  // A price a server would not take as an asking price but a page can give (over $100 million) is kept as the reader keeps it.
  assert.equal(readListing({ url: "", photos: [], history: { source: "data", events: [{ date: "2026-09-14", kind: "listed", price: 150_000_000 }] } }, 16, now).history?.events[0].price, 150_000_000);
  // One event that is not a day, a year or a kind flip knows: no history at all (a sale dropped from the middle would move the last sale back).
  for (const bad of [{ date: "2026-09-31", kind: "pending", price: null }, { date: "0001-01-01", kind: "sold", price: null }, { date: "2026-10-01", kind: "rented", price: 2_000 }, "junk"]) {
    assert.equal(readListing({ url: "", photos: [], history: { ...sent, events: [...sent.events.slice(0, 2), bad, ...sent.events.slice(2)] } }, 16, now).history, undefined, JSON.stringify(bad));
  }
  assert.equal(readListing({ url: "", photos: [], history: { ...sent, source: "guess" } }, 16, now).history, undefined);
  // Find deals' market of the home: kept when sane, its bad figures left out, none without its day.
  const market = { at: "2026-12-01", zip: "98000", daysOnMarket: 120, listingType: "Standard", areaDays: { homes: 6, median: 37 }, relisted: 2, trend: { change: -0.08, sales: 80, clear: true } };
  assert.deepEqual(readListing({ url: "", photos: [], market }, 16, now).market, market);
  assert.deepEqual(readListing({ url: "", photos: [], market: { ...market, areaDays: { homes: -1, median: 37 }, listingType: "Mansion", extra: 1 } }, 16, now).market, { ...market, areaDays: null, listingType: null });
  assert.equal(readListing({ url: "", photos: [], market: { ...market, at: "yesterday" } }, 16, now).market, undefined);
  assert.equal(readListing({ url: "", photos: [], history: { source: "text", events: [{ date: "2026-10-20", kind: "sold", price: null }, { date: "2026-09-14", kind: "listed", price: null }] } }, 16, now).history, undefined);
  assert.equal(readListing({ url: "", photos: [], history: "junk" }, 16, now).history, undefined);
  // The year was nonsense, so the record's stands, and is said to be the record's.
  assert.equal(res.body.subjectSources.yearBuilt, "record");
  // A description with no known source is not kept either.
  const unsourced = await r.analyze({ photos: HOUSE.photos, listing: { ...READ_LISTING, description: { text: "As-is.", source: "somewhere" } } });
  assert.equal(unsourced.body.listing.description, undefined);
});

test("analyze: a page pasted without a link is a listing too", async () => {
  const r = rig();
  const res = await r.analyze({ photos: HOUSE.photos, listing: { ...READ_LISTING, url: "" } });
  assert.equal(res.status, 200);
  assert.equal(res.body.listing.url, "");
  assert.equal(res.body.listing.host, "");
  assert.equal(res.body.listing.description?.text, READ_LISTING.description.text);
  assert.equal(r.store.runs[0].source, null);
});

test("analyze: a browser's reading that came without photos has the server read the link for them, and keeps the browser's facts", async () => {
  const photo: PhotoInput = { base64: JPEG, mediaType: "image/jpeg" };
  const r = rig({
    fetchListing: async (url) => ({ url, host: "zillow.com", fetched: true, price: 555_000, beds: 9, photos: ["https://photos.example.com/p/1.jpg"], facts: { taxAnnual: { value: 5_432, source: "meta" } }, read: { at: "2026-11-24T20:01:00.000Z", via: "server" } }),
    fetchPhotos: async (urls) => ({ photos: urls.map(() => photo), failed: [] }),
  });
  const res = await r.analyze({ listingUrl: READ_LISTING.url, listing: READ_LISTING });
  assert.equal(res.status, 200);
  assert.deepEqual(r.seen.listings, [READ_LISTING.url]);
  assert.deepEqual(r.seen.photoFetches, [["https://photos.example.com/p/1.jpg"]]);
  const kept = res.body.listing;
  assert.equal(kept.description?.text, READ_LISTING.description.text);
  // The page the person's browser read said 4 bedrooms and $549,000; the server's read said otherwise and loses.
  assert.deepEqual([kept.beds, kept.price], [4, 549_000]);
  assert.equal(kept.facts?.taxAnnual?.value, 5_432);
  // Both ways it was read are said: the page the person pasted, and the server for what that lacked.
  assert.deepEqual(kept.read, { ...READ_LISTING.read, with: ["server"] });
  assert.deepEqual(kept.photos, ["https://photos.example.com/p/1.jpg"]);
  // The line a person reads and the fact beside it are one reading: never the browser's number in one and the server's in the other.
  const factsOnly = await r.analyze({ listingUrl: READ_LISTING.url, listing: { url: READ_LISTING.url, fetched: true, photos: [], facts: { beds: { value: 4, source: "data" }, price: { value: 549_000, source: "data" } } } });
  assert.deepEqual([factsOnly.body.listing.beds, factsOnly.body.listing.facts?.beds?.value, factsOnly.body.listing.price], [4, 4, 549_000]);
  assert.equal(factsOnly.body.report.subject.beds, 4);
});

test("analyze: a photo link that is not a link is left out, not thrown back; one with a space in it is still a link", async () => {
  const r = rig();
  // Collected off a page by a parser: one has a space in it, one is not a link at all, one is longer than any link.
  const res = await r.analyze({ ...HOUSE, photos: [...HOUSE.photos, { url: "https://cdn.example.com/Front Porch.jpg" }, { url: "javascript:alert(1)" }, { url: `https://cdn.example.com/${"a".repeat(3_000)}.jpg` }] });
  assert.equal(res.status, 200);
  assert.deepEqual(r.seen.photoFetches, [["https://cdn.example.com/Front%20Porch.jpg"]]);
  // The same for a listing the browser read: a space in its own link does not stop the analysis.
  const spaced = await r.analyze({ ...HOUSE, listing: { url: "https://www.zillow.com/homedetails/1 Main St-Graham-WA-98338/1_zpid/", fetched: true, photos: ["https://cdn.example.com/a b.jpg", "ftp://cdn.example.com/c.jpg"] } });
  assert.equal(spaced.status, 200);
  assert.deepEqual(spaced.body.listing.photos, ["https://cdn.example.com/a%20b.jpg"]);
  // With nothing else to look at, it is simply an analysis with no photos.
  const none = await r.analyze({ deal: HOUSE.deal, photos: [{ url: "javascript:alert(1)" }] });
  assert.equal(none.status, 400);
  assert.match(none.body.error, /No photos/);
});

test("a listing's lists are cut to a listing's size before anything looks at their entries", () => {
  // Building two lists of a million entries takes longer than reading them should: only the reading is timed.
  const sent = { url: "", photos: Array.from({ length: 1_000_000 }, (_, i) => `https://a.example/p ${i}.jpg`), details: Array.from({ length: 1_000_000 }, (_, i) => ({ label: "Sewer", value: `b${i}` })) };
  const started = process.hrtime.bigint();
  const big = readListing(sent, 16);
  assert.ok(Number(process.hrtime.bigint() - started) / 1e6 < 250);
  assert.equal(big.photos.length, 16);
  assert.equal(big.details?.length, 40);
  // Names every object has are not facts, whatever is sent under them.
  const odd = readListing(JSON.parse('{"url":"","photos":[],"facts":{"__proto__":{"value":1987,"source":"data"},"constructor":{"value":1,"source":"data"},"toString":{"value":2,"source":"data"}}}'), 16);
  assert.equal(odd.facts, undefined);
  assert.equal(({} as Record<string, unknown>).value, undefined);
  // Detail lines keep flip's own labels, written flip's way; a caller's own headings, and characters that are not text, are not kept.
  const lines = readListing({ url: "", photos: [], details: [{ label: "sewer:", value: "Septic\u0000 Tank\u202e" }, { label: "__proto__", value: "x" }, { label: "<b>My heading</b>", value: "y" }] }, 16);
  assert.deepEqual(lines.details, [{ label: "Sewer", value: "Septic Tank" }]);
});

test("analyze: photos are added until the AI's request would be too large; the rest are left out and counted", async () => {
  const r = rig();
  const big = JPEG.slice(0, 24) + "A".repeat(6_000_000 - 24);
  const res = await r.analyze({ deal: HOUSE.deal, photos: Array.from({ length: 5 }, () => ({ base64: big, mediaType: "image/jpeg" })) });
  assert.equal(res.status, 200);
  assert.equal(r.seen.ai[0].length, 4);
  assert.deepEqual(res.body.photosUsed, { uploaded: 4, fromListing: 0, failed: 0, leftOut: 1 });
});

test("analyze: where each photo read came from, in the reading's own numbering, with uploads, failures and size-skips mixed", async () => {
  const KEY = "k".repeat(64);
  // Upload n carries its number in its bytes; a fetched photo carries its address. Uploads 1-3 and 4 are large: the
  // first three fit with the small ones, upload 4 would not (it is left out), upload 5 still fits after it.
  const up = (n: number, size: number) => ({ base64: `${JPEG.slice(0, 24)}UP${n}x${"A".repeat(size)}`, mediaType: "image/jpeg" });
  const uploads = [up(0, 10), up(1, 6_000_000), up(2, 6_000_000), up(3, 6_000_000), up(4, 6_100_000), up(5, 10)];
  const PAGE = ["https://photos.example/l1.jpg", "https://photos.example/l2.jpg", "https://photos.example/l3.jpg"];
  const LINK = "https://mine.example/p1.jpg";
  const r = rig({
    fetchListing: async (url) => ({ url, host: "listing.example", fetched: true, address: "1 Test St, Seattle, WA 98101", price: 640_000, photos: PAGE }),
    // The page's second photo cannot be fetched.
    fetchPhotos: async (urls) => ({ photos: urls.filter((u) => u !== PAGE[1]).map((u) => ({ base64: `remote:${u}`, mediaType: "image/jpeg" as const })), failed: [PAGE[1]] }),
    photoKey: async () => KEY,
  });
  const res = await r.analyze({ listingUrl: "https://listing.example/homedetails/1-Test-St-Seattle-WA-98101/1_zpid/", photos: [...uploads, { url: LINK }], deal: HOUSE.deal });
  assert.equal(res.status, 200, JSON.stringify(res.body.error));
  const sent = r.seen.ai[0].map((p) => ("base64" in p ? p.base64 : ""));
  // Photo k + 1 of the reading is photoSources[k]: uploads 0, 1, 2, 3, 5 (4 left out for its size), then the page's
  // first and third photos (its second failed), then the person's photo link.
  assert.deepEqual(res.body.photoSources.map((s) => (s.from === "upload" ? `upload ${s.n}` : `${s.from} ${s.url}`)), ["upload 0", "upload 1", "upload 2", "upload 3", "upload 5", `listing ${PAGE[0]}`, `listing ${PAGE[2]}`, `link ${LINK}`]);
  assert.equal(sent.length, res.body.photoSources.length);
  res.body.photoSources.forEach((s, k) => {
    if (s.from === "upload") assert.ok(sent[k].includes(`UP${s.n}x`), `photo ${k + 1} should be upload ${s.n}`);
    else assert.equal(sent[k], `remote:${s.url}`, `photo ${k + 1} should be ${s.url}`);
  });
  // Each photo at an address is signed for this person and that address; uploads are not.
  for (const s of res.body.photoSources) {
    if (s.from === "upload") assert.equal("sig" in s, false);
    else assert.equal(s.sig, signPhotoUrl(KEY, "ann", s.url));
  }
  assert.deepEqual(res.body.photosUsed, { uploaded: 5, fromListing: 3, failed: 1, leftOut: 1 });
});

test("analyze: without the key the photos go unsigned, and the analysis is not failed for it", async () => {
  const PAGE = ["https://photos.example/l1.jpg"];
  const opts = (photoKey?: AnalyzeDeps["photoKey"]) =>
    rig({
      fetchListing: async (url) => ({ url, host: "listing.example", fetched: true, address: "1 Test St, Seattle, WA 98101", price: 640_000, photos: PAGE }),
      fetchPhotos: async (urls) => ({ photos: urls.map(() => ({ base64: JPEG, mediaType: "image/jpeg" as const })), failed: [] }),
      photoKey,
    });
  const body = { listingUrl: "https://listing.example/homedetails/1-Test-St-Seattle-WA-98101/1_zpid/", deal: HOUSE.deal };
  for (const r of [opts(), opts(async () => { throw new Error("db down"); })]) {
    const res = await r.analyze(body);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.photoSources, [{ from: "listing", url: PAGE[0] }]);
  }
  // A fetcher that does not keep its word (fewer photos than asked, none said to have failed): no address is claimed.
  const odd = rig({
    fetchListing: async (url) => ({ url, host: "listing.example", fetched: true, address: "1 Test St, Seattle, WA 98101", price: 640_000, photos: ["https://photos.example/a.jpg", "https://photos.example/b.jpg"] }),
    fetchPhotos: async () => ({ photos: [{ base64: JPEG, mediaType: "image/jpeg" as const }], failed: [] }),
    photoKey: async () => "k".repeat(64),
  });
  const res = await odd.analyze(body);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.photoSources, [{ from: "link", url: "" }]);
});

test("uploads: the file decides its type, not its label", () => {
  assert.deepEqual(readPhotos([{ base64: PNG, mediaType: "image/jpeg" }]), [{ base64: PNG, mediaType: "image/png" }]);
  assert.deepEqual(readPhotos([{ url: " https://photos.example.com/1.jpg " }, { url: "not a link" }, { url: "file:///etc/passwd" }, { url: 7 }]), [{ url: "https://photos.example.com/1.jpg" }]);
  assert.deepEqual(readPhotos(undefined), []);
  assert.throws(() => readPhotos(Array.from({ length: 61 }, () => ({ url: "https://photos.example.com/1.jpg" }))), InputError);
  assert.throws(() => readPhotos([{ base64: "A".repeat(6_200_001), mediaType: "image/jpeg" }]), /Photo 1 is too large/);
  assert.throws(() => readPhotos([{ base64: `${JPEG}<script>`, mediaType: "image/jpeg" }]), /Photo 1 could not be read/);
});

test("photo reading: numbers the model returns are held to what they mean", () => {
  const messy: PhotoAssessment = { ...ASSESSMENT, rooms: [{ ...ASSESSMENT.rooms[0], condition: 9, photoIndexes: [0, 1, 1, 2, 7, -3] }, { ...ASSESSMENT.rooms[0], condition: 0, photoIndexes: [] }] };
  const tidy = tidyAssessment(messy, 2);
  assert.equal(tidy.rooms[0].condition, 5);
  assert.deepEqual(tidy.rooms[0].photoIndexes, [1, 2]);
  assert.equal(tidy.rooms[1].condition, 1);
});

test("evaluate: signed-out is 401; the asking price is required and must be a number", async () => {
  assert.equal((await rig({ userId: null }).evaluate({ address: "x", deal: { askingPrice: 1 } })).status, 401);
  const r = rig();
  for (const [body, message] of [
    [{ address: "demo" }, /Enter the asking price/],
    [{ address: "demo", deal: { askingPrice: null } }, /Asking price must be a number/],
    [{ address: "demo", deal: { askingPrice: 700_000, holdingMonths: "six" } }, /Hold \(months\) must be a number/],
    [{ address: "demo", deal: { askingPrice: 700_000, targetProfit: -1 } }, /Target profit cannot be below 0/],
    [{ subject: { id: "s" }, deal: { askingPrice: 700_000 } }, /Latitude must be a number/],
    [{ address: "demo", sales: "all of them", deal: { askingPrice: 700_000 } }, /`sales` must be a list/],
  ] as [unknown, RegExp][]) {
    const res = await r.evaluate(body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.match(res.body.error, message);
  }
  assert.equal(r.store.runs.length, 0);
});

test("evaluate: runs the numbers, says they are a demo, and keeps the loan defaults a caller did not send", async () => {
  const r = rig();
  const res = await r.evaluate({ address: "demo", deal: { askingPrice: 700_000, financing: { rate: 0.09 } } });
  assert.equal(res.status, 200);
  assert.equal(res.body.demo, true);
  assert.match(res.body.warning, /^Demo numbers\./);
  // A lone rate used to wipe out loan-to-cost and points, and the financing cost with them.
  assert.ok(Number.isFinite(res.body.report.deal.financingCost) && res.body.report.deal.financingCost > 0);
  assert.ok(Number.isFinite(res.body.report.deal.maxAllowableOffer));
  assert.deepEqual(r.store.runs.map((x) => [x.kind, x.outcome.status]), [["quick", "ok"]]);
});

test("evaluate: Quick numbers' typed months, rate and target travel back as the deal's terms (Deal Studio opens on them)", async () => {
  const r = rig();
  const res = await r.evaluate({ address: "demo", deal: { askingPrice: 700_000, rehab: 60_000, holdingMonths: 9, targetProfit: 40_000, financing: { rate: 0.095 } } });
  assert.equal(res.status, 200);
  const t = res.body.report.deal.terms!;
  assert.ok(t);
  assert.equal(t.rehab, 60_000);
  assert.equal(t.holdingMonths, 9);
  assert.equal(t.targetProfit, 40_000);
  assert.deepEqual(t.financing, { ...DEFAULT_DEAL_TERMS.financing, rate: 0.095 });
  assert.equal(studioBase(res.body.report).editable, true);
});

test("evaluate: facts and sales the caller brings are not called a demo", async () => {
  const r = rig();
  const market = demoProviders();
  const subject = await market.parcels.lookup("demo");
  const sales = await market.sales.salesNear(subject!, 2.5, 18, "2026-11-10");
  const res = await r.evaluate({ subject, sales, deal: { askingPrice: 700_000 } });
  assert.equal(res.status, 200);
  assert.equal(res.body.demo, false);
  assert.equal(res.body.provider, "caller");
  assert.equal(res.body.warning, undefined);
  // Their facts with our (made-up) sales is still a demo.
  assert.equal((await r.evaluate({ subject, deal: { askingPrice: 700_000 } })).body.demo, true);
});

test("evaluate: a caller's own sales are held to the rule a result on real sold prices is: three of them are never a GO", async () => {
  const r = rig();
  const market = demoProviders();
  const subject = await market.parcels.lookup("demo");
  const all = await market.sales.salesNear(subject!, 2.5, 18, "2026-11-10");
  // Every sale the demo gives near the house: solid, and the numbers' own verdict at a low price.
  const many = await r.evaluate({ subject, sales: all, deal: { askingPrice: 300_000 } });
  assert.equal(many.status, 200);
  assert.notEqual(many.body.report.arv.confidence, "LOW");
  assert.equal(many.body.report.deal.verdict, "GO");
  // Only the three nearest: Low. Worked from the low end of the range, and CHECK THE COMPS where the numbers work.
  const three = many.body.report.arv.comps.slice(0, 3).map((c: { sale: { id: string } }) => c.sale.id);
  const few = await r.evaluate({ subject, sales: all.filter((s) => three.includes(s.id)), deal: { askingPrice: 300_000 } });
  const { arv, deal } = few.body.report;
  assert.deepEqual([few.status, few.body.provider, arv.confidence], [200, "caller", "LOW"]);
  assert.notEqual(deal.verdict, "GO");
  assert.equal(deal.verdict, "CHECK THE COMPS");
  assert.ok(deal.arv <= arv.low + 0.5, `resale ${deal.arv}, low end ${arv.low}`);
});

test("evaluate: the numbers cost nothing, so a database that is down does not stop them", async () => {
  const r = rig({ usage: BROKEN_STORE });
  const res = await r.evaluate({ address: "demo", deal: { askingPrice: 700_000 } });
  assert.equal(res.status, 200);
  assert.ok(Number.isFinite(res.body.report.deal.profit));
});

test("evaluate: has its own rate limit and leaves the monthly allowance alone", async () => {
  const r = rig({ limits: { quickPerWindow: 2, monthlyAnalyses: 1 } });
  const body = { address: "demo", deal: { askingPrice: 700_000 } };
  assert.equal((await r.evaluate(body)).status, 200);
  assert.equal((await r.evaluate(body)).status, 200);
  const third = await r.evaluate(body);
  assert.equal(third.status, 429);
  assert.equal(third.body.limit, "window");
  assert.equal((await r.analyze(HOUSE)).status, 200);
});

// ── real sold prices (RentCast connected) ───────────────────────────────────

/** RentCast as connected, answering from a stand-in that holds these records (lib/data/rentcast-fixtures.mts). */
function withRentcast(records: Record<string, unknown>[], budget: Partial<DataBudget> = {}, more: Parameters<typeof rig>[0] = {}) {
  const api = fakeRentcast(records);
  const r = rig({ rentcast: { key: "test-key", baseUrl: "https://api.test/v1", budget: { requests: 45, perPerson: 30, windowDays: 31, ...budget } }, rentcastFetch: api.fetch, ...more });
  return { ...r, api };
}

/** A listing page a person pasted for the house the fixtures are about. */
const PASTED = { url: "", fetched: true, address: SUBJECT_ADDRESS, price: 250_000, beds: 3, baths: 2, sqft: 1_800, photos: [] as string[] };

test("analyze with real sold prices: the result says it is an estimate, names where its numbers came from, and is a GO where the numbers work and the comparable sales are solid", async () => {
  const r = withRentcast([subjectRecord(), ...soldHomes(40)]);
  const res = await r.analyze({ listing: PASTED, photos: HOUSE.photos });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.provider, res.body.demo, res.body.untested, res.body.fallback], ["rentcast", false, true, undefined]);
  // What it rests on, and what weak comparable sales would change; nothing of an accuracy test or a GO withheld.
  assert.match(res.body.warning, /^An estimate from real sold prices near this house\. /);
  assert.match(res.body.warning, /The result says how solid its own comparable sales are \(its confidence\)/);
  assert.doesNotMatch(res.body.warning, /is a GO|accuracy test|in this area yet/);

  // At $250,000 against half-million-dollar sales the deal math says GO, and the comparable sales are solid (Medium:
  // public records never say what condition a home sold in, so never High). The GO is given (2026-11-30).
  const { deal, arv, subject } = res.body.report;
  assert.deepEqual([arv.confidence, deal.verdict, deal.withheld, deal.careful], ["MEDIUM", "GO", undefined, undefined]);
  assert.ok(deal.profit > DEFAULT_TARGET && deal.worstCaseProfit > 0);
  assert.match(res.body.report.narrative[0], /^VERDICT: GO\./);

  // Built on the real record and real sales: addresses a reader can look up, no made-up condition, no made-up time drift.
  assert.equal(arv.conditionKnown, false);
  assert.ok(arv.comps.length >= 5 && arv.comps.every((c) => /Sample St, Fixture Falls, WA 98000$/.test(c.sale.address ?? "") && c.sale.condition === "unknown" && c.timeAdjustedPrice === c.sale.price));
  assert.ok(arv.point > 480_000 && arv.point < 560_000, `ARV ${arv.point}`);
  assert.deepEqual([subject.yearBuilt, subject.lotSqft, subject.garage, subject.submarket], [1984, 7_200, null, "98000"]);
  assert.deepEqual(res.body.subjectSources, { sqft: "listing", lotSqft: "record", beds: "listing", baths: "listing", yearBuilt: "record", garage: "record" });
  assert.equal(res.body.data.name, "RentCast");
  assert.equal(res.body.data.record.address, SUBJECT_ADDRESS);
  assert.deepEqual([res.body.data.search.radiusMiles, res.body.data.search.found], [1, 40]);
  // Nothing of an owner travels to the browser.
  assert.doesNotMatch(JSON.stringify(res.body), /Madeup|PO Box|mailing/i);

  // The AI is told the real year built now; it was never told the demo's.
  assert.deepEqual([r.seen.told[0].address, r.seen.told[0].yearBuilt, r.seen.told[0].submarket], [SUBJECT_ADDRESS, 1984, "98000"]);
  // Two paid requests, charged to the person who asked; the run itself counted once against their month.
  assert.deepEqual(r.data.requests.map((q) => [q.kind, q.userId, q.outcome.status]), [["property", "ann", "billed"], ["sales", "ann", "billed"]]);
  assert.equal(res.body.usage.used, 1);
});

test("analyze with real sold prices: a deal the numbers do not carry keeps its own verdict", async () => {
  const r = withRentcast([subjectRecord(), ...soldHomes(40)]);
  const res = await r.analyze({ listing: { ...PASTED, price: 640_000 }, photos: HOUSE.photos });
  assert.equal(res.body.report.deal.verdict, "PASS");
  assert.equal(res.body.report.deal.withheld, undefined);
  assert.equal(res.body.untested, true);
});

test("analyze: what can end a run for free is checked before a paid data request is made", async () => {
  const r = withRentcast([subjectRecord(), ...soldHomes(40)]);
  const noPrice = await r.analyze({ listing: { ...PASTED, price: undefined }, photos: HOUSE.photos });
  assert.equal(noPrice.status, 400);
  assert.match(noPrice.body.error, /Enter the asking price/);
  const noPhotos = await r.analyze({ listing: PASTED });
  assert.equal(noPhotos.status, 400);
  assert.equal(r.seen.houses.length, 0);
  assert.equal(r.api.calls.length, 0);
  assert.equal(r.data.requests.length, 0);
});

test("analyze: when real sold prices cannot be had for a house, nothing is made up: the photo reading and the renovation's cost, the reason, and no value", async () => {
  const r = withRentcast([subjectRecord(), ...soldHomes(40)], { requests: 2 });
  // An address the records do not have.
  const unknown = await r.analyze({ listing: { ...PASTED, address: "9 Nowhere Rd, Fixture Falls, WA 98000" }, photos: HOUSE.photos });
  assert.equal(unknown.status, 200);
  assert.deepEqual([unknown.body.provider, unknown.body.demo, unknown.body.untested, unknown.body.noSales, unknown.body.fallback.code, unknown.body.data], ["none", false, false, true, "not-found", undefined]);
  // Why, first; then what is shown, that nothing is made up, and that the run counted.
  assert.match(unknown.body.warning, /^The public records RenoFlip reads \(through RentCast\) have no property at 9 Nowhere Rd, Fixture Falls, WA 98000\. Check the address on the listing; a home in a building needs its unit number\. No sold prices could be found for this house, so RenoFlip has not estimated its resale value, and nothing here is made up in their place\./);
  assert.match(unknown.body.warning, /This run counted as a full analysis: the photos were read\.$/);
  assert.doesNotMatch(unknown.body.warning, /demo/i);
  // No report: no resale value, no offer, no profit, no verdict, no sold home of any kind.
  assert.equal(unknown.body.report, undefined);
  const body = JSON.stringify(unknown.body);
  assert.doesNotMatch(body, /"arv"|"verdict"|"maxAllowableOffer"|"comps"|synthetic|DEMO|Demo numbers/);
  // What is real: the photo reading, and the renovation priced from it at the listing's own size.
  const base = unknown.body.base as NoSalesBase;
  assert.deepEqual([base.askingPrice, base.subject.sqft, base.subject.condition, base.subject.submarket], [PASTED.price, PASTED.sqft, ASSESSMENT.overallCondition, "98000"]);
  assert.equal(base.terms.rehab, unknown.body.plan.rehab.likely);
  assert.ok(base.terms.rehab > 0);
  assert.ok(unknown.body.plan.items.every((i) => i.valueAdded === 0), "no line is said to add anything to a resale nobody estimated");
  assert.equal(unknown.body.assessment.overallCondition, ASSESSMENT.overallCondition);
  assert.match(base.narrative[1], /^Renovation: \$[\d,]+ likely \(\$[\d,]+ to \$[\d,]+\), priced from what the photos show each part needs, at typical Seattle–Tacoma prices from RenoFlip's price list, not a quote for the house\./);
  // The photos were read, so the run counts (and the person is told).
  assert.deepEqual(r.store.runs.map((x) => x.outcome.status), ["ok"]);
  // The AI was told nothing the listing did not say: there is no made-up record to leak a year or a neighbourhood from.
  assert.equal(r.seen.told[0].yearBuilt, undefined);

  // The person's own resale value finishes the math, with the engine's own function; it is never a GO.
  const worked = ownResaleReport(base, 520_000);
  assert.deepEqual([worked.deal.arv, worked.deal.resaleBasis, worked.arv.comps.length], [520_000, "own", 0]);
  assert.notEqual(worked.deal.verdict, "GO");

  // No address at all (photos dragged in, a price typed): no size either, so nothing can be priced. It ends free, before the AI.
  const bare = await r.analyze(HOUSE);
  assert.equal(bare.status, 422);
  assert.match(bare.body.error, /^No address came with this listing, so real sold prices could not be looked up\. .+The listing does not give the living area either, so the renovation could not be priced\. .+The photos were not read, and this run uses no analysis\.$/);
  assert.equal(r.seen.ai.length, 1, "the photos of the house without a size were not read");
  assert.equal(r.store.runs[1].outcome.status, "free");

  // The budget: one house goes through on it, the next finds it used up.
  assert.equal((await r.analyze({ listing: PASTED, photos: HOUSE.photos })).body.demo, false);
  const late = await r.analyze({ listing: { ...PASTED, address: "101 Sample St, Fixture Falls, WA 98000" }, photos: HOUSE.photos });
  assert.deepEqual([late.status, late.body.demo, late.body.noSales, late.body.provider, late.body.fallback.code], [200, false, true, "none", "budget"]);
  assert.match(late.body.warning, /^RenoFlip's real sold-price lookups are used up for now; more open up on December 11\. No sold prices could be found for this house/);
  assert.equal(late.body.report, undefined);
  assert.equal(r.data.requests.filter((q) => q.outcome.status !== "free").length, 2, "nothing was spent past the budget");
});

test("a deployment with no data provider is a demo, as before: made-up sales, marked so, and never called anything else", async () => {
  const r = rig();
  const res = await r.analyze(HOUSE);
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.provider, res.body.demo, res.body.untested, res.body.noSales, res.body.fallback], ["synthetic", true, false, undefined, undefined]);
  assert.match(res.body.warning, /^Demo numbers\./);
  assert.ok(res.body.report.arv.comps.length > 0);
});

test("analyze with real sold prices: a thin comp set is CHECK THE COMPS; a house nothing can be compared with gets no value, the photo reading and its cost", async () => {
  // Two sold homes are a value of sorts: given, marked low-confidence, worked from the low end of its range, and where
  // the numbers still work the verdict is CHECK THE COMPS, never GO.
  const few = withRentcast([subjectRecord(), ...soldHomes(2)]);
  const thin = await few.analyze({ listing: PASTED, photos: HOUSE.photos });
  assert.equal(thin.status, 200);
  const weak = thin.body.report;
  assert.deepEqual([weak.arv.comps.length, weak.arv.confidence, weak.deal.verdict], [2, "LOW", "CHECK THE COMPS"]);
  assert.deepEqual(weak.deal.withheld?.map((w) => w.code), ["LOW_CONFIDENCE"]);
  assert.match(weak.deal.decidingFactor, /Check the comps before you offer: there are only 2 comparable sales\.$/);
  assert.ok(weak.riskFlags.some((f) => f.code === "LOW_CONFIDENCE"));
  // Never the middle of the range: the resale the offer rests on is the range's low end.
  assert.ok(weak.deal.arv <= weak.arv.low + 0.5, `resale ${weak.deal.arv}, low end ${weak.arv.low}, middle ${weak.arv.point}`);
  if (weak.arv.low < weak.arv.point - 0.5) assert.deepEqual(weak.deal.careful, { low: weak.arv.low, middle: weak.arv.point, high: weak.arv.high });

  // None at all is no value: a house no sold prices can be had for (2026-11-30). The reason first, how far the search
  // went; then the photo reading, the renovation's cost and the field for the person's resale value. Nothing made up.
  const r = withRentcast([subjectRecord()]);
  const res = await r.analyze({ listing: PASTED, photos: HOUSE.photos });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.provider, res.body.demo, res.body.noSales, res.body.fallback?.code, res.body.report], ["none", false, true, "no-comparable", undefined]);
  assert.equal(res.body.fallback.message, "No sold home that can be compared with this one was found in the public records as read on November 10: none of similar size within 5 miles in the last 24 months.");
  assert.match(res.body.warning, /^No sold home that can be compared with this one was found .+ This run counted as a full analysis: the photos were read\.$/);
  // The record's own facts are kept for the house; the photos were read, and the run counts.
  assert.deepEqual([res.body.base.subject.yearBuilt, res.body.base.subject.lotSqft], [1984, 7_200]);
  assert.ok(res.body.plan.rehab.likely > 0 && res.body.base.terms.rehab === res.body.plan.rehab.likely);
  assert.equal(r.seen.ai.length, 1);
  assert.deepEqual(r.store.runs.map((x) => x.outcome.status), ["ok"]);
});

test("analyze: a free run with no sold prices keeps its report the way the page saves one: the base and why, never a report", async () => {
  const kept: Record<string, unknown>[] = [];
  const r = withRentcast([subjectRecord()], {}, { limits: NO_PLAN, keepFree: async (_userId, payload) => (kept.push(payload as unknown as Record<string, unknown>), { ok: true, id: "deal_free_own" }) });
  const res = await r.analyze({ listing: PASTED, photos: HOUSE.photos });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.noSales, res.body.saved], [true, { dealId: "deal_free_own" }]);
  // As components/report/own-result.tsx sends it: provider "none", the reason and the base, and no report.
  const p = kept[0] as { provider: string; report?: unknown; noSales: { why: { code: string; message: string } | null; base: unknown } };
  assert.equal(p.provider, "none");
  assert.equal(p.report, undefined);
  assert.deepEqual(p.noSales.why, { code: "no-comparable", message: res.body.fallback.message });
  assert.deepEqual(p.noSales.base, res.body.base);
});

test("analyze with real sold prices: where the record says land or a multi-family property and the listing says a single home, the listing is gone by and the difference said", async () => {
  // The record of a lot (a house built since, the record not yet updated), and forty sold homes around it.
  const lot = { ...subjectRecord(), propertyType: "Land", squareFootage: undefined, bedrooms: undefined, bathrooms: undefined };
  const listed = { ...PASTED, facts: { propertyType: { value: "Single Family Residence", source: "data" } } };
  const r = withRentcast([lot, ...soldHomes(40)]);
  const res = await r.analyze({ listing: listed, photos: HOUSE.photos });
  assert.equal(res.status, 200, JSON.stringify(res.body).slice(0, 400));
  assert.deepEqual([res.body.provider, res.body.noSales, res.body.fallback?.message], ["rentcast", undefined, undefined]);
  const flag = res.body.report.riskFlags.find((f: { code: string }) => f.code === "RECORD_TYPE_DIFFERS");
  assert.equal(flag?.message, "Public records list this address as land; the listing says single family residence. This analysis goes by the listing.");
  assert.equal(r.seen.ai.length, 1);
  // A listing that says it is a duplex: not a single home. It ends before the photos, free.
  const duplex = withRentcast([{ ...subjectRecord(), propertyType: "Multi-Family" }, ...soldHomes(40)]);
  const two = await duplex.analyze({ listing: { ...PASTED, facts: { propertyType: { value: "Duplex", source: "data" } } }, photos: HOUSE.photos });
  assert.equal(two.status, 422);
  assert.match(two.body.error, /as a multi-family property, and RenoFlip values single homes only\. The photos were not read/);
  // An apartment building on record: say to include the unit number.
  const building = withRentcast([{ ...subjectRecord(), propertyType: "Apartment" }, ...soldHomes(40)]);
  const flat = await building.analyze({ listing: PASTED, photos: HOUSE.photos });
  assert.equal(flat.status, 422);
  assert.match(flat.body.error, /as an apartment building, and RenoFlip values single homes only\. If the home is one unit in it, include the unit number in the address\. The photos were not read/);
  const unit = withRentcast([{ ...subjectRecord(), propertyType: "Apartment" }, ...soldHomes(40)]);
  const condo = await unit.analyze({ listing: { ...PASTED, facts: { propertyType: { value: "Condo", source: "data" } } }, photos: HOUSE.photos });
  // (The sold homes around are single homes, not condos: none to compare with, so it is a result with no sold prices,
  // and the line is said there too.)
  assert.deepEqual([condo.status, condo.body.noSales], [200, true]);
  assert.match(condo.body.base.riskFlags.find((f: { code: string }) => f.code === "RECORD_TYPE_DIFFERS")?.message ?? "", /as an apartment building; the listing says condo\. This analysis goes by the listing\. If the home is one unit in it, include the unit number in the address so the unit's own record is read\.$/);
});

test("analyze with real sold prices: land or a multi-family property ends before the photos, free, and says why", async () => {
  const r = withRentcast([{ ...subjectRecord(), propertyType: "Land", squareFootage: undefined, bedrooms: undefined, bathrooms: undefined }]);
  const res = await r.analyze({ listing: PASTED, photos: HOUSE.photos });
  assert.equal(res.status, 422);
  assert.match(res.body.error, /^Public records list .+ as land, and RenoFlip values single homes only\. The photos were not read, and this run uses no analysis\.$/);
  assert.equal(r.seen.ai.length, 0);
  assert.deepEqual(r.store.runs.map((x) => x.outcome.status), ["free"]);
});

test("analyze with real sold prices: what the person is told matches how far the search really went", async () => {
  // Sold homes by the hundred, none of which can be compared with a house the caller says has thirty bedrooms:
  // the search stops at what one house may cost, two and a half miles out, and says so. It does not say "5 miles",
  // and it does not say that none of similar size sold: hundreds did, and that is what the person is told.
  const dense = withRentcast([subjectRecord(), ...soldHomes(700, { fromMiles: 0, withinMiles: 1 })]);
  const cut = await dense.analyze({ listing: PASTED, photos: HOUSE.photos, subject: { beds: 30, baths: 30 } });
  assert.deepEqual([cut.status, cut.body.noSales, cut.body.fallback?.code], [200, true, "no-comparable"]);
  assert.match(cut.body.fallback.message, /^No sold home that can be compared with this one was found in the public records as read on November 10: \d{3} of similar size sold within 2\.5 miles in the last 18 months \(and more than could be read\), but none is close enough to this house, once what differs between them is counted, to price it from, and the search could not be taken further this time\.$/);
  assert.doesNotMatch(cut.body.fallback.message, /none of similar size/);
  assert.equal(dense.data.requests.filter((q) => q.outcome.status !== "free").length, 5, "one house, five requests at the most");
  assert.equal(dense.seen.ai.length, 1, "the photos were read: they are what this result is");

  // Thirty homes with this house's own rooms, lot and year, each two thirds of its size and under half its price:
  // what leaves them out is the adjustment for size. No reason is given that is not known to be the reason.
  const smaller = withRentcast([subjectRecord(), ...soldHomes(30, { made: { squareFootage: 1_300, soldFor: 200_000 } })]);
  const sized = await smaller.analyze({ listing: PASTED, photos: HOUSE.photos });
  assert.deepEqual([sized.status, sized.body.noSales], [200, true]);
  assert.match(sized.body.fallback.message, /: 30 of similar size sold within 5 miles in the last 24 months, but none is close enough to this house, once what differs between them is counted, to price it from\.$/);
  assert.doesNotMatch(sized.body.fallback.message, /rooms|lot and age/);

  // Six homes sold around it and the records give the day and no price: that is said, not that none sold.
  const unpriced = withRentcast([subjectRecord(), ...soldHomes(6, { made: { soldFor: 0 } })]);
  const noPrice = await unpriced.analyze({ listing: PASTED, photos: HOUSE.photos });
  assert.deepEqual([noPrice.status, noPrice.body.noSales], [200, true]);
  assert.equal(noPrice.body.fallback.message, "No sold home that can be compared with this one was found in the public records as read on November 10: 6 of similar size sold within 5 miles in the last 24 months, and none of them has a sale price on record that can be used.");

  // The engine is handed how far the search went, and widens no further and no less. A house in the country, whose
  // sold homes are two to four and a half miles out and up to two years back, is valued from them (the demo's own
  // four steps stop at two and a half miles and would find too few); one whose search the budget cut short at two
  // and a half miles is never said to have comps "within 5 miles".
  const far = [subjectRecord(), ...soldHomes(2), ...soldHomes(20, { start: 100, fromMiles: 2, withinMiles: 4.5, withinDays: 700, fromDays: 200 })];
  const country = await withRentcast(far).analyze({ listing: PASTED, photos: HOUSE.photos });
  assert.equal(country.status, 200);
  assert.deepEqual([country.body.report.arv.criteriaUsed.radiusMiles, country.body.report.arv.criteriaUsed.months, country.body.report.arv.comps.length >= 5], [5, 24, true]);
  const shortOf = await withRentcast(far, { requests: 3 }).analyze({ listing: PASTED, photos: HOUSE.photos });
  assert.equal(shortOf.status, 200);
  assert.deepEqual([shortOf.body.data.search.radiusMiles, shortOf.body.data.search.stoppedEarly, shortOf.body.report.arv.criteriaUsed.radiusMiles], [2.5, true, 2.5]);
  assert.ok(![...shortOf.body.report.narrative, ...shortOf.body.report.riskFlags.map((f: { message: string }) => f.message)].some((line: string) => /5 miles|5 mi \//.test(line.replace(/2\.5 mi/g, ""))));
  // All three places that value the house are handed it: the check before the AI, the valuation the plan is built
  // on, and the report. With sold homes only three to four and a half miles out, any one of them left to the demo's
  // steps (which stop at two and a half miles) would find nothing to compare, and the run would end in "no comps".
  const onlyFar = await withRentcast([subjectRecord(), ...soldHomes(20, { start: 100, fromMiles: 3, withinMiles: 4.5, withinDays: 700, fromDays: 200 })]).analyze({ listing: PASTED, photos: HOUSE.photos });
  assert.equal(onlyFar.status, 200, JSON.stringify(onlyFar.body.error));
  assert.deepEqual([onlyFar.body.report.arv.criteriaUsed.radiusMiles, onlyFar.body.report.arv.comps.length >= 5, Number.isFinite(onlyFar.body.plan.totals.costLikely), onlyFar.body.report.arv.comps.every((c) => c.distanceMiles > 2.5)], [5, true, true, true]);

  // The lookups run out after the first mile found nothing to compare: the person is told the lookups ran out, and
  // gets no sold prices and nothing made up in their place. Not "nothing sold within 5 miles", and not a demo.
  const oddHomes = soldHomes(2, { made: { bedrooms: 30, bathrooms: 30 } });
  const short = withRentcast([subjectRecord(), ...oddHomes], { requests: 2 });
  const out = await short.analyze({ listing: PASTED, photos: HOUSE.photos });
  assert.deepEqual([out.status, out.body.demo, out.body.noSales, out.body.provider, out.body.fallback.code, out.body.report], [200, false, true, "none", "budget", undefined]);
  assert.match(out.body.warning, /^RenoFlip's real sold-price lookups are used up for now/);
  // The house's own record had been read before the lookups ran out: what it says of the house is kept.
  assert.deepEqual([out.body.base.subject.yearBuilt, out.body.subjectSources.yearBuilt], [subjectRecord().yearBuilt, "record"]);

  // However the house is described, a result without sold prices holds no value to be wrong about: it still says why.
  const neither = withRentcast([subjectRecord(), ...soldHomes(2)], { requests: 2 });
  const none = await neither.analyze({ listing: PASTED, photos: HOUSE.photos, subject: { beds: 30, baths: 30 } });
  assert.deepEqual([none.status, none.body.noSales, none.body.fallback.code, none.body.report], [200, true, "budget", undefined]);
  assert.match(none.body.warning, /^RenoFlip's real sold-price lookups are used up for now; more open up on December 11\. No sold prices could be found for this house/);
});

test("analyze with real sold prices: where the listing and the public record disagree, the result says so", async () => {
  const r = withRentcast([subjectRecord(), ...soldHomes(40), ...soldHomes(30, { start: 200, made: { squareFootage: 2_300 } })]);
  const res = await r.analyze({ listing: { ...PASTED, sqft: 2_340, beds: 4, baths: 2.5, facts: { yearBuilt: { value: 1990, source: "text" } } }, photos: HOUSE.photos });
  assert.equal(res.status, 200);
  // The valuation goes by the listing: it is what is for sale.
  assert.deepEqual([res.body.report.subject.sqft, res.body.report.subject.beds, res.body.report.subject.yearBuilt], [2_340, 4, 1990]);
  const flag = res.body.report.riskFlags.find((f) => f.code === "RECORD_DIFFERS");
  assert.ok(flag);
  assert.equal(flag.basis, "record");
  assert.match(flag.message, /living area 2,340 sqft on the listing, 1,800 on record; 4 bedrooms on the listing, 3 on record; built 1990 on the listing, 1984 on record\./);
  // Half a bath is how sites count, not a difference.
  assert.doesNotMatch(flag.message, /bathrooms/);
  assert.match(flag.message, /without a permit/);
});

test("recordDiffers: only real differences, only where both sides speak", () => {
  const recorded = { sqft: 1_800, lotSqft: 7_200, beds: 3, baths: 2, yearBuilt: 1984, garage: null };
  assert.deepEqual(recordDiffers(recorded, { sqft: 1_850, beds: 3, baths: 2.5, yearBuilt: 1985 }), []);
  assert.deepEqual(recordDiffers(recorded, {}), []);
  assert.deepEqual(recordDiffers({ ...recorded, sqft: null, beds: null }, { sqft: 2_400, beds: 5 }), []);
  assert.match(recordDiffers(recorded, { baths: 3 })[0].message, /3 bathrooms on the listing, 2 on record/);
  assert.match(recordDiffers(recorded, { sqft: 1_500 })[0].message, /living area 1,500 sqft on the listing, 1,800 on record/);
});

test("the numbers-only route and Quick Numbers have no way to a paid data request", async () => {
  // They are wired to the demo's house or to the person's own numbers, and nothing else. This is a tripwire for the
  // day somebody wires them to the data layer: neither takes an address, and neither is held to a monthly allowance.
  // It reads what they import, and what the module they get the demo from imports in its turn.
  const PAID = /from\s+["'][^"']*(?:house-data|rentcast|prisma-data-store|budget|address-match)(?:\.ts)?["']/;
  // One thing only may be taken from the data layer, by the two files that must know it: whether real sold prices are
  // connected at all (then nothing is run on made-up sales, 2026-11-30). That is a setting, not a request.
  const SETTING = /import \{ rentcastFromEnv \} from "@\/lib\/data\/house-data";\n/;
  for (const file of ["lib/api/evaluate.ts", "app/api/v1/evaluate/route.ts", "app/app/quick/page.tsx", "components/evaluator.tsx", "lib/data/index.ts", "lib/data/synthetic-provider.ts", "lib/data/demo.ts", "lib/data/provider.ts", "lib/engine/own-resale.ts"]) {
    const source = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
    const allowed = file === "app/api/v1/evaluate/route.ts" || file === "app/app/quick/page.tsx";
    const rest = allowed ? source.replace(SETTING, "") : source;
    assert.doesNotMatch(rest, PAID, `${file} reaches for the data provider`);
    if (allowed) assert.deepEqual(source.match(/rentcastFromEnv\(\) !== null/g)?.length, 1, `${file} asks only whether real data is connected`);
  }
  // (The tripwire itself trips on the file that does reach for it.)
  assert.match(readFileSync(new URL("../../app/api/v1/analyze/route.ts", import.meta.url), "utf8"), PAID);
  const r = withRentcast([subjectRecord(), ...soldHomes(40)]);
  const res = await r.evaluate({ address: SUBJECT_ADDRESS, deal: { askingPrice: 700_000 } });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.provider, res.body.demo], ["synthetic", true]);
  assert.equal(r.api.calls.length, 0);
});

test("the numbers-only route, where real sold prices are connected, runs on the person's own numbers and nothing made up", async () => {
  const r = withRentcast([subjectRecord(), ...soldHomes(40)]);
  const evaluateReal = async (body: unknown) => {
    const res = await createEvaluateHandler({ ...r.deps, realData: () => true })(new Request("http://flip.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    return { status: res.status, body: (await res.json()) as Reply };
  };
  // No resale value, no renovation: it asks for them, and makes neither up.
  assert.deepEqual([(await evaluateReal({ deal: { askingPrice: 400_000 } })).status, (await evaluateReal({ deal: { askingPrice: 400_000 } })).body.error], [400, "Enter the resale value you expect after the work."]);
  assert.equal((await evaluateReal({ resale: 600_000, deal: { askingPrice: 400_000 } })).body.error, "Enter what the renovation will cost.");
  assert.equal((await evaluateReal({ resale: -5, deal: { askingPrice: 400_000, rehab: 50_000 } })).status, 400);

  const res = await evaluateReal({ resale: 600_000, deal: { askingPrice: 400_000, rehab: 50_000, targetProfit: 40_000, holdingMonths: 5 } });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.provider, res.body.demo, res.body.noSales, res.body.resale], ["none", false, true, 600_000]);
  const { deal, arv, subject } = res.body.report;
  assert.deepEqual([deal.arv, deal.resaleBasis, deal.purchasePrice, deal.terms?.rehab, deal.terms?.targetProfit, deal.terms?.holdingMonths, arv.comps.length, subject.id], [600_000, "own", 400_000, 50_000, 40_000, 5, 0, "own-numbers"]);
  // The engine's own arithmetic on those numbers, and never a GO: nothing checked the resale.
  assert.equal(Math.round(deal.profit), Math.round(evaluateDeal(600_000, { ...DEFAULT_DEAL_TERMS, askingPrice: 400_000, rehab: 50_000, targetProfit: 40_000, holdingMonths: 5 }).profit));
  assert.notEqual(deal.verdict, "GO");
  if (deal.withheld) assert.deepEqual(deal.withheld.map((w) => w.code), ["OWN_RESALE"]);
  assert.doesNotMatch(JSON.stringify(res.body), /synthetic|Ballard|DEMO/);
  // Nothing was asked of the data provider, and nothing of the demo's house is in the answer.
  assert.equal(r.api.calls.length, 0);
  // A caller who brings their own house and sales is answered as before.
  const market = demoProviders();
  const mine = await market.parcels.lookup("demo");
  const own = await evaluateReal({ subject: mine, sales: await market.sales.salesNear(mine!, 2.5, 18, "2026-11-10"), deal: { askingPrice: 400_000 } });
  assert.deepEqual([own.status, own.body.provider, own.body.demo], [200, "caller", false]);
});

test("the demo does not age: the same house gets the same demo result whatever day it is asked", async () => {
  const r = rig();
  const first = await r.analyze(HOUSE);
  r.clock.now = new Date("2028-06-01T10:00:00.000Z");
  const later = await r.analyze(HOUSE);
  assert.equal(later.status, 200);
  assert.deepEqual([later.body.report.arv.point, later.body.report.arv.comps.length, later.body.report.deal.verdict], [first.body.report.arv.point, first.body.report.arv.comps.length, first.body.report.deal.verdict]);
  assert.ok(!later.body.report.riskFlags.some((f) => f.code === "STALE_SALES"));
});

/** A home handed over by the deal finder, as the analyzer sends it: its address, price, size and rooms; no link, no photos. */
const FROM_FINDER = { url: "", host: "", fetched: true, address: "608 Sample St, Fixture Falls, WA 98000", price: 245_000, beds: 3, baths: 2, sqft: 1_800, photos: [] as string[], read: { at: "2026-11-10T09:00:00.000Z", via: "finder" } };

test("analyze: a home from the deal finder has its photos looked for by its address, and is analysed with them", async () => {
  const PAGE_PHOTOS = ["https://photos.example/608-1.jpg", "https://photos.example/608-2.jpg"];
  const r = rig({
    resolveByAddress: async (address) => ({ url: "https://www.estately.com/listings/info/608-sample-st-fixture-falls-wa-98000", host: "www.estately.com", fetched: true, address, price: 245_000, photos: PAGE_PHOTOS, description: { text: "Solid house. Sold as-is.", source: "data" }, readFrom: { host: "estately.com", url: "https://www.estately.com/listings/info/608-sample-st-fixture-falls-wa-98000", reason: "placeholder" } }),
    fetchPhotos: async (urls) => ({ photos: urls.map(() => ({ base64: JPEG, mediaType: "image/jpeg" as const })), failed: [] }),
  });
  const res = await r.analyze({ listing: FROM_FINDER });
  assert.equal(res.status, 200, JSON.stringify(res.body.error));
  // It was looked for by the address the finder handed over, and nothing else was fetched as a link.
  assert.deepEqual([r.seen.resolved, r.seen.listings], [["608 Sample St, Fixture Falls, WA 98000"], []]);
  assert.deepEqual(r.seen.photoFetches, [PAGE_PHOTOS]);
  assert.equal(res.body.photosUsed.fromListing, 2);
  // The listing says where its page and photos came from, and that it came from the finder.
  assert.equal(res.body.listing.read?.via, "finder");
  assert.equal(res.body.listing.readFrom?.host, "estately.com");
  assert.equal(res.body.listing.readFrom?.reason, "The deal finder gives no photos, so this listing's page and photos were read from Estately, found by its address.");
  // The finder's facts stand: its price and size, the page's description beside them.
  assert.deepEqual([res.body.listing.price, res.body.listing.sqft, res.body.listing.description?.text], [245_000, 1_800, "Solid house. Sold as-is."]);
  // What the copy itself held is kept beside where it came from, for the note at the top of the result.
  assert.deepEqual([res.body.listing.readFrom?.photos, res.body.listing.readFrom?.price], [2, 245_000]);
});

test("analyze: a portal that turns the server away is read from Estately's copy, and the result keeps what that copy held", async () => {
  // As on 2026-11-29: Zillow turned the server away and Estately's copy had one photo and an older price.
  const COPY = "https://www.estately.com/listings/info/4803-sample-ave-fixtureville-wa-98000";
  const r = rig({
    resolveByAddress: async (address, blockedHost) => ({ url: COPY, host: "www.estately.com", fetched: true, address, price: 545_000, photos: ["https://images.example/4803-0.jpg"], readFrom: { host: "estately.com", url: COPY, reason: `${blockedHost} blocked the server, so the same MLS listing was read from Estately.` } }),
    fetchPhotos: async (urls) => ({ photos: urls.map(() => ({ base64: JPEG, mediaType: "image/jpeg" as const })), failed: [] }),
  });
  const res = await r.analyze({ listingUrl: "https://www.zillow.com/homedetails/4803-Sample-Ave-Fixtureville-WA-98000/1_zpid/" });
  assert.equal(res.status, 200, JSON.stringify(res.body.error));
  assert.deepEqual(r.seen.resolved, ["4803 Sample Ave, Fixtureville, WA 98000"]);
  const from = res.body.listing.readFrom;
  assert.deepEqual([from?.host, from?.url, from?.photos, from?.price], ["estately.com", COPY, 1, 545_000]);
  // (The stand-in link reader keeps "www."; the real one drops it.)
  assert.equal(from?.reason, "www.zillow.com blocked the server, so the same MLS listing was read from Estately.");
  // The link stays the person's: its own site is still the portal's.
  assert.deepEqual([res.body.listing.url, res.body.listing.host], ["https://www.zillow.com/homedetails/4803-Sample-Ave-Fixtureville-WA-98000/1_zpid/", "www.zillow.com"]);
  // A copy without a price says none.
  const noPrice = rig({
    resolveByAddress: async (address) => ({ url: COPY, host: "www.estately.com", fetched: true, address, photos: ["https://images.example/4803-0.jpg", "https://images.example/4803-1.jpg"], readFrom: { host: "estately.com", url: COPY, reason: "x" } }),
    fetchPhotos: async (urls) => ({ photos: urls.map(() => ({ base64: JPEG, mediaType: "image/jpeg" as const })), failed: [] }),
  });
  const res2 = await noPrice.analyze({ listingUrl: "https://www.zillow.com/homedetails/4803-Sample-Ave-Fixtureville-WA-98000/1_zpid/", deal: { askingPrice: 530_000 } });
  assert.equal(res2.status, 200, JSON.stringify(res2.body.error));
  assert.deepEqual([res2.body.listing.readFrom?.photos, res2.body.listing.readFrom?.price], [2, null]);
  // A price the person typed stands for the deal; the copy's own price is kept as the copy's, and the note at the top
  // calls it that, with the price the analysis used beside it (the review of 2026-11-29).
  const typed = rig({
    resolveByAddress: async (address) => ({ url: COPY, host: "www.estately.com", fetched: true, address, price: 545_000, photos: ["https://images.example/4803-0.jpg"], readFrom: { host: "estately.com", url: COPY, reason: "x" } }),
    fetchPhotos: async (urls) => ({ photos: urls.map(() => ({ base64: JPEG, mediaType: "image/jpeg" as const })), failed: [] }),
  });
  const res3 = await typed.analyze({ listingUrl: "https://www.zillow.com/homedetails/4803-Sample-Ave-Fixtureville-WA-98000/1_zpid/", deal: { askingPrice: 530_000 } });
  assert.equal(res3.status, 200, JSON.stringify(res3.body.error));
  assert.deepEqual([res3.body.report.deal.purchasePrice, res3.body.listing.readFrom?.price], [530_000, 545_000]);
  const note = olderCopyWords(res3.body.listing, res3.body.report.deal.purchasePrice)!;
  assert.match(note.body, / Estately's copy had 1 photo and asked \$545,000; this analysis used \$530,000 as the asking price\. /);
});

test("analyze: a home from the deal finder whose photos cannot be found says so, and how to add them, at no cost", async () => {
  const r = rig();
  const res = await r.analyze({ listing: FROM_FINDER });
  assert.equal(res.status, 400);
  assert.equal(res.body.error, "RenoFlip could not find this listing's photos online by its address (608 Sample St, Fixture Falls, WA 98000). Open the home on Zillow, drag its photos into the drop zone, and run it again.");
  // The AI was not asked, and the run is on record as free: it does not count against the month.
  assert.deepEqual([r.seen.ai.length, r.store.runs.map((run) => run.outcome.status)], [0, ["free"]]);
  // With photos of its own, a finder home is not looked up at all.
  const own = rig();
  const ran = await own.analyze({ listing: FROM_FINDER, photos: HOUSE.photos });
  assert.deepEqual([ran.status, own.seen.resolved], [200, []]);
  // Nor is a listing that did not come from the finder: without photos, it gets the usual answer.
  const pasted = rig();
  const plain = await pasted.analyze({ listing: { ...FROM_FINDER, read: { at: FROM_FINDER.read.at, via: "paste" } } });
  assert.deepEqual([plain.status, plain.body.error, pasted.seen.resolved], [400, "No photos. Upload the listing photos or pass photo URLs.", []]);
});

test("analyze: a page found by a finder home's address is used only when it says itself that it is that home", async () => {
  const PAGE = "https://www.estately.com/listings/info/608-sample-st-fixture-falls-wa-98000";
  const page = (said: { address?: string; price?: number }) => async () => ({ url: PAGE, host: "www.estately.com", fetched: true, photos: ["https://photos.example/p-1.jpg"], ...said, readFrom: { host: "estately.com", url: PAGE, reason: "placeholder" } });
  const fetchPhotos: AnalyzeDeps["fetchPhotos"] = async (urls) => ({ photos: urls.map(() => ({ base64: JPEG, mediaType: "image/jpeg" as const })), failed: [] });
  const cases: [string, { address?: string; price?: number }, string | null][] = [
    ["no address of its own (the zip code's search page, say)", { price: 245_000 }, "the page does not say which house it is"],
    ["another house", { address: "610 Sample St, Fixture Falls, WA 98000", price: 245_000 }, "it is for another house (610 Sample St, Fixture Falls, WA 98000)"],
    ["another street at the same number", { address: "608 Oak St, Fixture Falls, WA 98000", price: 245_000 }, "its address (608 Oak St, Fixture Falls, WA 98000) cannot be matched to this one"],
    ["a unit at the same number", { address: "608 Sample St, Unit 7, Fixture Falls, WA 98000", price: 245_000 }, "it is not this home's unit (608 Sample St, Unit 7, Fixture Falls, WA 98000)"],
    ["the same street word, the other side of town", { address: "608 N Sample St, Fixture Falls, WA 98000", price: 245_000 }, "its address (608 N Sample St, Fixture Falls, WA 98000) cannot be matched to this one"],
    ["the same street word, another kind of street", { address: "608 Sample Ave, Fixture Falls, WA 98000", price: 245_000 }, "its address (608 Sample Ave, Fixture Falls, WA 98000) cannot be matched to this one"],
    ["this house at another price", { address: "608 Sample Street, Fixture Falls, WA 98000", price: 199_000 }, "it gives another price ($199,000, not $245,000) and may be an older listing"],
    ["this house a little cheaper", { address: "608 Sample Street, Fixture Falls, WA 98000", price: 229_000 }, null],
    ["this house, no price on the page", { address: "608 SAMPLE ST, Fixture Falls, WA 98000" }, null],
  ];
  for (const [name, said, why] of cases) {
    const r = rig({ resolveByAddress: page(said), fetchPhotos });
    const res = await r.analyze({ listing: FROM_FINDER });
    if (why) {
      assert.equal(res.status, 400, name);
      assert.equal(res.body.error, `RenoFlip found a page for 608 Sample St, Fixture Falls, WA 98000 on Estately, but ${why}, so its photos were not used. Open the home on Zillow, drag its photos into the drop zone, and run it again.`, name);
      // Its photos were not even fetched, and nothing was spent.
      assert.deepEqual([r.seen.photoFetches.flat(), r.seen.ai.length, r.store.runs.map((run) => run.outcome.status)], [[], 0, ["free"]], name);
    } else {
      assert.equal(res.status, 200, `${name}: ${JSON.stringify(res.body.error)}`);
      // Its photos were read; the finder's address and asking price stand.
      assert.deepEqual([r.seen.photoFetches, res.body.listing.address, res.body.listing.price], [[["https://photos.example/p-1.jpg"]], "608 Sample St, Fixture Falls, WA 98000", 245_000], name);
    }
  }
});

// ---- A link its site will not let the server read: the run goes on (2026-12-05) ----
// The first real sign-ups pasted Zillow, Homes.com and Redfin links, were told to install the browser button or copy
// the page, and left without a result. The owner: "users will never set it up."

const REFUSED_LINK = "https://www.zillow.com/homedetails/4821-Orchard-Loop-Rd-Fixtureton-WA-98000/1_zpid/";
/** The real reader's answer to a link the site refuses: which house it is, from the link's own words. */
const refusedBy = (host: string, address?: string): NonNullable<Parameters<typeof rig>[0]>["fetchListing"] => async (url) => ({ url, host, fetched: false, note: `${host} returned 403.`, ...(address ? { address } : {}), photos: [] });
const FOR_SALE = { address: SUBJECT_ADDRESS, price: 250_000, beds: 3, baths: 2, sqft: 1_800 };

test("analyze: a link the site refuses does not end the run: the home is found in the for-sale records and the person is asked how much work it needs, at no cost", async () => {
  const asked: string[] = [];
  const r = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("zillow.com", SUBJECT_ADDRESS), forSale: async (address) => (asked.push(address), FOR_SALE) });
  const res = await r.analyze({ listingUrl: REFUSED_LINK });
  assert.equal(res.status, 400);
  assert.equal(res.body.blocked, true);
  assert.deepEqual(res.body.goOn, { address: true, found: true });
  // The home as the analysis will take it: the link kept, what the records gave, no photos, and how it was found.
  const home = res.body.listing;
  assert.deepEqual([home.url, home.host, home.fetched, home.address, home.price, home.beds, home.baths, home.sqft, home.photos, home.read?.via], [REFUSED_LINK, "zillow.com", false, SUBJECT_ADDRESS, 250_000, 3, 2, 1_800, [], "records"]);
  // Looked for elsewhere by its address first (nothing found), then in the records once; the AI was not asked.
  assert.deepEqual([r.seen.resolved, asked, r.seen.ai.length], [[SUBJECT_ADDRESS], [SUBJECT_ADDRESS], 0]);
  // Not a failure and not charged: the run says it stopped to ask.
  assert.deepEqual(r.store.runs.map((x) => [x.outcome.status, x.outcome.why, x.source]), [["free", "needs-choice", "zillow.com"]]);
  assert.equal((await usageSummary(r.store, ROOM_LIMITS, "ann", r.clock.now)).used, 0);

  // The person's choice of work, sent back with that home: the analysis runs without photos, and nothing is fetched again.
  const done = await r.analyze({ listing: home, repair: "medium" });
  assert.equal(done.status, 200, JSON.stringify(done.body.error));
  assert.deepEqual([r.seen.listings.length, r.seen.ai.length], [1, 0]);
  assert.deepEqual(done.body.noPhotos, { repair: "medium", why: "zillow.com would not let RenoFlip read the listing's page, so no photos were read.", note: "No photos read: the work is your Medium repair choice, not read from the house." });
  // Never a GO without photos, and it says why.
  const { deal } = done.body.report;
  assert.equal(deal.verdict, "CHECK FIRST");
  assert.deepEqual(deal.withheld?.map((w) => w.code), ["NO_PHOTOS"]);
  // The result says where it started and how the home was found.
  assert.deepEqual([done.body.listing.host, done.body.listing.url, done.body.listing.read?.via], ["zillow.com", REFUSED_LINK, "records"]);
  // Counted once, as any run that gives a result; the step before it is not.
  assert.deepEqual(r.store.runs.map((x) => [x.outcome.status, x.outcome.why ?? null, x.source]), [["free", "needs-choice", "zillow.com"], ["ok", null, "zillow.com"]]);
  assert.equal(done.body.usage.used, 1);
});

test("analyze: a refused link whose home is not in the for-sale records still goes on, once the person gives the asking price", async () => {
  const r = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("homes.com", SUBJECT_ADDRESS), forSale: async () => null });
  const res = await r.analyze({ listingUrl: "https://www.homes.com/property/4821-orchard-loop-rd-fixtureton-wa/abc123/" });
  assert.deepEqual([res.status, res.body.blocked, res.body.goOn], [400, true, { address: true, found: false }]);
  assert.deepEqual([res.body.listing.address, res.body.listing.price ?? null, res.body.listing.read?.via], [SUBJECT_ADDRESS, null, "records"]);
  // Without a price there is nothing to work out: said as that, free.
  const noPrice = await r.analyze({ listing: res.body.listing, repair: "light" });
  assert.equal(noPrice.status, 400);
  assert.match(noPrice.body.error, /asking price/);
  const done = await r.analyze({ listing: res.body.listing, repair: "light", deal: { askingPrice: 250_000 } });
  assert.equal(done.status, 200, JSON.stringify(done.body.error));
  assert.equal(done.body.noPhotos.repair, "light");
  assert.deepEqual(r.store.runs.map((x) => x.outcome.why ?? null), ["needs-choice", "no-price", null]);
});

test("analyze: a refused link that does not say which house it is asks for the address too; with no data provider nothing is looked up", async () => {
  const lookedUp: string[] = [];
  const r = rig({ fetchListing: refusedBy("redf.in"), forSale: async (address) => (lookedUp.push(address), null) });
  const res = await r.analyze({ listingUrl: "https://redf.in/AbC123" });
  assert.deepEqual([res.status, res.body.blocked, res.body.goOn], [400, true, { address: false, found: false }]);
  assert.deepEqual([res.body.listing.address ?? null, res.body.listing.host, res.body.listing.read?.via, lookedUp], [null, "redf.in", "records", []]);
  assert.equal(r.store.runs[0].outcome.why, "needs-address");
  // No reader of the records at all (a deployment with no data provider): the same answer, nothing asked.
  const bare = rig({ fetchListing: refusedBy("zillow.com", SUBJECT_ADDRESS) });
  const none = await bare.analyze({ listingUrl: REFUSED_LINK });
  assert.deepEqual([none.status, none.body.goOn], [400, { address: true, found: false }]);
});

test("analyze: a refused link that gives no ZIP code (Homes.com): the records' address has it; without a record the ZIP code is asked for", async () => {
  const HOMES_LINK = "https://www.homes.com/property/4821-orchard-loop-rd-fixtureton-wa/abc123/";
  // The site's page was not read: the house is the link's words, with no ZIP code.
  const found = rig({ fetchListing: refusedBy("homes.com", "4821 Orchard Loop Rd, Fixtureton, WA"), forSale: async () => FOR_SALE });
  const res = await found.analyze({ listingUrl: HOMES_LINK });
  assert.deepEqual([res.status, res.body.goOn, res.body.listing.address], [400, { address: true, found: true }, FOR_SALE.address]);
  assert.equal(found.store.runs[0].outcome.why, "needs-choice");
  // Not in the for-sale records: what the link said is handed back, and the form asks for the rest of the address.
  const alone = rig({ fetchListing: refusedBy("homes.com", "4821 Orchard Loop Rd, Fixtureton, WA"), forSale: async () => null });
  const asked = await alone.analyze({ listingUrl: HOMES_LINK });
  assert.deepEqual([asked.status, asked.body.goOn, asked.body.listing.address], [400, { address: false, found: false }, "4821 Orchard Loop Rd, Fixtureton, WA"]);
  assert.equal(alone.store.runs[0].outcome.why, "needs-address");
});

test("analyze: what the person's own browser had read of a refused page is kept, and stands over the records", async () => {
  const r = rig({ fetchListing: refusedBy("zillow.com", SUBJECT_ADDRESS), forSale: async () => ({ ...FOR_SALE, price: 999_000, beds: 9 }) });
  const res = await r.analyze({ listingUrl: REFUSED_LINK, listing: { url: REFUSED_LINK, host: "zillow.com", fetched: true, address: SUBJECT_ADDRESS, price: 245_000, beds: 3, photos: [], read: { at: "2026-11-10T09:00:00.000Z", via: "paste" } } });
  assert.equal(res.status, 400);
  // The page's own price and rooms, the records' for what the page did not say; read from the records, with the paste.
  assert.deepEqual([res.body.listing.price, res.body.listing.beds, res.body.listing.baths, res.body.listing.sqft], [245_000, 3, 2, 1_800]);
  assert.deepEqual(res.body.listing.read?.via, "records");
  assert.deepEqual(res.body.listing.read?.with, ["paste"]);
});

test("analyze: a refused home with photos added is read from the photos, as any house", async () => {
  const r = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("zillow.com", SUBJECT_ADDRESS), forSale: async () => FOR_SALE });
  const first = await r.analyze({ listingUrl: REFUSED_LINK });
  const done = await r.analyze({ listing: first.body.listing, photos: HOUSE.photos, repair: "medium" });
  assert.equal(done.status, 200, JSON.stringify(done.body.error));
  assert.equal(r.seen.ai.length, 1);
  assert.equal(done.body.noPhotos, undefined);
});

test("analyze: a refused link sent WITH photos: the records give the price and the photos are read in the one request", async () => {
  const asked: string[] = [];
  const r = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("zillow.com", SUBJECT_ADDRESS), forSale: async (address) => (asked.push(address), FOR_SALE) });
  const done = await r.analyze({ listingUrl: REFUSED_LINK, photos: HOUSE.photos });
  assert.equal(done.status, 200, JSON.stringify(done.body.error));
  // The price came from the for-sale records (none was typed), the AI read the photos, and it is not a no-photos result.
  assert.deepEqual([asked, r.seen.ai.length, done.body.noPhotos, done.body.report.deal.purchasePrice], [[SUBJECT_ADDRESS], 1, undefined, 250_000]);
  assert.deepEqual([done.body.listing.read?.via, done.body.listing.host], ["records", "zillow.com"]);
  assert.deepEqual(r.store.runs.map((x) => [x.outcome.status, x.outcome.why ?? null]), [["ok", null]]);
  // With the price typed and the whole address in the link, the records have nothing to add: they are not asked.
  const typed = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("zillow.com", SUBJECT_ADDRESS), forSale: async (address) => (asked.push(address), FOR_SALE) });
  const own = await typed.analyze({ listingUrl: REFUSED_LINK, photos: HOUSE.photos, deal: { askingPrice: 240_000 } });
  assert.deepEqual([own.status, asked.length, own.body.report.deal.purchasePrice], [200, 1, 240_000]);
});

test("analyze: a refused link sent with photos, with something still missing, asks for it on the same step and reads no photo", async () => {
  // The records do not have the home: its price is asked for.
  const noPrice = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("zillow.com", SUBJECT_ADDRESS), forSale: async () => null });
  const price = await noPrice.analyze({ listingUrl: REFUSED_LINK, photos: HOUSE.photos });
  assert.deepEqual([price.status, price.body.blocked, price.body.goOn, noPrice.seen.ai.length], [400, true, { address: true, found: false }, 0]);
  assert.match(price.body.error, /asking price/);
  assert.deepEqual(noPrice.store.runs.map((x) => [x.outcome.status, x.outcome.why]), [["free", "needs-price"]]);
  // …and the answer, sent back with the home and the photos, is read from the photos.
  const done = await noPrice.analyze({ listing: price.body.listing, photos: HOUSE.photos, deal: { askingPrice: 250_000 } });
  assert.deepEqual([done.status, noPrice.seen.ai.length, done.body.noPhotos], [200, 1, undefined]);
  // A short link: which house it is has to be asked for before anything else.
  const short = rig({ fetchListing: refusedBy("redf.in"), forSale: async () => null });
  const where = await short.analyze({ listingUrl: "https://redf.in/AbC123", photos: HOUSE.photos, deal: { askingPrice: 250_000 } });
  assert.deepEqual([where.status, where.body.blocked, where.body.goOn, short.seen.ai.length], [400, true, { address: false, found: false }, 0]);
  assert.deepEqual(short.store.runs.map((x) => [x.outcome.status, x.outcome.why]), [["free", "needs-address"]]);
});

test("analyze: the address typed for a short link goes on as that house; for-sale records that fail to answer never break the run", async () => {
  // The records' reader throws: the run asks for what is missing, as if nothing had been found.
  const r = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("redf.in"), forSale: async () => { throw new Error("the records are down"); } });
  const res = await r.analyze({ listingUrl: "https://redf.in/AbC123" });
  assert.deepEqual([res.status, res.body.blocked, res.body.goOn], [400, true, { address: false, found: false }]);
  const broken = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("zillow.com", SUBJECT_ADDRESS), forSale: async () => { throw new Error("the records are down"); } });
  const still = await broken.analyze({ listingUrl: REFUSED_LINK });
  assert.deepEqual([still.status, still.body.blocked, still.body.goOn, still.body.listing.address], [400, true, { address: true, found: false }, SUBJECT_ADDRESS]);
  // What the form sends once the person has typed the address and the price, and tapped a choice.
  const typed = { ...res.body.listing, address: SUBJECT_ADDRESS };
  const done = await r.analyze({ listing: typed, repair: "heavy", deal: { askingPrice: 250_000 } });
  assert.equal(done.status, 200, JSON.stringify(done.body.error));
  assert.deepEqual([done.body.noPhotos.repair, done.body.listing.address, done.body.listing.host, r.seen.ai.length], ["heavy", SUBJECT_ADDRESS, "redf.in", 0]);
  assert.equal(done.body.report.deal.verdict === "GO", false);
});

// ---- A refused link: the listing's page, looked for by the home's WHOLE address (2026-12-08) ----
// The owner, once the listing-records service had priced itself out of reach: "paste their links with no chrome connect
// button". The link's own words do not always find the listing on a site that serves it (a Homes.com link has no ZIP
// code, a short link no address at all); the for-sale records, or the person, give the whole address, and the page is
// looked for by that. With its photos the run reads the house itself and asks nothing.

const HOMES_LINK = "https://www.homes.com/property/4821-orchard-loop-rd-fixture-falls-wa/abc123/";
const LINK_SAYS = "4821 Orchard Loop Rd, Fixture Falls, WA";
const ITS_PAGE = "https://www.estately.com/listings/info/4821-orchard-loop-rd-fixture-falls-wa-98000";
const PAGE_PHOTOS = ["https://photos.example/kitchen.jpg", "https://photos.example/bath.jpg"];
type Page = { address?: string; price?: number; photos?: string[] };
/** The site that serves listings: nothing for an address without its ZIP code (no link can be made of it), the listing's page for the whole one. */
const pageFor = (said: Page = {}, asked: string[] = []): AnalyzeDeps["resolveByAddress"] => async (address) => {
  asked.push(address);
  if (!/\d{5}$/.test(address)) return null;
  return { url: ITS_PAGE, host: "www.estately.com", fetched: true, address: SUBJECT_ADDRESS, price: 250_000, photos: PAGE_PHOTOS, read: { at: "2026-11-10T10:00:00.000Z", via: "server" as const }, ...said, readFrom: { host: "estately.com", url: ITS_PAGE, reason: "placeholder" } };
};
const photosCome: AnalyzeDeps["fetchPhotos"] = async (urls) => ({ photos: urls.map(() => ({ base64: JPEG, mediaType: "image/jpeg" as const })), failed: [] });

test("analyze: a Homes.com link: the records give the whole address, the listing's page is found by it, and its photos are read in the one request", async () => {
  const asked: string[] = [];
  const r = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("homes.com", LINK_SAYS), forSale: async () => FOR_SALE, resolveByAddress: pageFor({}, asked), fetchPhotos: photosCome });
  const res = await r.analyze({ listingUrl: HOMES_LINK });
  assert.equal(res.status, 200, JSON.stringify(res.body.error));
  // Looked for by the link's words (nothing can be found by them), then by the records' whole address.
  assert.deepEqual(asked, [LINK_SAYS, SUBJECT_ADDRESS]);
  // Its photos were fetched and read; nothing was asked of the person; it is not a no-photos result.
  assert.deepEqual([r.seen.photoFetches, r.seen.ai.length, res.body.noPhotos, res.body.blocked], [[PAGE_PHOTOS], 1, undefined, undefined]);
  assert.equal(res.body.report.deal.withheld?.some((w: { code: string }) => w.code === "NO_PHOTOS") ?? false, false);
  // The result says where it started, how the home was found, and where its page and photos were read.
  const home = res.body.listing;
  assert.deepEqual([home.host, home.url, home.address, home.price, home.beds, home.read?.via, home.read?.with, home.photos], ["homes.com", HOMES_LINK, SUBJECT_ADDRESS, 250_000, 3, "records", ["server"], PAGE_PHOTOS]);
  // …what that page gave (2 photos, its price) and how many of its photos were read.
  assert.deepEqual(home.readFrom, { host: "estately.com", url: ITS_PAGE, reason: "homes.com would not let RenoFlip read this page, so the listing's page and photos were read from Estately, found by the home's address.", photos: 2, price: 250_000, read: 2 });
  // One run, counted once.
  assert.deepEqual(r.store.runs.map((x) => [x.outcome.status, x.outcome.why ?? null, x.source]), [["ok", null, "homes.com"]]);
  assert.equal(res.body.usage.used, 1);
});

test("analyze: the listing is not looked for twice by the same address, nor when the person sent photos of their own", async () => {
  // The link's words and the records' are the same address written the same way (case and spacing aside): one look.
  const same: string[] = [];
  const LINK_WROTE = SUBJECT_ADDRESS.toUpperCase().replace(", ", " ,  ");
  const zillow = rig({ fetchListing: refusedBy("zillow.com", LINK_WROTE), forSale: async () => FOR_SALE, resolveByAddress: async (address) => (same.push(address), null) });
  const res = await zillow.analyze({ listingUrl: REFUSED_LINK });
  assert.deepEqual([res.status, res.body.goOn, same], [400, { address: true, found: true }, [LINK_WROTE]]);
  // The link's words run the street and the city together (it could not tell where one ends): the records' writing is another, and is looked for.
  const run: string[] = [];
  const together = rig({ fetchListing: refusedBy("zillow.com", SUBJECT_ADDRESS.replace(",", "")), forSale: async () => FOR_SALE, resolveByAddress: async (address) => (run.push(address), null) });
  await together.analyze({ listingUrl: REFUSED_LINK });
  assert.deepEqual(run, [SUBJECT_ADDRESS.replace(",", ""), SUBJECT_ADDRESS]);
  // Photos came with the link: they are what is read, and the page is not looked for by the whole address.
  const own: string[] = [];
  const withPhotos = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("homes.com", LINK_SAYS), forSale: async () => FOR_SALE, resolveByAddress: pageFor({}, own), fetchPhotos: photosCome });
  const ran = await withPhotos.analyze({ listingUrl: HOMES_LINK, photos: HOUSE.photos });
  assert.deepEqual([ran.status, own, ran.body.listing.readFrom, ran.body.listing.photos], [200, [LINK_SAYS], undefined, []]);
  // The records did not have the home: there is no whole address and no asking price to look by.
  const none: string[] = [];
  const unknown = rig({ fetchListing: refusedBy("homes.com", LINK_SAYS), forSale: async () => null, resolveByAddress: pageFor({}, none) });
  const stopped = await unknown.analyze({ listingUrl: HOMES_LINK });
  assert.deepEqual([stopped.status, stopped.body.goOn, none], [400, { address: false, found: false }, [LINK_SAYS]]);
});

test("analyze: a page found by the whole address is used only when it is this home's listing as it stands now; else the person is asked, as before", async () => {
  const cases: [string, Page][] = [
    ["another house", { address: "4823 Orchard Loop Rd, Fixture Falls, WA 98000" }],
    ["this house at another price: an older listing", { price: 199_000 }],
    ["a page that does not say which house it is", { address: undefined }],
    ["a page with no photos", { photos: [] }],
  ];
  for (const [name, said] of cases) {
    const r = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("homes.com", LINK_SAYS), forSale: async () => FOR_SALE, resolveByAddress: pageFor(said), fetchPhotos: photosCome });
    const res = await r.analyze({ listingUrl: HOMES_LINK });
    assert.deepEqual([res.status, res.body.blocked, res.body.goOn], [400, true, { address: true, found: true }], name);
    // The home is handed back as the records gave it: no photos, no word of a page; nothing fetched, the AI not asked.
    const home = res.body.listing;
    assert.deepEqual([home.photos, home.readFrom, home.fetched, home.note, home.read], [[], undefined, false, "homes.com would not let RenoFlip read this page.", { at: "2026-11-10T10:00:00.000Z", via: "records" }], name);
    assert.deepEqual([r.seen.photoFetches.flat(), r.seen.ai.length, r.store.runs.map((x) => [x.outcome.status, x.outcome.why])], [[], 0, [["free", "needs-choice"]]], name);
  }
  // The look itself failing is no different from finding nothing.
  const down = rig({ fetchListing: refusedBy("homes.com", LINK_SAYS), forSale: async () => FOR_SALE, resolveByAddress: async (address) => { if (/\d{5}$/.test(address)) throw new Error("the site is down"); return null; } });
  const res = await down.analyze({ listingUrl: HOMES_LINK });
  assert.deepEqual([res.status, res.body.goOn, res.body.listing.photos], [400, { address: true, found: true }, []]);
});

test("analyze: the page's photos are found and none can be fetched: the home goes back as the records gave it, and the person's choice still runs it", async () => {
  const r = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("homes.com", LINK_SAYS), forSale: async () => FOR_SALE, resolveByAddress: pageFor() });
  const res = await r.analyze({ listingUrl: HOMES_LINK });
  assert.deepEqual([res.status, res.body.blocked, res.body.goOn], [400, true, { address: true, found: true }]);
  // They were asked for once; the home then says nothing of a page or of photos that were not read.
  assert.deepEqual(r.seen.photoFetches[0], PAGE_PHOTOS);
  const home = res.body.listing;
  assert.deepEqual([home.photos, home.readFrom, home.fetched, home.description, home.read?.via, home.read?.with], [[], undefined, false, undefined, "records", undefined]);
  assert.deepEqual([r.seen.ai.length, r.store.runs.map((x) => [x.outcome.status, x.outcome.why])], [0, [["free", "needs-choice"]]]);
  // The person's choice of work: the result without photos, as before. The page is not looked for again.
  const before = r.seen.resolved.length;
  const done = await r.analyze({ listing: home, repair: "light" });
  assert.equal(done.status, 200, JSON.stringify(done.body.error));
  assert.deepEqual([done.body.noPhotos?.repair, done.body.noPhotos?.why, r.seen.resolved.length - before, r.seen.ai.length], ["light", "homes.com would not let RenoFlip read the listing's page, so no photos were read.", 0, 0]);
});

test("analyze: the address the person types for a link that does not say it: the listing's page is looked for by it, and its photos are read", async () => {
  const asked: string[] = [];
  const r = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("redf.in"), forSale: async () => null, resolveByAddress: pageFor({}, asked), fetchPhotos: photosCome });
  const first = await r.analyze({ listingUrl: "https://redf.in/AbC123" });
  assert.deepEqual([first.status, first.body.goOn, asked], [400, { address: false, found: false }, []]);
  // What the form sends once the person has typed the address and the price and tapped a choice (components/analyzer.tsx:
  // the typed address takes the home's address fact off).
  const typed = { ...first.body.listing, address: SUBJECT_ADDRESS, facts: {} };
  const done = await r.analyze({ listing: typed, repair: "heavy", deal: { askingPrice: 250_000 } });
  assert.equal(done.status, 200, JSON.stringify(done.body.error));
  // Looked for by the typed address; the photos were read, so the choice was not needed and the result does not rest on it.
  assert.deepEqual([asked, r.seen.photoFetches.filter((urls) => urls.length), r.seen.ai.length, done.body.noPhotos], [[SUBJECT_ADDRESS], [PAGE_PHOTOS], 1, undefined]);
  assert.deepEqual([done.body.listing.host, done.body.listing.read?.via, done.body.listing.readFrom?.host, done.body.listing.readFrom?.reason], ["redf.in", "records", "estately.com", "redf.in would not let RenoFlip read this page, so the listing's page and photos were read from Estately, found by the home's address."]);

  // Without an asking price there is nothing to tell an older listing by: not looked for, and the price is asked for as before.
  const noPrice: string[] = [];
  const bare = rig({ fetchListing: refusedBy("redf.in"), forSale: async () => null, resolveByAddress: pageFor({}, noPrice), fetchPhotos: photosCome });
  const start = await bare.analyze({ listingUrl: "https://redf.in/AbC123" });
  const stopped = await bare.analyze({ listing: { ...start.body.listing, address: SUBJECT_ADDRESS, facts: {} }, repair: "heavy" });
  assert.deepEqual([stopped.status, noPrice, bare.seen.ai.length], [400, [], 0]);

  // A home that comes back as the server handed it over (its address fact still on it) was looked for on that request: not again.
  const again: string[] = [];
  const known = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("zillow.com", SUBJECT_ADDRESS), forSale: async () => FOR_SALE, resolveByAddress: async (address) => (again.push(address), null) });
  const home = (await known.analyze({ listingUrl: REFUSED_LINK })).body.listing;
  const chosen = await known.analyze({ listing: home, repair: "medium" });
  assert.deepEqual([chosen.status, again, chosen.body.noPhotos?.repair], [200, [SUBJECT_ADDRESS], "medium"]);
  // The person's own photos on that step: they are what is read.
  const own: string[] = [];
  const mine = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("redf.in"), forSale: async () => null, resolveByAddress: pageFor({}, own) });
  const begun = await mine.analyze({ listingUrl: "https://redf.in/AbC123" });
  const read = await mine.analyze({ listing: { ...begun.body.listing, address: SUBJECT_ADDRESS, facts: {} }, photos: HOUSE.photos, deal: { askingPrice: 250_000 } });
  assert.deepEqual([read.status, own, read.body.listing.readFrom], [200, [], undefined]);
});

test("analyze: the copy found by the link's own words gives photos and none can be fetched: the run goes on as a refused link does, not to an error", async () => {
  // The whole address is in the link, so the listing's page is found at the first look; then its photos do not come.
  const r = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("zillow.com", SUBJECT_ADDRESS), forSale: async () => FOR_SALE, resolveByAddress: pageFor() });
  const res = await r.analyze({ listingUrl: REFUSED_LINK });
  assert.deepEqual([res.status, res.body.blocked, res.body.goOn], [400, true, { address: true, found: true }]);
  // The home as the records gave it, with no word of a copy or of photos that were not read; the page was looked for once.
  const home = res.body.listing;
  assert.deepEqual([home.host, home.address, home.price, home.photos, home.readFrom, home.fetched, home.read?.via], ["zillow.com", SUBJECT_ADDRESS, 250_000, [], undefined, false, "records"]);
  assert.deepEqual([r.seen.resolved, r.seen.photoFetches[0], r.seen.ai.length], [[SUBJECT_ADDRESS], PAGE_PHOTOS, 0]);
  assert.deepEqual(r.store.runs.map((x) => [x.outcome.status, x.outcome.why, x.source]), [["free", "needs-choice", "zillow.com"]]);
  // The person's choice then runs it, as before.
  const done = await r.analyze({ listing: home, repair: "medium" });
  assert.deepEqual([done.status, done.body.noPhotos?.repair], [200, "medium"]);
  // With the photos coming, the same link is a result at once, read from the copy, which says it is the listing now.
  const fine = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("zillow.com", SUBJECT_ADDRESS), forSale: async () => FOR_SALE, resolveByAddress: async (address) => ({ ...(await pageFor()(address, "zillow.com"))!, readFrom: { host: "estately.com", url: ITS_PAGE, reason: "placeholder", current: true } }), fetchPhotos: photosCome });
  const ok = await fine.analyze({ listingUrl: REFUSED_LINK });
  assert.deepEqual([ok.status, ok.body.listing.readFrom?.current, ok.body.listing.readFrom?.photos, fine.seen.ai.length], [200, true, 2, 1]);
});

test("analyze: the page found by the link's own words is held to those words: another street at the number, or another home in the building, is not this home's", async () => {
  const UNIT_LINK = "https://www.redfin.com/WA/Fixture-Falls/4821-Orchard-Loop-Rd-98000/unit-2/home/12345";
  const cases: [string, string, string, string][] = [
    ["another street at the same number", REFUSED_LINK, SUBJECT_ADDRESS, "4821 Maple Street, Fixture Falls, WA 98000"],
    ["another home in the building", UNIT_LINK, "4821 Orchard Loop Rd Unit 2, Fixture Falls, WA 98000", "4821 Orchard Loop Rd #5, Fixture Falls, WA 98000"],
    ["the building, with no unit", UNIT_LINK, "4821 Orchard Loop Rd Unit 2, Fixture Falls, WA 98000", SUBJECT_ADDRESS],
    ["a page that does not say which house it is", REFUSED_LINK, SUBJECT_ADDRESS, ""],
  ];
  for (const [name, link, said, pageSays] of cases) {
    const r = rig({ fetchListing: refusedBy("zillow.com", said), forSale: async () => null, resolveByAddress: pageFor({ address: pageSays || undefined }), fetchPhotos: photosCome });
    const res = await r.analyze({ listingUrl: link });
    // Not taken: the run goes on as a refused link does, and no photo of that page is fetched or read.
    assert.deepEqual([res.status, res.body.blocked, res.body.listing.address, res.body.listing.photos, res.body.listing.readFrom, r.seen.photoFetches.flat(), r.seen.ai.length], [400, true, said, [], undefined, [], 0], name);
  }
});

test("analyze: the result says how many of the other site's photos were READ, not how many its page gave", async () => {
  // Sixteen on the page; five come.
  const sixteen = Array.from({ length: 16 }, (_, i) => `https://photos.example/p-${i}.jpg`);
  const fiveCome: AnalyzeDeps["fetchPhotos"] = async (urls) => ({ photos: urls.slice(0, 5).map(() => ({ base64: JPEG, mediaType: "image/jpeg" as const })), failed: urls.slice(5) });
  const now = (said: Page): AnalyzeDeps["resolveByAddress"] => async (address) => ({ ...(await pageFor(said)(address, "x"))!, readFrom: { host: "estately.com", url: ITS_PAGE, reason: "placeholder", current: true, status: "Active" } });
  const r = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("homes.com", LINK_SAYS), forSale: async () => FOR_SALE, resolveByAddress: now({ photos: sixteen }), fetchPhotos: fiveCome });
  const res = await r.analyze({ listingUrl: HOMES_LINK });
  assert.equal(res.status, 200, JSON.stringify(res.body.error));
  const from = res.body.listing.readFrom;
  // The copy's own word that it is the listing now comes through the look by the whole address too.
  assert.deepEqual([from?.photos, from?.read, from?.current, from?.status, r.seen.ai[0].length], [16, 5, true, "Active", 5]);
  // The person's own photo with a link whose page is found at the first look, and none of the page's photos come: theirs
  // alone is read, and the result does not say the page's were.
  const own = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { fetchListing: refusedBy("zillow.com", SUBJECT_ADDRESS), forSale: async () => FOR_SALE, resolveByAddress: now({ photos: sixteen }) });
  const mine = await own.analyze({ listingUrl: REFUSED_LINK, photos: HOUSE.photos, deal: { askingPrice: 250_000 } });
  assert.deepEqual([mine.status, mine.body.listing.readFrom?.photos, mine.body.listing.readFrom?.read, own.seen.ai[0].length], [200, 16, 0, 1]);
});

test("analyze: a Find deals home whose page is found and none of whose photos can be fetched goes on as the finder's home, with no word of a page", async () => {
  const PAGE = "https://www.estately.com/listings/info/608-sample-st-fixture-falls-wa-98000";
  const found: AnalyzeDeps["resolveByAddress"] = async (address) => ({ url: PAGE, host: "www.estately.com", fetched: true, address, price: 245_000, photos: ["https://photos.example/a.jpg", "https://photos.example/b.jpg"], readFrom: { host: "estately.com", url: PAGE, reason: "placeholder", current: true, status: "Active" } });
  const r = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { resolveByAddress: found });
  const res = await r.analyze({ listing: FROM_FINDER, repair: "light" });
  assert.equal(res.status, 200, JSON.stringify(res.body.error));
  // It runs on the repair choice and says the photos found could not be fetched…
  assert.deepEqual([res.body.noPhotos?.repair, res.body.noPhotos?.why, r.seen.ai.length], ["light", "None of the 2 photos found for 608 Sample St, Fixture Falls, WA 98000 could be fetched.", 0]);
  // …and the home says nothing of a page or of photos that were not read.
  assert.deepEqual([res.body.listing.photos, res.body.listing.readFrom, res.body.listing.read?.via], [[], undefined, "finder"]);
  // With the photos coming, the same home is read from them, and says where.
  const fine = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { resolveByAddress: found, fetchPhotos: photosCome });
  const ok = await fine.analyze({ listing: FROM_FINDER, repair: "light" });
  assert.deepEqual([ok.status, ok.body.noPhotos, ok.body.listing.readFrom?.read, ok.body.listing.readFrom?.current], [200, undefined, 2, true]);
});

// ---- A deal finder home without photos: the analysis never stops (2026-11-30) ----

/** The finder's home on the real-data fixtures: their subject's address and an asking price the numbers work at. */
const FINDER_REAL = { ...FROM_FINDER, address: SUBJECT_ADDRESS, price: 250_000 };

test("analyze: a finder home none of whose photos can be had runs on the search's repair choice, is never a GO, and counts once", async () => {
  const { RESEARCHED_LIST, priceHouse, repairFor } = await import("../engine/prices.ts");
  const r = withRentcast([subjectRecord(), ...soldHomes(40)]);
  const res = await r.analyze({ listing: FINDER_REAL, repair: "medium" });
  assert.equal(res.status, 200, JSON.stringify(res.body.error));
  // It was looked for by its address first, and nothing was found; the AI was not asked.
  assert.deepEqual([r.seen.resolved, r.seen.ai.length], [[SUBJECT_ADDRESS], 0]);
  // The work is the medium repair: the condition it stands for, no rooms read, and the list's jobs for this home.
  assert.deepEqual([res.body.assessment.overallCondition, res.body.report.subject.condition, res.body.assessment.rooms], ["dated", "dated", []]);
  assert.match(res.body.assessment.summary, /^No photos were read\. The work is your medium repair choice: the kitchen remodeled, /);
  const house = priceHouse(RESEARCHED_LIST, { sqft: 1_800, baths: 2, yearBuilt: 1984 });
  assert.equal(Math.round(res.body.plan.rehab.likely), Math.round(repairFor("dated", house)[1]));
  // Never a GO: at $250,000 the same home with photos is a GO (below), and this one says why it is not.
  const { deal } = res.body.report;
  assert.equal(deal.verdict, "CHECK FIRST");
  assert.deepEqual(deal.withheld?.map((w) => w.code), ["NO_PHOTOS"]);
  assert.match(deal.decidingFactor, /It is not a GO yet: No photos were read, so the work is your medium repair choice, not what the house needs\.$/);
  assert.deepEqual(res.body.report.noPhotos, { repair: "medium" });
  assert.deepEqual(res.body.noPhotos, { repair: "medium", why: `RenoFlip could not find this listing's photos online by its address (${SUBJECT_ADDRESS}).`, note: "No photos read: the work is your Medium repair choice, not read from the house." });
  assert.equal(res.body.photosUsed.fromListing + res.body.photosUsed.uploaded, 0);
  // Counted once, as any run that gives a result: no photos, no AI.
  assert.deepEqual(r.store.runs.map((run) => [run.outcome.status, run.outcome.photos ?? 0, run.outcome.model ?? null]), [["ok", 0, null]]);
  assert.equal(res.body.usage.used, 1);

  // The same home with photos of its own is read from them, whatever repair the finder sent: a GO.
  const withPhotos = withRentcast([subjectRecord(), ...soldHomes(40)]);
  const read = await withPhotos.analyze({ listing: FINDER_REAL, photos: HOUSE.photos, repair: "heavy" });
  assert.deepEqual([read.status, read.body.report.deal.verdict, read.body.report.noPhotos, read.body.noPhotos, withPhotos.seen.ai.length], [200, "GO", undefined, undefined, 1]);
});

test("analyze: the repair choice is one of three, and only a finder home without photos is worked on it", async () => {
  const bad = rig();
  const refused = await bad.analyze({ listing: FROM_FINDER, repair: "gut it" });
  assert.deepEqual([refused.status, refused.body.error, bad.store.runs.length], [400, "`repair` must be light, medium or heavy.", 0]);
  // A pasted listing with no photos is answered as before, repair or not.
  const pasted = rig();
  const plain = await pasted.analyze({ listing: { ...FROM_FINDER, read: { at: FROM_FINDER.read.at, via: "paste" } }, repair: "medium" });
  assert.deepEqual([plain.status, plain.body.error], [400, "No photos. Upload the listing photos or pass photo URLs."]);
  // A finder link from a page that did not send a choice stops as before (the earlier test says how), for free.
  const old = rig();
  const before = await old.analyze({ listing: FROM_FINDER });
  assert.deepEqual([before.status, old.store.runs.map((run) => run.outcome.status)], [400, ["free"]]);
});

test("analyze: a finder home whose photos were found but could not be fetched runs on the repair choice too, and says so", async () => {
  const PAGE = "https://www.estately.com/listings/info/608-sample-st-fixture-falls-wa-98000";
  const r = rig({ resolveByAddress: async (address) => ({ url: PAGE, host: "www.estately.com", fetched: true, address, price: 245_000, photos: ["https://photos.example/a.jpg", "https://photos.example/b.jpg"], readFrom: { host: "estately.com", url: PAGE, reason: "x" } }) });
  const res = await r.analyze({ listing: FROM_FINDER, repair: "light" });
  assert.equal(res.status, 200, JSON.stringify(res.body.error));
  assert.deepEqual([res.body.noPhotos.repair, res.body.noPhotos.why], ["light", "None of the 2 photos found for 608 Sample St, Fixture Falls, WA 98000 could be fetched."]);
  assert.equal(res.body.assessment.overallCondition, "average");
  // On a demo too, never a GO: whatever its numbers, the verdict is not GO, and the mark is with the report.
  assert.notEqual(res.body.report.deal.verdict, "GO");
  assert.deepEqual(res.body.report.noPhotos, { repair: "light" });
  // The browser's own photo links of the home (its Zillow read), all failing, are the same: not a stop.
  const links = rig();
  const viaBrowser = await links.analyze({ listing: { ...FROM_FINDER, read: { ...FROM_FINDER.read, with: ["browser"] } }, photos: [{ url: "https://photos.example/z1.jpg" }], repair: "heavy" });
  assert.deepEqual([viaBrowser.status, viaBrowser.body.noPhotos?.repair, viaBrowser.body.noPhotos?.why], [200, "heavy", "The one photo found for 608 Sample St, Fixture Falls, WA 98000 could not be fetched."]);
});

test("analyze: a finder home with no sold prices and no photos: the repair choice's cost, the person's own resale, never WORKS", async () => {
  const r = withRentcast([subjectRecord()]);
  const res = await r.analyze({ listing: FINDER_REAL, repair: "heavy" });
  assert.equal(res.status, 200, JSON.stringify(res.body.error));
  assert.equal(res.body.noSales, true);
  assert.deepEqual([res.body.base.noPhotos, res.body.base.subject.condition, r.seen.ai.length], [{ repair: "heavy" }, "distressed", 0]);
  // Whatever resale the person enters, the numbers on a guessed repair are CHECK FIRST, not WORKS.
  const worked = ownResaleReport(res.body.base, 900_000);
  assert.equal(worked.deal.verdict, "CHECK FIRST");
  assert.deepEqual(worked.deal.withheld?.map((w) => w.code), ["OWN_RESALE", "NO_PHOTOS"]);
  assert.deepEqual(worked.noPhotos, { repair: "heavy" });
});

test("a result no photos were read for is stored, reopened and worked again in Deal Studio never as a GO", async () => {
  const { sealResult, resultSealed } = await import("./result-seal.ts");
  const { reportToStore, scenarioVerdictToday } = await import("../deals.ts");
  const { liveReport } = await import("../engine/studio.ts");
  const r = withRentcast([subjectRecord(), ...soldHomes(40)]);
  const res = await r.analyze({ listing: FINDER_REAL, repair: "medium" });
  const report = res.body.report;
  const seal = sealResult("stand-key", "ann", report)!;
  // Saved as it came: CHECK FIRST, the mark kept.
  const kept = reportToStore(report, { real: true, sealed: resultSealed(["stand-key"], "ann", report, seal) });
  assert.ok(kept.ok);
  assert.deepEqual([kept.report.deal.verdict, kept.report.noPhotos], ["CHECK FIRST", { repair: "medium" }]);
  // A browser that sends it back as a GO, mark and all: the seal still checks out, and it is stored as CHECK FIRST.
  const asGo = { ...report, deal: { ...report.deal, verdict: "GO" as const, withheld: undefined, decidingFactor: "x" } };
  assert.equal(resultSealed(["stand-key"], "ann", asGo, seal), true);
  const forced = reportToStore(asGo, { real: true, sealed: true });
  assert.ok(forced.ok);
  assert.equal(forced.report.deal.verdict, "CHECK FIRST");
  // One that takes the mark off as well: the seal no longer checks out, and it is no GO either.
  const { noPhotos: _gone, ...stripped } = asGo;
  void _gone;
  assert.equal(resultSealed(["stand-key"], "ann", stripped, seal), false);
  const strippedStored = reportToStore(stripped, { real: true, sealed: false });
  assert.ok(strippedStored.ok);
  assert.notEqual(strippedStored.report.deal.verdict, "GO");
  // Worked again in Deal Studio, at its own numbers or any that work: CHECK FIRST, for the same reason.
  const live = liveReport(kept.report, { ...kept.report.deal, verdict: "GO" }, { demo: false });
  assert.equal(live.deal.verdict, "CHECK FIRST");
  assert.ok(live.deal.withheld?.some((w) => w.code === "NO_PHOTOS"));
  // A scenario kept with it reads as CHECK FIRST today too.
  assert.equal(scenarioVerdictToday({ report: kept.report, scenario: { snapshot: { verdict: "CHECK FIRST" } } } as never).verdict, "CHECK FIRST");
});

test("a crafted no-photos mark sent back with a save is kept as a valid one: never a GO, and the page can read it", async () => {
  const { reportToStore, dealReport } = await import("../deals.ts");
  const r = withRentcast([subjectRecord(), ...soldHomes(40)]);
  const res = await r.analyze({ listing: FINDER_REAL, repair: "medium" });
  const report = res.body.report;
  // Whatever the mark is made into, with a seal taken as good and the verdict said to be GO: CHECK FIRST, the mark
  // kept as the repair the house's condition (dated) stands for.
  for (const mark of [{ repair: "x" }, true, "x", {}, { repair: "MEDIUM" }]) {
    const sent = { ...report, noPhotos: mark, deal: { ...report.deal, verdict: "GO" as const, withheld: undefined, decidingFactor: "x" } } as unknown as Report;
    const stored = reportToStore(sent, { real: true, sealed: true });
    assert.ok(stored.ok, JSON.stringify(mark));
    assert.deepEqual([stored.report.deal.verdict, stored.report.noPhotos], ["CHECK FIRST", { repair: "medium" }], JSON.stringify(mark));
    // Read back as a saved deal is, it works (the deal page reads it this way).
    const back = dealReport({ report: stored.report } as never);
    assert.deepEqual([back?.report.deal.verdict, back?.report.noPhotos], ["CHECK FIRST", { repair: "medium" }]);
  }
  // A mark set to nothing is no mark: the key goes.
  const none = reportToStore({ ...report, noPhotos: null } as unknown as Report, { real: true, sealed: false });
  assert.ok(none.ok && !("noPhotos" in none.report));
});

test("Deal Studio on a demo result no photos were read for: never a GO either; a demo without the mark keeps its GO", async () => {
  const { liveReport } = await import("../engine/studio.ts");
  const r = rig();
  const res = await r.analyze({ listing: FROM_FINDER, repair: "medium" });
  assert.equal(res.status, 200, JSON.stringify(res.body.error));
  assert.deepEqual([res.body.demo, res.body.report.noPhotos], [true, { repair: "medium" }]);
  const report = res.body.report;
  // Numbers that work, as Deal Studio would have them.
  const working = { ...report.deal, verdict: "GO" as const };
  const live = liveReport(report, working, { demo: true });
  assert.equal(live.deal.verdict, "CHECK FIRST");
  assert.deepEqual(live.deal.withheld?.map((w) => w.code), ["NO_PHOTOS"]);
  // The same demo with no mark keeps its verdict, as every demo does.
  const { noPhotos: _gone, ...plain } = report;
  void _gone;
  assert.equal(liveReport(plain, working, { demo: true }).deal.verdict, "GO");
});

// ---- The renovation price list (2026-11-30) ----

test("analysis: the renovation is priced from the price list in force, and the plan keeps the prices it was priced with", async () => {
  const { RESEARCHED_LIST, priceHouse, priceList } = await import("../engine/prices.ts");
  type Item = { key: string; action: string; costLikely: number; how?: string };
  type Plan = { items: Item[]; rehab: { likely: number }; basis: { sqft: number; baths: number | null; prices?: Record<string, unknown>; addons?: { id: string }[]; priceList?: { version: number; region: string; inRegion: boolean | null } } };
  const t = rig();
  const res = await t.analyze(HOUSE);
  assert.equal(res.status, 200);
  const plan = res.body.plan as unknown as Plan;
  // No list is plugged into this rig: the researched values that ship in code.
  assert.deepEqual([plan.basis.priceList?.version, plan.basis.priceList?.region], [0, "Seattle–Tacoma"]);
  const house = priceHouse(RESEARCHED_LIST, { sqft: plan.basis.sqft, baths: plan.basis.baths });
  const kitchen = plan.items.find((i) => i.key === "kitchen")!;
  assert.deepEqual([kitchen.action, kitchen.costLikely, kitchen.how], ["replace", house.prices.kitchen.replace.likely, "Kitchen · full remodel, same layout: a flat typical price."]);
  const paint = plan.items.find((i) => i.key === "paint")!;
  assert.equal(paint.costLikely, plan.basis.sqft * 3);
  assert.deepEqual(plan.basis.prices, JSON.parse(JSON.stringify(house.prices)));
  assert.ok((plan.basis.addons ?? []).some((a) => a.id === "addon.sewer-scope"));
  // The deal is worked on that renovation.
  assert.equal(res.body.report.deal.terms!.rehab, plan.rehab.likely);

  // The owner's own price: the next analysis uses it; the one above is as it was.
  const owners = priceList([{ id: "kitchen.replace", price: 26_000, low: 20_000, high: 45_000, labor: 0.3 }], { version: 4, updatedAt: "2026-12-01T20:00:00.000Z" });
  const withOwners = createAnalyzeHandler({ ...t.deps, limits: async () => ROOM_LIMITS, prices: async () => owners });
  const again = (await (await withOwners(new Request("http://flip.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(HOUSE) }))).json()) as { plan: Plan };
  assert.deepEqual([again.plan.items.find((i) => i.key === "kitchen")!.costLikely, again.plan.basis.priceList?.version], [26_000, 4]);
  assert.equal(plan.items.find((i) => i.key === "kitchen")!.costLikely, 40_000);
});

test("quick numbers: a renovation nobody typed is the price list's repair for a house in that condition; a typed one is the person's", async () => {
  const { RESEARCHED_LIST, priceHouse, priceList, repairFor } = await import("../engine/prices.ts");
  const { generateMarketData } = await import("../engine/synthetic.ts");
  const { subject, sales } = generateMarketData({ seed: 11, asOf: "2026-09-01" });
  const t = rig();
  const res = await t.evaluate({ subject, sales, asOf: "2026-09-01", deal: { askingPrice: 700_000 } });
  assert.equal(res.status, 200);
  const expected = repairFor(subject.condition, priceHouse(RESEARCHED_LIST, subject))[1];
  assert.ok(Math.abs(res.body.report.deal.terms!.rehab - expected) < 0.01, `${res.body.report.deal.terms!.rehab} is ${expected}`);
  assert.ok(res.body.report.riskFlags.some((f) => f.code === "REHAB_FROM_CONDITION"));
  // The owner's list moves it.
  const owners = priceList([{ id: "paint.refresh", price: 4, low: 1, high: 4, labor: 0.75 }], { version: 2 });
  const handler = createEvaluateHandler({ ...t.deps, prices: async () => owners });
  const moved = (await (await handler(new Request("http://flip.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subject, sales, asOf: "2026-09-01", deal: { askingPrice: 700_000 } }) }))).json()) as Reply;
  assert.ok(moved.report.deal.terms!.rehab > expected);
  // A typed renovation is used as typed.
  const typed = await t.evaluate({ subject, sales, asOf: "2026-09-01", deal: { askingPrice: 700_000, rehab: 61_000 } });
  assert.equal(typed.body.report.deal.terms!.rehab, 61_000);
});

test("analysis: a home the listing calls a condo leaves its outside out of the renovation (usually the association's), and says so", async () => {
  const { SHARED_OUTSIDE } = await import("../engine/prices.ts");
  const { SHARED_REASON } = await import("../engine/renovation.ts");
  type Item = { key: string; action: string; costLikely: number; reason: string };
  type Plan = { items: Item[]; basis: { shared?: string[]; prices?: Record<string, { refresh: { how: string; likely: number } }> } };
  const condo = { ...READ_LISTING, facts: { ...READ_LISTING.facts, propertyType: { value: "Condo", source: "data" } } };
  const r = rig();
  const res = await r.analyze({ photos: HOUSE.photos, listing: condo });
  assert.equal(res.status, 200, JSON.stringify(res.body.error));
  const plan = res.body.plan as unknown as Plan;
  assert.deepEqual(plan.basis.shared, SHARED_OUTSIDE);
  for (const k of SHARED_OUTSIDE) {
    const item = plan.items.find((i) => i.key === k)!;
    assert.deepEqual([item.action, item.costLikely, item.reason], ["skip", 0, SHARED_REASON], k);
    // The line keeps its price (2026-11-30): the person can put it back.
    assert.ok(plan.basis.prices![k].refresh.likely > 0, k);
  }
  // The same listing called a single-family house: nothing is left out.
  const house = await rig().analyze({ photos: HOUSE.photos, listing: { ...condo, facts: { ...condo.facts, propertyType: { value: "Single Family", source: "data" } } } });
  assert.equal((house.body.plan as unknown as Plan).basis.shared, undefined);
  // A townhouse keeps up its own outside unless it pays an association (the re-check of 2026-11-30): with no fee given,
  // or a fee of $0, nothing is left out; with a fee, the outside is.
  // (The test listing gives "HOA dues: $35/mo": taken out for a townhouse that names no fee.)
  const { hoaMonthly: _fee, ...noHoa } = condo.facts;
  void _fee;
  const town = { ...condo, facts: { ...noHoa, propertyType: { value: "Townhouse", source: "data" } } };
  assert.equal(((await rig().analyze({ photos: HOUSE.photos, listing: town })).body.plan as unknown as Plan).basis.shared, undefined);
  const noFee = { ...town, facts: { ...town.facts, hoaMonthly: { value: 0, source: "data" } } };
  assert.equal(((await rig().analyze({ photos: HOUSE.photos, listing: noFee })).body.plan as unknown as Plan).basis.shared, undefined);
  const withFee = { ...town, facts: { ...town.facts, hoaMonthly: { value: 285, source: "data" } } };
  assert.deepEqual(((await rig().analyze({ photos: HOUSE.photos, listing: withFee })).body.plan as unknown as Plan).basis.shared, SHARED_OUTSIDE);
});

test("quick numbers: the renovation nobody typed keeps the price list it was priced from", async () => {
  const { generateMarketData } = await import("../engine/synthetic.ts");
  const { subject, sales } = generateMarketData({ seed: 11, asOf: "2026-09-01" });
  const res = await rig().evaluate({ subject, sales, asOf: "2026-09-01", deal: { askingPrice: 700_000 } });
  assert.deepEqual(res.body.report.rehabPrices, { version: 0, updatedAt: "2026-11-30T20:00:00.000Z", region: "Seattle–Tacoma", factor: 1, inRegion: /^98[0-4]/.test(subject.submarket) ? true : /^\d{5}$/.test(subject.submarket) ? false : null });
  const typed = await rig().evaluate({ subject, sales, asOf: "2026-09-01", deal: { askingPrice: 700_000, rehab: 61_000 } });
  assert.equal(typed.body.report.rehabPrices, undefined, "a renovation the person typed is not the list's");
});

test("quick numbers: a condo's outside, and a townhouse's that pays an association, is left out as in the analysis", async () => {
  const { generateMarketData } = await import("../engine/synthetic.ts");
  const { subject, sales } = generateMarketData({ seed: 11, asOf: "2026-09-01" });
  const run = (extra: Record<string, unknown>) => rig().evaluate({ subject, sales, asOf: "2026-09-01", deal: { askingPrice: 700_000 }, ...extra });
  const house = await run({});
  const condo = await run({ propertyType: "Condo" });
  assert.equal(condo.status, 200);
  assert.equal(condo.body.report.rehabPrices?.shared, true);
  assert.equal(house.body.report.rehabPrices?.shared, undefined);
  assert.ok(house.body.report.rehabPrices, "priced from the list");
  assert.ok(condo.body.report.rehab.likely < house.body.report.rehab.likely, "the outside's jobs are not in a condo's repair");
  // A townhouse: its own outside, unless it pays an association.
  assert.equal((await run({ propertyType: "Townhouse" })).body.report.rehabPrices?.shared, undefined);
  assert.equal((await run({ propertyType: "Townhouse", hoaMonthly: 0 })).body.report.rehabPrices?.shared, undefined);
  const fee = await run({ propertyType: "Townhouse", hoaMonthly: 310 });
  assert.equal(fee.body.report.rehabPrices?.shared, true);
  assert.equal(fee.body.report.rehab.likely, condo.body.report.rehab.likely);
  for (const bad of [{ hoaMonthly: -1 }, { hoaMonthly: "310" }, { hoaMonthly: 1e9 }, { propertyType: 5 }]) assert.equal((await run(bad)).status, 400, JSON.stringify(bad));
});

test("areas (2026-11-30): the kinds the reading gives its areas move no dollar: the same reading, its yard read as 'other' or as 'yard', the same plan and deal", async () => {
  const needs = { ...ASSESSMENT.categoryNeeds, flooring: "replace", paint: "replace", landscaping: "replace", exterior: "refresh" } as PhotoAssessment["categoryNeeds"];
  const rooms = (yardKind: "other" | "yard"): PhotoAssessment["rooms"] => [
    { room: "exterior", label: "Front/garage elevation", condition: 2, finishLevel: "dated", issues: ["faded siding"], keep: ["roofline"], photoIndexes: [1] },
    { room: yardKind, label: "Rear/side yard and garden", condition: 3, finishLevel: "dated", issues: ["bare dirt where lawn would be"], keep: ["mature firs"], photoIndexes: [1] },
    { room: "dining", label: "Dining room", condition: 2, finishLevel: "dated", issues: ["worn carpet"], keep: ["windows"], photoIndexes: [1] },
  ];
  const read = (yardKind: "other" | "yard") => async (): Promise<PhotoReading> => ({ assessment: { ...ASSESSMENT, categoryNeeds: needs, rooms: rooms(yardKind) }, model: "claude-test", inputTokens: 21_000, outputTokens: 1_800 });
  const asOther = await rig({ readPhotos: read("other") }).analyze(HOUSE);
  const asYard = await rig({ readPhotos: read("yard") }).analyze(HOUSE);
  assert.equal(asOther.status, 200);
  assert.equal(asYard.status, 200);
  assert.deepEqual(asYard.body.plan, asOther.body.plan, "the same plan, line for line and dollar for dollar");
  assert.deepEqual(asYard.body.report.deal, asOther.body.report.deal, "the same deal");
  assert.equal(asYard.body.assessment?.rooms[1].room, "yard", "the reading's kinds are kept as read");
  assert.equal(asOther.body.assessment?.rooms[1].room, "other");
});

test("analyze: Find deals' market of a home is kept only with its seal for this person, this home and these figures, within a week", async () => {
  const KEY = "k".repeat(64);
  const r = rig({ sealKey: async () => KEY });
  const market = { at: "2026-11-09", zip: "98338", daysOnMarket: 120, listingType: "Standard", areaDays: { homes: 6, median: 37 }, relisted: 2, trend: { change: -0.08, sales: 80, clear: true } };
  const sealed = (m: typeof market, user = "ann", address = READ_LISTING.address) => ({ ...m, seal: sealMarket(KEY, user, address, m)! });
  const kept = async (m: unknown) => (await r.analyze({ photos: HOUSE.photos, listing: { ...READ_LISTING, market: m } })).body.listing?.market;
  const left = async (m: unknown) => (await r.analyze({ photos: HOUSE.photos, listing: { ...READ_LISTING, market: m } })).body.listing?.marketLeft;
  assert.deepEqual(await kept(sealed(market)), sealed(market));
  assert.equal(await left(sealed(market)), undefined);
  // Left out, and why: the panel says so.
  assert.deepEqual(await left({ ...sealed(market), daysOnMarket: 200 }), { at: "2026-11-09", why: "unchecked" });
  assert.deepEqual(await left(sealed({ ...market, at: "2026-11-01" })), { at: "2026-11-01", why: "old" });
  // A browser cannot say it itself.
  assert.equal((await r.analyze({ photos: HOUSE.photos, listing: { ...READ_LISTING, marketLeft: { at: "2026-11-09", why: "old" } } })).body.listing?.marketLeft, undefined);
  // A figure changed after it was sealed, another person's seal, another home's, no seal at all: dropped.
  assert.equal(await kept({ ...sealed(market), daysOnMarket: 200 }), undefined);
  assert.equal(await kept(sealed(market, "bob")), undefined);
  assert.equal(await kept(sealed(market, "ann", "1 Other Rd, Graham, WA 98338")), undefined);
  assert.equal(await kept(market), undefined);
  // Who listed it is sealed with the rest: another phone number on it is not the search's.
  const fresh = rig({ sealKey: async () => KEY });
  const keptBy = async (m: unknown) => {
    const res = await fresh.analyze({ photos: HOUSE.photos, listing: { ...READ_LISTING, market: m } });
    assert.equal(res.status, 200);
    return res.body.listing?.market as { agent?: unknown } | undefined;
  };
  const withAgent = { ...market, agent: { name: "Robin Madeup", phone: "5550100", email: null } };
  assert.deepEqual((await keptBy(sealed(withAgent as typeof market)))?.agent, withAgent.agent);
  assert.equal(await keptBy({ ...sealed(withAgent as typeof market), agent: { ...withAgent.agent, phone: "5559999" } }), undefined);
  // A search more than a week before the analysis (clock: 2026-11-10), or after it: another week's market.
  assert.equal(await kept(sealed({ ...market, at: "2026-11-01" })), undefined);
  assert.equal(await kept(sealed({ ...market, at: "2026-11-12" })), undefined);
  // No key to check it with: none.
  assert.equal((await rig().analyze({ photos: HOUSE.photos, listing: { ...READ_LISTING, market: sealed(market) } })).body.listing?.market, undefined);
});

test("analyze: a market Find deals sealed survives its link, the analysis page's form and the request, a long address included", async () => {
  const KEY = "q".repeat(64);
  const r = rig({ sealKey: async () => KEY });
  // As RentCast may write it: longer than the 160 characters the analysis page keeps of a handed-over address.
  const address = `13013 224th St E, Building C of the Graham Meadows Estates Homeowners Association, Phase Two, Lot 7, Unit 4B, Rear Entrance off the Service Road, Graham, WA 98338`;
  assert.ok(address.length > 160);
  const market = { at: "2026-11-09", zip: "98338", daysOnMarket: 120, listingType: "Standard", areaDays: { homes: 6, median: 37 }, relisted: 2, trend: { change: -0.08, sales: 80, clear: true } };
  const seal = sealMarket(KEY, "ann", address, market)!;
  const href = analyzeHref({ address, price: 549_000, beds: 4, baths: 3, sqft: 2_340 }, "medium", { ...market, seal });
  const prefill = prefillFromParams(Object.fromEntries(new URL(href, "https://www.renoflip.example").searchParams), r.clock.now)!;
  const listing = listingToSend(formFromPrefill(prefill))!;
  assert.equal(listing.address?.length, 160);
  const res = await r.analyze({ photos: HOUSE.photos, listing: JSON.parse(JSON.stringify(listing)) });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.listing?.market, { ...market, seal });
});

test("analyze with real sold prices: the zip code's market statistics come with the answer, sealed, of the type its sold homes were searched by", async () => {
  const KEY = "s".repeat(64);
  const asked: string[] = [];
  const zipStats = async (zip: string) => {
    asked.push(zip);
    return zipStatsFrom(marketsAnswer(zip, "2026-11-10", { sfCount: (b) => (b === 12 ? 84 : 117), sfDays: (b) => (b === 12 ? 45 : 54), sfPpsf: (b) => (b === 12 ? 432 : 421) }));
  };
  const r = withRentcast([subjectRecord(), ...soldHomes(40)], {}, { zipStats, sealKey: async () => KEY });
  const res = await r.analyze({ listing: PASTED, photos: HOUSE.photos });
  assert.equal(res.status, 200);
  assert.deepEqual(asked, ["98000"]);
  const zm = res.body.zipMarket as Record<string, unknown>;
  // October: the last finished month on November 10th, against October a year before.
  assert.deepEqual({ ...zm, seal: undefined }, { zip: "98000", month: "2026-10", label: "single-family homes", days: { median: 54, homes: 117 }, supply: { now: 117, yearAgo: 84, daysNow: 54, daysAgo: 45 }, asking: { change: -0.0255 }, seal: undefined });
  assert.ok(zipMarketSealed([KEY], "ann", SUBJECT_ADDRESS, zm as never));
  // The record says multi-family, the listing a single home: the sold homes were searched as single homes, and so are
  // the statistics (never the record's type's).
  const mixed = withRentcast([{ ...subjectRecord(), propertyType: "Multi-Family" }, ...soldHomes(40)], {}, { zipStats, sealKey: async () => KEY });
  const one = await mixed.analyze({ listing: { ...PASTED, facts: { propertyType: { value: "Single Family Residence", source: "data" } } }, photos: HOUSE.photos });
  assert.equal(one.status, 200);
  assert.equal((one.body.zipMarket as { label?: string })?.label, "single-family homes");
  // Not to be had, or no key to seal them with: the answer goes on without them.
  assert.equal((await withRentcast([subjectRecord(), ...soldHomes(40)], {}, { zipStats: async () => null, sealKey: async () => KEY }).analyze({ listing: PASTED, photos: HOUSE.photos })).body.zipMarket, undefined);
  assert.equal((await withRentcast([subjectRecord(), ...soldHomes(40)], {}, { zipStats }).analyze({ listing: PASTED, photos: HOUSE.photos })).body.zipMarket, undefined);
  // Nothing asked where they could not be used: a demo (its zip code is made up), no sold homes.
  const count = asked.length;
  await rig({ zipStats, sealKey: async () => KEY }).analyze(HOUSE);
  assert.equal(asked.length, count, "a demo");
  const nothingSold = await withRentcast([subjectRecord()], {}, { zipStats, sealKey: async () => KEY }).analyze({ listing: PASTED, photos: HOUSE.photos });
  assert.deepEqual([nothingSold.body.noSales, asked.length], [true, count], "no sold homes");
  // A listing that says it is under contract: no opening offer to make, nothing asked.
  await withRentcast([subjectRecord(), ...soldHomes(40)], {}, { zipStats, sealKey: async () => KEY }).analyze({ listing: { ...PASTED, facts: { status: { value: "Pending", source: "text" } } }, photos: HOUSE.photos });
  assert.equal(asked.length, count, "under contract");
  // A record with no type: its sold homes were searched as single-family homes, and so are its statistics.
  const untyped = await withRentcast([{ ...subjectRecord(), propertyType: undefined }, ...soldHomes(40)], {}, { zipStats, sealKey: async () => KEY }).analyze({ listing: PASTED, photos: HOUSE.photos });
  assert.equal((untyped.body.zipMarket as { label?: string } | undefined)?.label, "single-family homes");
});

