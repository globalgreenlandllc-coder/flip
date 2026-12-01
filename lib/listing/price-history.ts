/**
 * A listing page's price history (2026-12-01, the owner: how low to offer, from "the history, if it's been pending or
 * not … pending three or four times"): when the home went under contract and came back, was taken off the market and
 * listed again, and had its price cut, read off the page the person's browser brought, for the opening offer
 * (lib/engine/offer-advice.ts). RentCast, which Find deals reads, records none of this; a listing page does.
 *
 * Two places, the surer first:
 *
 *   data  Zillow's page data: the `priceHistory` of the home the page is about, and that home alone (the answers about
 *         other homes in the same data are never this one's: page-gallery.ts subjectProperties). Rentals left out.
 *   text  the page's visible text, where it keeps its lines (a copied page, a page the browser fetched): the rows under
 *         a "Price history", "Sale history" or "Property history" heading, up to the next part of the page. A row is
 *         a date that stands alone at the start of a line or a cell, an event the page names in words this file
 *         knows, and the price beside it. A row whose event is not one of those (a rental, a tax record, anything
 *         else) is left out, and so is the whole section when nothing in it reads as a row. A page in one unbroken
 *         run of text (the button's) has no rows to go by and gives nothing.
 *
 * What it says is summed up by historySignals: only what happened since the home last sold, in the year before. A
 * history that is not read is not "nothing happened": the opening offer says it as not known.
 *
 * Pure and bounded; bundled for the browser too.
 */
import { subjectProperties } from "./page-gallery";

export type HistoryKind = "listed" | "price" | "pending" | "removed" | "sold";
export interface HistoryEvent {
  /** YYYY-MM-DD. */
  date: string;
  kind: HistoryKind;
  /** Whole dollars; null where the page gives none ("—"). */
  price: number | null;
}
export interface PriceHistory {
  /** Oldest first. */
  events: HistoryEvent[];
  source: "data" | "text";
}

export const HISTORY_KINDS: HistoryKind[] = ["listed", "price", "pending", "removed", "sold"];
/** More events than any home's history has: the newest are kept. */
export const MAX_HISTORY_EVENTS = 60;
const MAX_ENTRIES = 200;
/** Lines of a history section looked at, and how many lines with no row end it. */
const MAX_SECTION_LINES = 400;
const MAX_GAP = 14;
const MAX_LINE = 300;
/** The most a price in a history can be, here and where a server checks one it is sent (lib/api/inputs.ts). */
export const MAX_HISTORY_PRICE = 1_000_000_000;
const MAX_PRICE = MAX_HISTORY_PRICE;

/**
 * The kind of an event, from the words a page names it with, or null (a rental, anything else). Zillow: "Listed for
 * sale", "Price change", "Pending sale", "Listing removed", "Sold"; Redfin: "Listed (Active)", "Pending (Pending)",
 * "Price Changed", "Relisted (Active)", "Delisted", "Sold (Closed)", and the same with its source after it ("Pending
 * NWMLS as Distributed by MLS Grid #2491905"); Realtor.com: "Listed", "Price Changed", "Pending", "Sold".
 *
 * The longest wording that names an event, where whatever follows it is a source ("… MLS …", "Public Records") or the
 * state in brackets: "Active Under Contract NWMLS …" is a contract, never "Active"; "Listed by Windfall Realty" is no
 * event at all. A price changed while the state in brackets says under contract ("Price Changed (Pending)") is the
 * contract's, and counted as one.
 */
export function kindOf(words: string): HistoryKind | null {
  const w = words.toLowerCase().replace(/\s+/g, " ").trim();
  if (!w || w.length > 200 || RENTAL.test(w)) return null;
  const parts = w.split(" ").slice(0, 40);
  for (let n = Math.min(parts.length, 8); n >= 1; n--) {
    const rest = parts.slice(n).join(" ");
    if (rest && !SOURCE.test(rest)) continue;
    const prefix = parts.slice(0, n).join(" ");
    const states = [...`${prefix} ${rest}`.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]).join(" ");
    const kind = kindOfHead(prefix.replace(/(?:\s*\([^)]*\))+\s*$/, "").replace(/[.:,;]$/, ""));
    if (!kind) continue;
    return kind === "price" && /\b(?:pending|contingent|under contract)\b/.test(states) ? "pending" : kind;
  }
  return null;
}

