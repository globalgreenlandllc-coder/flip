import { test } from "node:test";
import assert from "node:assert/strict";
import { historyFromData, historyFromText, historySignals, kindOf, readHistory, type HistoryEvent, type PriceHistory } from "./price-history.ts";
import { parseFetchedListing, parseListingHtml, parsePastedListing, type ListingInfo } from "./fetch-listing.ts";
import { mergeListings } from "./subject.ts";

// Made-up homes in the shape of a listing page (2026-12-01). No page was copied: the hosts are .example.
const LINK = "https://www.zillow.example/homedetails/1420-Stand-Ave-Seattle-WA-98101/77001_zpid/";

/** A Zillow-shaped page whose data holds `answers` and says it is about `pageZpid`. */
function zillowPage(answers: Record<string, unknown>, pageZpid: number | null = 77001) {
  const data = { props: { pageProps: { componentProps: { gdpClientCache: JSON.stringify(answers), ...(pageZpid === null ? {} : { zpid: pageZpid }) } } } };
  return `<html><head><title>1420 Stand Ave, Seattle, WA 98101 | Zillow</title></head><body><div>$549,000</div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></body></html>`;
}
/** Zillow lists a history newest first. */
const ZILLOW_HISTORY = [
  { date: "2026-11-03", time: 1_793_664_000_000, price: 549_000, pricePerSquareFoot: 305, priceChangeRate: -0.035, event: "Price change", source: "NWMLS", postingIsRental: false },
  { date: "2026-10-20", price: 569_000, event: "Listed for sale", source: "NWMLS", postingIsRental: false },
  { date: "2026-09-28", price: 569_000, event: "Pending sale", source: "NWMLS", postingIsRental: false },
  { date: "2026-09-14", price: 569_000, event: "Listed for sale", source: "NWMLS", postingIsRental: false },
  { date: "2025-02-01", price: 2_900, event: "Listed for rent", source: "Zillow Rental Manager", postingIsRental: true },
  { date: "2019-06-02", price: 402_000, event: "Sold", source: "Public Record", postingIsRental: false },
  { date: "not a day", price: 1, event: "Sold" },
  "junk",
];
const own = (history: unknown[]) => ({ 'ForSalePriorityQuery{"zpid":77001}': { property: { zpid: 77001, priceHistory: history } } });

test("the words pages name events with: Zillow's, Redfin's, Realtor.com's; rentals and anything else are none", () => {
  for (const w of ["Listed for sale", "Listed (Active)", "Relisted (Active)", "Listed", "Back on market"]) assert.equal(kindOf(w), "listed", w);
  for (const w of ["Price change", "Price Changed", "Price decrease"]) assert.equal(kindOf(w), "price", w);
  for (const w of ["Pending sale", "Pending (Pending)", "Contingent", "Under contract", "Pending"]) assert.equal(kindOf(w), "pending", w);
  for (const w of ["Listing removed", "Delisted", "Withdrawn", "Expired", "Listing Removed"]) assert.equal(kindOf(w), "removed", w);
  for (const w of ["Sold", "Sold (Closed)", "Sold (Public Records)", "Sold (MLS) (Closed)", "Sold Public Records"]) assert.equal(kindOf(w), "sold", w);
  // Redfin's event with its source after it.
  assert.equal(kindOf("Pending NWMLS as Distributed by MLS Grid #2491905"), "pending");
  assert.equal(kindOf("Listed (Active) NWMLS as Distributed by MLS Grid #2491905"), "listed");
  assert.equal(kindOf("Sold (MLS) (Closed) NWMLS as Distributed by MLS Grid #2491905"), "sold");
  assert.equal(kindOf("Price cut"), "price");
  // The event's own words before its source, whatever they are; a contract that says "Active" is still a contract.
  assert.equal(kindOf("Price Changed NWMLS as Distributed by MLS Grid #2491905"), "price");
  assert.equal(kindOf("Listing Removed NWMLS as Distributed by MLS Grid #2491905"), "removed");
  assert.equal(kindOf("Back on Market NWMLS as Distributed by MLS Grid #2491905"), "listed");
  assert.equal(kindOf("Under Contract NWMLS as Distributed by MLS Grid #2491905"), "pending");
  assert.equal(kindOf("Price change Bright MLS #MDBC2001234"), "price");
  assert.equal(kindOf("Active Under Contract NWMLS as Distributed by MLS Grid #2491905"), "pending");
  // A price changed under contract is the contract's.
  assert.equal(kindOf("Price Changed (Pending)"), "pending");
  assert.equal(kindOf("Price Changed (Active)"), "price");
  // Words that start like an event and go on to something else are none; a lone state is no event.
  for (const w of ["Listed by Windfall Realty", "Sold to the highest bidder", "Active", "Listing removed $2,900/mo", "Listed by Windfall Realty, King County", "Sold out of the MLS area #5"]) assert.equal(kindOf(w), null, w);
  for (const w of ["Listed for rent", "Rental removed", "Price change (rental)", "Leased", "Year built", "Date", "Event", "$569,000", ""]) assert.equal(kindOf(w), null, w);
});

