import { areaFor } from "@/lib/engine/states";
import { ZIP_STATS_TIMEOUT_MS, marketsQuestion, zipStatsKey, type ZipStats } from "./zip-stats";
import { DEFAULT_DEAL_TERMS, REAL_SALES_CONFIG, REAL_SALES_TIERS, REPAIR_CONDITION, byPromise, haversineMiles, screenListing } from "@/lib/engine";
import type { DealInputs } from "@/lib/engine/types";
import type { ScopeWeight } from "@/lib/engine/money";
import { crewOf, dealTermsFor, type PersonNumbers } from "@/lib/numbers/terms";
import type { PropertyFacts, RepairLevel, Sale, ScreenResult } from "@/lib/engine";
import { RESEARCHED_LIST, feeOf, rehabLaborFor, rehabPerSqftFor, sharedOutside, type PriceList } from "@/lib/engine/prices";
import { addressKey } from "./address-match";
import { NotAnswered, NotKept, PROVIDER, createAsker, kind, within, type RentcastSettings, type Run } from "./asker";
import type { DataStore } from "./budget";
import type { DataSource, FactOverrides, HouseAsk, HouseData } from "./house-data";
import { RENTCAST_PAGE, areaSalesUrl, listingFrom, listingsUrl, saleFrom, type Fetcher, type ListingRecord, type PropertyRecord, type RentcastReply } from "./rentcast";
import { homeMarket, trendOf, zipCeiling, zipDays, type HomeMarket } from "./market-signals";

/**
 * The deal finder: the homes for sale in an area, each given a first look
 * (lib/engine/screen.ts) against the homes sold in that area in the last
 * year, so that the few worth a closer look stand out.
 *
 * What is asked, for each zip code searched:
 *
 *   - its homes for sale of the kind searched (RentCast's sale listings),
 *     whatever their price: one request (500 at most; more is said to be a
 *     part), kept a day, since listings are updated daily;
 *   - the homes of that kind sold there in the last twelve months: one or two
 *     requests (1,000 at most), kept a week, like the comps of an analysis.
 *
 * So a zip code and kind of home not searched today costs two or three
 * lookups, and nothing again that day, whatever the price range, profit or
 * repair. `estimate` says before a search what it may cost, from what is
 * kept, asking nothing. Every lookup goes through the same budget, person's
 * share and rules as an analysis (asker.ts).
 *
 * RentCast gives no photos and no description for a home for sale, so the
 * repair is the person's guess (light, medium or heavy), and every number
 * here is a first look, never a verdict. `check` then looks at a few chosen
 * homes one by one, the way an analysis does before its photos are read:
 * the house's own public record and the homes sold right around it. It works
 * from the search as it was kept: it never searches an area again.
 */

export const MAX_ZIPS = 5;
/** The most homes one `check` looks at: each may cost up to five lookups. */
export const MAX_CHECK = 5;
/** The most homes one answer lists, the most promising first. */
export const MAX_HOMES_SHOWN = 1_000;
const LISTINGS_KEPT_DAYS = 1;
const AREA_SALES_KEPT_DAYS = 7;
export const MAX_LISTING_PAGES = 1;
export const MAX_SALES_PAGES = 2;
/** The most lookups one zip code costs a search. */
/** Its homes for sale, its sold homes, and once a week its market statistics (zip-stats.ts). */
export const MOST_PER_ZIP = MAX_LISTING_PAGES + MAX_SALES_PAGES + 1;
/** Twelve months, in whole months of 31 days. */
const SALES_DAYS = 372;
/** All the asking for one search may take this long. Its route has two minutes. */
const SEARCH_DEADLINE_MS = 60_000;
/** All of one `check`, from the moment it is asked: no house is started with less than an analysis's own limit left. */
const CHECK_DEADLINE_MS = 100_000;
const HOUSE_LIMIT_MS = 40_000;
/** How long counting the month's lookups may take. */
const COUNT_LIMIT_MS = 5_000;
/** The engine compares a home with sales out to a mile; a little over that is all it is handed. */
const REACH_MILES = 1.05;

export type HomeType = "Single Family" | "Townhouse" | "Condo";
export const HOME_TYPES_SEARCHED: HomeType[] = ["Single Family", "Townhouse", "Condo"];

export interface DealSearch {
  /** One to MAX_ZIPS five-digit zip codes. */
  zips: string[];
  /** The asking prices searched, from and to. */
  price: [number, number];
  /** The profit wanted after the renovation and the sale, after every cost. */
  targetProfit: number;
  repair: RepairLevel;
  propertyType: HomeType;
}