/** A rental's words, in an event or beside its price. */
const RENTAL = /\brent(?:al|ed)?\b|\blease[ds]?\b|\/\s?mo(?:nth)?\b|\bper month\b|\ba month\b/i;
/** What follows an event's words: its state in brackets, then a source ("NWMLS as Distributed…", "Bright MLS #…", "Public Records"), or the brackets alone. */
const SOURCE = /^(?:\([^)]*\)\s*)*(?:$|\S*mls\b|[a-z]+ mls\b|public records?\b|as distributed\b|source\b|#\s?\d)/;

function kindOfHead(head: string): HistoryKind | null {
  if (!head || head.length > 40) return null;
  if (/^(?:listed|listed for sale|relisted|re-listed|back on (?:the )?market|new listing)$/.test(head)) return "listed";
  if (/^price (?:change|changed|decrease|decreased|reduced|reduction|drop|cut|increase|increased)$/.test(head)) return "price";
  if (/^(?:pending|pending sale|contingent|under contract|active under contract|sale pending)$/.test(head)) return "pending";
  if (/^(?:listing removed|removed|delisted|de-listed|withdrawn|expired|cancell?ed|off market|listing (?:withdrawn|expired|cancell?ed))$/.test(head)) return "removed";
  if (/^(?:sold|closed)$/.test(head)) return "sold";
  return null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A day as YYYY-MM-DD, when it is a real day of a sane year; else null. */
function day(y: number, m: number, d: number): string | null {
  if (!(y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const at = new Date(Date.UTC(y, m - 1, d));
  if (at.getUTCMonth() !== m - 1) return null;
  return at.toISOString().slice(0, 10);
}

/** A date at the start of a cell: "11/3/2026", "2026-11-03", "Nov 3, 2026", "November 3, 2026"; and what follows it. */
const DATE_AT_START = /^(?:(\d{1,2})\/(\d{1,2})\/(\d{4})|(\d{4})-(\d{2})-(\d{2})|([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4}))(?=\s|$)\s*(.*)$/;
function dateAtStart(cell: string): { date: string; rest: string } | null {
  const m = cell.match(DATE_AT_START);
  if (!m) return null;
  let date: string | null = null;
  if (m[1]) date = day(Number(m[3]), Number(m[1]), Number(m[2]));
  else if (m[4]) date = day(Number(m[4]), Number(m[5]), Number(m[6]));
  else {
    const month = MONTHS.indexOf(m[7].slice(0, 3).toLowerCase());
    // The whole month's name or its first three letters ("Sept" too), never another word.
    const name = m[7].toLowerCase();
    const full = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"][month];
    if (month >= 0 && (name.length === 3 || full === name || (month === 8 && name === "sept"))) date = day(Number(m[9]), month + 1, Number(m[8]));
  }
  return date ? { date, rest: m[10] ?? "" } : null;
}

/** A price in a cell: "$569,000", "$569,000-3.5%", "$569K"; never a price a square foot ("$310/sqft"). */
const PRICE = /\$\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\s?[kKmM])?(?![\d,]|\.\d|\s?\/|\s?(?:per|a) s)/;
function priceIn(cell: string): number | null {
  const m = cell.match(PRICE);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, "")) * (m[2] ? (/[kK]/.test(m[2]) ? 1_000 : 1_000_000) : 1);
  return Number.isFinite(n) && n >= 1_000 && n < MAX_PRICE ? Math.round(n) : null;
}

/**
 * Oldest first. A page lists the newest first, as a rule; one whose first row is older than its last lists the oldest
 * first, and its order is kept: a day's events stay in the order the page gives them, read from its oldest end.
 */
function oldestFirst(inPageOrder: HistoryEvent[]): HistoryEvent[] {
  const rows = inPageOrder.slice(0, MAX_ENTRIES);
  const fromOldest = rows.length > 1 && rows[0].date < rows[rows.length - 1].date;
  return (fromOldest ? rows : rows.reverse())
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (a.e.date < b.e.date ? -1 : a.e.date > b.e.date ? 1 : a.i - b.i))
    .map((x) => x.e)
    .slice(-MAX_HISTORY_EVENTS);
}