test("Zillow's page data: the history of the home the page is about, oldest first, rentals and broken entries left out", () => {
  const h = historyFromData(zillowPage(own(ZILLOW_HISTORY)), LINK)!;
  assert.equal(h.source, "data");
  assert.deepEqual(h.events, [
    { date: "2019-06-02", kind: "sold", price: 402_000 },
    { date: "2026-09-14", kind: "listed", price: 569_000 },
    { date: "2026-09-28", kind: "pending", price: 569_000 },
    { date: "2026-10-20", kind: "listed", price: 569_000 },
    { date: "2026-11-03", kind: "price", price: 549_000 },
  ]);
  // Another home's history in the same data is never this one's; a link naming another home, or a page naming none: nothing.
  const nearby = { 'NearbyQuery{"zpid":77002}': { property: { zpid: 77002, priceHistory: [{ date: "2026-08-01", price: 500_000, event: "Pending sale" }] } } };
  assert.deepEqual(historyFromData(zillowPage({ ...nearby, ...own(ZILLOW_HISTORY) }), LINK)!.events.length, 5);
  assert.equal(historyFromData(zillowPage(nearby), LINK), null);
  assert.equal(historyFromData(zillowPage(own(ZILLOW_HISTORY)), "https://www.zillow.example/homedetails/x/77002_zpid/"), null);
  assert.equal(historyFromData(zillowPage(own(ZILLOW_HISTORY), null), "https://www.zillow.example/homes/x_rb/"), null);
  assert.equal(historyFromData(zillowPage(own([])), LINK), null);
  assert.equal(historyFromData("<html><body>no data</body></html>", LINK), null);
});

const TOP = ["1420 Stand Ave, Seattle, WA 98101", "$549,000", "3 bd", "2 ba", "1,800 sqft", "Facts & features", "Year built: 1987"];

test("a page's text: the rows under its Price history heading, as a copied Zillow page keeps them, up to the next part", () => {
  const text = [...TOP, "Price history", "Date", "Event", "Price", "11/3/2026", "Price change", "$549,000", "-3.5%", "$305/sqft", "Source: NWMLS #2345", "9/14/2026", "Listed for sale", "$569,000", "$316/sqft", "6/2/2019", "Sold", "$402,000", "Public tax history", "Year", "Property taxes", "Tax assessment", "2025", "$5,424", "$500,000"].join("\n");
  const h = historyFromText(text)!;
  assert.equal(h.source, "text");
  assert.deepEqual(h.events, [
    { date: "2019-06-02", kind: "sold", price: 402_000 },
    { date: "2026-09-14", kind: "listed", price: 569_000 },
    { date: "2026-11-03", kind: "price", price: 549_000 },
  ]);
});

test("a page's text in other shapes: cells between tabs, a row on one line, Redfin's dates and words; a menu's heading first", () => {
  const tabs = [...TOP, "Price history", "Date\tEvent\tPrice", "11/3/2026\tPrice change\t$549,000-3.5%\t$305/sqft", "9/14/2026\tListed for sale\t$569,000\t$316/sqft", "Schools"].join("\n");
  assert.deepEqual(historyFromText(tabs)!.events.map((e) => [e.date, e.kind, e.price]), [["2026-09-14", "listed", 569_000], ["2026-11-03", "price", 549_000]]);
  const oneLine = [...TOP, "Price history", "11/2/2026 Listed for sale $640,000", "10/1/2026 Listing removed —", "Schools", "Nearby homes"].join("\n");
  assert.deepEqual(historyFromText(oneLine)!.events.map((e) => [e.date, e.kind, e.price]), [["2026-10-01", "removed", null], ["2026-11-02", "listed", 640_000]]);
  const redfin = ["Overview", "Price history", "Tax history", "Schools", ...TOP, "Sale history", "Nov 3, 2026", "Price Changed", "Active", "NWMLS #2345", "$549,000", "Sep 14, 2026", "Listed (Active)", "Active", "NWMLS #2345", "$569,000", "Jun 2, 2019", "Sold (Public Records)", "Public Records", "$402,000", "Tax history"].join("\n");
  assert.deepEqual(historyFromText(redfin)!.events.map((e) => [e.date, e.kind, e.price]), [["2019-06-02", "sold", 402_000], ["2026-09-14", "listed", 569_000], ["2026-11-03", "price", 549_000]]);
});

