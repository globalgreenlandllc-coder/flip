/**
 * Where a home's market is going, in one word and the figures it rests on (2026-12-01, the owner: "use the economic
 * analysis, like saying we're in a declining market or in a steady market or in an uptrend market, so the flipper
 * would understand that this app actually tracks the real estate condition").
 *
 * From what is already read, nothing more asked:
 *   sold      sold prices a square foot in its zip code, the last six months against the six before (Find deals:
 *             lib/data/market-signals.ts trendOf), and whether the change is past their usual ups and downs;
 *   asking    the middle asking price a square foot of homes for sale of its type there, the last finished month
 *             against the same month a year before (RentCast's market statistics: lib/data/zip-stats.ts);
 *   supply    how many were for sale that month against a year before, and the middle of their days on the market.
 *
 *   Rising     prices up (sold, clearly; or asking, by ASKING_MOVE), and homes not piling up and sitting longer;
 *   Declining  prices down, and not also up by the other measure;
 *   Cooling    prices about level, but more homes for sale (SUPPLY_MORE) taking longer to sell (DAYS_LONGER);
 *   Steady     prices about level, or the two measures disagreeing, or prices up while homes pile up.
 *
 * Null where nothing can be compared (no sold trend, and no statistics with a year before): never a guess.
 *
 * Pure.
 */
import type { ZipSignals } from "../data/zip-stats";

export type MarketWay = "rising" | "steady" | "cooling" | "declining";

export interface MarketRead {
  way: MarketWay;
  /** Why, in one line: "Prices are up, and homes are not piling up." */
  why: string;
  /** The figures, each in words, in the order read: sold, asking, supply, days. */
  lines: { key: "sold" | "asking" | "supply" | "days"; text: string; says: "up" | "down" | "level" | "more" | "fewer" | "slower" | "faster" }[];
}

/** An asking price a square foot this much higher or lower than a year before moves the word. */
export const ASKING_MOVE = 0.03;
/** A quarter more homes for sale than a year before, or a fifth fewer. */
export const SUPPLY_MORE = 1.25;
export const SUPPLY_FEWER = 0.8;
/** Days on the market a quarter longer (or a fifth shorter) than a year before, and a week at least. */
export const DAYS_LONGER = 1.25;
export const DAYS_SHORTER = 0.8;
export const DAYS_AT_LEAST = 7;

const pct = (x: number) => `${Math.abs(Math.round(x * 1000) / 10).toFixed(1)}%`;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthWords = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym} ${ym.slice(0, 4)}`;

export function marketRead(x: { trend: { change: number; sales: number; clear: boolean } | null | undefined; zip: ZipSignals | null | undefined; zipCode?: string | null }): MarketRead | null {
  const lines: MarketRead["lines"] = [];
  const where = x.zipCode ?? x.zip?.zip ?? null;
  const t = x.trend && Number.isFinite(x.trend.change) && Math.abs(x.trend.change) <= 0.5 ? x.trend : null;
  let soldUp = false;
  let soldDown = false;
  if (t) {
    soldUp = t.clear && t.change > 0;
    soldDown = t.clear && t.change < 0;
    lines.push({
      key: "sold",
      says: soldUp ? "up" : soldDown ? "down" : "level",
      text: t.clear
        ? `Sold prices a sq ft${where ? ` in ${where}` : ""}: ${t.change > 0 ? "up" : "down"} ${pct(t.change)} over the last 6 months, against the 6 before (${t.sales} sales)`
        : `Sold prices a sq ft${where ? ` in ${where}` : ""}: about level over the last 6 months (${t.change >= 0 ? "+" : "−"}${pct(t.change)}, within their usual ups and downs; ${t.sales} sales)`,
    });
  }
  const z = x.zip ?? null;
  let askUp = false;
  let askDown = false;
  if (z?.asking && Number.isFinite(z.asking.change)) {
    const c = z.asking.change;
    askUp = c >= ASKING_MOVE;
    askDown = c <= -ASKING_MOVE;
    lines.push({ key: "asking", says: askUp ? "up" : askDown ? "down" : "level", text: `Asking prices a sq ft for ${z.label}: ${askUp || askDown ? `${c > 0 ? "up" : "down"} ${pct(c)}` : `about level (${c >= 0 ? "+" : "−"}${pct(c)})`} in ${monthWords(z.month)}, against a year before` });
  }
  let more = false;
  let fewer = false;
  let slower = false;
  let faster = false;
  if (z?.supply && z.supply.yearAgo > 0) {
    const s = z.supply;
    const ratio = s.now / s.yearAgo;
    more = ratio >= SUPPLY_MORE;
    fewer = ratio <= SUPPLY_FEWER;
    lines.push({ key: "supply", says: more ? "more" : fewer ? "fewer" : "level", text: `Homes for sale: ${s.now} in ${monthWords(z.month)}, against ${s.yearAgo} a year before` });
    if (s.daysAgo > 0) {
      slower = s.daysNow / s.daysAgo >= DAYS_LONGER && s.daysNow - s.daysAgo >= DAYS_AT_LEAST;
      faster = s.daysNow / s.daysAgo <= DAYS_SHORTER && s.daysAgo - s.daysNow >= DAYS_AT_LEAST;
      lines.push({ key: "days", says: slower ? "slower" : faster ? "faster" : "level", text: `Days on the market (the middle): ${Math.round(s.daysNow)}, against ${Math.round(s.daysAgo)} a year before` });
    }
  }
  if (!lines.length) return null;
  const up = soldUp || askUp;
  const down = soldDown || askDown;
  const piling = more && slower;
  let way: MarketWay;
  let why: string;
  if (up && !down) {
    way = piling ? "steady" : "rising";
    why = piling ? "Prices are up, but more homes are for sale and they take longer to sell." : "Prices are up, and homes are not piling up.";
  } else if (down && !up) {
    way = "declining";
    why = piling ? "Prices are down, with more homes for sale taking longer to sell." : "Prices are down.";
  } else if (up && down) {
    way = "steady";
    why = "Sold and asking prices point different ways: no clear direction.";
  } else if (piling) {
    way = "cooling";
    why = "Prices are about level, but more homes are for sale and they take longer to sell.";
  } else {
    way = "steady";
    why = fewer && faster ? "Prices are about level, with fewer homes for sale selling faster." : "Prices are about level.";
  }
  return { way, why, lines };
}

/** The word, as a person reads it. */
export const WAY_WORDS: Record<MarketWay, string> = { rising: "Rising", steady: "Steady", cooling: "Cooling", declining: "Declining" };
