/**
 * HOW LOW TO OPEN (2026-12-01, the owner: "when you are identifying how low you can offer also use … how many days or
 * months it was on the market, … the history, if it's been pending or not, and give a brief explanation why we should
 * offer that low: overpriced, a decline in the market, so many days on the market, pending three or four times … to
 * give the user confidence that we know what we're talking about").
 *
 * "Most to pay" (lib/engine/deal.ts maxAllowableOffer) is the ceiling: the most that still leaves the person's target.
 * This is the other end: where to open, below the asking price, from what says the seller may take less, each signal
 * said in words with its own figures, and only where the figures hold it up (the review of 2026-12-01: a claim the
 * page cannot stand behind costs more trust than it earns). It is a rule of thumb, never a promise, and says so.
 *
 * The signals, and what each adds to the room below the asking price (the owner chose "free data first": nothing here
 * costs a lookup; lib/data/market-signals.ts works them out of what a search read):
 *
 *   room        2%: an asking price leaves some room, whatever else is known.
 *   days        30 days or more on the market, against the other homes for sale in its zip code (five at least):
 *               1.5 times as long +2%, twice +3%, three times +5%; with too few others, 90 days +3%. Not for new
 *               construction or a short sale, where long days are the usual thing.
 *   relisted    taken off the market and listed again in the year before this listing (its listing's history; the
 *               record does not say why, and the words do not guess): +2% each, 4% at most.
 *   pending     went under contract and came back on the market within weeks (a listing page's price history, read in
 *               a full analysis: lib/listing/price-history.ts): +2.5% each, 5% at most. A page's listings taken off
 *               the market and listed again are said beside it, apart from those.
 *   cuts        price cuts (the listing page's price history): +1% each, 3% at most.
 *   asks a lot  asking 95% or more of what similar homes sold for (the value the page shows), with the repair still to
 *               do: +3%, or +5% at or over that value.
 *   falling     sold prices a square foot in its zip code, the last six months against the six before, down 5% or
 *               more and past the spread of the two middles (lib/data/market-signals.ts trendOf): half the fall, 3%
 *               at most. Said with the seasons in mind: part of a half year's change can be the season.
 *   rising      up that much: the seller has less reason to bargain; 1% comes off the room.
 *   zip market  RentCast's market statistics of the zip code's homes of its type listed in the last finished month
 *               (lib/data/zip-stats.ts), where it has them: the days above are weighed against their middle that
 *               month (the season is in it) rather than the search's own homes; asking prices a square foot against
 *               the same month a year before, only where sold prices give no trend and the change is 8% or more:
 *               falling half the fall (2% at most), rising −1%; homes listed against a year before, 25% more and
 *               slower to sell +1%, 25% fewer and faster −1%, only past a count's own ups and downs. The market-wide
 *               reasons (sold prices, asking prices, homes listed) add 3% at most together.
 *
 * The room is 15% at most. The opening offer is the asking price less the room, rounded down (to the thousand, or less
 * on a cheaper home), and always 2% or more under "Most to pay", so there is room to come up to it: where that is what
 * holds the opening offer down, the person's target is the first reason. Where the target needs much more off
 * than the signals support (more than five points past the room) it is a long shot, said with what the signals do
 * support; where it needs more than 35% off, no realistic offer reaches it, and the page says that instead of a price.
 * What could not be judged for a home (its history not read, too few sales nearby) is said as not known, never as "no
 * signal".
 *
 * Pure: no React, no network.
 */
import { wholeOffer } from "./deal";

export type OfferReasonCode = "target" | "days" | "relisted" | "pending" | "cuts" | "asks" | "falling" | "rising" | "supply" | "asking" | "room";

/**
 * The zip code's homes of the home's own type listed in the last finished month, from RentCast's market statistics
 * (lib/data/zip-stats.ts ZipSignals): what they are ("single-family homes"), the middle of their days on the market
 * that month, how many were listed then and the same month a year before (with their days), and their middle asking
 * price a square foot against a year before.
 */
