import { cleanContact, type ListingContact } from "../listing/contact";
import type { Sale } from "@/lib/engine/types";

/**
 * RentCast (developers.rentcast.io): a property's public record by its
 * address, and the properties around a point with when and for how much each
 * last sold. This file is the wire: what is asked, and what is kept of the
 * answer. What it costs and how often it may be asked is budget.ts; how a
 * house's data is put together is house-data.ts.
 *
 * What is kept of a record is PropertyRecord and nothing else. The owner's
 * name and mailing address, the legal description, the tax history are in the
 * answer and are never read into a variable, stored or logged.
 *
 * Billing, from RentCast's own pages (read 2026-11-25): a request answered
 * 200 is billed, any other status is not, there is no hard cap, and every
 * request past the plan's monthly number is charged by itself. So a request
 * that got no answer at all (a timeout) is counted as billed: it may have
 * been.
 */
export const RENTCAST_BASE_URL = "https://api.rentcast.io/v1";

/** The most records one request returns (RentCast's own limit). */
export const RENTCAST_PAGE = 500;

/** The kinds of home flip compares with their own kind. Land, apartment buildings and multi-family are not valued. */
export const HOME_TYPES = ["Single Family", "Townhouse", "Condo", "Manufactured"] as const;

export interface PropertyRecord {
  id: string;
  address: string;
  lat: number;
  lng: number;
  zip: string | null;
  county: string | null;
  propertyType: string | null;
  sqft: number | null;
  lotSqft: number | null;
  beds: number | null;
  baths: number | null;
  yearBuilt: number | null;
  /** Garage spaces when the record counts them, 0 when it says there is none; null when it only says there is one, or nothing. */
  garage: number | null;
  /** The last recorded sale, as a date (YYYY-MM-DD) and a price. Null when the record gives no price for it. */
  lastSale: { date: string; price: number } | null;
  /** The day of the last recorded sale, with or without a price: some records give the day a house sold and not what for. */
  soldOn: string | null;
  /**
   * The newest year's property tax the record gives (2026-11-30, for a deal's holding cost). Null when it gives none;
   * absent on a record kept before this was read.
   */
  propertyTax?: { year: number; total: number } | null;
  /** The monthly association fee the record gives (`hoa.fee`), 0 when it gives 0; null when it gives none; absent on a record kept before. */
  hoaMonthly?: number | null;
}

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const clean = v.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  return clean || null;
};
const within = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null);
/** A count a record gives as 0 when it does not know it (bedrooms, bathrooms, living area, lot). */
const positive = (v: unknown, min: number, max: number): number | null => {
  const n = within(v, min, max);
  return n !== null && n > 0 ? n : null;
};

const THIS_YEAR = new Date().getUTCFullYear();

/** The monthly association fee an answer gives (`hoa: { fee }`), or null. */
const hoaFee = (v: unknown): number | null => (v && typeof v === "object" && !Array.isArray(v) ? within((v as Record<string, unknown>).fee, 0, 100_000) : null);