test("a page's text that gives nothing to go by: one run of text, no heading, rentals only, a heading over nothing", () => {
  const rows = ["Price history", "11/3/2026", "Price change", "$549,000", "9/14/2026", "Listed for sale", "$569,000"];
  assert.equal(historyFromText(rows.join(" ")), null);
  assert.equal(historyFromText([...TOP, ...rows.slice(1)].join("\n")), null);
  assert.equal(historyFromText([...TOP, "Price history", "2/1/2025", "Listed for rent", "$2,900/mo", "1/1/2025", "Price change (rental)", "$3,000/mo", "Schools"].join("\n")), null);
  assert.equal(historyFromText([...TOP, "Price history", "Tax history", "2025", "$5,424"].join("\n")), null);
  // A rental among the sale rows is left out, the rest kept.
  const mixed = historyFromText([...TOP, "Price history", "11/3/2026", "Price change", "$549,000", "2/1/2025", "Listed for rent", "$2,900/mo", "9/14/2024", "Listed for sale", "$569,000", "Schools"].join("\n"))!;
  assert.deepEqual(mixed.events.map((e) => e.kind), ["listed", "price"]);
  // A rental by its rent alone: "Listing removed" over "$2,900/mo" is the rental's, not a listing for sale's.
  const byRent = historyFromText([...TOP, "Price history", "11/3/2026", "Listed for sale", "$549,000", "3/5/2026", "Listing removed", "$2,900/mo", "Schools"].join("\n"))!;
  assert.deepEqual(byRent.events.map((e) => e.kind), ["listed"]);
  // Dates that are not days: no row.
  assert.equal(historyFromText([...TOP, "Price history", "13/45/2026", "Price change", "$549,000", "Schools"].join("\n")), null);
});

test("a heading over its tabs, then the rows; a page that lists the oldest first keeps a day's order", () => {
  const tabs = [...TOP, "Sale & tax history", "Sale history", "Tax history", "11/3/2026", "Price change", "$549,000", "9/14/2026", "Listed for sale", "$569,000", "Schools"].join("\n");
  assert.deepEqual(historyFromText(tabs)!.events.map((e) => e.kind), ["listed", "price"]);
  // A heading right over the next part reads nothing: a menu's, or an empty section over the tax table.
  assert.equal(historyFromText([...TOP, "Price history", "Schools", "11/3/2026", "Price change", "$549,000"].join("\n")), null);
  assert.equal(historyFromText([...TOP, "Price history", "Public tax history", "1/15/2026", "Sold", "$5,424"].join("\n")), null);
  assert.equal(historyFromText([...TOP, "Price history", "Tax history", "Schools", "Overview", "1/15/2026", "Sold", "$405,000"].join("\n")), null);
  const oldestFirst = [...TOP, "Price history", "9/14/2026", "Listed for sale", "$569,000", "10/1/2026", "Pending sale", "$569,000", "10/1/2026", "Listing removed", "—", "Schools"].join("\n");
  assert.deepEqual(historyFromText(oldestFirst)!.events.map((e) => e.kind), ["listed", "pending", "removed"]);
});

test("a month's rent in the page's data, not marked a rental: left out; a sale stays whatever its price", () => {
  const unmarked = [{ date: "2026-11-03", price: 549_000, event: "Price change" }, { date: "2026-06-01", price: 2_800, event: "Price change" }, { date: "2026-05-01", price: 569_000, event: "Listed for sale" }, { date: "2019-01-01", price: 10, event: "Sold" }];
  assert.deepEqual(historyFromData(zillowPage(own(unmarked)), LINK)!.events.map((e) => [e.kind, e.price]), [["sold", null], ["listed", 569_000], ["price", 549_000]]);
  // A deed recorded at a portfolio's total is never what a rent is measured against: the listing stays whole.
  const deed = [{ date: "2026-09-20", price: 230_000, event: "Listed for sale" }, { date: "2026-09-01", price: 240_000, event: "Pending sale" }, { date: "2026-08-01", price: 240_000, event: "Price change" }, { date: "2026-06-01", price: 260_000, event: "Listed for sale" }, { date: "2021-03-01", price: 3_400_000, event: "Sold" }];
  assert.deepEqual(historyFromData(zillowPage(own(deed)), LINK)!.events.map((e) => e.kind), ["sold", "listed", "price", "pending", "listed"]);
});