export interface ZipMarketSignals {
  zip: string;
  month: string;
  label: string;
  days: { median: number; homes: number } | null;
  supply: { now: number; yearAgo: number; daysNow: number; daysAgo: number } | null;
  asking: { change: number } | null;
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2026-11" as "November". */
const monthName = (month: string) => MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? month;
/** The market-wide reasons together (sold prices, asking prices, homes listed) add no more than this. */
const MARKET_WIDE = 0.03;

export interface OfferReason {
  code: OfferReasonCode;
  /** What it says, with its own figures. */
  words: string;
  /** What it adds to the room below the asking price (a fraction; negative for a reason against). */
  adds: number;
}

export interface OfferSignals {
  asking: number;
  /** Most to pay for the person's target (the ceiling). Null: the home could not be valued. */
  maxOffer: number | null;
  daysOnMarket: number | null;
  /** "Standard", "New Construction", "Foreclosure", "Short Sale" (the listing's). */
  listingType?: string | null;
  /** The other homes for sale in its zip code (the search's own, this one left out): how many, the middle of their days. */
  areaDays: { homes: number; median: number } | null;
  /** Listing periods that ended in the year before this listing; null when its history was not read. */
  relisted: number | null;
  /** What `relisted` counts over: the year before this listing (RentCast's periods, the default), or the past year (a listing page's history). */
  relistedSpan?: "before-listing" | "past-year";
  /** From the listing page's price history (a full analysis): pending sales that came back, and price cuts. */
  pendings?: number | null;
  cuts?: { count: number; from: number } | null;
  /** The value the page shows (what similar homes sold for) and the repair, from the screen shown. */
  value: { arv: number; repair: number } | null;
  /** Sold prices a square foot in its zip code: the change, whether it is clear (trendOf); null: not known. */
  trend: { zip: string; change: number; sales: number; clear: boolean } | null;
  /** Why the trend is not known: too few sales (the default), no zip code given, or not read here (a full analysis). */
  trendMissing?: "few" | "zip" | "elsewhere";
  /** The zip code's market statistics, where RentCast has them: its days, its supply, its asking prices (ZipMarketSignals). */
  zipMarket?: ZipMarketSignals | null;
}

export interface OfferAdvice {
  /** Where to open, whole dollars. */
  open: number;
  /** Where the signals alone would open, whole dollars. */
  marketOpen: number;
  /** The target needs much more off than the signals support. */
  longShot: boolean;
  /** The target needs more than 35% off: no realistic offer reaches it. */
  beyond: boolean;
  /** How far under the asking price the opening offer is (a fraction). */
  under: number;
  /** "Most to pay", whole dollars; null when the home could not be valued. */
  ceiling: number | null;
  /** The signals, strongest first; "room" last. */
  reasons: OfferReason[];
  /** What could not be judged for this home, in a few words each. */
  unknown: string[];
}

export const MOST_ROOM = 0.15;
const BEYOND = 0.35;
const pct = (x: number) => `${Math.round(Math.abs(x) * 100)}%`;
const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
/** Rounded down to a figure a person offers: the thousand from $200,000, $500 from $100,000, $100 under that. */
const offerFigure = (x: number, asking: number) => {
  const step = asking >= 200_000 ? 1_000 : asking >= 100_000 ? 500 : 100;
  return Math.floor(x / step) * step;
};

/** The opening offer and why, or null when it cannot be said (no asking price, or no price reaches the target). */
export function offerAdvice(s: OfferSignals): OfferAdvice | null {
  if (!(s.asking > 0)) return null;
  const ceiling = s.maxOffer === null ? null : wholeOffer(s.maxOffer);
  if (ceiling !== null && ceiling <= 0) return null;
  const reasons: OfferReason[] = [];
  const unknown: string[] = [];

  // On the market long, against the zip code's homes of its type listed in the last finished month (the market
  // statistics: the season is in them), else the other homes for sale its search read.
  const dom = s.daysOnMarket;
  const usualLong = s.listingType === "New Construction" || s.listingType === "Short Sale";
  const zm = s.zipMarket ?? null;
  if (dom === null) unknown.push("how long it has been on the market");
  else if (dom >= 30 && !usualLong && zm?.days) {
    const ratio = dom / zm.days.median;
    const adds = ratio >= 3 ? 0.05 : ratio >= 2 ? 0.03 : ratio >= 1.5 ? 0.02 : 0;
    if (adds > 0) reasons.push({ code: "days", adds, words: `On the market ${dom} days, ${(Math.round(ratio * 10) / 10).toString()} times as long as the ${zm.days.homes} ${zm.label} listed in ${zm.zip} in ${monthName(zm.month)} (${Math.round(zm.days.median)} days in the middle)` });
  } else if (dom >= 30 && !usualLong) {
    const a = s.areaDays;
    if (a && a.homes >= 5 && a.median > 0) {
      const ratio = dom / a.median;
      const adds = ratio >= 3 ? 0.05 : ratio >= 2 ? 0.03 : ratio >= 1.5 ? 0.02 : 0;
      if (adds > 0) reasons.push({ code: "days", adds, words: `On the market ${dom} days, ${(Math.round(ratio * 10) / 10).toString()} times as long as the other ${a.homes} homes for sale in its zip code (${Math.round(a.median)} days in the middle)` });
    } else if (dom >= 90) {
      reasons.push({ code: "days", adds: 0.03, words: `On the market ${dom} days, about ${Math.round(dom / 30)} months` });
    }
  }

  // Pending and back, where a listing page says so; and listings taken off the market and listed again (a page's, over
  // the past year, apart from those; RentCast's, periods that ended in the year before this listing, whatever ended them).
  const pendings = s.pendings ?? 0;
  if (pendings > 0) {
    reasons.push({ code: "pending", adds: Math.min(0.05, 0.025 * pendings), words: `Went under contract and came back on the market ${times(pendings)} in the past year: ${pendings > 1 ? "those sales" : "the sale"} fell through` });
  }
  if (s.relisted === null) {
    if (!(pendings > 0)) unknown.push("its listing history");
  } else if (s.relisted > 0) {
    const page = s.relistedSpan === "past-year";
    const why = page ? "the page does not say why: withdrawn, expired, or listed afresh to start its days on the market again" : "the record does not say why: a sale that fell through, or a listing withdrawn or expired";
    reasons.push({ code: "relisted", adds: Math.min(0.04, 0.02 * s.relisted), words: `Taken off the market and listed again ${times(s.relisted)} ${page ? "in the past year" : "in the year before this listing"} (${why})` });
  }

  // Price cuts.
  if (s.cuts && s.cuts.count > 0) {
    reasons.push({ code: "cuts", adds: Math.min(0.03, 0.01 * s.cuts.count), words: `Price cut ${times(s.cuts.count)}, from ${usd(s.cuts.from)} to ${usd(s.asking)}` });
  }

  // Asking about what similar homes sold for, with the repair still to do (the figures the page shows beside it).
  if (s.value && s.value.arv > 0) {
    const share = s.asking / s.value.arv;
    if (share >= 0.95) {
      reasons.push({
        code: "asks",
        adds: share >= 1 ? 0.05 : 0.03,
        words: `Asking ${usd(s.asking)}, ${share >= 1 ? (share < 1.005 ? "as much as" : `${pct(share - 1)} more than`) : "close to"} what similar homes sold for (${usd(s.value.arv)}), with ${usd(s.value.repair)} of repair still to do`,
      });
    }
  }

  // Where sold prices in its zip code are going, only where the change is past their usual ups and downs.
  const trendWhy = s.trendMissing === "zip" ? "its zip code is not given" : s.trendMissing === "elsewhere" ? "see Find deals for its zip code" : "too few sales";
  if (s.trend === null) unknown.push(`where sold prices nearby are going (${trendWhy})`);
  else if (s.trend.clear && s.trend.change < 0) {
    reasons.push({ code: "falling", adds: Math.min(0.03, -s.trend.change / 2), words: `Sold prices a square foot in ${s.trend.zip}: the last six months came in ${pct(s.trend.change)} under the six months before (${s.trend.sales} sales; part of a half year's change can be the season)` });
  } else if (s.trend.clear && s.trend.change > 0) {
    reasons.push({ code: "rising", adds: -0.01, words: `Sold prices a square foot in ${s.trend.zip}: the last six months came in ${pct(s.trend.change)} over the six months before (${s.trend.sales} sales): the seller has less reason to bargain` });
  }

  // Asking prices against a year before: only where sold prices give no trend, and only from 8% (asking prices, not
  // sales; their middle moves with what happens to be listed).
  if (s.trend === null && zm?.asking && Math.abs(zm.asking.change) >= 0.08) {
    const c = zm.asking.change;
    reasons.push(
      c < 0
        ? { code: "asking", adds: Math.min(0.02, -c / 2), words: `Asking prices a square foot for ${zm.label} listed in ${zm.zip}, ${monthName(zm.month)} against a year before: ${pct(c)} lower (asking prices, not sales)` }
        : { code: "asking", adds: -0.01, words: `Asking prices a square foot for ${zm.label} listed in ${zm.zip}, ${monthName(zm.month)} against a year before: ${pct(c)} higher (asking prices, not sales): sellers ask more` },
    );
  }

  // Homes listed against the same month a year before: many more AND slower to sell, sellers have more competition;
  // many fewer and faster, less. The count is every listing seen that month (sold ones too), so it says nothing alone,
  // nor where the change is within a count's own ups and downs (twice the square root of the two together).
  if (zm?.supply) {
    const { now, yearAgo, daysNow, daysAgo } = zm.supply;
    const change = now / yearAgo - 1;
    const clear = Math.abs(now - yearAgo) >= 2 * Math.sqrt(now + yearAgo);
    const already = reasons.filter((r) => (r.code === "falling" || r.code === "asking") && r.adds > 0).reduce((sum, r) => sum + r.adds, 0);
    const room = Math.round(Math.max(0, Math.min(0.01, MARKET_WIDE - already)) * 10_000) / 10_000;
    const said = `${now} ${zm.label} listed in ${zm.zip} in ${monthName(zm.month)}, ${pct(change)}`;
    // Their days moved too, by 5 days and a tenth at least: a middle of 30 listings' days moves a little by itself.
    const moved = Math.abs(daysNow - daysAgo) >= Math.max(5, daysAgo * 0.1);
    const days = `${Math.round(daysNow)} days in the middle against ${Math.round(daysAgo)}`;
    if (clear && moved && change >= 0.25 && daysNow > daysAgo && room > 0) reasons.push({ code: "supply", adds: room, words: `${said} more than a year before (${yearAgo}), and they stayed on the market longer (${days}): sellers have more competition` });
    else if (clear && moved && change <= -0.25 && daysNow < daysAgo) reasons.push({ code: "supply", adds: -0.01, words: `${said} fewer than a year before (${yearAgo}), and they went faster (${days}): sellers have less competition` });
  }

  reasons.sort((a, b) => b.adds - a.adds);
  reasons.push({ code: "room", adds: 0.02, words: "An asking price leaves some room to bargain" });
  const room = Math.min(MOST_ROOM, Math.max(0, reasons.reduce((sum, r) => sum + r.adds, 0)));
  const marketOpen = offerFigure(s.asking * (1 - room), s.asking);
  if (marketOpen <= 0) return null;
  let open = marketOpen;
  let longShot = false;
  let beyond = false;
  if (ceiling !== null) {
    const underCeiling = Math.max(1, offerFigure(ceiling * 0.98, s.asking));
    if (ceiling < marketOpen) {
      const needed = 1 - ceiling / s.asking;
      beyond = needed > BEYOND;
      longShot = !beyond && needed > room + 0.05;
    }
    // A long shot is said at the ceiling itself; else always a little under it, with room to come up to it.
    if (longShot || beyond) open = ceiling;
    else if (underCeiling < marketOpen) open = underCeiling;
    if (open < marketOpen) reasons.unshift({ code: "target", adds: 0, words: `Your target leaves no more than ${usd(ceiling)}: above it the deal does not make your profit` });
  }
  return { open, marketOpen, longShot, beyond, under: 1 - open / s.asking, ceiling, reasons, unknown };
}

/** The asking price an advice was worked from. */
const askingOf = (a: OfferAdvice) => a.open / (1 - a.under);

/**
 * The line under "Why": "Open at $780,000 (8% under asking) · never above $951,370"; a long shot, or beyond reach, with
 * what the signals do support.
 */
export function offerLine(a: OfferAdvice): string {
  const under = Math.round(a.under * 100);
  const marketUnder = Math.round((1 - a.marketOpen / askingOf(a)) * 100);
  const supports = `what says the seller may take less supports about ${usd(a.marketOpen)} (${marketUnder}% under asking)`;
  if (a.beyond) return `Your target needs ${usd(a.open)} or less, ${Math.min(99, under)}% under asking: no seller is likely to take that; ${supports}`;
  if (a.longShot) return `Your target needs ${usd(a.open)} or less (${under}% under asking); ${supports}: an offer at your number is a long shot`;
  return `Open at ${usd(a.open)}${under > 0 ? ` (${under}% under asking)` : ""}${a.ceiling !== null && a.ceiling > a.open ? ` · never above ${usd(a.ceiling)}` : ""}`;
}

/** The few words a home's line says: "Open at $780,000 · 8% under asking", "Needs $299,769 · 38% under asking · a long shot", or beyond reach. */
export function openWords(a: OfferAdvice): string {
  const under = Math.round(a.under * 100);
  if (a.beyond) return `Your target needs ${Math.min(99, under)}% off: no realistic offer reaches it`;
  if (a.longShot) return `Needs ${usd(a.open)} · ${under}% under asking · a long shot`;
  return `Open at ${usd(a.open)}${under > 0 ? ` · ${under}% under asking` : ""}`;
}