/** The history in Zillow's page data, of the home the page is about. Null when it has none. */
export function historyFromData(html: string, pageUrl: string): PriceHistory | null {
  let best: HistoryEvent[] = [];
  for (const property of subjectProperties(html, pageUrl)) {
    const list = property.priceHistory;
    if (!Array.isArray(list)) continue;
    const events: HistoryEvent[] = [];
    for (const entry of list.slice(0, MAX_ENTRIES)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const e = entry as Record<string, unknown>;
      if (e.postingIsRental === true || typeof e.event !== "string") continue;
      const kind = kindOf(e.event);
      const m = typeof e.date === "string" ? e.date.match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
      const date = m ? day(Number(m[1]), Number(m[2]), Number(m[3])) : null;
      if (!kind || !date) continue;
      const price = typeof e.price === "number" && Number.isFinite(e.price) && e.price >= 1_000 && e.price < MAX_PRICE ? Math.round(e.price) : null;
      events.push({ date, kind, price });
    }
    if (events.length > best.length) best = events;
  }
  return best.length ? { events: oldestFirst(withoutRentals(best)), source: "data" } : null;
}

/**
 * A rental the page did not mark (a month's rent among the home's prices): an event other than a sale priced like a
 * month's rent (under $20,000) where the history also asks ten times that for the home is left out. A sale stays,
 * whatever its price (it ends the owner's time, whatever it was for), and is never what a rent is measured against: a
 * deed recorded at a portfolio's total would make every asking price look like rent.
 */
const RENT_SIZED = 20_000;
function withoutRentals(events: HistoryEvent[]): HistoryEvent[] {
  const top = Math.max(0, ...events.map((e) => (e.kind === "sold" ? 0 : (e.price ?? 0))));
  return events.filter((e) => e.kind === "sold" || e.price === null || e.price >= RENT_SIZED || e.price * 10 >= top);
}

const HEADING = /^(?:price history|sale history|sales history|property history|listing history|price (?:&|and) tax history|sale (?:&|and) tax history)$/i;
/** The labels of a history's own tabs ("Sale history", "Tax history"), side by side under its heading. */
const HISTORY_TAB = /^(?:sales?|tax|price|listing|property)(?: (?:&|and) tax)? history$/i;
/** The parts that always end a history, even right under its heading. */
const HARD_STOP = /^(?:schools?|nearby schools|similar homes|nearby homes|homes for you|more homes|nearby (?:recently sold|similar) homes)\b/i;
/** A line that starts another part of the page: the history ends there (unless it is a tab's label right under the heading). */
const NEXT_PART =
  /^(?:(?:public )?tax history|tax records?|property tax(?:es)?|schools?|nearby schools|school information|neighborhood(?: details)?|similar homes|nearby homes|homes for you|more homes|facts (?:&|and) features|monthly (?:cost|payment)|estimated monthly (?:cost|payment)|payment calculator|mortgage calculator|getting around|climate risks?|market (?:value|trends)|zestimate history|redfin estimate|home value|around this home|nearby (?:recently sold|similar) homes|listing (?:provided|courtesy) (?:by|of)|frequently asked questions)\b/i;

/**
 * The rows of a page's history section, in its own text. Null when the text has no such section, or none of it reads.
 * Each heading is tried in turn (the first can be a link in the page's menu, with the next part right under it).
 */
export function historyFromText(text: string): PriceHistory | null {
  if (!text || !/history/i.test(text)) return null;
  const lines = text.split(/\r?\n/);
  // A page in one unbroken run (the button's) has no lines to go by.
  if (lines.length < 8) return null;
  let tried = 0;
  for (let i = 0; i < lines.length && tried < 6; i++) {
    if (lines[i].length > 60 || !HEADING.test(lines[i].trim())) continue;
    tried++;
    const rows = sectionRows(lines, i);
    if (rows.length) return { events: oldestFirst(withoutRentals(rows)), source: "text" };
  }
  return null;
}