/** One record of an answer, reduced to what flip uses. Null when it does not say where the property is. */
export function recordFrom(raw: unknown): PropertyRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = text(r.id, 200);
  const address = text(r.formattedAddress, 300);
  const lat = within(r.latitude, -90, 90);
  const lng = within(r.longitude, -180, 180);
  if (!id || !address || lat === null || lng === null) return null;

  const features = r.features && typeof r.features === "object" && !Array.isArray(r.features) ? (r.features as Record<string, unknown>) : {};
  const spaces = within(features.garageSpaces, 0, 20);
  const garage = spaces !== null ? spaces : features.garage === false ? 0 : null;

  const soldOn = typeof r.lastSaleDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(r.lastSaleDate) && !Number.isNaN(Date.parse(r.lastSaleDate)) ? r.lastSaleDate.slice(0, 10) : null;
  const soldFor = positive(r.lastSalePrice, 1, 1_000_000_000);
  const zip = text(r.zipCode, 10);

  // The year's tax: the newest year with a sane total among the record's own ("2025": { year, total }).
  let propertyTax: { year: number; total: number } | null = null;
  if (r.propertyTaxes && typeof r.propertyTaxes === "object" && !Array.isArray(r.propertyTaxes)) {
    for (const entry of Object.values(r.propertyTaxes as Record<string, unknown>).slice(0, 60)) {
      const e = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : {};
      const year = within(e.year, 1990, THIS_YEAR + 1);
      const total = positive(e.total, 1, 5_000_000);
      if (year !== null && total !== null && (!propertyTax || year > propertyTax.year)) propertyTax = { year, total };
    }
  }

  return {
    id,
    address,
    lat,
    lng,
    zip: zip && /^\d{5}$/.test(zip) ? zip : null,
    county: text(r.county, 80),
    propertyType: text(r.propertyType, 40),
    sqft: positive(r.squareFootage, 100, 50_000),
    lotSqft: positive(r.lotSize, 1, 50_000_000),
    beds: positive(r.bedrooms, 0, 30),
    baths: positive(r.bathrooms, 0, 30),
    yearBuilt: within(r.yearBuilt, 1700, THIS_YEAR + 2),
    garage,
    lastSale: soldOn && soldFor !== null ? { date: soldOn, price: soldFor } : null,
    soldOn,
    propertyTax,
    hoaMonthly: hoaFee(r.hoa),
  };
}

/** Under this a recorded "price" is a fee or a token sum on a deed, not what a house sold for. */
const MIN_SALE_PRICE = 10_000;

/**
 * A record as a sold home the engine can compare with, or null when it
 * cannot be one: no living area, no real sale on record, or a sale from
 * before the house was built. Its condition is unknown; a public record does
 * not say it.
 */
export function saleFrom(record: PropertyRecord): Sale | null {
  if (record.sqft === null || !record.lastSale || record.lastSale.price < MIN_SALE_PRICE) return null;
  // A sale dated before the year the house was built was a sale of something else: the lot, or the house that
  // stood there before. Its price says nothing about this one.
  if (record.yearBuilt !== null && Number(record.lastSale.date.slice(0, 4)) < record.yearBuilt) return null;
  return {
    id: record.id,
    address: record.address,
    lat: record.lat,
    lng: record.lng,
    submarket: record.zip ?? "zip not on record",
    sqft: record.sqft,
    lotSqft: record.lotSqft,
    beds: record.beds,
    baths: record.baths,
    yearBuilt: record.yearBuilt,
    garage: record.garage,
    condition: "unknown",
    price: record.lastSale.price,
    saleDate: record.lastSale.date,
  };
}

export interface SalesQuery {
  lat: number;
  lng: number;
  radiusMiles: number;
  /** Sold within this many days of today. */
  days: number;
  /** Living area, from and to. */
  sqft: [number, number];
  propertyType: string;
}

const query = (params: Record<string, string>) => Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");

export function propertyUrl(base: string, address: string): string {
  return `${base}/properties?${query({ address })}`;
}

export function salesUrl(base: string, q: SalesQuery): string {
  return `${base}/properties?${query({
    latitude: q.lat.toFixed(6),
    longitude: q.lng.toFixed(6),
    radius: String(q.radiusMiles),
    propertyType: q.propertyType,
    saleDateRange: `*:${Math.max(1, Math.round(q.days))}`,
    squareFootage: `${Math.round(q.sqft[0])}:${Math.round(q.sqft[1])}`,
    limit: String(RENTCAST_PAGE),
    includeTotalCount: "true",
  })}`;
}

/** The homes sold in one zip code over the last `days`: the comps a whole area's listings are valued against. */
export interface AreaSalesQuery {
  zip: string;
  days: number;
  propertyType: string;
  offset: number;
}

