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

// ---- The copy says itself that it is the listing the home is for sale under now (2026-12-08) ----

test("a copy that is the listing now: where it was read, said plainly and as it was then, with no word of it being old and no browser button", () => {
  const NOW = { ...ESTATELY, current: true, status: "Active" };
  const w = olderCopyWords({ host: "zillow.com", readFrom: { ...NOW, photos: 16, read: 16, price: 379_900 }, read: { at: "2026-12-08T00:00:00.000Z", via: "records" } }, 379_900)!;
  assert.deepEqual([w.current, w.few], [true, false]);
  assert.equal(w.heading, "Read on Estately: Zillow would not let RenoFlip read its page");
  assert.equal(w.body, "Zillow would not let RenoFlip read its page, so the same listing was read on Estately, found by the home's address. Estately showed it for sale when RenoFlip read it, with 16 photos read and an asking price of $379,900.");
  assert.equal(w.next, "");
  // Nothing of an older copy or the browser button; and nothing in the present tense (a saved deal is opened weeks later).
  assert.doesNotMatch(`${w.heading} ${w.body} ${w.next}`, /older|out of date|button|extension|bookmark|shows it|for sale now/i);
  // The analysis worked with another price (the person's own, or the records'): said beside the copy's.
  const other = olderCopyWords({ host: "homes.com", readFrom: { ...NOW, photos: 16, read: 16, price: 379_900 }, read: { at: "2026-12-08T00:00:00.000Z", via: "records" } }, 365_000)!;
  assert.match(other.body, /with 16 photos read and an asking price of \$379,900 \(this analysis used \$365,000\)\.$/);
  // A home from Find deals.
  const finder = olderCopyWords({ host: "", readFrom: { ...NOW, photos: 16, read: 16, price: 379_900 }, read: { at: "2026-12-08T00:00:00.000Z", via: "finder" } }, 379_900)!;
  assert.deepEqual([finder.current, finder.heading, finder.body, finder.next, finder.priceHint], [true, "The photos were read on Estately", "The deal finder gives no photos, so they were read on Estately, found by the home's address: 16 photos. Estately showed this listing for sale when RenoFlip read it.", "", null]);
  // A copy that does not say is spoken of as before.
  assert.equal(olderCopyWords({ host: "zillow.com", readFrom: { ...ESTATELY, photos: 7, price: 545_000 } }, 545_000)!.current, false);
});

test("…the photos said are the ones that were READ, and a listing that is not plainly for sale is said in its own word", () => {
  const NOW = { ...ESTATELY, current: true, status: "Active" };
  const at = { at: "2026-12-08T00:00:00.000Z", via: "records" as const };
  // Sixteen on the page, five read.
  assert.match(olderCopyWords({ host: "zillow.com", readFrom: { ...NOW, photos: 16, read: 5, price: 250_000 }, read: at }, 250_000)!.body, /, with 5 photos read and an asking price of \$250,000\.$/);
  // Few read: the strong note, in words that do not say why they are few.
  const thin = olderCopyWords({ host: "zillow.com", readFrom: { ...NOW, photos: 16, read: 1, price: 1_270_000 }, read: at }, 1_270_000)!;
  assert.deepEqual([thin.few, thin.heading, thin.next], [true, "Read on Estately, where only 1 photo could be read", "If you have more photos of the home, add them and run it again."]);
  assert.match(thin.body, /With only 1 photo read, the rooms the photos do not show are budgeted without being seen\.$/);
  // None of its photos came (the person's own were read): said, and not as a thin reading.
  const none = olderCopyWords({ host: "zillow.com", readFrom: { ...NOW, photos: 16, read: 0, price: 250_000 }, read: at }, 250_000)!;
  assert.deepEqual([none.few, none.heading], [false, "Read on Estately: Zillow would not let RenoFlip read its page"]);
  assert.match(none.body, /when RenoFlip read it, with an asking price of \$250,000\. None of its photos could be fetched: only the photos you added were read\.$/);
  // A deal saved before the count of photos read was kept: the page's count stands.
  assert.match(olderCopyWords({ host: "zillow.com", readFrom: { ...NOW, photos: 9, price: 250_000 }, read: at }, 250_000)!.body, /, with 9 photos read and /);
  // Pending, under contract, coming soon: the home's listing now, and not "for sale".
  for (const [status, said] of [["Pending", "as pending"], ["Active Under Contract", "as active under contract"], ["Contingent", "as contingent"], ["Coming Soon", "as coming soon"], ["Active", "for sale"], ["Back On Market", "for sale"]] as const) {
    const w = olderCopyWords({ host: "zillow.com", readFrom: { ...NOW, status, photos: 16, read: 16, price: 250_000 }, read: at }, 250_000)!;
    assert.match(w.body, new RegExp(`Estately showed it ${said} when RenoFlip read it, with 16 photos read`), status);
  }
});