/** The rows under the heading on line `start`, in the page's order. */
function sectionRows(lines: string[], start: number): HistoryEvent[] {
  const rows: HistoryEvent[] = [];
  let row: { date: string; kind: HistoryKind | null; price: number | null; rental: boolean } | null = null;
  let gap = 0;
  let seen = 0;
  // Tabs: two or more history tabs among the first lines under the heading.
  const first = lines.slice(start + 1, start + 12).map((l) => l.trim()).filter(Boolean).slice(0, 4);
  const tabs = first.filter((l) => HISTORY_TAB.test(l)).length >= 2;
  const close = () => {
    if (row && row.kind && !row.rental) rows.push({ date: row.date, kind: row.kind, price: row.price });
    row = null;
  };
  for (const raw of lines.slice(start + 1, start + 1 + MAX_SECTION_LINES)) {
    const line = raw.slice(0, MAX_LINE).trim();
    if (!line) continue;
    seen++;
    // "Sale & tax history" over its tabs, "Sale history" and "Tax history", then the rows: a label right under the
    // heading, before any row, is a tab; anywhere else it starts the next part.
    const tab = tabs && !row && rows.length === 0 && seen <= 4 && HISTORY_TAB.test(line);
    if (NEXT_PART.test(line) && !dateAtStart(line) && !tab) break;
    // A table copied from a page keeps its cells on one line, between tabs.
    const cells = line.split("\t").map((c) => c.trim()).filter(Boolean);
    let read = false;
    for (const [i, cell] of cells.entries()) {
      const d = i === 0 ? dateAtStart(cell) : null;
      if (d) {
        close();
        row = { date: d.date, kind: null, price: null, rental: false };
        read = true;
        if (!d.rest) continue;
        // A row on one line: "11/2/2026 Listed for sale $640,000".
        const words = d.rest.split("$")[0].replace(/\s*(?:—|–|--?)\s*$/, "").trim();
        if (RENTAL.test(d.rest)) row.rental = true;
        row.kind = kindOf(words);
        row.price = priceIn(d.rest);
        continue;
      }
      if (!row) continue;
      if (RENTAL.test(cell) && cell.length <= 60) row.rental = true;
      const kind = row.kind ? null : kindOf(cell);
      if (kind) {
        row.kind = kind;
        read = true;
      } else if (row.price === null && /^\$|^—$|^--?$/.test(cell)) {
        row.price = priceIn(cell);
        read = true;
      }
    }
    gap = read ? 0 : gap + 1;
    if (rows.length + (row ? 1 : 0) > 0 && gap > MAX_GAP) break;
  }
  close();
  return rows;
}

/** The page's history: its data first, else its text; null when neither has one. */
export function readHistory(page: { html?: string; text?: string; url?: string }): PriceHistory | null {
  return (page.html && page.url ? historyFromData(page.html, page.url) : null) ?? (page.text ? historyFromText(page.text) : null);
}

export interface HistorySignals {
  /** Times it went under contract and came back on the market (the sale fell through). */
  pendings: number;
  /** Times it was taken off the market and listed again. */
  relisted: number;
  /** Price cuts, and the price before the first of them. */
  cuts: { count: number; from: number } | null;
}

const DAY_MS = 86_400_000;
/** A sale that falls through comes back on the market within weeks; past this it was most likely another sale. */
const FELL_THROUGH_DAYS = 120;
/** Back on the market at more than this over the price before: a new owner's listing, not the same sale's. */
const FELL_THROUGH_RISE = 1.1;

/**
 * What the history says about the seller, since the home last sold, each counted where it ends in the year before
 * `asOf` (back on the market, a lower price) and began less than a year before it ended:
 *
 *   pendings  under contract, then listed for sale again within FELL_THROUGH_DAYS at about the same price: the sale
 *             fell through. One count however many steps it took ("Contingent", "Pending sale", "Listing removed",
 *             then "Listed for sale"). A price change under contract is the contract's (a price agreed in escrow),
 *             not a return to the market. Listed again much later, or much higher: most likely a sale the record
 *             does not show (a sale off the market, a state that keeps sale prices private), and nothing is said;
 *             the prices before it are another owner's.
 *   relisted  taken off the market (from a listing for sale) and listed again.
 *   cuts      a price for sale under the one before it.
 */