export function areaSalesUrl(base: string, q: AreaSalesQuery): string {
  return `${base}/properties?${query({
    zipCode: q.zip,
    propertyType: q.propertyType,
    saleDateRange: `*:${Math.max(1, Math.round(q.days))}`,
    limit: String(RENTCAST_PAGE),
    offset: String(Math.max(0, Math.round(q.offset))),
    includeTotalCount: "true",
  })}`;
}

/**
 * A home for sale, as RentCast's sale listings give it, reduced to what flip
 * uses. The listing agent's and the office's names, phones and e-mails are in
 * the answer and are never read. RentCast gives no photos and no description
 * for a listing (its own docs, read 2026-11-26). Its history is read for its
 * listing periods only (2026-12-01, how low to open: lib/engine/offer-advice.ts).
 */
export interface ListingRecord {
  id: string;
  address: string;
  lat: number;
  lng: number;
  zip: string | null;
  city: string | null;
  state: string | null;
  propertyType: string | null;
  sqft: number | null;
  lotSqft: number | null;
  beds: number | null;
  baths: number | null;
  yearBuilt: number | null;
  /** The asking price. */
  price: number;
  /** "Standard", "New Construction", "Foreclosure", "Short Sale". */
  listingType: string | null;
  /** YYYY-MM-DD. */
  listedDate: string | null;
  daysOnMarket: number | null;
  mlsName: string | null;
  mlsNumber: string | null;
  /** The monthly association fee the listing gives (`hoa.fee`), 0 when it gives 0; null when it gives none; absent on a listing kept before. */
  hoaMonthly?: number | null;
  /** Who listed it (RentCast's `listingAgent`, `listingOffice`), held to sane values; null when it gives none; absent on a listing kept before. */
  agent?: ListingContact | null;
  office?: ListingContact | null;
  /**
   * Its listing periods, oldest first (RentCast's `history`, keyed by the day each was listed: one entry a period, the
   * price the last one it was listed at; it records no price cuts and no "pending", by its own docs, read 2026-12-01).
   * Absent on a listing kept before.
   */
  periods?: ListingPeriod[];
}

export interface ListingPeriod {
  /** YYYY-MM-DD. */
  listed: string;
  /** YYYY-MM-DD, or null while it is on the market. */
  removed: string | null;
  price: number | null;
  days: number | null;
}

const DAY_TEXT = /^\d{4}-\d{2}-\d{2}/;
const dayOf = (v: unknown): string | null => (typeof v === "string" && DAY_TEXT.test(v) && !Number.isNaN(Date.parse(v)) ? v.slice(0, 10) : null);

/** A listing's history as periods: sale listings only, oldest first, twenty at most. */
export function periodsFrom(raw: unknown): ListingPeriod[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const out: ListingPeriod[] = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const e = value as Record<string, unknown>;
    if (typeof e.event === "string" && e.event !== "Sale Listing") continue;
    const listed = dayOf(e.listedDate) ?? dayOf(key);
    if (!listed) continue;
    const days = within(e.daysOnMarket, 0, 20_000);
    out.push({ listed, removed: dayOf(e.removedDate), price: positive(e.price, 1_000, 1_000_000_000), days: days === null ? null : Math.round(days) });
  }
  return out.sort((a, b) => a.listed.localeCompare(b.listed)).slice(-20);
}

/**
 * How many times the home was taken off the market and listed again in the year before the present listing began: the
 * periods that ended in that year (RentCast does not say why: a sale that fell through, or a listing withdrawn or
 * expired; a period that ended years ago is not counted). `soldOn`: days the home's own sales were recorded; the last
 * period to end before one of them, within 120 days of it and with no listing begun in between, ended in that sale (a
 * flipper's own purchase, say), and is not counted.
 */
