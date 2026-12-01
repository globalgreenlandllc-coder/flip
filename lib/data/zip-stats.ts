/**
 * A zip code's market statistics from RentCast (2026-12-01, the owner: "use this info in Renoflip for a better, more
 * accurate suggested offer and why this offer"): its HOMES LISTED FOR SALE by month over the last 14, by property type, as
 * RentCast's /markets answers them. They are listings' figures, never sales': how many homes are for sale, the middle
 * of their days on the market, and the middle of their asking prices a square foot.
 *
 * What the opening offer takes from them (zipSignals; lib/engine/offer-advice.ts says it in words), always of the
 * LAST FINISHED month: RentCast's newest month is the one in progress (on its 1st, a copy of the month before; later,
 * part of a month, updated daily), and it is never weighed against a whole month a year before:
 *
 *   days     the middle of the days on the market of the zip code's homes of the home's own type listed that month
 *            (the season is in it: a zip code's homes may go in three weeks in May and take two months in November). The home's own days are
 *            weighed against it.
 *   supply   how many of its type were listed that month against the same month a year before, with their days then
 *            and now (offer-advice.ts says "more competition" only where both moved together).
 *   asking   the middle asking price a square foot of its type that month against the same month a year before.
 *            Asking prices, not sales: said only where sold prices give no trend.
 *
 * Only the home's own type (the type its sold homes were searched by): days rest on MIN_LISTINGS homes or more of it
 * that month, supply and asking on MIN_COMPARE or more in both months; else nothing. Every type together (land lots
 * among them) is never taken for a house's. One lookup per zip code, kept MARKETS_KEPT_DAYS and shared by every search
 * and analysis of it.
 *
 * Pure, but for the question's shape (marketsQuestion), which the asker puts (asker.ts).
 */
import { NotAnswered, NotKept, createAsker, kind, type Question, type RentcastSettings } from "./asker";
import type { DataStore } from "./budget";
import type { Fetcher } from "./rentcast";
import { marketsUrl } from "./rentcast";

export interface ZipFigures {
  /** Homes for sale that month. */
  listings: number;
  /** The middle of their days on the market. */
  medianDays: number | null;
  /** The middle of their asking prices a square foot. */
  medianPpsf: number | null;
}
export interface ZipMonth {
  /** YYYY-MM. */
  month: string;
  all: ZipFigures | null;
  /** By RentCast's property type ("Single Family", "Condo", "Townhouse", …). */
  byType: Record<string, ZipFigures>;
}
export interface ZipStats {
  zip: string;
  /** The day RentCast last updated them (YYYY-MM-DD). */
  updated: string;
  /** Oldest first. */
  months: ZipMonth[];
}

export const MARKETS_KEPT_DAYS = 7;
/** How long the statistics may take to come: a bonus, never what holds a search or an analysis up. */
export const ZIP_STATS_TIMEOUT_MS = 5_000;
/** The fewest homes listed a month's days may rest on. */
export const MIN_LISTINGS = 10;
/** The fewest homes listed, in each of the two months, a year-on-year comparison may rest on. */
export const MIN_COMPARE = 30;
const MAX_MONTHS = 24;
const TYPES = ["Single Family", "Condo", "Townhouse", "Multi-Family", "Manufactured", "Apartment", "Land"];

export const zipStatsKey = (zip: string) => `rentcast:markets:v1:${zip}`;

const num = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null);

function figures(raw: unknown): ZipFigures | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const listings = num(r.totalListings, 0, 1_000_000);
  if (listings === null || !Number.isInteger(listings)) return null;
  return { listings, medianDays: num(r.medianDaysOnMarket, 0, 10_000), medianPpsf: num(r.medianPricePerSquareFoot, 1, 100_000) };
}

function monthOf(raw: unknown, month: string): ZipMonth | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const byType: Record<string, ZipFigures> = {};
  for (const t of Array.isArray(r.dataByPropertyType) ? r.dataByPropertyType.slice(0, 20) : []) {
    const type = (t as { propertyType?: unknown })?.propertyType;
    const f = figures(t);
    if (typeof type === "string" && TYPES.includes(type) && f) byType[type] = f;
  }
  return { month, all: figures(r), byType };
}

