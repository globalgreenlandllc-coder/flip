import { areaFor, stateOf } from "@/lib/engine/states";
import { zipSignals, type ZipSignals, type ZipStats } from "@/lib/data/zip-stats";
import { searchTypeFor } from "@/lib/data/house-data";
import { forSale } from "@/lib/listing/listing-offer";
import { marketFresh } from "@/lib/listing/listing-market";
import { marketSealed, sealZipMarket } from "@/lib/listing/market-seal";
import { randomUUID } from "node:crypto";
import { DEFAULT_DEAL_TERMS, estimateArv, evaluate, rehabFromCondition, withGate } from "@/lib/engine";
import { scopeCost } from "@/lib/engine/advisor";
import { crewOf, dealTermsFor, type HouseFacts, type PersonNumbers } from "@/lib/numbers/terms";
import type { FinderRepair, NoSalesBase, PropertyFacts, RiskFlag } from "@/lib/engine";
import { photoReasons, withReasons } from "@/lib/engine/gate";
import { isRepair, noPhotosNote, repairChoiceAssessment, repairChoicePlan, repairWords } from "@/lib/finder/no-photos";
import { ageFlags } from "@/lib/engine/evaluate";
import { costOnlyPlan, dealCostsOf, planRenovation } from "@/lib/engine/renovation";
import { RESEARCHED_LIST, feeOf, priceHouse, rehabPerSqftFor, sharedOutside, type PriceList } from "@/lib/engine/prices";
import { COSTS_IN_GENERAL } from "@/lib/pricing/words";
import { AREA_TIME_ZONE } from "@/lib/area";
import { NO_SALES_PROVIDER, type Fallback } from "@/lib/data/house-data";
import { DEMO_WARNING, NO_SALES_NOTE, UNTESTED_WARNING } from "@/lib/data/demo";
import type { HouseAsk, HouseData, RecordedFacts, TypeDiffers } from "@/lib/data/house-data";
import { addressFromUrl, type ListingInfo } from "@/lib/listing/fetch-listing";
import { pageAddress, sameAddress, sameLink } from "@/lib/listing/house";
import { addressForBlocked, type ResolvedListing } from "@/lib/listing/resolve";
import { isRefusedHome, refusedHome, refusedWhy, sameWriting, wholeAddress, type ForSaleFound } from "@/lib/listing/refused";
import { notThisHome } from "@/lib/listing/same-home";
import { mergeListings, sourcesOf, subjectFromListing } from "@/lib/listing/subject";
import { UnsafeUrlError, checkUrl } from "@/lib/net/safe-fetch";
import { admit, type Admission, type RunOutcome, type UsageLimits, type UsageStore, type UsageSummary } from "@/lib/usage/limits";
import { MAX_PHOTOS, isPhotoReadError, type PhotoContext, type PhotoInput, type PhotoReading } from "@/lib/vision/analyze-photos";
import { markListingLinks, type PhotoSource } from "@/lib/pictures/listing-photo";
import type { PhotoAssessment } from "@/lib/vision/schema";
import { withSignatures } from "@/lib/pictures/listing-photo-sign";
import { sealResult } from "./result-seal";
import type { Report as EngineReport } from "@/lib/engine/types";
import type { DealPayload } from "@/lib/deals";
import { InputError, mergeDeal, readAsOf, readDeal, readFactOverrides, readListing, readPhotos, readText, type DealOverrides, type PhotoIn } from "./inputs";

/**
 * POST /api/v1/analyze, without the things a test cannot have: the session,
 * the database, the network and the AI all come in as `deps`. The route file
 * (app/api/v1/analyze/route.ts) supplies the real ones.
 *
 * Body:
 *   listingUrl?: string                  pasted listing link (meta tags only; portals often block)
 *   listing?: ListingInfo                a listing the caller's browser already read: its description, facts with
 *                                        their sources, detail lines, photos. With photos, the server does not read the link.
 *                                        Its `url`, when it has one, must be the same page as `listingUrl`: one house per request.
 *   photos?: ({url} | {base64, mediaType})[]   listing photos, 16 used
 *   subject?: {sqft, lotSqft, beds, baths, yearBuilt, garage}   correct a fact
 *   deal?: Partial<DealInputs>           override any assumption; askingPrice falls back to the listing price
 *   asOf?: string                        YYYY-MM-DD
 *   repair?: "light"|"medium"|"heavy"    a home from the deal finder: the repair the search expected. Where its photos
 *                                        cannot be had, the analysis runs on that repair, never stops (2026-11-30)
 *
 * Order: who is asking -> is the request well-formed -> may they run one more
 * (lib/usage) -> listing -> photos -> asking price -> the house's record and
 * the sold homes around it (lib/data/house-data.ts: real when a provider is
 * connected, the demo's when none is) -> are there comps at all -> Claude vision
 * -> ARV + ceiling -> renovation plan (the work the photos show, priced from the list) -> deal math with the
 * plan's cost (from the low end of the resale range where the comparable sales
 * are weak) -> what stands where the math says GO (lib/engine/gate.ts). Everything that can end
 * the run for free comes before the paid data, and that before the AI.
 *
 * When a provider is connected and no sold prices can be had for the house
 * (2026-11-30), nothing is made up in their place: the photos are read, the
 * renovation is priced from what they show, and the answer carries `noSales`
 * and a `base` in place of a report (lib/engine/own-resale.ts). The person
 * enters the resale value they expect, and the deal is worked from that.
 */
export interface AnalyzeDeps {
  userId: () => Promise<string | null>;
  usage: UsageStore;
  /** The limits for the person asking: the free plan's, or an admin's own month (lib/usage/limits.ts limitsFor). */
  limits: (userId: string) => UsageLimits | Promise<UsageLimits>;
  now: () => Date;
  /** The house's public record and the sold homes around it: real when a data provider is connected, the demo's otherwise. */
  houseData: (ask: HouseAsk) => Promise<HouseData>;
  fetchListing: (url: string) => Promise<ListingInfo>;
  resolveByAddress: (address: string, blockedHost: string) => Promise<ResolvedListing | null>;
  /**
   * A home's own for-sale record, by its address (lib/data/for-sale.ts): its asking price, size and rooms, for a link
   * its site would not let the server read. Absent (a deployment with no data provider): nothing is looked up, and
   * the form asks for the price. Never throws for want of an answer: null.
   */
  forSale?: (address: string, userId: string) => Promise<ForSaleFound | null>;
  /** Fetch each address, keep their order, drop the ones that failed (lib/vision/fetch-photo.ts fetchPhotos). */
  fetchPhotos: (urls: string[]) => Promise<{ photos: PhotoInput[]; failed: string[] }>;
  readPhotos: (photos: PhotoInput[], context: PhotoContext) => Promise<PhotoReading>;
  /** The key listing photos are signed with for the person (lib/pictures/listing-photo-store.ts). Absent: not signed. */
  photoKey?: () => Promise<string>;
  /**
   * The person's own numbers ("My numbers", lib/numbers): the deal is worked out from them, itemised. Absent: the six
   * rough numbers every deal had before (DEFAULT_DEAL_TERMS), as a caller without them always got.
   */
  numbers?: (userId: string) => Promise<PersonNumbers>;
  /** The key results on real sold prices are sealed with (lib/api/result-seal-store.ts). Absent: no seal is made. */
  sealKey?: () => Promise<string>;
  /** A zip code's market statistics (lib/data/zip-stats.ts), for where to open; absent: none are read. */
  zipStats?: (zip: string, userId: string) => Promise<ZipStats | null>;
  /** The renovation price list in force (lib/pricing/store.ts). Absent: the researched values that ship in code. */
  prices?: () => Promise<PriceList>;
  /**
   * Keep the report of a run that used the person's free analysis as one of their deals, the way the Save button does
   * (lib/api/save-deal.ts storeDeal), before the answer goes out (2026-12-01): the deal, the free analysis marked used and
   * the run (`runId`) marked "ok", in one transaction. Absent: nothing is kept by itself.
   */
  keepFree?: (userId: string, payload: DealPayload, runId: string) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;
}