export function relistings(periods: ListingPeriod[] | undefined, listedDate: string | null, withinDays = 365, soldOn: string[] = []): number {
  if (!periods?.length) return 0;
  const now = listedDate ?? periods[periods.length - 1].listed;
  const from = new Date(Date.parse(now) - withinDays * 86_400_000).toISOString().slice(0, 10);
  const endedInSale = (removed: string) =>
    soldOn.some((d) => d >= removed && Date.parse(d) - Date.parse(removed) <= 120 * 86_400_000 && !periods.some((q) => q.listed > removed && q.listed <= d));
  return periods.filter((p) => p.removed !== null && p.listed < now && p.removed <= now && p.removed >= from && !endedInSale(p.removed)).length;
}

/** One sale listing of an answer, or null when it does not say where the home is or what is asked for it. */
export function listingFrom(raw: unknown): ListingRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = text(r.id, 200);
  const address = text(r.formattedAddress, 300);
  const lat = within(r.latitude, -90, 90);
  const lng = within(r.longitude, -180, 180);
  const price = positive(r.price, 1_000, 1_000_000_000);
  if (!id || !address || lat === null || lng === null || price === null) return null;
  const zip = text(r.zipCode, 10);
  const state = text(r.state, 2);
  const listed = typeof r.listedDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(r.listedDate) && !Number.isNaN(Date.parse(r.listedDate)) ? r.listedDate.slice(0, 10) : null;
  const days = within(r.daysOnMarket, 0, 20_000);
  return {
    id,
    address,
    lat,
    lng,
    zip: zip && /^\d{5}$/.test(zip) ? zip : null,
    city: text(r.city, 80),
    state: state && /^[A-Za-z]{2}$/.test(state) ? state.toUpperCase() : null,
    propertyType: text(r.propertyType, 40),
    sqft: positive(r.squareFootage, 100, 50_000),
    lotSqft: positive(r.lotSize, 1, 50_000_000),
    beds: positive(r.bedrooms, 0, 30),
    baths: positive(r.bathrooms, 0, 30),
    yearBuilt: within(r.yearBuilt, 1700, THIS_YEAR + 2),
    price,
    listingType: text(r.listingType, 40),
    listedDate: listed,
    daysOnMarket: days === null ? null : Math.round(days),
    mlsName: text(r.mlsName, 80),
    mlsNumber: text(r.mlsNumber, 40),
    hoaMonthly: hoaFee(r.hoa),
    periods: periodsFrom(r.history),
    agent: contactFrom(r.listingAgent),
    office: contactFrom(r.listingOffice),
  };
}

/** A listing agent or office (lib/listing/contact.ts). */
export const contactFrom = cleanContact;

/**
 * The homes for sale in one zip code, of one kind. Asked for whatever their
 * price: a zip code's homes of one kind for sale fit in one request as a
 * rule, and the price range is then a filter that costs nothing to change.
 */
export interface ListingsQuery {
  zip: string;
  propertyType: string;
  offset: number;
}

/**
 * A zip code's market statistics (2026-12-01): its homes for sale and for rent, by month over the last 14 (the month in
 * progress, the last finished one and the same month a year before), by property type and by bedrooms. One object, not
 * a list. Read in lib/data/zip-stats.ts.
 */
export function marketsUrl(base: string, zip: string): string {
  // 14 months: the month in progress, the last finished one, and that same month a year before.
  return `${base}/markets?${query({ zipCode: zip, dataType: "All", historyRange: "14" })}`;
}

export function listingsUrl(base: string, q: ListingsQuery): string {
  return `${base}/listings/sale?${query({
    zipCode: q.zip,
    status: "Active",
    propertyType: q.propertyType,
    limit: String(RENTCAST_PAGE),
    offset: String(Math.max(0, Math.round(q.offset))),
    includeTotalCount: "true",
  })}`;
}

/**
 * One home's for-sale record, asked for by its address (2026-12-05, lib/data/for-sale.ts): RentCast's sale listings
 * take "the full address of the property, in the format Street, City, State, Zip" and answer with a short list, the
 * home itself where it is listed now.
 */
export function listingByAddressUrl(base: string, address: string): string {
  return `${base}/listings/sale?${query({ address, status: "Active", limit: "5" })}`;
}

