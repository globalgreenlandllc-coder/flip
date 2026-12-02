/**
 * A home's market as Find deals read it, carried into its full analysis (2026-12-01, the owner's "Carry market into
 * analysis"): how long it had been for sale against the other homes for sale in its zip code, where sold prices there
 * were going, its listing periods, and its sale type, as of the day the search ran (lib/data/market-signals.ts). A
 * full analysis reads one home, never its zip code's market; with this, a home opened from Find deals says where to
 * open from the search's market too (lib/listing/listing-offer.ts), and the panel says which day's search that is.
 *
 * It travels in the link Find deals opens (/app/analyze?from=finder&…, a few short parameters) with the server's seal
 * on it (lib/listing/market-seal.ts: this person, this home, these figures), then with the listing the analysis keeps.
 * Whatever arrives is held to its shape and bounds here (marketFromParams, cleanMarket), in the browser and on the
 * server alike; the server keeps it only where its seal checks out, and only within MARKET_DAYS of the search.
 *
 * Pure.
 */

import { cleanContact, type ListingContact } from "./contact";

export interface ListingMarket {
  /** The day Find deals searched: YYYY-MM-DD. */
  at: string;
  zip: string | null;
  /** RentCast's days on the market that day. */
  daysOnMarket: number | null;
  /** "Standard", "New Construction", "Foreclosure", "Short Sale". */
  listingType: string | null;
  /** The other homes for sale in its zip code that day: how many, the middle of their days. */
  areaDays: { homes: number; median: number } | null;
  /** Listing periods that ended in the year before this listing (RentCast's history); null: not read. */
  relisted: number | null;
  /** Sold prices a square foot in its zip code, the last six months against the six before. */
  trend: { change: number; sales: number; clear: boolean } | null;
  /** Why the trend is not known. */
  trendMissing?: "few" | "zip";
  /**
   * The top of what homes its size sold for in its zip code over the year, as the search worked it out
   * (lib/data/market-signals.ts zipCeiling): for its size, the top tenth's price a square foot, from how many sales, of
   * which sizes. Sealed with the rest. Absent: too few sales to say.
   */
  ceiling?: { value: number; perSqft: number; sales: number; lo: number; hi: number };
  /**
   * Who listed it (lib/listing/contact.ts), as the search read it: the agent's name, phone and email, the office's name,
   * phone and email. Sealed with the rest, so a link cannot put another phone number on it. Absent: none given.
   */
  agent?: ListingContact | null;
  office?: ListingContact | null;
  /** The server's seal on it, for the person who searched (lib/listing/market-seal.ts). */
  seal?: string;
}

/** How long a search's market stands for a home's analysis: after this, it is another week's market. */
export const MARKET_DAYS = 7;
export const MARKET_SEAL_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const TYPES = ["Standard", "New Construction", "Foreclosure", "Short Sale"];
const DAY_MS = 86_400_000;

/** A real day of a sane year, as YYYY-MM-DD; else null. */
function sameDay(v: unknown): string | null {
  if (typeof v !== "string" || !/^(?:19|20)\d{2}-\d{2}-\d{2}$/.test(v)) return null;
  const at = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== v ? null : v;
}
const whole = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);
const real = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null);

/**
 * Whether a market was read no more than MARKET_DAYS whole days before `asOf` (a day, or a moment: its day in UTC, as
 * Find deals dates its searches), and not after it.
 */