/**
 * ok: read. budget / your-share / admins: the lookups are used up (everyone's, this person's share, the admins' pool). unavailable: RentCast did not answer in time.
 * refused: RentCast turned flip away. late: the search ran out of time before the zip code was read in full.
 * not-kept: a closer look works from the search as it was kept, and nothing was kept for the zip code.
 */
export type AreaStatus = "ok" | "budget" | "your-share" | "admins" | "unavailable" | "refused" | "late" | "not-kept";

export interface AreaRead {
  zip: string;
  status: AreaStatus;
  /** Why the zip code could not be read, said for the person. */
  message?: string;
  /** Homes for sale RentCast returned, and whether more were for sale than were read. */
  listings: { found: number; sampled: boolean; readAt: string | null };
  /** Homes sold there in the last twelve months: returned, with a usable price and size, and whether more sold than were read. */
  sales: { found: number; usable: number; sampled: boolean; newestSale: string | null; readAt: string | null };
}

export interface CheckedHome {
  /**
   * "ok": looked at on its own. "demo": real data could not be had for it, and `message` says why. "skipped": not
   * reached in time. "limit": its ZIP code's checked homes are used up (Check homes: lib/billing/zip-gate.ts), nothing
   * was looked up for it.
   */
  status: "ok" | "demo" | "skipped" | "limit";
  message?: string;
  screen?: ScreenResult;
  source?: DataSource;
}

export interface FoundHome {
  listing: ListingRecord;
  screen: ScreenResult;
  /** What the search's own homes say about its market, for how low to open (market-signals.ts, offer-advice.ts). */
  market?: HomeMarket;
  /** The server's seal on its market for the person who searched, so its full analysis can carry it (lib/listing/market-seal.ts). */
  marketSeal?: string;
  /** Why the home could not be valued, when it could not. */
  why?: string;
  checked?: CheckedHome;
}

export interface DealSearchAnswer {
  /** False when real sold prices are not connected: nothing was searched. */
  connected: boolean;
  areas: AreaRead[];
  /** The homes for sale in the price range, the most promising first: MAX_HOMES_SHOWN at most. */
  homes: FoundHome[];
  /** How many homes for sale are in the price range, listed or not. */
  inRange: number;
  /** Homes for sale that were read and are outside the price range. */
  outOfRange: number;
  /** The lookups of the last 31 days: everyone's (the admins' own pool's, for an admin) and this person's. Null when they could not be counted. */
  lookups: { used: number; of: number; mine: number; myShare: number; admins?: boolean } | null;
  /** The day the homes were valued on (YYYY-MM-DD). */
  asOf: string;
  /** For a closer look: the homes chosen that are not in the search as it was kept. */
  notFound?: string[];
}

/** What a search may cost before it is made: for each zip code, the most lookups it may use (0 when all it needs was kept today). */
export interface DealSearchEstimate {
  connected: boolean;
  zips: { zip: string; upTo: number }[];
  upTo: number;
  lookups: DealSearchAnswer["lookups"];
}

/**
 * Check homes as an allowance (lib/billing/zip-gate.ts): asked with the homes about to be looked at, before anything is
 * looked up, it says which may go ahead (null: all of them, there is no allowance here); told afterwards which gave a
 * result and which did not.
 */
export interface CheckGateHooks {
  before(homes: { id: string; zip: string | null }[]): Promise<{ allowed: string[]; message: (zip: string | null) => string } | null>;
  after(result: { done: string[]; failed: string[] }): Promise<void>;
}

export interface DealFinderDeps {
  /** RentCast's settings for the person asking, or null when it is not connected (see HouseDataDeps.rentcast). */
  rentcast: (userId: string | null) => RentcastSettings | null | Promise<RentcastSettings | null>;
  store: DataStore;
  now: () => Date;
  /** A house's own data, as an analysis gets it (house-data.ts): for `check`. */
  houseData: (ask: HouseAsk) => Promise<HouseData>;
  fetcher?: Fetcher;
  /** All the asking for one search may take this long. Default SEARCH_DEADLINE_MS; a test sets it. */
  deadlineMs?: number;
  /** All of one check. Default CHECK_DEADLINE_MS; a test sets it. */
  checkDeadlineMs?: number;
  /** The most one house of a check may take. Default HOUSE_LIMIT_MS; a test sets it. */
  houseLimitMs?: number;
  bookkeepingMs?: number;
  /** The renovation price list in force (lib/pricing/store.ts): a repair level is its jobs, priced for each home. Absent: the researched values. */
  prices?: () => Promise<PriceList>;
  /**
   * The person's own numbers ("My numbers", lib/numbers): each home is screened with them, so "hot" means hot for this
   * person. Absent: the six rough numbers every screen had before.
   */
  numbers?: (userId: string) => Promise<PersonNumbers>;
  /**
   * Read each zip code's market statistics too (zip-stats.ts): one lookup a zip code a week, shared by every search and
   * analysis of it, for where to open. The deployment turns it on (app/api/v1/deals/finder.ts); off, nothing is asked.
   */
  marketStats?: boolean;
}

