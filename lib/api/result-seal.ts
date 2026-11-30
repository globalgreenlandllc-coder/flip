/**
 * The seal on a result worked out from real sold prices (2026-11-30): an HMAC-SHA256, under a random key the server
 * keeps (lib/api/result-seal-store.ts), of the person's account id and a digest of what the result's verdict rests on:
 * the comparable sales (each sale's id, address, price and day, and what the engine made of it: its adjusted price,
 * weight, distance and age), the value drawn from them (its middle, its range, its spread, its confidence, how far the
 * search went), and the deal's basis (the resale it was worked on, the price, the terms, the low end of the range), and
 * whether no photos were read for it (Report.noPhotos).
 *
 * The analysis seals each such result it sends to that person's browser. When the person saves it, the save action
 * stores a GO only where the seal checks out for them (lib/deals.ts reportToStore): a GO cannot be made in a browser,
 * from comparable sales the server never read, or for someone else's result.
 *
 * Pure: the key is passed in. Server only (node:crypto).
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Report } from "@/lib/engine/types";

export const SEAL_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** What the seal covers, as one canonical text: the same fields in the same order however the report was carried. */
export function resultDigest(report: Report): string | null {
  const arv = report?.arv;
  const deal = report?.deal;
  if (!arv || !deal || !Array.isArray(arv.comps)) return null;
  const comps = arv.comps.map((c) => [c?.sale?.id ?? null, c?.sale?.address ?? null, c?.sale?.price ?? null, c?.sale?.saleDate ?? null, c?.adjustedPrice ?? null, c?.weight ?? null, c?.distanceMiles ?? null, c?.monthsAgo ?? null]);
  const basis = {
    arv: [arv.compBased, arv.point, arv.low, arv.high, arv.spreadPct, arv.confidence, arv.criteriaUsed?.radiusMiles ?? null, arv.criteriaUsed?.months ?? null, !!arv.cappedByCeiling],
    comps,
    deal: [deal.arv, deal.purchasePrice, deal.resaleBasis ?? null, deal.fullyRenovated ?? null, deal.careful ?? null, deal.lowEnd ?? null, deal.terms ?? null],
    // No photos read (a deal finder home on the person's repair choice): covered, so the mark cannot be taken off a result
    // to make it a GO. Only where it is there: every seal made before it reads as it did.
    ...(report.noPhotos !== undefined && report.noPhotos !== null ? { noPhotos: typeof report.noPhotos === "object" ? ((report.noPhotos as { repair?: unknown }).repair ?? null) : String(report.noPhotos) } : {}),
  };
  return createHash("sha256").update(JSON.stringify(basis)).digest("hex");
}

export function sealResult(key: string, userId: string, report: Report): string | null {
  const digest = resultDigest(report);
  if (!digest || !userId) return null;
  // The account and the digest are joined with a character neither can hold, so no pair can be read as another.
  return createHmac("sha256", key).update(`result\u0000${userId}\u0000${digest}`).digest("base64url");
}

/** Whether `seal` is this person's seal on this result, under one of `keys`. */
export function resultSealed(keys: string[], userId: string, report: Report, seal: unknown): boolean {
  if (typeof seal !== "string" || !SEAL_PATTERN.test(seal) || !userId) return false;
  return keys.some((key) => {
    const want = sealResult(key, userId, report);
    if (!want) return false;
    const a = Buffer.from(want);
    const b = Buffer.from(seal);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}
