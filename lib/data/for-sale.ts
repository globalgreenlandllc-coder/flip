/**
 * A home's own for-sale record, found by its address (2026-12-05). For a listing link the site will not let RenoFlip's
 * server read (Zillow, Redfin, Homes.com…): the link says which house it is, and the data provider RenoFlip already
 * uses for homes for sale (RentCast, as in Find deals) has that house's asking price, size and rooms, though no
 * photos. With them the analysis can go on by the person's choice of how much work the house needs, instead of ending
 * at "install the browser button" (the owner, 2026-12-05: "users will never set it up").
 *
 * One lookup, counted against the person's share and the month's budget like any other (asker.ts), and kept a day
 * under the address so that the second request of the same run asks nothing. Null when RentCast is not connected, the
 * lookups are used up, it does not answer, or no listing at that address is found: the form then asks for the price.
 */
import { addressKey, sameHouseAddress, takeApart } from "./address-match";
import { NotAnswered, NotKept, createAsker, kind, type Question, type RentcastSettings } from "./asker";
import type { DataStore } from "./budget";
import { listingByAddressUrl, listingFrom, type Fetcher, type ListingRecord } from "./rentcast";

/** A for-sale record is kept this long: a price can change by tomorrow. */
export const FOR_SALE_KEPT_DAYS = 1;
/** It is a step before the analysis, with the person waiting: it does not wait long. */
export const FOR_SALE_TIMEOUT_MS = 8_000;

/**
 * Is this record the home that was asked for? Not taken on trust: a provider that places addresses on a map can answer
 * with another house, or another unit of the same building. Compared part by part as every record is
 * (address-match.ts sameHouseAddress): the same number, street, kind of street and unit, and the same ZIP code, or the
 * same city and state where the link gave no ZIP code (Homes.com). A link's words run street and city together
 * ("12 Oak Ave Maple, Hollow"): the record's own city is looked for at the end, so that is the same home.
 */
export function isThatHome(asked: string, record: Pick<ListingRecord, "address">): boolean {
  return sameHouseAddress(asked, record.address);
}

/** Can a home be looked for by this? It starts with a house's number. */
export const isAnAddress = (address: string): boolean => takeApart(address).number !== "";

/** Kept under the house, however its address is written (address-match.ts addressKey). */
export const forSaleKey = (address: string): string => `for-sale:${addressKey(address)}`;

export function forSaleQuestion(settings: RentcastSettings, address: string, opts: { timeoutMs: number }): Question<ListingRecord> {
  return {
    what: "listing",
    key: forSaleKey(address),
    url: listingByAddressUrl(settings.baseUrl, address),
    read: listingFrom,
    // A search: "nothing is listed there" is an answer, kept and not asked again that day.
    emptyIsAnswer: true,
    keptDays: () => FOR_SALE_KEPT_DAYS,
    timeoutMs: opts.timeoutMs,
  };
}

export function createForSaleReader(deps: { rentcast: (userId: string | null) => RentcastSettings | null | Promise<RentcastSettings | null>; store: DataStore; now: () => Date; fetcher?: Fetcher }) {
  const asker = createAsker({ store: deps.store, now: deps.now, fetcher: deps.fetcher });
  return async function forSale(address: string, userId: string): Promise<ListingRecord | null> {
    if (!isAnAddress(address)) return null;
    try {
      const settings = await deps.rentcast(userId);
      if (!settings) return null;
      const got = await asker.question<ListingRecord>(settings, forSaleQuestion(settings, address, { timeoutMs: FOR_SALE_TIMEOUT_MS }), userId, { over: false });
      return got.reply.records.find((r) => isThatHome(address, r)) ?? null;
    } catch (err) {
      if (!(err instanceof NotKept) && !(err instanceof NotAnswered)) console.error("[analyze] the home's for-sale record could not be read", kind(err));
      return null;
    }
  };
}
