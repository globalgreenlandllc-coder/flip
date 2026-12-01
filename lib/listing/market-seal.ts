/**
 * The seal on a home's market (2026-12-01, the review of "carry market into analysis": a link can be typed, edited or
 * sent by anyone, and "On the market 200 days" in one is not a search's): an HMAC-SHA256, under the server's result
 * seal key (lib/api/result-seal-store.ts; its own prefix, so no seal of one kind is ever one of the other), of the
 * person's account id, the home's address and the market's figures exactly as a link carries them (marketParams).
 *
 * Find deals seals each home's market for the person who searched (lib/api/deals.ts). The analysis keeps a market only
 * where its seal checks out for that person, that home and those figures, and only within MARKET_DAYS of the search
 * (lib/api/analyze.ts, lib/api/save-deal.ts); anything else is dropped, and the analysis says where to open without it.
 *
 * Pure: the key is passed in. Server only (node:crypto).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { marketParams, MARKET_SEAL_PATTERN, type ListingMarket } from "./listing-market";
import type { ZipSignals } from "../data/zip-stats";
import { cutText } from "./cut";

/**
 * A home's address as both ends have it: spaces collapsed and cut as the analysis page cuts a handed-over address
 * (lib/listing/prefill.ts fromFinder: 300 characters, then a listing fact's 160: listing-facts.ts saneFact), any case.
 */
const addressKey = (address: string) => cutText(address.replace(/\s+/g, " ").trim().slice(0, 300).trim(), 160).toLowerCase();

export function sealMarket(key: string, userId: string, address: string, market: ListingMarket): string | null {
  if (!key || !userId || !address.trim()) return null;
  const { seal: _seal, ...figures } = market;
  void _seal;
  const canonical = JSON.stringify(marketParams(figures));
  // Joined with a character none of the parts can hold, so no set of parts can be read as another.
  return createHmac("sha256", key).update(`market\u0000${userId}\u0000${addressKey(address)}\u0000${canonical}`).digest("base64url");
}

/** Whether the market's own seal is this person's, for this home and these figures, under one of `keys`. */
export function marketSealed(keys: string[], userId: string, address: string | undefined, market: ListingMarket): boolean {
  const seal = market.seal;
  if (typeof seal !== "string" || !MARKET_SEAL_PATTERN.test(seal) || !userId || !address) return false;
  return keys.some((key) => {
    const want = sealMarket(key, userId, address, market);
    if (!want) return false;
    const a = Buffer.from(want);
    const b = Buffer.from(seal);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

/**
 * The seal on a zip code's market statistics as an analysis read them (lib/data/zip-stats.ts ZipSignals): this person,
 * this house (its listing's address), these figures, its own prefix. A saved deal keeps them only where it checks out (lib/api/save-deal.ts): what the
 * browser sends back on Save is never taken for RentCast's own figures.
 */
const zipCanonical = (z: ZipSignals) => JSON.stringify([z.zip, z.month, z.label, z.days ? [z.days.median, z.days.homes] : null, z.supply ? [z.supply.now, z.supply.yearAgo, z.supply.daysNow, z.supply.daysAgo] : null, z.asking ? [z.asking.change] : null]);

export function sealZipMarket(key: string, userId: string, address: string, z: ZipSignals): string | null {
  if (!key || !userId || !address.trim()) return null;
  return createHmac("sha256", key).update(`zip-market\u0000${userId}\u0000${addressKey(address)}\u0000${zipCanonical(z)}`).digest("base64url");
}

/** Whether zip code figures carry this person's seal for this house (its listing's address). */
export function zipMarketSealed(keys: string[], userId: string, address: string | undefined, z: ZipSignals): boolean {
  const seal = z.seal;
  if (typeof seal !== "string" || !MARKET_SEAL_PATTERN.test(seal) || !userId || !address) return false;
  return keys.some((key) => {
    const want = sealZipMarket(key, userId, address, z);
    if (!want) return false;
    const a = Buffer.from(want);
    const b = Buffer.from(seal);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}
