import { test } from "node:test";
import assert from "node:assert/strict";
import { FEW_PHOTOS, olderCopyWords, siteName } from "./older-copy.ts";

const ESTATELY = { host: "estately.com", url: "https://www.estately.com/listings/info/1420-stand-ave-seattle-wa-98101", reason: "zillow.com blocked the server, so the same MLS listing was read from Estately." };

test("a listing read from its own page says nothing", () => {
  assert.equal(olderCopyWords(null), null);
  assert.equal(olderCopyWords({ host: "zillow.com" }), null);
  assert.equal(olderCopyWords({ host: "zillow.com", read: { at: "2026-11-29T00:00:00.000Z", via: "browser" } }), null);
});

test("a portal that turned the server away: which copy was read, what it held, and how to read the portal's own page", () => {
  const w = olderCopyWords({ host: "zillow.com", readFrom: { ...ESTATELY, photos: 1, price: 545_000 }, read: { at: "2026-11-29T00:00:00.000Z", via: "server" } }, 545_000)!;
  assert.equal(w.few, true);
  assert.equal(w.heading, "Read from Estately's copy, which had only 1 photo: Zillow turned RenoFlip's server away");
  assert.equal(
    w.body,
    "Zillow turned RenoFlip's server away, so this was read from Estately's copy of the same MLS listing. Estately's copy had 1 photo and asked $545,000, the asking price this analysis used. Estately's copy can be older than Zillow's, so its photos and price may not be the listing's latest. With only 1 photo, the rooms the photos do not show are budgeted without being seen.",
  );
  assert.equal(w.next, `To read Zillow's own page, with all its photos, open the listing on Zillow and press RenoFlip's browser button ("Analyze in RenoFlip" from the extension, or the "Send to RenoFlip" bookmark) there.`);
  assert.equal(w.priceHint, "If the asking price has changed, change Your purchase price below.");
  // Nothing is said about what Zillow shows now: RenoFlip could not read it.
  assert.doesNotMatch(`${w.heading} ${w.body} ${w.next}`, /Zillow (shows|asks|has) /);
});

test("enough photos: the same note, not the strong one; no price or count known: neither is said", () => {
  const many = olderCopyWords({ host: "www.redfin.com", readFrom: { ...ESTATELY, photos: FEW_PHOTOS, price: 610_000 } })!;
  assert.equal(many.few, false);
  assert.equal(many.heading, "Read from Estately's copy of the listing, not Redfin's own page");
  assert.match(many.body, / Estately's copy had 5 photos and asked \$610,000\. /);
  assert.doesNotMatch(many.body, /budgeted without being seen/);
  // A deal saved before the copy's photos and price were kept.
  const old = olderCopyWords({ host: "zillow.com", readFrom: ESTATELY })!;
  assert.equal(old.few, false);
  assert.match(old.body, /^Zillow turned RenoFlip's server away, so this was read from Estately's copy of the same MLS listing\. Estately's copy can be older/);
  const noPrice = olderCopyWords({ host: "zillow.com", readFrom: { ...ESTATELY, photos: 7, price: null } })!;
  assert.match(noPrice.body, / Estately's copy had 7 photos\. Estately's copy can be older/);
});

test("the copy's price is the copy's: called the price used only when the analysis used it", () => {
  const listing = { host: "zillow.com", readFrom: { ...ESTATELY, photos: 1, price: 545_000 } };
  // The person typed another price, or their browser read another: the analysis used that one, and the note says so.
  const typed = olderCopyWords(listing, 530_000)!;
  assert.match(typed.body, / Estately's copy had 1 photo and asked \$545,000; this analysis used \$530,000 as the asking price\. /);
  assert.doesNotMatch(typed.body, /the asking price this analysis used/);
  // The same price: said once, as the one used.
  assert.match(olderCopyWords(listing, 545_000)!.body, /asked \$545,000, the asking price this analysis used\. /);
  // Not known what the analysis used: only what the copy asked.
  assert.match(olderCopyWords(listing)!.body, / Estately's copy had 1 photo and asked \$545,000\. /);
  // A copy without a photo count (saved before), with a price: its price alone.
  assert.match(olderCopyWords({ host: "zillow.com", readFrom: { ...ESTATELY, price: 545_000 } }, 530_000)!.body, / Estately's copy asked \$545,000; this analysis used \$530,000 as the asking price\. /);
});

test("the deal finder's home: only its photos came from the copy, so no price is said for it", () => {
  const w = olderCopyWords({ host: "", readFrom: { ...ESTATELY, reason: "The deal finder gives no photos…", photos: 2, price: 499_000 }, read: { at: "2026-11-29T00:00:00.000Z", via: "finder" } })!;
  assert.equal(w.few, true);
  assert.equal(w.heading, "Estately's copy of this listing had only 2 photos");
  assert.doesNotMatch(w.body, /\$499,000/);
  assert.equal(w.priceHint, null);
});

test("site names as people say them", () => {
  assert.equal(siteName("www.zillow.com"), "Zillow");
  assert.equal(siteName("realtor.com"), "Realtor.com");
  assert.equal(siteName("homes.example"), "homes.example");
  assert.equal(siteName(""), "the listing site");
});