export function marketFresh(market: Pick<ListingMarket, "at">, asOf: string): boolean {
  const at = Date.parse(`${market.at}T00:00:00Z`);
  const now = Date.parse(`${asOf.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(at) || Number.isNaN(now)) return false;
  const days = Math.round((now - at) / DAY_MS);
  return days >= 0 && days <= MARKET_DAYS;
}

/** Why a market was left out, held to its shape (a saved deal's, as the browser sent it back). */
export function cleanMarketLeft(value: unknown): { at: string; why: "old" | "unchecked" } | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  const at = sameDay(v.at);
  return at && (v.why === "old" || v.why === "unchecked") ? { at, why: v.why } : undefined;
}

/** A market held to its shape and bounds; undefined when its day is not one (nothing else can be dated). */
export function cleanMarket(value: unknown): ListingMarket | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const m = value as Record<string, unknown>;
  const at = sameDay(m.at);
  if (!at) return undefined;
  const zip = typeof m.zip === "string" && /^\d{5}$/.test(m.zip) ? m.zip : null;
  const days = m.areaDays as Record<string, unknown> | null | undefined;
  const homes = days && typeof days === "object" ? whole(days.homes, 1, 10_000) : null;
  const median = days && typeof days === "object" ? real(days.median, 0, 10_000) : null;
  const t = m.trend as Record<string, unknown> | null | undefined;
  const change = t && typeof t === "object" ? real(t.change, -0.5, 0.5) : null;
  const sales = t && typeof t === "object" ? whole(t.sales, 20, 100_000) : null;
  const trend = change !== null && sales !== null && typeof t?.clear === "boolean" ? { change, sales, clear: t.clear } : null;
  const ceiling = cleanCeiling(m.ceiling);
  return {
    at,
    zip,
    daysOnMarket: whole(m.daysOnMarket, 0, 10_000),
    listingType: typeof m.listingType === "string" && TYPES.includes(m.listingType) ? m.listingType : null,
    areaDays: homes !== null && median !== null ? { homes, median } : null,
    relisted: whole(m.relisted, 0, 20),
    trend,
    ...(trend === null && (m.trendMissing === "few" || m.trendMissing === "zip") ? { trendMissing: m.trendMissing } : {}),
    ...(ceiling ? { ceiling } : {}),
    ...contacts(m.agent, m.office),
    ...(typeof m.seal === "string" && MARKET_SEAL_PATTERN.test(m.seal) ? { seal: m.seal } : {}),
  };
}

/**
 * A ceiling held to its shape: whole dollars from $10,000 to $100,000,000; a price a square foot to the cent; ten sales
 * or more (zipCeiling's least); sizes of whole square feet, the lower under the higher; and the value the price a
 * square foot times a size between them (within a dollar a foot), so the parts cannot say different things.
 */
function cleanCeiling(raw: unknown): ListingMarket["ceiling"] | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const c = raw as Record<string, unknown>;
  const value = whole(c.value, 10_000, 100_000_000);
  const perSqft = real(c.perSqft, 1, 100_000);
  const sales = whole(c.sales, 10, 100_000);
  const lo = whole(c.lo, 100, 100_000);
  const hi = whole(c.hi, 100, 100_000);
  if (value === null || perSqft === null || sales === null || lo === null || hi === null || lo >= hi) return null;
  if (Math.round(perSqft * 100) / 100 !== perSqft) return null;
  const sqft = value / perSqft;
  if (sqft < lo - 1 || sqft > hi + 1) return null;
  return { value, perSqft, sales, lo, hi };
}

/** The agent's and the office's name, phone and email, where they read as such (lib/listing/contact.ts). */
function contacts(agentRaw: unknown, officeRaw: unknown): Pick<ListingMarket, "agent" | "office"> {
  const agent = cleanContact(agentRaw);
  const office = cleanContact(officeRaw);
  return { ...(agent ? { agent } : {}), ...(office ? { office } : {}) };
}

/**
 * A Find deals home's market on `at`, the search's day: its listing's zip code, days and sale type, and what the
 * search read of its zip code (lib/data/market-signals.ts HomeMarket). The one way it is made, by the server that
 * seals it and by the page that puts it in a link, so both have the same figures.
 */
export function marketOfHome(
  listing: { zip: string | null; daysOnMarket: number | null; listingType?: string | null; agent?: ListingContact | null; office?: ListingContact | null },
  market: { areaDays: { homes: number; median: number } | null; relisted: number | null; trend: { change: number; sales: number; clear: boolean } | null; trendMissing?: "few" | "zip"; ceiling?: { value: number; perSqft: number; sales: number; lo: number; hi: number } | null } | undefined,
  at: string,
): ListingMarket | undefined {
  if (!market) return undefined;
  const { areaDays, relisted, trend, trendMissing, ceiling } = market;
  return cleanMarket({
    at,
    zip: listing.zip,
    daysOnMarket: listing.daysOnMarket,
    listingType: listing.listingType ?? null,
    areaDays,
    relisted,
    trend: trend ? { change: trend.change, sales: trend.sales, clear: trend.clear } : null,
    ...(trend === null && trendMissing ? { trendMissing } : {}),
    ceiling: ceiling ? { value: ceiling.value, perSqft: ceiling.perSqft, sales: ceiling.sales, lo: ceiling.lo, hi: ceiling.hi } : null,
    agent: listing.agent ?? null,
    office: listing.office ?? null,
  });
}

/** The market as the link's parameters, each short: mAt, mZip, mDom, mType, mDays ("homes:median"), mRel, mTrend ("change:sales:1|0"), mTm, mCeil ("value:perSqft:sales:lo:hi"), who listed it (mAgN, mAgP, mAgE, mOfN, mOfP, mOfE), mSeal. */
export function marketParams(m: ListingMarket): Record<string, string> {
  const out: Record<string, string> = { mAt: m.at };
  if (m.zip) out.mZip = m.zip;
  if (m.daysOnMarket !== null) out.mDom = String(m.daysOnMarket);
  if (m.listingType) out.mType = m.listingType;
  if (m.areaDays) out.mDays = `${m.areaDays.homes}:${Math.round(m.areaDays.median * 10) / 10}`;
  if (m.relisted !== null) out.mRel = String(m.relisted);
  if (m.trend) out.mTrend = `${Math.round(m.trend.change * 10_000) / 10_000}:${m.trend.sales}:${m.trend.clear ? 1 : 0}`;
  else if (m.trendMissing) out.mTm = m.trendMissing;
  if (m.ceiling) out.mCeil = `${m.ceiling.value}:${m.ceiling.perSqft}:${m.ceiling.sales}:${m.ceiling.lo}:${m.ceiling.hi}`;
  // Who listed it: short parameters, sealed with the rest.
  if (m.agent?.name) out.mAgN = m.agent.name;
  if (m.agent?.phone) out.mAgP = m.agent.phone;
  if (m.agent?.email) out.mAgE = m.agent.email;
  if (m.office?.name) out.mOfN = m.office.name;
  if (m.office?.phone) out.mOfP = m.office.phone;
  if (m.office?.email) out.mOfE = m.office.email;
  if (m.seal) out.mSeal = m.seal;
  return out;
}

/** The market from a link's parameters, held to its shape; undefined when the link carries none. */
export function marketFromParams(one: (k: string) => string | undefined): ListingMarket | undefined {
  const at = one("mAt");
  if (!at) return undefined;
  const num = (s: string | undefined) => (s !== undefined && /^-?\d+(?:\.\d+)?$/.test(s) ? Number(s) : undefined);
  const [homes, median] = (one("mDays") ?? "").split(":");
  const [change, sales, clear] = (one("mTrend") ?? "").split(":");
  const ceil = (one("mCeil") ?? "").split(":");
  return cleanMarket({
    at,
    zip: one("mZip"),
    daysOnMarket: num(one("mDom")),
    listingType: one("mType"),
    areaDays: homes !== undefined && median !== undefined ? { homes: num(homes), median: num(median) } : null,
    relisted: num(one("mRel")),
    trend: change !== undefined && sales !== undefined && (clear === "1" || clear === "0") ? { change: num(change), sales: num(sales), clear: clear === "1" } : null,
    trendMissing: one("mTm"),
    ceiling: ceil.length === 5 ? { value: num(ceil[0]), perSqft: num(ceil[1]), sales: num(ceil[2]), lo: num(ceil[3]), hi: num(ceil[4]) } : null,
    agent: { name: one("mAgN"), phone: one("mAgP"), email: one("mAgE") },
    office: { name: one("mOfN"), phone: one("mOfP"), email: one("mOfE") },
    seal: one("mSeal"),
  });
}