interface AnalyzeInput {
  listingUrl?: string;
  listing: ListingInfo | null;
  photos: PhotoIn[];
  facts: ReturnType<typeof readFactOverrides>;
  deal: DealOverrides;
  asOf?: string;
  /** A deal finder home's repair choice: what its work is taken to be when no photos can be had for it. */
  repair?: FinderRepair;
  /** The photo links the caller's listing reading filled in (`listingPhotos`): the listing's own, though sent as links. */
  listingPhotos: string[];
}

export const json = (data: unknown, status = 200, headers?: Record<string, string>) => Response.json(data, { status, headers });

/** All photos of one analysis together, as base64: about 18 MB of images, under the AI's limit for one request. */
const MAX_PHOTO_CHARS = 24_000_000;

function hostOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "").slice(0, 255);
  } catch {
    return null;
  }
}

function readInput(body: Record<string, unknown>, now: Date): AnalyzeInput {
  const listingUrl = readText(body.listingUrl, "The listing link", 2_000);
  if (listingUrl) checkUrl(listingUrl);
  const listing = body.listing === undefined || body.listing === null ? null : readListing(body.listing, MAX_PHOTOS, now);
  // One house per request. A reading of one page sent with the link of another would be
  // merged with whatever the server reads at that link, and come back looking like one listing.
  if (listing?.url && listingUrl && !sameLink(listing.url, listingUrl)) throw new InputError("`listing.url` and `listingUrl` are two different pages. Send the reading of a listing with that listing's own link, or without `listingUrl`.");
  return {
    listingUrl,
    listing,
    photos: readPhotos(body.photos),
    facts: readFactOverrides(body.subject),
    deal: readDeal(body.deal),
    asOf: readAsOf(body.asOf),
    repair: readRepair(body.repair),
    listingPhotos: readListingPhotos(body.listingPhotos),
  };
}

/**
 * The photo links a listing reading filled into the caller's form (components/analyzer.tsx sends form.filled.photos):
 * those are the listing's own photos, though they come as links, and are said so (lib/pictures/listing-photo.ts
 * markListingLinks), in the answer and in a report kept by itself alike.
 */
function readListingPhotos(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 64 || !value.every((v) => typeof v === "string" && v.length <= 2_000)) throw new InputError("`listingPhotos` must be the list of photo links the listing reading filled in.");
  return value as string[];
}

/** The deal finder's repair choice, when one is sent: one of its three levels, nothing else. */
function readRepair(value: unknown): FinderRepair | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (!isRepair(value)) throw new InputError("`repair` must be light, medium or heavy.");
  return value;
}

/**
 * Where the listing and the public record say different things about the
 * house, as one risk flag. The listing's numbers are the ones the valuation
 * uses (it is what is for sale); the difference is the news. Living area a
 * tenth apart, a bedroom or a whole bathroom apart (sites count half baths
 * differently), years more than two apart.
 */
/**
 * The record says the place is not a single home and the listing says it is one: one line, and the listing is gone by.
 * `taxSetAside`: the record gave a property tax, and the person's numbers would have used it; it is not this home's, so
 * it was not used, and the line says so.
 */
export function typeFlags(differs: TypeDiffers | undefined, taxSetAside = false): RiskFlag[] {
  if (!differs) return [];
  const kind = differs.record === "Land" ? "land" : differs.record === "Apartment" ? "an apartment building" : "a multi-family property";
  const unit = differs.record === "Apartment" ? " If the home is one unit in it, include the unit number in the address so the unit's own record is read." : "";
  const tax = taxSetAside ? " The record's property tax is not used for this home." : "";
  return [{ code: "RECORD_TYPE_DIFFERS", message: `Public records list this address as ${kind}; the listing says ${differs.listing.toLowerCase()}. This analysis goes by the listing.${tax}${unit}`, basis: "record" }];
}

export function recordDiffers(recorded: RecordedFacts, listing: Partial<Record<"sqft" | "beds" | "baths" | "yearBuilt", number | null>>): RiskFlag[] {
  const n = (v: number) => v.toLocaleString("en-US");
  const apart: string[] = [];
  const both = (key: "sqft" | "beds" | "baths" | "yearBuilt"): [number, number] | null => {
    const said = listing[key];
    const onRecord = recorded[key];
    return typeof said === "number" && typeof onRecord === "number" ? [said, onRecord] : null;
  };
  const sqft = both("sqft");
  if (sqft && Math.abs(sqft[0] - sqft[1]) / Math.max(sqft[0], sqft[1]) > 0.1) apart.push(`living area ${n(sqft[0])} sqft on the listing, ${n(sqft[1])} on record`);
  const beds = both("beds");
  if (beds && beds[0] !== beds[1]) apart.push(`${beds[0]} bedrooms on the listing, ${beds[1]} on record`);
  const baths = both("baths");
  if (baths && Math.abs(baths[0] - baths[1]) >= 1) apart.push(`${baths[0]} bathrooms on the listing, ${baths[1]} on record`);
  const year = both("yearBuilt");
  if (year && Math.abs(year[0] - year[1]) > 2) apart.push(`built ${year[0]} on the listing, ${year[1]} on record`);
  if (apart.length === 0) return [];
  return [
    {
      code: "RECORD_DIFFERS",
      message: `The listing and the public record disagree: ${apart.join("; ")}. The numbers here use the listing's. Find out why before offering: space or rooms the county has no record of are often work done without a permit, and a buyer's appraiser goes by the record.`,
      basis: "record",
    },
  ];
}

// Why a page found by a home's address is not that home's: shared with the browser's own Zillow read (lib/finder/zillow-read.ts).
export { notThisHome };

/**
 * Where a listing was read from another site's copy (the portal blocked the server, or the deal finder's home was
 * looked for by its address): what that copy itself held, its photos and its price, so the result can say what it was
 * built on (2026-11-29: a Zillow listing with 13 photos at $525,000 came through as Estately's 1 photo at $545,000).
 */
const copyHeld = (alt: { photos: string[]; price?: number; readFrom: { host: string; url: string; reason: string; current?: boolean; status?: string } }) => ({
  ...alt.readFrom,
  photos: alt.photos.length,
  price: typeof alt.price === "number" && alt.price > 0 ? alt.price : null,
});