/** How heavy the work of a repair level is, for the months a deal is held (My numbers). */
const REPAIR_WEIGHT: Record<DealSearch["repair"], ScopeWeight> = { light: "cosmetic", medium: "ready", heavy: "heavy" };

/**
 * The terms one home is screened with: the person's own (the search's target standing over theirs, the months by the
 * repair level, the house's state by its zip code, its tax from the record when a closer look read it), or the rough
 * ones. `crew`: the person's crew against typical prices.
 */
function screenTerms(person: PersonNumbers | null, search: DealSearch, home: { address: string | null; zip: string | null; sqft: number | null; propertyTax?: { year: number; total: number } | null }, asOf: string): { terms: Omit<DealInputs, "askingPrice" | "rehab">; crew: number } {
  if (!person) return { terms: { ...DEFAULT_DEAL_TERMS, targetProfit: search.targetProfit }, crew: 0 };
  const tax = home.propertyTax;
  const terms = dealTermsFor(person, { rehab: 0, sqft: home.sqft, weight: REPAIR_WEIGHT[search.repair], house: { places: [home.address, home.zip], asOf, ...(tax ? { taxAnnual: tax.total, taxYear: tax.year } : {}) }, overrides: { targetProfit: search.targetProfit } });
  return { terms, crew: crewOf(person) };
}

export interface DealFinder {
  estimate(search: DealSearch, userId: string): Promise<DealSearchEstimate>;
  find(search: DealSearch, userId: string): Promise<DealSearchAnswer>;
  /**
   * Several searches at once (a person's setups, lib/finder/setups.ts), each answered as `find` answers it. The zip
   * codes of each kind of home are read once for all the searches of that kind, so searches that differ only in price,
   * profit or repair cost what one of them does.
   */
  findMany(searches: DealSearch[], userId: string, /** Only from what is kept: nothing is asked of the provider, and a zip code not kept says so (not-kept). */ keptOnly?: boolean): Promise<DealSearchAnswer[]>;
  /** What `findMany` may cost, from what is kept, asking nothing: each zip code and kind of home counted once. */
  estimateMany(searches: DealSearch[], userId: string): Promise<DealSearchEstimate>;
  /** The search as it was kept (nothing is searched again), with the chosen homes, MAX_CHECK at most, looked at one by one. */
  check(search: DealSearch, ids: string[], userId: string, gate?: CheckGateHooks): Promise<DealSearchAnswer>;
}

const DAY_MS = 86_400_000;
const longDate = (d: Date) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

function areaMessage(status: AreaStatus, zip: string, opensAt?: Date): string | undefined {
  const opens = opensAt ? `; more open up on ${longDate(opensAt)}` : "";
  switch (status) {
    case "budget":
      return `RenoFlip's real sold-price lookups are used up for now${opens}, so ${zip} could not be searched.`;
    case "your-share":
      return `You have used your share of real sold-price lookups for now${opens}, so ${zip} could not be searched.`;
    case "admins":
      return `The admins' testing lookups are used up for now${opens}, so ${zip} could not be searched. Customers' lookups are not touched.`;
    case "unavailable":
      return `The service RenoFlip reads homes for sale from did not answer for ${zip} just now. Search again in a few minutes.`;
    case "refused":
      return `The service RenoFlip reads homes for sale from turned RenoFlip away, so ${zip} could not be searched. That is ours to fix, and searching again will not help until it is.`;
    case "late":
      return `The search ran out of time before ${zip} was read in full. Search again to include it: what was read is kept.`;
    case "not-kept":
      return `${zip} is not in the search as it was kept today, so its homes could not be looked at. Search again first.`;
    default:
      return undefined;
  }
}

/** Not an answer from RentCast: why. */
class Refused extends Error {
  constructor(readonly status: number) {
    super(`status ${status}`);
  }
}