/**
 * RentCast's /markets answer, its sale side, as ZipStats; null when it is not a /markets answer at all (RentCast changed
 * its shape: said garbled, and asked again). A /markets answer with no sale figures (rentals only, an empty history) is
 * an answer, of no months: kept a week like a 404, never bought again on every search.
 */
export function zipStatsFrom(raw: unknown): ZipStats | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const zip = typeof r.zipCode === "string" ? r.zipCode : typeof r.zipCode === "number" ? String(r.zipCode).padStart(5, "0") : "";
  if (!/^\d{5}$/.test(zip)) return null;
  const sale = r.saleData && typeof r.saleData === "object" ? (r.saleData as Record<string, unknown>) : {};
  const stamped = typeof sale.lastUpdatedDate === "string" ? sale.lastUpdatedDate.slice(0, 10) : "";
  const updated = /^\d{4}-\d{2}-\d{2}$/.test(stamped) ? stamped : "";
  const history = sale.history && typeof sale.history === "object" ? (sale.history as Record<string, unknown>) : {};
  const months = updated
    ? Object.keys(history)
        .filter((k) => /^\d{4}-\d{2}$/.test(k))
        .sort()
        .slice(-MAX_MONTHS)
        .flatMap((k) => monthOf(history[k], k) ?? [])
    : [];
  return { zip, updated, months };
}

/** The question for a zip code's statistics: one object, kept a week; "no statistics" (RentCast's 404) kept as an answer too. */
export function marketsQuestion(settings: RentcastSettings, zip: string, opts: { timeoutMs: number; keptOnly?: boolean }): Question<ZipStats> {
  return {
    what: "markets",
    key: zipStatsKey(zip),
    url: marketsUrl(settings.baseUrl, zip),
    read: zipStatsFrom,
    single: true,
    emptyIsAnswer: true,
    keptDays: () => MARKETS_KEPT_DAYS,
    timeoutMs: opts.timeoutMs,
    ...(opts.keptOnly ? { keptOnly: true } : {}),
  };
}

/**
 * A zip code's statistics for an analysis: kept a week and shared with Find deals' searches of it, asked of RentCast on
 * this person's lookups where nothing is kept. Null when RentCast is not connected or they cannot be had: the analysis
 * goes on without them.
 */
export function createZipStatsReader(deps: { rentcast: (userId: string | null) => RentcastSettings | null | Promise<RentcastSettings | null>; store: DataStore; now: () => Date; fetcher?: Fetcher }) {
  const asker = createAsker({ store: deps.store, now: deps.now, fetcher: deps.fetcher });
  return async function zipStats(zip: string, userId: string): Promise<ZipStats | null> {
    if (!/^\d{5}$/.test(zip)) return null;
    try {
      const settings = await deps.rentcast(userId);
      if (!settings) return null;
      const got = await asker.question<ZipStats>(settings, marketsQuestion(settings, zip, { timeoutMs: ZIP_STATS_TIMEOUT_MS }), userId, { over: false });
      return got.reply.records[0] ?? null;
    } catch (err) {
      if (!(err instanceof NotKept) && !(err instanceof NotAnswered)) console.error("[analyze] the zip code's statistics could not be read", kind(err));
      return null;
    }
  };
}

/** What the opening offer takes from a zip code's statistics, for a home of `propertyType`. */
export interface ZipSignals {
  zip: string;
  /** The last finished month, the figures' (YYYY-MM). */
  month: string;
  /** What they are of, in words: "single-family homes", "condos", "townhomes", … (the home's own type only). */
  label: string;
  /** That month: the middle of their days on the market, and how many were listed. */
  days: { median: number; homes: number } | null;
  /** How many were listed that month and the same month a year before, and the middle of their days then and now. */
  supply: { now: number; yearAgo: number; daysNow: number; daysAgo: number } | null;
  /** The middle asking price a square foot that month against the same month a year before, as a fraction (−0.07: 7% lower). */
  asking: { change: number } | null;
  /** The server's seal on them, for the person whose analysis read them (lib/listing/market-seal.ts sealZipMarket). */
  seal?: string;
}