export interface RentcastReply<T = PropertyRecord> {
  status: number;
  records: T[];
  /** How many records the answer held, readable or not. */
  returned: number;
  /** How many records match in all, when the answer says (it returns 500 at most). */
  total: number | null;
  /** True when a 200 came back that could not be read as a list of records. It was billed all the same. */
  garbled?: boolean;
}

/**
 * No answer came back: the request timed out, the connection failed, or the
 * answer was a redirect. Whether it was billed is not known. It carries the
 * kind of failure and nothing else: what a failed request says about itself
 * can quote its own headers, and one of those is the key.
 */
export class NoAnswer extends Error {
  /** "TimeoutError", "TypeError" and the like. */
  readonly why: string;
  constructor(cause: unknown) {
    super("RentCast did not answer.");
    this.name = "NoAnswer";
    this.why = cause instanceof Error ? cause.name : "error";
  }
}

/**
 * How a request is sent: with the key in a header, never from a cache, and
 * never following a redirect (a redirect would carry the key to wherever it
 * points).
 */
export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal; redirect: "error"; cache: "no-store" }) => Promise<Response>;

const MAX_ANSWER_BYTES = 12_000_000;

async function bodyText(res: Response, maxBytes: number): Promise<string | null> {
  if (!res.body) return res.text();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** How the records of an answer are read: a property record by default, a sale listing for the listings endpoint. */
export type RecordReader<T> = (raw: unknown) => T | null;

/**
 * One request. Any status comes back as a reply (only 200 is billed); a
 * request that got no answer throws NoAnswer. The key travels in a header
 * and appears nowhere else: not in the address, not in an error.
 */
export async function askRentcast<T = PropertyRecord>(
  url: string,
  key: string,
  fetcher: Fetcher = fetch,
  timeoutMs = 15_000,
  read: RecordReader<T> = recordFrom as unknown as RecordReader<T>,
  /** The answer is one object, not a list (market statistics): read as a list of one. */
  single = false,
): Promise<RentcastReply<T>> {
  let res: Response;
  let body: string | null;
  // One deadline for the whole exchange, the reading of the answer included. A timer of its own, cleared the
  // moment the answer is in: AbortSignal.timeout leaves its timer to the garbage collector, and Node 20 can
  // spin forever cleaning those up as a process exits.
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(Object.assign(new Error("RentCast took too long to answer."), { name: "TimeoutError" })), timeoutMs);
  try {
    res = await fetcher(url, { headers: { "x-api-key": key, accept: "application/json" }, signal: deadline.signal, redirect: "error", cache: "no-store" });
    if (res.status !== 200) {
      await res.body?.cancel().catch(() => {});
      return { status: res.status, records: [], returned: 0, total: null };
    }
    body = await Promise.race([bodyText(res, MAX_ANSWER_BYTES), new Promise<never>((_, reject) => deadline.signal.addEventListener("abort", () => reject(deadline.signal.reason), { once: true }))]);
  } catch (err) {
    throw new NoAnswer(err);
  } finally {
    clearTimeout(timer);
  }
  let parsed: unknown;
  try {
    parsed = body === null ? null : JSON.parse(body);
  } catch {
    parsed = null;
  }
  if (single && parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    // One object: read, or (billed all the same) said to be garbled, so a change in its shape shows.
    const one = read(parsed);
    return one ? { status: 200, records: [one], returned: 1, total: null } : { status: 200, records: [], returned: 1, total: null, garbled: true };
  }
  if (!Array.isArray(parsed)) return { status: 200, records: [], returned: 0, total: null, garbled: true };
  const records = parsed.flatMap((raw) => read(raw) ?? []);
  const header = res.headers.get("x-total-count");
  const counted = header === null || header.trim() === "" ? NaN : Number(header);
  return { status: 200, records, returned: parsed.length, total: Number.isInteger(counted) && counted >= 0 ? counted : null };
}