export function createAnalyzeHandler(deps: AnalyzeDeps) {
  /**
   * Where each photo read came from, with this person's signature on each photo at a web address, so their room views
   * can show it and have it pictured (lib/pictures/listing-photo.ts). Without the key (none passed in, or the database
   * could not give it) the list goes without signatures and those photos are simply not shown: the analysis is not
   * failed for it.
   */
  async function signedSources(sources: PhotoSource[], userId: string): Promise<PhotoSource[]> {
    if (!deps.photoKey || !sources.some((s) => s.from !== "upload" && s.url)) return sources;
    try {
      const key = await deps.photoKey();
      return withSignatures(key, userId, sources);
    } catch (err) {
      console.error("[analyze] the listing photos were not signed", err instanceof Error ? err.name : err);
      return sources;
    }
  }

  /** The seal on a result worked out from real sold prices, for this person; none without the key. */
  async function sealed(report: EngineReport, userId: string): Promise<string | undefined> {
    if (!deps.sealKey) return undefined;
    try {
      return sealResult(await deps.sealKey(), userId, report) ?? undefined;
    } catch (err) {
      console.error("[analyze] the result was not sealed", err instanceof Error ? err.name : err);
      return undefined;
    }
  }

  /** Zip code signals with the server's seal for this person and this house; none where the key cannot be had. */
  async function sealedZip(z: ZipSignals, userId: string, address: string): Promise<ZipSignals | null> {
    try {
      const seal = sealZipMarket(await deps.sealKey!(), userId, address, z);
      return seal ? { ...z, seal } : null;
    } catch (err) {
      console.error("[analyze] the zip code's statistics could not be sealed", err instanceof Error ? err.name : typeof err);
      return null;
    }
  }

  /**
   * Find deals' market of the home, as the analysis keeps it: only where its seal checks out for this person, this home
   * and these figures, and its search was no more than MARKET_DAYS ago. Else none, and why (the panel says so).
   */
  async function keptMarket(listing: ListingInfo, userId: string): Promise<Pick<ListingInfo, "market" | "marketLeft">> {
    const market = listing.market;
    if (!market) return {};
    if (!marketFresh(market, deps.now().toISOString())) return { marketLeft: { at: market.at, why: "old" } };
    try {
      if (deps.sealKey && marketSealed([await deps.sealKey()], userId, listing.address, market)) return { market };
    } catch (err) {
      console.error("[analyze] the market seal could not be checked", err instanceof Error ? err.name : typeof err);
    }
    return { marketLeft: { at: market.at, why: "unchecked" } };
  }

  /** The analysis itself. `outcome` is filled in as it goes so the run is recorded truthfully however it ends. */
  async function analyze(input: AnalyzeInput, outcome: RunOutcome, usage: UsageSummary, userId: string, runId: string): Promise<Response> {
    // What the person's browser read of the listing, if it read it. The server reads the link
    // itself only for what is still missing: when there is no such reading, or it came without
    // photos and none were sent beside it.
    let listing = input.listing;
    // Find deals' market of the home (lib/listing/listing-market.ts): kept only where its seal is this person's, for this
    // home and these figures (lib/listing/market-seal.ts), and the search was no more than MARKET_DAYS ago; else the
    // analysis goes on without it. A link can be typed, edited or sent by anyone.
    if (listing?.market) {
      const { market: _sent, marketLeft: _left, ...rest } = listing;
      void _sent;
      void _left;
      listing = { ...rest, ...(await keptMarket(listing, userId)) };
    }
    /** The site that would not let the server read the link, when that is why something is missing. */
    let blockedHost: string | null = null;
    /** The address the listing was already looked for by on a site that serves it, when it was (the link's own words). */
    let lookedFor: string | null = null;
    /**
     * The link as its site left it (refused), and the listing as it stood then, where the copy found at this first
     * look stands in for them: what the run goes back to when none of the copy's photos can be fetched.
     */
    let refusedLink = null as { host: string; listing: ListingInfo } | null;
    if (input.listingUrl && (!listing || (listing.photos.length === 0 && input.photos.length === 0))) {
      let fetched = await deps.fetchListing(input.listingUrl);
      // Portal blocked the server: read the same MLS listing from a site that serves it.
      if (!fetched.fetched) {
        const address = addressForBlocked(fetched) ?? listing?.address;
        const page = address ? await deps.resolveByAddress(address, fetched.host) : null;
        if (address) lookedFor = address;
        // The page must say itself that it is this home, its unit too (2026-12-08): the link's words are all there is
        // to hold it to, and a page for the house next door, or for another home in the building, is not this one's.
        const off = page ? notThisHome({ address }, page) : null;
        if (page && off) console.warn("[analyze] the page found by the link's words was not used", { host: page.readFrom.host, why: off });
        const alt = off ? null : page;
        if (alt) {
          const host = fetched.host || listing?.host || "";
          if (host) refusedLink = { host, listing: listing ? mergeListings(listing, fetched) : fetched };
          fetched = { ...alt, address: alt.address ?? address, url: fetched.url, host: fetched.host, fetched: true, note: alt.readFrom.reason, readFrom: copyHeld(alt) };
        }
      }
      if (!fetched.fetched) blockedHost = fetched.host || listing?.host || null;
      // The person's browser read one house and the link turns out to be another: not merged
      // into one listing. (A link that does not say its address can have any page pasted under it.)
      if (listing && fetched.fetched && sameAddress(pageAddress(listing) ?? listing.address, fetched.address) === "different") {
        outcome.why = "two-houses";
        console.warn("[analyze] 400 page and link are two houses", { host: fetched.host });
        return json({ error: `The page that was read is for ${listing.address}, and the link is for ${fetched.address}. Clear the link, or paste that link's own page, and run it again.`, listing }, 400);
      }
      listing = listing ? mergeListings(listing, fetched) : fetched;
    }
    // The site would not let the server read the link (2026-12-05). The run does not end there any more: the home is
    // looked for in the for-sale records by the address the link gives (its price, size and rooms; one lookup, kept
    // a day), and the run goes on as that home (lib/listing/refused.ts). The records are asked only where they would
    // add something: no photos came (the form shows the home and asks how much work it needs), or the asking price
    // or the whole address is not known yet. `goOn`: what the form still has to ask for.
    let goOn = null as { address: boolean; found: boolean } | null;
    // The listing's own page, looked for again by the home's WHOLE address once that is known (2026-12-08). The first
    // look, above, has only the link's own words: a Homes.com link gives no ZIP code, so nothing could be asked with
    // it, and a short link says no address at all. The for-sale records, or the person, then give the whole address:
    // the page is looked for by it, and with its photos the run reads the house itself and does not stop to ask how
    // much work it needs. Tried on real homes for sale in three states on 2026-12-08: the page was found, with photos,
    // for 11 of 12. The page is used only when it says itself that it is this home, at about this asking price
    // (lib/listing/same-home.ts: another price may be an older listing, with older photos), so the price must be known.
    /** The home as it stood before the page found by its address: what it goes back to when none of that page's photos can be fetched. */
    let beforePage = null as ListingInfo | null;
    const pageByAddress = async (home: ListingInfo, host: string, askingPrice: number | undefined): Promise<ListingInfo> => {
      if (!home.address || !wholeAddress(home.address) || !(typeof askingPrice === "number" && askingPrice > 0)) return home;
      let alt: ResolvedListing | null = null;
      try {
        alt = await deps.resolveByAddress(home.address, host || "The listing site");
      } catch (err) {
        console.error("[analyze] the listing could not be looked for by the home's whole address", err instanceof Error ? err.name : typeof err);
      }
      if (!alt || alt.photos.length === 0) return home;
      const why = notThisHome({ address: home.address, price: askingPrice }, alt);
      if (why) {
        console.warn("[analyze] the page found by the home's whole address was not used", { host: alt.readFrom.host, why });
        return home;
      }
      const reason = `${host || "The listing site"} would not let RenoFlip read this page, so the listing's page and photos were read from Estately, found by the home's address.`;
      beforePage = home;
      return mergeListings(home, { ...alt, note: reason, readFrom: { ...copyHeld(alt), reason } });
    };
    /**
     * The link's site refused it: the home as the for-sale records have it, and what the form still has to ask for.
     * A Response when the run stops here to ask. `lookAgain`: look for the listing's page by the records' address.
     */
    const asRefused = async (host: string, lookAgain: boolean): Promise<Response | null> => {
      // Which house it is: what was read of the page, else the link's own words.
      const said = listing?.address ?? addressFromUrl(input.listingUrl ?? listing?.url ?? "") ?? null;
      const wanted = input.photos.length === 0 || !(input.deal.askingPrice ?? listing?.price) || !wholeAddress(said);
      const record = wanted && said && deps.forSale ? await deps.forSale(said, userId).catch(() => null) : null;
      let home = refusedHome({ url: input.listingUrl ?? listing?.url ?? "", host, address: said ?? "", record, now: deps.now(), known: listing });
      // The whole address is needed to go on (its ZIP code too: a Homes.com link gives none, the records do).
      goOn = { address: wholeAddress(home.address), found: Boolean(record) };
      listing = home;
      // Photos came and the house's whole address did not: asked for here, before a photo is fetched or read.
      if (input.photos.length > 0 && !goOn.address) {
        outcome.why = "needs-address";
        console.warn("[analyze] 400 the site refused the link: the person is asked for the address", { host, found: goOn.found });
        return json({ error: `${host} would not let us read the page, and the link does not say the home's whole address. Add the address and run it again.`, listing: home, blocked: true, goOn }, 400);
      }
      // No photos came, and the records had the home: its page is looked for by the records' own writing of its
      // address, unless that is the very address already asked with (the same answer would come back).
      if (lookAgain && input.photos.length === 0 && record && !sameWriting(home.address, lookedFor)) {
        home = await pageByAddress(home, host, home.price);
        listing = home;
      }
      return null;
    };
    if (blockedHost) {
      const stop = await asRefused(blockedHost, true);
      if (stop) return stop;
    }
    // The same for the address the person typed on the refused-link step, where the link did not say the whole of it:
    // nothing has been looked for by it yet. (The form takes the home's address fact off when the person types the
    // address, components/analyzer.tsx: a home that still has it was looked for on the request before this one.)
    if (!input.listingUrl && listing && isRefusedHome(listing) && listing.photos.length === 0 && input.photos.length === 0 && !listing.facts?.address) {
      listing = await pageByAddress(listing, listing.host, input.deal.askingPrice ?? listing.price);
    }

    // A home handed over by the deal finder comes with its address and no photos (RentCast gives none). Its listing
    // is looked for by that address, the way a link a portal will not let the server read is, and its page is used
    // only when it says itself that it is this home (notThisHome). What is missing, when it is, is said as that.
    let finderMissing: string | null = null;
    /** The Find deals home as it stood before the page found by its address: what it goes back to when none of that page's photos can be fetched. */
    let beforeFinderPage = null as ListingInfo | null;
    if (!input.listingUrl && listing?.read?.via === "finder" && listing.photos.length === 0 && input.photos.length === 0 && listing.address) {
      const alt = await deps.resolveByAddress(listing.address, "the deal finder");
      const why = alt ? notThisHome(listing, alt) : null;
      if (alt && !why) {
        const reason = "The deal finder gives no photos, so this listing's page and photos were read from Estately, found by its address.";
        beforeFinderPage = listing;
        listing = mergeListings(listing, { ...alt, note: reason, readFrom: { ...copyHeld(alt), reason } });
      } else if (alt) {
        console.warn("[analyze] the page found by the finder's address was not used", { host: alt.readFrom.host, why });
        finderMissing = `RenoFlip found a page for ${listing.address} on Estately, but ${why}, so its photos were not used.`;
      } else {
        finderMissing = `RenoFlip could not find this listing's photos online by its address (${listing.address}).`;
      }
    }

    /** The photos of this run, fetched and put in order for the reading: from `home` as it stands now. */
    const gather = async (home: ListingInfo | null | undefined) => {
      // Uploaded photos first, then everything the listing page exposes, then
      // pasted links. Remote images are fetched here so a CDN that refuses
      // Claude's fetch, or one dead link, cannot sink the whole run.
      const uploaded = input.photos.filter((p): p is Extract<PhotoIn, { base64: string }> => "base64" in p);
      const remoteUrls = [...(home?.photos ?? []), ...input.photos.filter((p): p is { url: string } => "url" in p).map((p) => p.url)].filter((u, i, arr) => arr.indexOf(u) === i);
      const asked = remoteUrls.slice(0, MAX_PHOTOS);
      const { photos: remote, failed } = await deps.fetchPhotos(asked);
      // The photos are numbered for the reading in the order they are sent, and a room names its photos by that number
      // (lib/engine/rooms.ts), so where each one came from is kept beside it, in that order: the upload's place among the
      // uploads sent, or the address it was fetched from. fetchPhotos keeps the order and drops what failed; the
      // addresses are distinct, so what came back lines up with what was asked minus what failed. Should it ever not,
      // no address is claimed for any of them.
      const failedSet = new Set(failed);
      const fetchedUrls = asked.filter((u) => !failedSet.has(u));
      const listingSet = new Set(home?.photos ?? []);
      const candidates: { photo: PhotoInput; source: PhotoSource | null }[] = [
        ...uploaded.map((photo, n) => ({ photo, source: { from: "upload" as const, n } })),
        ...remote.map((photo, i) => {
          const url = fetchedUrls.length === remote.length ? fetchedUrls[i] : undefined;
          return { photo, source: url ? { from: listingSet.has(url) ? ("listing" as const) : ("link" as const), url } : null };
        }),
      ];
      // The AI takes one request of limited size. Photos are added in order until the next one
      // would not fit; the rest are left out and the person is told how many.
      const sent: typeof candidates = [];
      let chars = 0;
      for (const c of candidates.slice(0, MAX_PHOTOS)) {
        const size = "base64" in c.photo ? c.photo.base64.length : 0;
        if (chars + size > MAX_PHOTO_CHARS) continue;
        chars += size;
        sent.push(c);
      }
      const photos: PhotoInput[] = sent.map((c) => c.photo);
      const uploadsKept = sent.filter((c) => c.source?.from === "upload").length;
      const photosUsed = { uploaded: uploadsKept, fromListing: sent.length - uploadsKept, failed: failed.length, leftOut: Math.min(uploaded.length + remote.length, MAX_PHOTOS) - photos.length };
      return { uploaded, remoteUrls, failed, photos, sent, photosUsed };
    };
    let { uploaded, remoteUrls, failed, photos, sent, photosUsed } = await gather(listing);
    // The page found by the home's whole address gave photos, and none of them could be fetched: the home goes on
    // as it stood before that page (it then says nothing of a page or photos that were not read), and the form
    // asks how much work it needs, as it does when no page is found.
    if (photos.length === 0 && beforePage) {
      console.warn("[analyze] none of the photos of the page found by the home's whole address could be fetched", { failed: failed.length });
      listing = beforePage;
      ({ uploaded, remoteUrls, failed, photos, sent, photosUsed } = await gather(listing));
    }
    // The same for the copy found at the first look, by the link's own words (2026-12-08): the link is then what it
    // was, one its site refused, and the run goes on as that does (the home from the for-sale records, the question of
    // how much work it needs) instead of ending at "none of the photo links could be fetched". The page is not looked
    // for again: its photos are the ones that just failed.
    if (photos.length === 0 && refusedLink && listing?.readFrom) {
      console.warn("[analyze] none of the photos of the copy found by the link's words could be fetched", { host: refusedLink.host, failed: failed.length });
      blockedHost = refusedLink.host;
      listing = refusedLink.listing;
      const stop = await asRefused(blockedHost, false);
      if (stop) return stop;
      ({ uploaded, remoteUrls, failed, photos, sent, photosUsed } = await gather(listing));
    }
    // A Find deals home whose page was found and none of whose photos could be fetched: the home is the finder's again,
    // with no word of a page or of photos that were not read. What is said of it below is unchanged (the photos found
    // could not be fetched), so the photo links asked for are not forgotten.
    if (photos.length === 0 && beforeFinderPage) listing = beforeFinderPage;
    // How many of the other site's photos this analysis reads: the ones that came and are sent, not the ones its page
    // gave. (Where a photo's place could not be told, the count of all that were fetched stands.)
    if (listing?.readFrom) {
      const read = sent.some((c) => c.source === null) ? photosUsed.fromListing : sent.filter((c) => c.source?.from === "listing").length;
      listing = { ...listing, readFrom: { ...listing.readFrom, read } };
    }
    // A home from the deal finder none of whose photos could be had (none found by its address, the page found was not
    // this home's, or none of the photos found could be fetched) is not stopped (2026-11-30, the owner's "Full analysis
    // never stops"): it runs on the repair the person's search expected, and says so (lib/finder/no-photos.ts). Only a
    // home sent with that choice: a link from a finder page that did not send one stops as before.
    const fromFinder = !input.listingUrl && listing?.read?.via === "finder" && uploaded.length === 0;
    // A link its site would not let the server read, whose home was found by its address in the for-sale records
    // (2026-12-05, lib/listing/refused.ts): sent back by the form with the person's choice of how much work the house
    // needs. It goes on the way a finder home without photos does. (It comes with no `listingUrl`: nothing is fetched
    // again; the home's link stays on it, for the result to say where it started.)
    const refused = !input.listingUrl && isRefusedHome(listing) && uploaded.length === 0;
    const noPhotos =
      photos.length === 0 && (fromFinder || refused) && input.repair
        ? { repair: input.repair, why: refused ? refusedWhy(listing?.host ?? "") : finderMissing ?? (remoteUrls.length === 1 ? `The one photo found for ${listing?.address ?? "this home"} could not be fetched.` : remoteUrls.length ? `None of the ${remoteUrls.length} photos found for ${listing?.address ?? "this home"} could be fetched.` : null) }
        : null;
    if (photos.length === 0 && !noPhotos) {
      // The server being turned away is said as that even when the person's browser had read the
      // page (without photos): what helps them next is the same (the repair choice, or photos).
      const error = blockedHost
        ? `${blockedHost} would not let us read the page${listing?.address ? ` for ${listing.address}` : ""}. To go on without photos, say how much work the house needs (light, medium or heavy) and run it again. Or add the listing's photos.`
        : finderMissing && remoteUrls.length === 0
          ? `${finderMissing} Open the home on Zillow, drag its photos into the drop zone, and run it again.`
          : remoteUrls.length
          ? "None of the photo links could be fetched. Upload the photos instead."
          : "No photos. Upload the listing photos or pass photo URLs.";
      // The site would not let the server read the link, and no photos came any other way: the form shows the home
      // as found above and asks the one thing still needed, how much work the house needs (and the address, where the
      // link does not say the whole of it). Nothing is charged for this step.
      if (goOn) {
        outcome.why = goOn.address ? "needs-choice" : "needs-address";
        console.warn("[analyze] 400 the site refused the link: the person is asked how to go on", { host: blockedHost, ...goOn });
        return json({ error, listing, blocked: true, goOn }, 400);
      }
      // Why, for the admins to read on the run (lib/usage/why.ts): the same cases as the words above.
      outcome.why = finderMissing && remoteUrls.length === 0 ? "finder-no-photos" : remoteUrls.length ? "photos-not-fetched" : "no-photos";
      console.warn("[analyze] 400 no photos", { host: listing?.host, fetched: listing?.fetched, blocked: Boolean(blockedHost), pagePhotos: listing?.photos.length ?? 0, remoteUrls: remoteUrls.length, failed: failed.length, uploaded: uploaded.length });
      return json({ error, listing, blocked: Boolean(blockedHost) }, 400);
    }

    const asOf = input.asOf ?? deps.now().toISOString().slice(0, 10);

    // The asking price, before anything is asked of a paid data provider: a run that cannot go on ends here for free.
    const askingPrice = input.deal.askingPrice ?? listing?.price;
    if (typeof askingPrice !== "number" || !(askingPrice > 0)) {
      console.warn("[analyze] 400 no asking price", { host: listing?.host, fetched: listing?.fetched });
      // A refused link that came with photos, whose price the for-sale records did not have: asked for on the same
      // panel as the rest (not a failure of the run).
      if (goOn) {
        outcome.why = "needs-price";
        return json({ error: `${blockedHost} would not let us read the page, and the for-sale records did not have its asking price. Enter the asking price and run it again.`, listing, blocked: true, goOn }, 400);
      }
      outcome.why = "no-price";
      return json({ error: listing ? "The listing did not give up its price. Enter the asking price and run it again." : "Enter the asking price.", listing }, 400);
    }

    // The house's facts: the provider's record, corrected by what the listing says, corrected by
    // what the caller sent. Where each one came from is kept and sent back with the result.
    const fromListing = subjectFromListing(listing);
    const address = listing?.address ?? addressFromUrl(listing?.url || input.listingUrl || "");
    // What kind of home the listing says it is, in its own words (lib/listing/listing-facts.ts), where it says.
    const said = listing?.facts?.propertyType;
    const listingType = said && typeof said.value === "string" && !said.loose ? said.value : null;
    let data = await deps.houseData({ address, overrides: { ...fromListing, ...input.facts }, userId, asOf, listingType });
    const { facts, demo } = data;
    const subjectSources = sourcesOf(input.facts, fromListing);

    // Public records say it is not a single home (land, an apartment building, a multi-family property): RenoFlip values
    // single homes only, so there is nothing to work out for it. It ends here, free, before the photos are read.
    if (data.noSales && data.fallback?.code === "not-a-house") {
      outcome.why = "not-a-house";
      console.warn("[analyze] 422 not a single home", { host: listing?.host });
      return json({ error: `${data.fallback.message} The photos were not read, and this run uses no analysis.`, listing, provider: data.provider }, 422);
    }

    // No sold prices and nobody gave the living area: the renovation cannot be priced either (flooring, paint and
    // windows go by the square foot). It ends here, free, and says what would help.
    if (data.noSales && !data.sizeKnown) {
      outcome.why = "no-size";
      console.warn("[analyze] 422 no sold prices and no living area", { host: listing?.host, code: data.fallback?.code });
      const error = `${data.fallback?.message ?? "No sold prices could be found for this house."} The listing does not give the living area either, so the renovation could not be priced. Paste the listing page (on the listing press ⌘A then ⌘C, and paste here) so its size comes through, and run it again. The photos were not read, and this run uses no analysis.`;
      return json({ error, listing, provider: data.provider }, 422);
    }

    // Are there sold homes to compare with at all? Asked before the AI is: the answer does not depend on the condition
    // the photos will show (the value is of the house as renovated), so it is the same question the full run asks
    // later. Where real data is connected and none can be compared (2026-11-30), the house is one with no sold prices:
    // the reason (how far the search went, what it found) is said first, and the photo reading, the renovation's cost
    // and the person's own resale value follow, as for any house no sold prices can be had for. The demo always has
    // comparable sales; a run of it with none still ends here, free.
    if (!data.noSales && Number.isNaN(estimateArv(facts, data.sales, asOf, data.config, { tiers: data.tiers }).point)) {
      console.warn("[analyze] 422 no usable comps", { host: listing?.host, provider: data.provider, sales: data.sales.length });
      // Said by how far the search really went, which is not always as far as it can go, and by what it found.
      // "None sold", "some sold and none has a price on record" and "plenty sold, none like this house" are three
      // different things to be told. Why none is like it is not said: the engine left them out for what they would
      // have to be adjusted by in all, and no one thing (rooms, lot, size) is known to be the reason.
      const went = data.source?.search;
      const span = went ? `within ${went.radiusMiles} mile${went.radiusMiles === 1 ? "" : "s"} in the last ${went.months} months` : "";
      const further = went?.stoppedEarly ? ", and the search could not be taken further this time" : "";
      const more = went?.sampled ? " (and more than could be read)" : "";
      const count = (n: number) => n.toLocaleString("en-US");
      const found = !went
        ? ""
        : went.found === 0
          ? `none of similar size ${span}${further}`
          : went.usable === 0
            ? `${count(went.found)} of similar size sold ${span}${more}, and none of them has a sale price on record that can be used${further}`
            : `${count(went.usable)} of similar size sold ${span}${more}, but none is close enough to this house, once what differs between them is counted, to price it from${further}`;
      // And by when: the answers may have been kept for up to a week, and "none sold" is true of the records as
      // they stood on the day they were read.
      const readOn = went ? new Date(went.readAt).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: AREA_TIME_ZONE }) : "";
      if (demo || !went) {
        outcome.why = "no-comps";
        return json({ error: "No usable comps for this property.", listing, provider: data.provider }, 422);
      }
      const fallback: Fallback = { code: "no-comparable", message: `No sold home that can be compared with this one was found in the public records as read on ${readOn}: ${found}.` };
      data = { ...data, provider: NO_SALES_PROVIDER, noSales: true, sizeKnown: facts.sqft > 0, fallback, sales: [], tiers: [] };
      if (!data.sizeKnown) {
        outcome.why = "no-size";
        return json({ error: `${fallback.message} The listing does not give the living area either, so the renovation could not be priced. The photos were not read, and this run uses no analysis.`, listing, provider: data.provider }, 422);
      }
    }

    // What the AI is told about the house. While the property record is made up, only what the
    // listing or the caller gave is passed on: a made-up year or neighbourhood must not colour
    // the one part of the result that is real.
    const real = <K extends "sqft" | "beds" | "baths" | "yearBuilt">(key: K) => (demo && subjectSources[key] === "record" ? undefined : (facts[key] ?? undefined));
    // (The area is passed on only when it is a real zip code: a record without one has a stand-in there.)
    const known: PhotoContext = { address: listing?.address, sqft: real("sqft"), beds: real("beds"), baths: real("baths"), yearBuilt: real("yearBuilt"), submarket: !demo && /^\d{5}$/.test(facts.submarket) ? facts.submarket : undefined };

    // The zip code's market statistics for where to open (lib/data/zip-stats.ts): asked now, beside the photo reading,
    // and only where they can be used (real sold prices found usable, a listing with its asking price), with a short
    // limit of their own.
    const statsZip = (listing?.address?.match(/\b(\d{5})(?:-\d{4})?\s*$/)?.[1] ?? null) || (/^\d{5}$/.test(data.facts.submarket) ? data.facts.submarket : null);
    // The type its sold homes were searched by (house-data.ts: the listing's where the record's differs, else the
    // record's, a single family home where it gives none).
    const statsType = data.source?.record ? (data.typeDiffers ? searchTypeFor(data.typeDiffers.listing) : (data.source.record.propertyType ?? "Single Family")) : null;
    const statsAsked = !data.demo && !data.noSales && listing?.price && forSale(listing) && statsZip && statsType && deps.zipStats ? deps.zipStats(statsZip, userId).catch(() => null) : null;
    let assessment: PhotoAssessment;
    if (noPhotos) {
      // No photos to read: the AI is not asked. The work is the repair choice; the run counts when it gives a result.
      outcome.photos = 0;
      assessment = repairChoiceAssessment(noPhotos.repair);
    } else {
      // From here the AI is asked, so the run counts against the month unless the AI never answered.
      outcome.status = "failed";
      outcome.photos = photos.length;
      let reading: PhotoReading;
      try {
        reading = await deps.readPhotos(photos, known);
      } catch (err) {
        const known = isPhotoReadError(err) ? err : null;
        if (known && !known.billed) outcome.status = "free";
        outcome.why = known ? (known.billed ? "ai-unusable" : "ai-no-answer") : "error";
        console.error("[analyze] photo reading failed", known ? (known.cause ?? known.message) : err);
        return json({ error: known ? `Photo analysis failed: ${known.message}` : "Photo analysis failed. Try again in a minute.", listing }, 502);
      }
      outcome.model = reading.model;
      outcome.inputTokens = reading.inputTokens;
      outcome.outputTokens = reading.outputTokens;
      assessment = reading.assessment;
    }
    // What the result says of where its work came from, when no photos were read (sent back with it).
    const noPhotosSaid = noPhotos ? { noPhotos: { repair: noPhotos.repair, why: noPhotos.why, note: noPhotosNote(noPhotos.repair) } } : {};

    const subject: PropertyFacts = { ...facts, condition: assessment.overallCondition };

    const photoFlags: RiskFlag[] = [
      ...assessment.redFlags.map((m) => ({ code: "PHOTO_RED_FLAG", message: m, basis: "photos" as const })),
      ...assessment.unknowns.map((m) => ({ code: "VERIFY_ON_SITE", message: m, basis: "photos" as const })),
    ];
    // The age flags follow the year built, wherever that came from (the listing, the caller,
    // the property record); the rest follow the sales.
    const fromAge = subjectSources.yearBuilt;

    // The deal's money: the person's own numbers when the route has them, with what this house says (its state by its
    // zip code, its tax from the county record or else from the listing, the HOA dues the listing states). The
    // renovation is the plan's at typical prices, or at the person's crew's.
    const person = deps.numbers ? await deps.numbers(userId) : null;
    const crew = person ? crewOf(person, input.deal) : 0;
    // A record of something else at the address (land, a multi-family property: data.typeDiffers) does not give this
    // home's tax: the listing's is used where it states one (typeFlags says the record's was set aside).
    const taxOnRecord = data.typeDiffers ? null : (data.source?.record.propertyTax ?? null);
    const taxSetAside = !!(person && data.typeDiffers && data.source?.record.propertyTax);
    const taxListed = listing?.facts?.taxAnnual;
    const hoaListed = listing?.facts?.hoaMonthly;
    const house: HouseFacts = {
      // Where it is, best first: the listing's address, the record's, the zip code (money.ts washingtonOf).
      places: [address, data.source?.record.address, subject.submarket],
      asOf,
      ...(taxOnRecord
        ? { taxAnnual: taxOnRecord.total, taxYear: taxOnRecord.year, taxSource: "record" as const }
        : taxListed && !taxListed.loose && typeof taxListed.value === "number"
          ? { taxAnnual: taxListed.value, taxSource: "listing" as const }
          : {}),
      ...(hoaListed && !hoaListed.loose && typeof hoaListed.value === "number" ? { hoaMonthly: hoaListed.value } : {}),
    };
    // The renovation is priced from the price list as it stands now; the plan keeps those prices (plan.basis.prices),
    // so the saved deal does not move when the list does. The ZIP code is the listing's own where it gives one: a
    // demo's record is made up, its ZIP code too.
    const zipOf = (a?: string | null) => a?.match(/\b(\d{5})(?:-\d{4})?\s*$/)?.[1] ?? null;
    const zip = zipOf(listing?.address) ?? (!demo && /^\d{5}$/.test(facts.submarket) ? facts.submarket : null);
    // A condo's outside, and a townhome's that pays an association, is usually the association's: its outside lines are
    // left out, and say so (prices.ts sharedOutside). Said by the public record's type and the listing's own type line,
    // and the association fee either gives; a demo's record is made up, so only the listing's count there.
    const hoaFact = listing?.facts?.hoaMonthly;
    const record = !demo ? data.source?.record : undefined;
    // The zip code's market statistics, asked beside the photo reading (statsAsked, above), of the type its sold homes
    // were searched by, and sealed for this person (lib/listing/market-seal.ts): a browser cannot write its own.
    const zipSaid = statsAsked ? zipSignals(await statsAsked, statsType) : null;
    const zipMarket = zipSaid && deps.sealKey && listing?.address ? await sealedZip(zipSaid, userId, listing.address) : null;
    const shared = sharedOutside({ types: [record?.propertyType, listingType], hoaMonthly: feeOf(hoaFact && !hoaFact.loose && typeof hoaFact.value === "number" ? hoaFact.value : null, record?.hoaMonthly), address: listing?.address });
    const list = deps.prices ? await deps.prices() : RESEARCHED_LIST;
    // Outside Seattle–Tacoma, priced for the house's area where RenoFlip has its cost factor (lib/engine/states.ts areaFor;
    // none yet: the list's own prices, and the costs say the house is outside that area).
    const area = areaFor({ zip, state: stateOf(...(house.places ?? [])) });
    const priced = priceHouse(list, { sqft: subject.sqft, baths: subject.baths, yearBuilt: subject.yearBuilt }, zip, { shared, area });
    // No sold prices for this house: what is real, and nothing in place of the rest (lib/engine/own-resale.ts). The
    // work the photos show, priced from the list; nothing of what it adds.
    if (data.noSales) {
      const costed = costOnlyPlan({ subject, needs: assessment.categoryNeeds, priced });
      const plan = noPhotos ? repairChoicePlan(costed, noPhotos.repair) : costed;
      // The person's own numbers, as for any analysis: the money worked out from them, the renovation at their crew's.
      const ownTerms = person ? dealTermsFor(person, { rehab: plan.rehab.likely, sqft: subject.sqft, house, overrides: input.deal }) : mergeDeal(DEFAULT_DEAL_TERMS, input.deal);
      const ownRehab = crew !== 0 ? scopeCost(plan, { costs: [], crewPct: crew }).rehab : plan.rehab.likely;
      const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
      const base: NoSalesBase = {
        subject,
        asOf,
        rehab: rehabFromCondition(subject.condition, subject.sqft, { ...data.config, rehabPerSqft: rehabPerSqftFor(list, subject, { shared, area }) }),
        askingPrice,
        terms: { ...ownTerms, rehab: ownRehab, ...(crew !== 0 ? { crew } : {}) },
        riskFlags: [...photoFlags, ...typeFlags(data.typeDiffers, taxSetAside), ...recordDiffers(data.recorded, fromListing), ...ageFlags(subject.yearBuilt).map((f) => ({ ...f, basis: f.code === "YEAR_UNKNOWN" ? ("record" as const) : fromAge }))],
        narrative: [
          `Photos: ${assessment.summary}`,
          noPhotos
            ? `Renovation: ${usd(plan.totals.costLikely)} likely (${usd(plan.totals.costLow)} to ${usd(plan.totals.costHigh)}), your ${noPhotos.repair} repair choice (${repairWords(noPhotos.repair)}), at ${COSTS_IN_GENERAL}. ${plan.finishAdvice}`
            : `Renovation: ${usd(plan.totals.costLikely)} likely (${usd(plan.totals.costLow)} to ${usd(plan.totals.costHigh)}), priced from what the photos show each part needs, at ${COSTS_IN_GENERAL}. ${plan.finishAdvice}`,
        ],
        ...(noPhotos ? { noPhotos: { repair: noPhotos.repair } } : {}),
      };
      outcome.status = "ok";
      const warning = [data.fallback?.message, NO_SALES_NOTE.analysis].filter(Boolean).join(" ");
      const photoSources = markListingLinks(await signedSources(sent.map((c) => c.source ?? { from: "link" as const, url: "" }), userId), input.listingPhotos) ?? [];
      const resultId = randomUUID();
      // The free analysis' report, kept as the Save button keeps one with no sold prices (components/report/own-result.tsx).
      const kept = await keptFree(usage, userId, runId, outcome, { plan, assessment, listing, subjectSources, photoSources, resultId, provider: "none", noSales: { why: data.fallback ? { code: data.fallback.code, message: data.fallback.message } : null, base } }, listing);
      if (kept instanceof Response) return kept;
      return json({ provider: data.provider, demo: false, untested: false, noSales: true, fallback: data.fallback, warning, listing, subjectSources, photosUsed, photoSources, assessment, plan, base, usage, ...noPhotosSaid, resultId, ...kept });
    }

    const arv = estimateArv(subject, data.sales, asOf, data.config, { tiers: data.tiers });
    if (Number.isNaN(arv.point)) {
      outcome.why = "no-comps";
      return json({ error: "No usable comps for this property.", listing, assessment }, 422);
    }

    // The plan follows the photos (the owner's decision, 2026-11-30): the work does not depend on the deal's costs, so the
    // person's own terms are worked out from it first. Those costs on a line (the reserve and the loan's cost on its cost,
    // the selling costs on what it adds; with itemised numbers, their rough mirrors) then say where the rough estimate has
    // a line not paying for itself, as "Find highest profit" weighs it.
    const planInput = {
      subject,
      currentCondition: assessment.overallCondition,
      needs: assessment.categoryNeeds,
      // Comp-based (uncapped) ARV on purpose: the planner derives the as-is
      // value from it and lets the ceiling decide how much of the uplift the
      // block will pay for. Passing the already-capped arv.point made the
      // ceiling shrink every item a little instead of skipping the ones that
      // would not come back.
      arvPoint: arv.compBased,
      ceiling: arv.ceiling,
      config: data.config,
      priced,
    };
    const work = planRenovation(planInput).rehab.likely;
    const terms = person ? dealTermsFor(person, { rehab: work, sqft: subject.sqft, house, overrides: input.deal }) : mergeDeal(DEFAULT_DEAL_TERMS, input.deal);
    const planned = planRenovation({ ...planInput, dealCosts: dealCostsOf(terms) });
    // No photos read: the same plan, its lines said as the repair choice they are.
    const plan = noPhotos ? repairChoicePlan(planned, noPhotos.repair) : planned;

    // The deal is worked out on what the PLANNED work reaches (renovation.ts afterPlanValue), not on the fully
    // renovated value: a plan that leaves a part below par does not sell for what a fully renovated house does.
    const rehabUsed = crew !== 0 ? scopeCost(plan, { costs: [], crewPct: crew }).rehab : plan.rehab.likely;
    const worked = evaluate({
      subject, sales: data.sales, asOf, config: data.config, tiers: data.tiers,
      deal: { ...terms, askingPrice, rehab: rehabUsed, ...(crew !== 0 ? { crew } : {}) },
      resale: plan.afterPlanValue === undefined ? undefined : { afterPlan: plan.afterPlanValue, leftBelowPar: plan.leftBelowPar ?? [] },
      // Real sold prices: weak comparable sales (Low confidence) are worked from the low end of the resale range.
      careful: !demo,
    });
    // Real sold prices: the verdict is the numbers' own where this house's comparable sales are solid, and CHECK THE
    // COMPS where they are weak (lib/engine/gate.ts, 2026-11-30: "confidence per house"). A demo keeps its verdict.
    // No photos read: never a GO, on a demo either (gate.ts NO_PHOTOS); the mark goes with the report and its seal.
    const marked = noPhotos ? { ...worked, noPhotos: { repair: noPhotos.repair } } : worked;
    const report = demo ? withReasons(marked, photoReasons(marked)) : withGate(marked);

    const differs = demo ? [] : [...typeFlags(data.typeDiffers, taxSetAside), ...recordDiffers(data.recorded, fromListing)];
    report.riskFlags = [
      ...photoFlags,
      ...differs,
      ...report.riskFlags.map((f) => ({ ...f, basis: f.code === "PRE_1978" || f.code === "OLD_SYSTEMS" ? fromAge : f.code === "YEAR_UNKNOWN" ? ("record" as const) : ("sales" as const) })),
    ];
    report.narrative.splice(1, 0,
      `Photos: ${assessment.summary}`,
      `Renovation: $${Math.round(plan.totals.costLikely).toLocaleString("en-US")} likely (${Math.round(plan.totals.costLow).toLocaleString("en-US")} to ${Math.round(plan.totals.costHigh).toLocaleString("en-US")}) taking the house to about $${Math.round(report.deal.arv).toLocaleString("en-US")}. ${plan.finishAdvice}`,
    );

    outcome.status = "ok";
    // A demo (no data provider on this deployment) says it is one; a real result says what it is not yet.
    const warning = demo ? DEMO_WARNING.analysis : UNTESTED_WARNING.analysis;
    const photoSources = markListingLinks(await signedSources(sent.map((c) => c.source ?? { from: "link" as const, url: "" }), userId), input.listingPhotos) ?? [];
    // resultId: this result's own id, which its AI pictures keep (lib/pictures/result-id.ts).
    // A result on real sold prices is sealed for this person (lib/api/result-seal.ts): a GO is stored only where the
    // seal checks out when it is saved. Without the key the result goes unsealed, and is stored no higher than CHECK
    // THE COMPS: the analysis is not failed for it.
    const seal = demo ? undefined : await sealed(report, userId);
    const resultId = randomUUID();
    // The free analysis' report, kept as the Save button keeps it (components/analyzer.tsx): the seal goes with it, so a
    // GO is kept only where it checks out, as on any save.
    const kept = await keptFree(usage, userId, runId, outcome, { report, plan, assessment, listing, provider: data.provider, subjectSources, data: data.source, photoSources, ...(seal ? { seal } : {}), resultId, ...(zipMarket ? { zipMarket } : {}) }, listing);
    if (kept instanceof Response) return kept;
    return json({ provider: data.provider, demo, untested: !demo, data: data.source, warning, listing, subjectSources, photosUsed, photoSources, assessment, plan, report, usage, ...(seal ? { seal } : {}), ...noPhotosSaid, resultId, ...(zipMarket ? { zipMarket } : {}), ...kept });
  }

  /**
   * A run that used the person's free analysis keeps its report as one of their deals by itself (2026-12-01, the owner's
   * "Your report is saved"), with the payload the Save button sends, before the answer goes out: the free analysis is
   * never spent on a report a reload or a closed tab could lose. Kept: the answer names the deal (`saved`), and the page
   * says so instead of offering Save. Not kept: the run ends without a result, so the free analysis is given back (the
   * store's finish), and the person is told.
   */
  async function keptFree(usage: UsageSummary | undefined, userId: string, runId: string, outcome: RunOutcome, payload: DealPayload, listing: ListingInfo | null): Promise<{ saved?: { dealId: string } } | Response> {
    if (!usage?.usedFirst || !deps.keepFree) return {};
    let kept: { ok: true; id: string } | { ok: false; error: string };
    try {
      // As the browser would send it back: the answer's own JSON. The deal and the free analysis marked used (with the
      // run "ok") are written together: a deal is never kept while the free analysis could still come back.
      kept = await deps.keepFree(userId, JSON.parse(JSON.stringify(payload)) as DealPayload, runId);
    } catch (err) {
      console.error("[analyze] the free report could not be kept", err);
      kept = { ok: false, error: "" };
    }
    if (kept.ok) return { saved: { dealId: kept.id } };
    outcome.status = "failed";
    outcome.why = "not-kept";
    return json({ error: `Your report could not be kept in My deals just now.${kept.error ? ` ${kept.error}` : ""} This run did not use your free analysis: run it again.`, listing }, 500);
  }

  return async function POST(req: Request): Promise<Response> {
    const userId = await deps.userId();
    if (!userId) return json({ error: "Sign in to use the API." }, 401);

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return json({ error: "Body must be JSON." }, 400);
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return json({ error: "Body must be a JSON object." }, 400);

    // Everything the caller sent is checked before a run is started or anything is fetched.
    let input: AnalyzeInput;
    try {
      input = readInput(raw as Record<string, unknown>, deps.now());
    } catch (err) {
      if (err instanceof InputError) return json({ error: err.message }, 400);
      if (err instanceof UnsafeUrlError) return json({ error: "That listing link cannot be read. Paste the link to the listing page itself, or add the photos." }, 400);
      throw err;
    }

    const startedAt = deps.now();
    let gate: Admission;
    try {
      gate = await admit(deps.usage, await deps.limits(userId), { userId, kind: "analyze", source: hostOf(input.listing?.url || input.listingUrl), at: startedAt });
    } catch (err) {
      // No count, no run: an analysis nobody can account for is not started.
      console.error("[analyze] usage check failed", err);
      return json({ error: "RenoFlip could not check your usage just now. Try again in a minute." }, 503);
    }
    if (!gate.ok) return json({ error: gate.message, limit: gate.reason, usage: gate.usage }, 429, { "retry-after": String(gate.retryAfterSeconds) });

    const outcome: RunOutcome = { status: "free" };
    try {
      return await analyze(input, outcome, gate.usage, userId, gate.runId);
    } catch (err) {
      console.error("[analyze] failed", err);
      if (outcome.status !== "ok") outcome.why = "error";
      return json({ error: "The analysis failed on our side. Try again in a minute." }, 500);
    } finally {
      outcome.ms = deps.now().getTime() - startedAt.getTime();
      // How the run ended and its free analysis (kept, or given back) are written together (the store's one transaction);
      // asked once more after a moment when the database did not answer.
      await deps.usage.finish(gate.runId, outcome).catch(async (err) => {
        console.error("[analyze] could not record the run; asking once more", err);
        await new Promise((r) => setTimeout(r, 500));
        await deps.usage.finish(gate.runId, outcome).catch((again) => console.error("[analyze] could not record the run", again));
      });
    }
  };
}