/** The search's own time ran out before a question was asked: nothing was sent for it. */
class OutOfTime extends Error {}

const listingsKey = (zip: string, type: string, page: number) => `${PROVIDER}:listings:v1:${zip}:${type}:${page}`;
const salesKey = (zip: string, type: string, page: number) => `${PROVIDER}:area-sales:v1:${zip}:${type}:${SALES_DAYS}:${page}`;

/** The sold homes near a point, quickly: sorted by latitude once, then only those within REACH_MILES of each home are looked at. */
function nearIndex(sales: Sale[]) {
  const sorted = [...sales].sort((a, b) => a.lat - b.lat);
  const lats = sorted.map((s) => s.lat);
  return (lat: number, lng: number): Sale[] => {
    const dLat = REACH_MILES / 69.0;
    const dLng = REACH_MILES / (69.17 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
    let lo = 0;
    let hi = lats.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (lats[mid] < lat - dLat) lo = mid + 1;
      else hi = mid;
    }
    const out: Sale[] = [];
    for (let i = lo; i < sorted.length && sorted[i].lat <= lat + dLat; i++) {
      if (Math.abs(sorted[i].lng - lng) <= dLng) out.push(sorted[i]);
    }
    return out;
  };
}

export function createDealFinder(deps: DealFinderDeps): DealFinder {
  const asker = createAsker({ store: deps.store, now: deps.now, fetcher: deps.fetcher, bookkeepingMs: deps.bookkeepingMs });
  const today = () => deps.now().toISOString().slice(0, 10);

  /** Every page of one search (up to `pages`), as one list: read, sampled (more matched than were read), and when the oldest page was read. */
  async function pages<T>(
    settings: RentcastSettings,
    ask: (page: number) => { what: string; key: string; url: string; read?: (raw: unknown) => T | null; keptDays: number },
    maxPages: number,
    userId: string,
    run: Run,
    timeLeft: () => number,
    keptOnly: boolean,
  ) {
    const records: T[] = [];
    let readAt: Date | null = null;
    let sampled = false;
    for (let page = 0; page < maxPages; page++) {
      const q = ask(page);
      const got = await asker.question<T>(settings, { what: q.what, key: q.key, url: q.url, read: q.read, emptyIsAnswer: true, keptOnly, keptDays: () => q.keptDays, timeoutMs: timeLeft() }, userId, run);
      const reply: RentcastReply<T> = got.reply;
      if (reply.status === 404) break;
      if (reply.status !== 200 || reply.garbled) throw new Refused(reply.status);
      records.push(...reply.records);
      if (readAt === null || got.readAt < readAt) readAt = got.readAt;
      const more = reply.total === null ? reply.returned >= RENTCAST_PAGE : reply.total > (page + 1) * RENTCAST_PAGE;
      if (!more) break;
      if (page === maxPages - 1) sampled = true;
    }
    return { records, readAt, sampled };
  }

  async function readArea(settings: RentcastSettings, zip: string, type: HomeType, userId: string, run: Run, timeLeft: () => number, keptOnly: boolean): Promise<{ area: AreaRead; listings: ListingRecord[]; sales: PropertyRecord[]; stats: ZipStats | null }> {
    const empty = { listings: { found: 0, sampled: false, readAt: null }, sales: { found: 0, usable: 0, sampled: false, newestSale: null, readAt: null } };
    try {
      const listed = await pages<ListingRecord>(
        settings,
        (page) => ({ what: "listings", key: listingsKey(zip, type, page), url: listingsUrl(settings.baseUrl, { zip, propertyType: type, offset: page * RENTCAST_PAGE }), read: listingFrom, keptDays: LISTINGS_KEPT_DAYS }),
        MAX_LISTING_PAGES,
        userId,
        run,
        timeLeft,
        keptOnly,
      );
      const sold = await pages<PropertyRecord>(
        settings,
        (page) => ({ what: "area-sales", key: salesKey(zip, type, page), url: areaSalesUrl(settings.baseUrl, { zip, propertyType: type, days: SALES_DAYS, offset: page * RENTCAST_PAGE }), keptDays: AREA_SALES_KEPT_DAYS }),
        MAX_SALES_PAGES,
        userId,
        run,
        timeLeft,
        keptOnly,
      );
      const usable = sold.records.flatMap((r) => saleFrom(r) ?? []);
      const newestSale = usable.reduce<string | null>((newest, s) => (newest === null || s.saleDate > newest ? s.saleDate : newest), null);
      return {
        stats: null,
        area: {
          zip,
          status: "ok",
          listings: { found: listed.records.length, sampled: listed.sampled, readAt: listed.readAt?.toISOString() ?? null },
          sales: { found: sold.records.length, usable: usable.length, sampled: sold.sampled, newestSale, readAt: sold.readAt?.toISOString() ?? null },
        },
        listings: listed.records,
        sales: sold.records,
      };
    } catch (err) {
      let status: AreaStatus = "unavailable";
      let opensAt: Date | undefined;
      if (err instanceof NotAnswered) [status, opensAt] = [err.code, err.opensAt];
      else if (err instanceof Refused) status = err.status === 401 || err.status === 403 ? "refused" : "unavailable";
      else if (err instanceof OutOfTime) status = "late";
      else if (err instanceof NotKept) status = "not-kept";
      else console.error("[deals] an area could not be read", kind(err));
      return { area: { zip, status, message: areaMessage(status, zip, opensAt), ...empty }, listings: [], sales: [], stats: null };
    }
  }

  async function lookups(settings: RentcastSettings, userId: string): Promise<DealSearchAnswer["lookups"]> {
    try {
      const since = new Date(deps.now().getTime() - settings.budget.windowDays * DAY_MS);
      const counts = await within(deps.store.counted({ provider: PROVIDER, since, userId, pool: settings.budget.pool }), COUNT_LIMIT_MS);
      return { used: counts.all, of: settings.budget.requests, mine: counts.mine, myShare: settings.budget.perPerson, ...(settings.budget.pool?.name === "admins" ? { admins: true } : {}) };
    } catch (err) {
      console.error("[deals] the lookups could not be counted", kind(err));
      return null;
    }
  }

  function screenAll(search: DealSearch, listings: ListingRecord[], records: PropertyRecord[], asOf: string, person: PersonNumbers | null, list: PriceList, zipStats: Map<string, ZipStats> = new Map()): { homes: FoundHome[]; inRange: number; outOfRange: number } {
    // One pool of sold homes for the whole search: a home near the edge of one zip code is valued against the next one's too, if that was searched.
    const byId = new Map<string, Sale>();
    for (const r of records) {
      const sale = saleFrom(r);
      if (sale && !byId.has(sale.id)) byId.set(sale.id, sale);
    }
    const near = nearIndex([...byId.values()]);
    // The market around each home, from what was read (no lookup): the zip codes' days on the market, and their sold
    // prices a square foot over the year.
    const days = zipDays(listings);
    const byZip = new Map<string, Sale[]>();
    for (const sale of byId.values()) {
      const list = byZip.get(sale.submarket) ?? [];
      list.push(sale);
      byZip.set(sale.submarket, list);
    }
    const trends = new Map<string, ReturnType<typeof trendOf>>();
    const trendFor = (zip: string | null) => {
      if (!zip) return null;
      if (!trends.has(zip)) trends.set(zip, trendOf(byZip.get(zip) ?? [], asOf));
      return trends.get(zip) ?? null;
    };
    const keys = new Map<Sale, string>();
    const keyOf = (s: Sale) => {
      let k = keys.get(s);
      if (k === undefined) keys.set(s, (k = addressKey(s.address ?? "")));
      return k;
    };
    // The days each address's own sales were recorded (a listing that ended in one is not "taken off the market").
    const salesByAddress = new Map<string, string[]>();
    for (const sale of byId.values()) {
      if (!sale.address) continue;
      const k = keyOf(sale);
      const list = salesByAddress.get(k) ?? [];
      list.push(sale.saleDate);
      salesByAddress.set(k, list);
    }
    const ownSalesOf = (address: string) => salesByAddress.get(addressKey(address)) ?? [];
    const condition = REPAIR_CONDITION[search.repair];
    const tiers = REAL_SALES_TIERS.slice(0, 3);
    const widest = tiers[tiers.length - 1];
    const seen = new Set<string>();
    const homes: FoundHome[] = [];
    let outOfRange = 0;
    for (const listing of listings) {
      if (seen.has(listing.id)) continue;
      seen.add(listing.id);
      if (listing.price < search.price[0] || listing.price > search.price[1]) {
        outOfRange++;
        continue;
      }
      if (listing.sqft === null) {
        const market = homeMarket({ listing, zipDays: days, trend: trendFor(listing.zip), ownSales: ownSalesOf(listing.address), zipStats: listing.zip ? zipStats.get(listing.zip) : null });
        homes.push({ listing, market, why: "The listing does not give the living area, so it cannot be compared with sold homes.", screen: { heat: "unknown", arv: null, rehab: { low: 0, likely: 0, high: 0 }, profit: null, worstCaseProfit: null, maxOffer: null } });
        continue;
      }
      // The home's own last sale is not one of its comps.
      const own = addressKey(listing.address);
      const comps = near(listing.lat, listing.lng).filter((s) => s.id !== listing.id && keyOf(s) !== own);
      const subject: PropertyFacts = { id: listing.id, lat: listing.lat, lng: listing.lng, submarket: listing.zip ?? "zip not on record", sqft: listing.sqft, lotSqft: listing.lotSqft, beds: listing.beds, baths: listing.baths, yearBuilt: listing.yearBuilt, garage: null, condition };
      const { terms, crew } = screenTerms(person, search, { address: listing.address, zip: listing.zip, sqft: listing.sqft }, asOf);
      // A condo's outside, or a townhome's that pays an association (the listing's fee), is left out (prices.ts sharedOutside).
      const shared = sharedOutside({ types: [listing.propertyType ?? search.propertyType], hoaMonthly: feeOf(listing.hoaMonthly), address: listing.address });
      // Priced for the home's area outside Seattle–Tacoma, where RenoFlip has its cost factor (states.ts areaFor; none yet).
      const area = areaFor({ zip: listing.zip });
      const screen = screenListing({ subject, askingPrice: listing.price, sales: comps, asOf, config: { ...REAL_SALES_CONFIG, rehabPerSqft: rehabPerSqftFor(list, subject, { shared, area }), rehabLabor: rehabLaborFor(list, subject, { shared, area }) }, tiers, terms, crew });
      let why: string | undefined;
      if (screen.heat === "unknown") {
        // Said by what was there: no sale of its size near it, or sales left out for what differs from it.
        const sqft = listing.sqft;
        const similar = comps.filter((s) => Math.abs(s.sqft - sqft) / sqft <= widest.sqftTolerance && haversineMiles(listing.lat, listing.lng, s.lat, s.lng) <= widest.radiusMiles).length;
        why =
          similar === 0
            ? "No home of similar size sold within a mile of it in the last twelve months, in the zip codes searched."
            : `${similar} home${similar === 1 ? "" : "s"} of similar size sold within a mile of it, but none is close enough to it, once what differs between them is counted, to value it from.`;
      }
      // The top of what homes its size sold for in its zip code over the year: from the sales read, no lookup.
      const ceiling = listing.zip ? zipCeiling(byZip.get(listing.zip) ?? [], listing.zip, listing.sqft, asOf) : null;
      const market = homeMarket({ listing, zipDays: days, trend: trendFor(listing.zip), ownSales: ownSalesOf(listing.address), zipStats: listing.zip ? zipStats.get(listing.zip) : null, ceiling });
      homes.push({ listing, screen, market, ...(why ? { why } : {}) });
    }
    homes.sort(byPromise);
    return { homes: homes.slice(0, MAX_HOMES_SHOWN), inRange: homes.length, outOfRange };
  }

  /**
   * One or several searches. What is read depends only on the zip codes and the kind of home: each such group is read
   * once (its homes for sale whatever their price, its sold homes), and every search of the group is then worked out
   * from that same read, each with its own price range, profit and repair. One clock for all of it.
   */
  async function searchMany(searches: DealSearch[], userId: string, keptOnly: boolean): Promise<DealSearchAnswer[]> {
    const asOf = today();
    const settings = await deps.rentcast(userId);
    if (!settings) return searches.map(() => ({ connected: false, areas: [], homes: [], inRange: 0, outOfRange: 0, lookups: null, asOf }));
    const run: Run = { over: false };
    const began = performance.now();
    const deadline = deps.deadlineMs ?? SEARCH_DEADLINE_MS;
    const timeLeft = () => {
      const left = deadline - (performance.now() - began);
      if (left < 2_000) throw new OutOfTime();
      return Math.min(20_000, left);
    };
    const groupOf = (search: DealSearch) => `${search.propertyType}|${search.zips.join(",")}`;
    const groups = new Map<string, Awaited<ReturnType<typeof readArea>>[]>();
    try {
      for (const search of searches) {
        if (groups.has(groupOf(search))) continue;
        // The zip codes one after another: the same budget is counted for each, and a search of five costs what five searches do.
        const read: Awaited<ReturnType<typeof readArea>>[] = [];
        groups.set(groupOf(search), read);
        for (const zip of search.zips) read.push(await readArea(settings, zip, search.propertyType, userId, run, timeLeft, keptOnly));
        // Then each zip code's market statistics (zip-stats.ts), a bonus: only after every zip code's own homes were read
        // (they never take the budget or the time those need), only where homes for sale came back, with a short limit,
        // one lookup a week shared by every search of the zip code. Not to be had, and the search goes on without them.
        if (deps.marketStats) {
          // All the zip codes at once, under one limit: a hung service costs the search ZIP_STATS_TIMEOUT_MS, once.
          let limit = 0;
          try {
            limit = Math.min(ZIP_STATS_TIMEOUT_MS, timeLeft());
          } catch {
            limit = 0;
          }
          if (limit > 0) {
            await Promise.all(
              read
                .filter((r) => r.area.status === "ok" && r.listings.length > 0)
                .map(async (r) => {
                  try {
                    const got = await asker.question<ZipStats>(settings, marketsQuestion(settings, r.area.zip, { timeoutMs: limit, keptOnly }), userId, run);
                    r.stats = got.reply.records[0] ?? null;
                  } catch (err) {
                    if (!(err instanceof NotKept) && !(err instanceof NotAnswered)) console.error("[deals] the zip code's statistics could not be read", kind(err));
                  }
                }),
            );
          }
        }
      }
    } finally {
      run.over = true;
    }
    const person = deps.numbers ? await deps.numbers(userId) : null;
    const list = deps.prices ? await deps.prices() : RESEARCHED_LIST;
    const answers = searches.map((search) => {
      const read = groups.get(groupOf(search)) ?? [];
      const { homes, inRange, outOfRange } = screenAll(
        search,
        read.flatMap((r) => r.listings),
        read.flatMap((r) => r.sales),
        asOf,
        person,
        list,
        new Map(read.flatMap((r) => (r.stats ? [[r.area.zip, r.stats] as const] : []))),
      );
      return { connected: true, areas: read.map((r) => r.area), homes, inRange, outOfRange };
    });
    // Counted once, after everything was read: the same for each answer.
    const counted = await lookups(settings, userId);
    return answers.map((a) => ({ ...a, lookups: counted, asOf }));
  }

  const searchAreas = async (search: DealSearch, userId: string, keptOnly: boolean): Promise<DealSearchAnswer> => (await searchMany([search], userId, keptOnly))[0];

  /** The kept answer under `key`, without asking anything; null when nothing is kept (or the database cannot say). */
  async function kept(key: string): Promise<{ total: number | null; returned: number } | null> {
    try {
      const got = await within(deps.store.cacheGet(key, deps.now()), COUNT_LIMIT_MS);
      if (!got) return null;
      const parsed = JSON.parse(got.payload) as { total?: number | null; returned?: number; records?: unknown[] };
      return Array.isArray(parsed.records) ? { total: parsed.total ?? null, returned: parsed.returned ?? parsed.records.length } : null;
    } catch {
      return null;
    }
  }

  async function estimateMany(searches: DealSearch[], userId: string): Promise<DealSearchEstimate> {
    const settings = await deps.rentcast(userId);
    if (!settings) return { connected: false, zips: [], upTo: 0, lookups: null };
    const perZip = new Map<string, number>();
    const counted = new Set<string>();
    for (const search of searches) {
      const type = search.propertyType;
      for (const zip of search.zips) {
        if (counted.has(`${zip}|${type}`)) continue;
        counted.add(`${zip}|${type}`);
        let upTo = (await kept(listingsKey(zip, type, 0))) ? 0 : MAX_LISTING_PAGES;
        // Sold homes: the first page, and the second only where the first says more sold than it holds.
        const first = await kept(salesKey(zip, type, 0));
        if (!first) upTo += MAX_SALES_PAGES;
        else if ((first.total ?? (first.returned >= RENTCAST_PAGE ? Infinity : 0)) > RENTCAST_PAGE && !(await kept(salesKey(zip, type, 1)))) upTo += 1;
        // Its market statistics, once a week: the zip code's, whatever the kind of home, so counted once.
        if (deps.marketStats && !perZip.has(zip) && !(await kept(zipStatsKey(zip)))) upTo += 1;
        perZip.set(zip, (perZip.get(zip) ?? 0) + upTo);
      }
    }
    const zips = [...perZip].map(([zip, upTo]) => ({ zip, upTo }));
    return { connected: true, zips, upTo: zips.reduce((sum, z) => sum + z.upTo, 0), lookups: await lookups(settings, userId) };
  }

  async function check(search: DealSearch, ids: string[], userId: string, gate?: CheckGateHooks): Promise<DealSearchAnswer> {
    // One clock for all of it, from the moment it is asked.
    const began = performance.now();
    const found = await searchAreas(search, userId, true);
    if (!found.connected) return found;
    const asked = [...new Set(ids)].slice(0, MAX_CHECK);
    const person = deps.numbers ? await deps.numbers(userId) : null;
    const checkList = deps.prices ? await deps.prices() : RESEARCHED_LIST;
    const notFound: string[] = [];
    const deadline = deps.checkDeadlineMs ?? CHECK_DEADLINE_MS;
    const houseLimit = deps.houseLimitMs ?? HOUSE_LIMIT_MS;
    // The allowance, before anything is looked up: the homes that may go ahead (all of them where there is none).
    const known = asked.map((id) => found.homes.find((h) => h.listing.id === id)).filter((h): h is FoundHome => Boolean(h));
    const held = gate ? await gate.before(known.map((h) => ({ id: h.listing.id, zip: h.listing.zip }))) : null;
    const may = held ? new Set(held.allowed) : null;
    const tried: string[] = [];
    // The allowance settled: a home whose closer look gave a result keeps its place; every other home let through
    // gives its place back, the ones never reached included.
    const settle = async () => {
      if (!gate || !held) return;
      const let_ = known.map((h) => h.listing.id).filter((id) => may?.has(id));
      const done = let_.filter((id) => found.homes.find((h) => h.listing.id === id)?.checked?.status === "ok");
      await gate.after({ done, failed: let_.filter((id) => !done.includes(id)) });
    };
    try {
    for (const id of asked) {
      const home = found.homes.find((h) => h.listing.id === id);
      if (!home) {
        notFound.push(id);
        continue;
      }
      if (may && held && !may.has(id)) {
        home.checked = { status: "limit", message: held.message(home.listing.zip) };
        continue;
      }
      tried.push(id);
      if (performance.now() - began > deadline - houseLimit) {
        home.checked = { status: "skipped", message: "Not reached this time. Check it again." };
        continue;
      }
      const { listing } = home;
      // What the listing says of the house stands over the record's, as in an analysis.
      const overrides: FactOverrides = {};
      for (const [key, value] of [["sqft", listing.sqft], ["lotSqft", listing.lotSqft], ["beds", listing.beds], ["baths", listing.baths], ["yearBuilt", listing.yearBuilt]] as const) {
        if (value !== null) overrides[key] = value;
      }
      const data = await deps.houseData({ address: listing.address, overrides, userId, asOf: found.asOf });
      if (data.demo || !data.source) {
        home.checked = { status: "demo", message: data.fallback?.message ?? "Real sold prices could not be had for this home." };
        continue;
      }
      const { terms, crew } = screenTerms(person, search, { address: listing.address, zip: listing.zip, sqft: data.facts.sqft, propertyTax: data.source.record.propertyTax }, found.asOf);
      // A condo's outside, or a townhome's that pays an association (the listing's fee or the record's), is left out.
      const shared = sharedOutside({ types: [data.source?.record.propertyType, listing.propertyType ?? search.propertyType], hoaMonthly: feeOf(listing.hoaMonthly, data.source?.record.hoaMonthly), address: listing.address });
      const area = areaFor({ zip: listing.zip });
      const screen = screenListing({ subject: { ...data.facts, condition: REPAIR_CONDITION[search.repair] }, askingPrice: listing.price, sales: data.sales, asOf: found.asOf, config: { ...data.config, rehabPerSqft: rehabPerSqftFor(checkList, data.facts, { shared, area }), rehabLabor: rehabLaborFor(checkList, data.facts, { shared, area }) }, tiers: data.tiers, terms, crew, withComps: true });
      home.checked = { status: "ok", screen, source: data.source };
    }
    } catch (err) {
      // A look that threw (the review of 2026-12-02): the places are settled before the error goes on, so none stays
      // held for a look that never gave anything.
      await settle().catch(() => undefined);
      throw err;
    }
    await settle();
    const settings = await deps.rentcast(userId);
    return { ...found, ...(notFound.length ? { notFound } : {}), lookups: settings ? await lookups(settings, userId) : found.lookups };
  }

  return { estimate: (search, userId) => estimateMany([search], userId), find: (search, userId) => searchAreas(search, userId, false), findMany: (searches, userId, keptOnly = false) => searchMany(searches, userId, keptOnly), estimateMany, check };
}