test("the page's data first, else its text", () => {
  const text = [...TOP, "Price history", "11/3/2026", "Price change", "$549,000", "Schools"].join("\n");
  assert.equal(readHistory({ html: zillowPage(own(ZILLOW_HISTORY)), url: LINK, text })!.source, "data");
  assert.equal(readHistory({ html: "<html></html>", url: LINK, text })!.source, "text");
  assert.equal(readHistory({ text: "" }), null);
});

const ev = (date: string, kind: HistoryEvent["kind"], price: number | null = null): HistoryEvent => ({ date, kind, price });
const hist = (...events: HistoryEvent[]): PriceHistory => ({ events, source: "data" });

test("what the history says: pending sales that came back (one each, however many steps), price cuts and the price before them", () => {
  const h = hist(
    ev("2019-06-02", "pending", 400_000),
    ev("2019-07-01", "sold", 402_000),
    ev("2026-03-01", "listed", 600_000),
    ev("2026-04-01", "pending", 600_000),
    ev("2026-04-20", "listed", 600_000),
    ev("2026-06-01", "pending"),
    ev("2026-06-05", "pending"),
    ev("2026-06-30", "listed", 610_000),
    ev("2026-08-01", "price", 580_000),
    ev("2026-09-01", "pending", 580_000),
    ev("2026-09-10", "removed"),
    ev("2026-09-20", "listed", 565_000),
  );
  // Three sales fell through (the 2019 one ended in the sale, before this owner); cuts: 610,000 → 580,000 → 565,000.
  assert.deepEqual(historySignals(h, "2026-12-01"), { pendings: 3, relisted: 0, cuts: { count: 2, from: 610_000 } });
});

test("taken off the market and back; only the year before; a sale under contract now is not one that came back", () => {
  assert.deepEqual(historySignals(hist(ev("2026-02-01", "listed", 500_000), ev("2026-05-01", "removed"), ev("2026-07-01", "listed", 480_000)), "2026-12-01"), { pendings: 0, relisted: 1, cuts: { count: 1, from: 500_000 } });
  // A home that never sold, listed and pulled years ago: that was another time.
  assert.deepEqual(historySignals(hist(ev("2023-02-01", "listed", 500_000), ev("2023-03-01", "pending"), ev("2023-05-01", "removed"), ev("2026-09-01", "listed", 450_000)), "2026-12-01"), { pendings: 0, relisted: 0, cuts: null });
  assert.deepEqual(historySignals(hist(ev("2026-09-01", "listed", 450_000), ev("2026-10-01", "pending", 450_000)), "2026-12-01"), { pendings: 0, relisted: 0, cuts: null });
  // A pending sale that began just over a year ago and came back in the year counts; so does a cut from a price set just before it.
  assert.deepEqual(historySignals(hist(ev("2025-11-15", "listed", 520_000), ev("2025-11-20", "pending"), ev("2026-01-10", "listed", 510_000)), "2026-12-01"), { pendings: 1, relisted: 0, cuts: { count: 1, from: 520_000 } });
  // A price raised, then cut: from the raised one.
  assert.deepEqual(historySignals(hist(ev("2026-06-01", "listed", 450_000), ev("2026-07-01", "price", 470_000), ev("2026-08-01", "price", 455_000)), "2026-12-01").cuts, { count: 1, from: 470_000 });
  assert.deepEqual(historySignals(hist(), "2026-12-01"), { pendings: 0, relisted: 0, cuts: null });
});

test("the listing keeps its history: a page fetched (its data), a page pasted (its text); merged, the data's first", () => {
  const html = zillowPage(own(ZILLOW_HISTORY));
  for (const read of [parseListingHtml(LINK, html), parseFetchedListing(LINK, html)]) assert.deepEqual([read.history?.source, read.history?.events.length], ["data", 5]);
  const text = [...TOP, "Price history", "11/3/2026", "Price change", "$549,000", "9/14/2026", "Listed for sale", "$569,000", "Schools"].join("\n");
  const pasted = parsePastedListing("", text, LINK);
  assert.deepEqual([pasted.history?.source, pasted.history?.events.length], ["text", 2]);
  assert.equal(parsePastedListing("", text.replace(/\n/g, " "), LINK).history, undefined);
  const mine: ListingInfo = { url: LINK, host: "zillow.example", fetched: true, ...pasted };
  const theirs = parseListingHtml(LINK, html);
  assert.equal(mergeListings(mine, theirs).history?.source, "data");
  assert.equal(mergeListings(theirs, mine).history?.source, "data");
  assert.equal(mergeListings(mine, { ...theirs, history: undefined }).history?.source, "text");
});