export function historySignals(history: PriceHistory, asOf: string): HistorySignals {
  const none: HistorySignals = { pendings: 0, relisted: 0, cuts: null };
  if (!history || !Array.isArray(history.events)) return none;
  const now = Date.parse(asOf);
  const from = Number.isNaN(now) ? "" : new Date(now - 365 * DAY_MS).toISOString().slice(0, 10);
  const events = history.events.filter((e) => e && typeof e.date === "string" && typeof e.kind === "string");
  const lastSale = events.map((e) => e.kind).lastIndexOf("sold");
  const run = events.slice(lastSale + 1);
  const days = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / DAY_MS;
  let state: "on" | "pending" | "off" | null = null;
  let since = "";
  let contract = "";
  let pendings = 0;
  let relisted = 0;
  let cuts = 0;
  let firstFrom = 0;
  let last: { price: number; date: string } | null = null;
  for (const e of run) {
    const inYear = e.date >= from;
    if (e.kind === "pending") {
      // Counted from the contract's last step: "Contingent", then "Pending sale" weeks later, is one contract.
      contract = e.date;
      state = "pending";
      continue;
    }
    if (e.kind === "removed") {
      // Off the market only from a listing for sale; a contract that ended stays to be told by what follows it.
      if (state === "on") {
        state = "off";
        since = e.date;
      }
      continue;
    }
    // A price change under contract is the contract's; one with nothing for sale is no listing's.
    if (e.kind === "price" && state !== "on" && state !== null) continue;
    let fresh = false;
    const same = e.price === null || last === null || e.price <= last.price * FELL_THROUGH_RISE;
    if (e.kind === "listed" && state === "pending") {
      if (days(contract, e.date) <= FELL_THROUGH_DAYS && same) {
        if (inYear) pendings++;
      } else fresh = true;
    } else if (e.kind === "listed" && state === "off") {
      // Back at much more than before: most likely a sale the record does not show, as after a contract.
      if (!same) fresh = true;
      else if (inYear && days(since, e.date) <= 365) relisted++;
    }
    // Most likely another owner's listing: its prices are not this one's to cut from.
    if (fresh) last = null;
    state = "on";
    if (e.price === null) continue;
    if (inYear && last !== null && e.price < last.price && days(last.date, e.date) <= 365) {
      if (cuts === 0) firstFrom = last.price;
      cuts++;
    }
    last = { price: e.price, date: e.date };
  }
  return { pendings, relisted, cuts: cuts ? { count: cuts, from: firstFrom } : null };
}

/**
 * Where the history leaves the home: for sale ("on"), under contract ("pending"), taken off the market ("off"), or
 * sold; null where it says nothing. A page's own status line is not always there (Zillow's data gives it only where
 * every mention agrees), and its history's last word is the home's.
 */
export function historyState(history: PriceHistory): "on" | "pending" | "off" | "sold" | null {
  if (!history || !Array.isArray(history.events)) return null;
  for (let i = history.events.length - 1; i >= 0; i--) {
    const e = history.events[i];
    if (!e) return null;
    if (e.kind === "sold") return "sold";
    if (e.kind === "pending") return "pending";
    if (e.kind === "removed") return "off";
    // A price change says nothing of the state by itself: a price agreed under contract is one too.
    if (e.kind === "listed") return "on";
  }
  return null;
}

/**
 * Whether the history speaks for the whole year before `asOf`: an entry at or before its start, or a sale within it
 * (what came before a sale is another owner's). A short history (one listing, last month) cannot say the home was not
 * pulled and listed again before it.
 */
export function historyCovers(history: PriceHistory, asOf: string): boolean {
  if (!history || !Array.isArray(history.events) || !history.events.length) return false;
  const now = Date.parse(asOf.length === 10 ? `${asOf}T00:00:00Z` : asOf);
  if (Number.isNaN(now)) return false;
  const from = new Date(now - 365 * DAY_MS).toISOString().slice(0, 10);
  return history.events[0].date <= from || history.events.some((e) => e.kind === "sold" && e.date >= from);
}

/** The newest price the history asks for the home (a listing or a price change, since it last sold); null: none. */
export function lastAsking(history: PriceHistory): number | null {
  if (!history || !Array.isArray(history.events)) return null;
  for (let i = history.events.length - 1; i >= 0; i--) {
    const e = history.events[i];
    if (!e || e.kind === "sold") return null;
    if ((e.kind === "listed" || e.kind === "price") && typeof e.price === "number") return e.price;
  }
  return null;
}