const LABELS: Record<string, string> = {
  "Single Family": "single-family homes",
  Condo: "condos",
  Townhouse: "townhomes",
  "Multi-Family": "multi-family homes",
  Manufactured: "manufactured homes",
};

/** The same month a year before `month` (YYYY-MM). */
const yearBefore = (month: string) => `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`;

/**
 * The signals for a home of `propertyType` (RentCast's words: the type its sold homes were searched by; null: none), of
 * the last finished month (the one RentCast last updated in is still in progress) against the same month a year before.
 * Its own type only, MIN_LISTINGS homes or more that month; supply and asking with MIN_COMPARE or more in both months.
 */
export function zipSignals(stats: ZipStats | null | undefined, propertyType: string | null | undefined): ZipSignals | null {
  if (!stats?.months.length || !propertyType || !LABELS[propertyType]) return null;
  const finished = stats.months.filter((m) => m.month < stats.updated.slice(0, 7));
  const now = finished[finished.length - 1];
  if (!now) return null;
  const before = finished.find((m) => m.month === yearBefore(now.month)) ?? null;
  const n = now.byType[propertyType];
  const b = before?.byType[propertyType] ?? null;
  if (!n || n.listings < MIN_LISTINGS) return null;
  const both = !!b && n.listings >= MIN_COMPARE && b.listings >= MIN_COMPARE;
  // The same limits cleanZipSignals holds a saved deal's to (LIMITS): what is shown can always be kept.
  const daysOk = (d: number | null): d is number => d !== null && d >= LIMITS.days[0] && d <= LIMITS.days[1];
  const change = both && n.medianPpsf !== null && b!.medianPpsf !== null ? Math.round((n.medianPpsf / b!.medianPpsf - 1) * 10_000) / 10_000 : null;
  return {
    zip: stats.zip,
    month: now.month,
    label: LABELS[propertyType],
    days: daysOk(n.medianDays) ? { median: n.medianDays, homes: n.listings } : null,
    supply: both && daysOk(n.medianDays) && daysOk(b!.medianDays) ? { now: n.listings, yearAgo: b!.listings, daysNow: n.medianDays, daysAgo: b!.medianDays } : null,
    asking: change !== null && change >= LIMITS.asking[0] && change <= LIMITS.asking[1] ? { change } : null,
  };
}

/** The bounds of a month's middle days and of an asking-price change, for zipSignals and cleanZipSignals alike. */
const LIMITS = { days: [1, 10_000], asking: [-0.5, 0.5] } as const;

/** Zip code signals as a browser or a saved deal sends them back, held to their shape; null when they are not. */
export function cleanZipSignals(value: unknown): ZipSignals | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.zip !== "string" || !/^\d{5}$/.test(v.zip) || typeof v.month !== "string" || !/^\d{4}-\d{2}$/.test(v.month)) return null;
  const label = typeof v.label === "string" && Object.values(LABELS).includes(v.label) ? v.label : null;
  if (!label) return null;
  const d = v.days as Record<string, unknown> | null;
  const s = v.supply as Record<string, unknown> | null;
  const a = v.asking as Record<string, unknown> | null;
  const count = (x: unknown, least: number) => typeof x === "number" && Number.isInteger(x) && x >= least && x <= 1_000_000;
  // The same minimums as zipSignals, again: what comes back is no more than what it could have said.
  return {
    zip: v.zip,
    month: v.month,
    label,
    days: d && num(d.median, ...LIMITS.days) !== null && count(d.homes, MIN_LISTINGS) ? { median: d.median as number, homes: d.homes as number } : null,
    supply:
      s && count(s.now, MIN_COMPARE) && count(s.yearAgo, MIN_COMPARE) && num(s.daysNow, ...LIMITS.days) !== null && num(s.daysAgo, ...LIMITS.days) !== null
        ? { now: s.now as number, yearAgo: s.yearAgo as number, daysNow: s.daysNow as number, daysAgo: s.daysAgo as number }
        : null,
    asking: a && num(a.change, ...LIMITS.asking) !== null ? { change: a.change as number } : null,
    ...(typeof v.seal === "string" && /^[A-Za-z0-9_-]{43}$/.test(v.seal) ? { seal: v.seal } : {}),
  };
}