test("what is not a sale that fell through: back much later or much higher (a sale the record does not show), a price agreed under contract", () => {
  // A flip whose own sale is missing from the record: pending, removed, then listed months later at far more.
  const flip = hist(ev("2026-01-10", "listed", 300_000), ev("2026-02-01", "pending", 300_000), ev("2026-03-05", "removed"), ev("2026-10-01", "listed", 449_000));
  assert.deepEqual(historySignals(flip, "2026-12-01"), { pendings: 0, relisted: 0, cuts: null });
  // Back within weeks, but at half as much again: a new owner's listing; its prices are not cut from the old ones.
  assert.deepEqual(historySignals(hist(ev("2026-06-01", "listed", 300_000), ev("2026-06-20", "pending"), ev("2026-08-01", "listed", 450_000), ev("2026-09-01", "price", 440_000)), "2026-12-01"), { pendings: 0, relisted: 0, cuts: { count: 1, from: 450_000 } });
  // A price changed under contract, still under contract: nothing fell through, and no cut.
  assert.deepEqual(historySignals(hist(ev("2026-08-01", "listed", 500_000), ev("2026-09-01", "pending", 500_000), ev("2026-09-20", "price", 480_000)), "2026-12-01"), { pendings: 0, relisted: 0, cuts: null });
  // A removal with nothing for sale before it (a rental's, say) is no "taken off the market".
  assert.deepEqual(historySignals(hist(ev("2026-03-05", "removed"), ev("2026-09-01", "listed", 450_000)), "2026-12-01"), { pendings: 0, relisted: 0, cuts: null });
});

test("the year: what ended more than a year before the analysis is not counted, a pending, a relisting or a cut", () => {
  const old = hist(
    ev("2025-03-01", "listed", 520_000),
    ev("2025-04-01", "pending"),
    ev("2025-05-01", "listed", 520_000),
    ev("2025-06-01", "price", 500_000),
    ev("2025-07-01", "removed"),
    ev("2025-09-01", "listed", 490_000),
  );
  assert.deepEqual(historySignals(old, "2026-12-01"), { pendings: 0, relisted: 0, cuts: null });
  // The same a year later: all three.
  assert.deepEqual(historySignals(old, "2025-12-01"), { pendings: 1, relisted: 1, cuts: { count: 2, from: 520_000 } });
  // A malformed history (a saved deal's) is nothing, never an error.
  assert.deepEqual(historySignals({ source: "data", events: "junk" } as unknown as PriceHistory, "2026-12-01"), { pendings: 0, relisted: 0, cuts: null });
});

test("a sale that fell through comes back within 120 days of the contract's last step, at about the same price; else nothing, and no cut across it", () => {
  // Back the same price 150 days after the contract: not one that fell through.
  assert.deepEqual(historySignals(hist(ev("2026-03-01", "listed", 500_000), ev("2026-04-01", "pending"), ev("2026-08-29", "listed", 500_000)), "2026-12-01"), { pendings: 0, relisted: 0, cuts: null });
  // Back much later at less: another owner's listing; its price is not a cut from the old one.
  assert.deepEqual(historySignals(hist(ev("2026-01-01", "listed", 500_000), ev("2026-02-01", "pending"), ev("2026-09-01", "listed", 420_000)), "2026-12-01"), { pendings: 0, relisted: 0, cuts: null });
  // "Contingent", then "Pending sale" months later, then back: counted from the last step.
  assert.deepEqual(historySignals(hist(ev("2025-12-15", "listed", 500_000), ev("2026-01-01", "pending"), ev("2026-03-15", "pending"), ev("2026-05-11", "listed", 500_000)), "2026-12-01").pendings, 1);
  // Taken off the market and back at half as much again: a sale the record does not show, not "listed again".
  assert.deepEqual(historySignals(hist(ev("2026-01-01", "listed", 300_000), ev("2026-03-01", "removed"), ev("2026-10-01", "listed", 449_000), ev("2026-11-01", "price", 440_000)), "2026-12-01"), { pendings: 0, relisted: 0, cuts: { count: 1, from: 449_000 } });
});
