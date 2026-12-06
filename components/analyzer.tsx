"use client";

import type { ZipSignals } from "@/lib/data/zip-stats";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Report } from "@/lib/engine/types";
import type { RenovationPlan } from "@/lib/engine/renovation";
import type { PhotoAssessment } from "@/lib/vision/schema";
import { addressFromUrl, parseFetchedListing, parsePastedListing, type ListingInfo } from "@/lib/listing/fetch-listing";
import { detectExtension, fetchViaExtension } from "@/lib/listing/extension";
import Link from "next/link";
import type { Prefill } from "@/lib/listing/prefill";
import { browserNotes, sweepNotes, takeFullAnalysisOnce } from "@/lib/finder/hand-off";
import { RefusedPanel, type GoOn } from "@/components/report/refused-panel";
import { wholeAddress } from "@/lib/listing/refused";
import { analysisStarted, browserRead, formFromPrefill, houseLearned, linkGiven, linkPasted, listingToSend, pagePasted, photoLinksAdded, type HouseForm } from "@/lib/listing/form";
import { webLink } from "@/lib/listing/house";
import { ResultView } from "@/components/report/result-view";
import { OwnResult } from "@/components/report/own-result";
import type { NoSalesBase } from "@/lib/engine/own-resale";
import type { PictureAllowance } from "@/lib/usage/pictures";
import { zillowHref } from "@/components/finder/shared";
import { isUntestedProvider } from "@/lib/data/demo";
import type { DataSource } from "@/lib/data/house-data";
import { allowanceWords, nextRunUses, singleWords, type UsageSummary } from "@/lib/usage/limits";
import type { SubjectSources } from "@/lib/listing/subject";
import { markListingLinks, type PhotoSource } from "@/lib/pictures/listing-photo";
import { readZillowByAddress } from "@/lib/finder/zillow-read";
import type { FinderRepair } from "@/lib/engine/types";

interface AnalyzeResponse {
  /** The zip code's market statistics, for where to open (lib/data/zip-stats.ts). */
  zipMarket?: ZipSignals | null;
  /** This result's own id (lib/pictures/result-id.ts): its AI pictures keep it, and the deal it is saved as. */
  resultId?: string;
  /** Where the market data came from; `demo` is true while it is made up. */
  provider?: string;
  demo?: boolean;
  /** Real sold prices are connected and this run could not have them: why. */
  fallback?: { code: string; message: string };
  /** For a result built on real records: which record, how many sold homes, how fresh. */
  data?: DataSource;
  /** Where each fact about the house came from: the listing, or the provider's record. */
  subjectSources?: SubjectSources;
  warning?: string;
  /** This person's month after the run. */
  usage?: UsageSummary;
  listing: ListingInfo | null;
  photosUsed?: { uploaded: number; fromListing: number; failed: number; leftOut?: number };
  /** Where each photo read came from, in the reading's numbering (lib/pictures/listing-photo.ts). */
  photoSources?: PhotoSource[];
  /** The analysis' seal on a result worked out from real sold prices, sent back when it is saved (lib/api/result-seal.ts). */
  seal?: string;
  /** A run on the free analysis: the deal the server kept its report as, by itself (lib/api/analyze.ts keptFree). */
  saved?: { dealId: string };
  assessment: PhotoAssessment;
  plan: RenovationPlan;
  /** Absent when no sold prices could be had for the house: then `noSales` and `base` come in its place. */
  report?: Report;
  /** No sold prices could be had (lib/engine/own-resale.ts): what the result holds that needs no sale. */
  noSales?: boolean;
  base?: NoSalesBase;
  /** A deal finder home none of whose photos could be had: worked on the search's repair choice (lib/finder/no-photos.ts). */
  noPhotos?: { repair: FinderRepair; why: string | null; note: string };
}

type Photo = { url: string } | { base64: string; mediaType: "image/jpeg" };

const MAX_PHOTOS = 16;
/** Uploads travel in the request body; Vercel caps bodies at 4.5 MB. Listing photos are fetched server-side and do not count. */
const MAX_UPLOADS = 12;

/** Downscale in the browser so uploads stay small and vision stays cheap. */
async function toJpeg(file: File, maxEdge = 1280): Promise<{ base64: string; mediaType: "image/jpeg" }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
  return { base64: dataUrl.slice(dataUrl.indexOf(",") + 1), mediaType: "image/jpeg" };
}

/**
 * `startLink`: a listing link handed over by Home's box (link=), put in the link field. Like a home from
 * the deal finder, it starts by itself only when this browser holds the note of the click that sent it.
 */
/** What the next run uses, said under the button before it starts (lib/usage/limits.ts nextRunUses). */
const NEXT_RUN_WORDS = {
  first: "This run uses your free analysis.",
  plan: "This run uses one of your plan's analyses.",
  month: "This run uses one of this month's analyses.",
  single: "This run uses one of the single analyses you bought.",
  none: "You have no full analyses left.",
} as const;

export function Analyzer({ prefill, startLink, initialUsage, pictures }: { prefill?: Prefill | null; startLink?: string; initialUsage?: UsageSummary | null; pictures?: { enabled: boolean; allowance: PictureAllowance | null } }) {
  const [usage, setUsage] = useState<UsageSummary | null>(initialUsage ?? null);
  // The month's AI pictures as they stand now: a picture made on one result moves the count the next result opens on.
  const [pictureAllowance, setPictureAllowance] = useState<PictureAllowance | null>(pictures?.allowance ?? null);
  // The link, the photo links, the price and the listing as this browser read it (a pasted
  // page, the button on the listing page, the extension), held as one value because they are
  // about one house: lib/listing/form.ts keeps them that way when the person moves to another.
  const [house, setHouse] = useState<HouseForm>(() => (!prefill && startLink ? { ...formFromPrefill(null), link: startLink } : formFromPrefill(prefill)));
  const [showLinks, setShowLinks] = useState(Boolean(prefill?.photos.length));
  const [files, setFiles] = useState<{ file: File; url: string }[]>([]);
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  // A pasted link's page is being read through the person's browser (free; see readThroughBrowser).
  const [reading, setReading] = useState(false);
  // Which house the run going now is for, in words (its address where the form knows one): the form can move on to
  // another link while it runs, and what the page says about the run must still name the one it is for.
  const [runningFor, setRunningFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A link its site would not let the server read (components/report/refused-panel.tsx). `blocked`: the home as the
  // server found it, while its panel is shown. `kept`: the same home with what the person typed on the panel (the
  // address, the price), remembered for its link so that photos added afterwards go on as that home.
  const [blocked, setBlocked] = useState<ListingInfo | null>(null);
  const [kept, setKept] = useState<{ home: ListingInfo; price: number | null } | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [previews, setPreviews] = useState<string[]>([]);
  // The result's photo links are its own (not the form's, which a removed photo releases), and are released when a
  // new result replaces them or the page goes.
  const previewLinks = useRef<string[]>([]);
  useEffect(() => () => previewLinks.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const [extension, setExtension] = useState<string | null>(null);
  // Why the browser button did not bring a deal finder home's Zillow photos, when it was there and tried (said beside
  // the result no photos were read for).
  const [browserMiss, setBrowserMiss] = useState<string | null>(null);
  // The deal finder's repair choice for the home it handed over: what the analysis is worked on if no photo of it can
  // be had. Sent only while the form holds the finder's reading (another house pasted since is not that home).
  const finderRepair = prefill?.repair ?? null;
  // The profit the deal finder's search (the setup) asked for: the analysis of its home is held to it too (RF-01).
  const finderTarget = prefill?.target ?? null;
  const formRef = useRef<HTMLFormElement>(null);

  // The browser button's answer to hello, as one promise: a run that starts on arrival (a deal finder hand-off) waits
  // for it, since the state above is not set yet when that run starts.
  const extensionCheck = useRef<Promise<string | null> | null>(null);
  useEffect(() => {
    let alive = true;
    const asked = detectExtension();
    extensionCheck.current = asked;
    asked.then((v) => { if (alive) setExtension(v); });
    return () => { alive = false; };
  }, []);

  const addFiles = useCallback((list: FileList | File[] | null) => {
    if (!list) return;
    const incoming = Array.from(list)
      .filter((f) => f.type.startsWith("image/"))
      .map((file) => ({ file, url: URL.createObjectURL(file) }));
    setFiles((prev) => [...prev, ...incoming].slice(0, MAX_UPLOADS));
  }, []);

  /** Dropped or pasted image links (e.g. dragged from a listing gallery) go into the photo-links box. */
  const addUrls = useCallback((text: string) => {
    if (!text.split(/\s+/).some((u) => /^https?:\/\/\S+$/.test(u))) return false;
    setHouse((now) => photoLinksAdded(now, text) ?? now);
    setShowLinks(true);
    return true;
  }, []);

  /** A whole listing page pasted from the browser: photos, price, facts, description. */
  const addPastedPage = useCallback((html: string, text: string) => {
    const next = pagePasted(house, parsePastedListing(html, text, webLink(house.link) || undefined), new Date(), files.length);
    if (!next) return false;
    setHouse(next);
    if (next.photoLinks) setShowLinks(true);
    return true;
  }, [house, files.length]);

  const removeFile = useCallback((index: number) => {
    setFiles((prev) => {
      URL.revokeObjectURL(prev[index].url);
      return prev.filter((_, j) => j !== index);
    });
  }, []);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    // Is what the form holds about this link's house? A reading of another listing is set aside
    // here, with the photo links it filled in and the price, before anything is sent.
    const settled = linkGiven(house, house.link, files.length);
    // A home whose site refused this very link, known here already (with the address or price typed on its panel),
    // and photos added since: it goes on as that home, read from the photos, and nothing is asked for a second time.
    const mine = kept && settled.link.trim() === kept.home.url ? kept : null;
    const withPhotos = files.length > 0 || /https?:\/\//.test(settled.photoLinks);
    if (mine && withPhotos && wholeAddress(mine.home.address) && (mine.home.price || mine.price || settled.price.trim())) {
      await analyze(settled, { home: mine.home, go: mine.price ? { price: mine.price } : {} });
      return;
    }
    await analyze(settled);
  }

  /**
   * The analysis itself, for a form already settled on its link (linkGiven); passed in so a hand-off can start it before state settles.
   * `on`: a home whose site would not let the server read its link, going on from the panel that said so (2026-12-05,
   * components/report/refused-panel.tsx): the server is sent the home itself (found in the for-sale records) with the
   * person's choice of work, or with the photos they added, and the link is not read again.
   */
  async function analyze(settled: HouseForm, on?: { home: ListingInfo; go: GoOn }) {
    setError(null);
    // A home going on from its panel keeps the panel (and what is typed in it) until the result is there: a run that
    // is turned away, or never answers, leaves it as it was, to correct and press again.
    if (!on) setBlocked(null);
    setResult(null);
    setBrowserMiss(null);
    let form = analysisStarted(settled);
    setHouse(form);
    // The address the page read, or else the words of the address in the link, without commas: where a link's city
    // ends cannot always be told from the link alone ("Fixture-Falls"), and a comma in the wrong place would be wrong.
    setRunningFor(on?.go.address ?? on?.home.address ?? form.read?.address ?? (form.link ? (addressFromUrl(form.link)?.replace(/,/g, "") ?? null) : null));
    // The run is under way from here: the button is off (it is off while there is a status) before anything is waited
    // for, so a press while the page waits for the browser button's hello cannot start a second, counted run.
    setStatus("Starting…");
    const listingUrl = form.link;
    // The home going on, with the address the person typed where the link did not say it.
    // (What the link had said of the address, without its ZIP code, goes with it: the typed one is the whole of it.)
    const home: ListingInfo | null = !on ? null : on.go.address ? { ...on.home, address: on.go.address, facts: Object.fromEntries(Object.entries(on.home.facts ?? {}).filter(([key]) => key !== "address")) } : on.home;
    if (on && home) setKept((was) => ({ home, price: on.go.price ?? (was && was.home.url === home.url ? was.price : null) }));
    try {
      const photos: Photo[] = form.photoLinks
        .split(/\s+/)
        .filter((u) => /^https?:\/\//.test(u))
        .map((url) => ({ url }));
      // Link only, extension installed: read the page through the browser.
      if (!home && webLink(listingUrl) && photos.length === 0 && files.length === 0 && extension) {
        setStatus("Reading the listing through your browser…");
        const r = await fetchViaExtension(listingUrl);
        const fetched = r?.ok && r.html ? { ...parseFetchedListing(listingUrl, r.html), read: { at: new Date().toISOString(), via: "browser" as const } } : null;
        // A check page shown to the browser is not the listing. The server tries next, and says so if it is turned away too.
        if (fetched?.fetched) {
          form = browserRead(form, fetched);
          setHouse((now) => (now.link.trim() === listingUrl ? browserRead(now, fetched) : now));
          for (const url of fetched.photos) photos.push({ url });
          if (fetched.photos.length) setShowLinks(true);
        }
      }
      // A home from the deal finder, with no photos yet, and the browser button there (2026-11-30, "Full analysis never
      // stops"): its Zillow page, found by its address and read through the person's browser, gives its photos
      // (lib/finder/zillow-read.ts). Bounded in time and free; what does not come is gone without, and the server looks next.
      const finderHome = form.read?.read?.via === "finder" && !!form.read.address && photos.length === 0 && files.length === 0 && !webLink(listingUrl);
      const button = finderHome ? (extension ?? (await (extensionCheck.current ?? Promise.resolve(null)))) : null;
      if (finderHome && button && form.read?.address) {
        setStatus("Looking for this home on Zillow through your browser…");
        const got = await readZillowByAddress({ address: form.read.address, price: form.read.price }, (url, ms) => fetchViaExtension(url, ms));
        if ("listing" in got) {
          const zillow = got.listing;
          form = browserRead(form, zillow);
          // Only while the form is still this home's: the person may have moved on to another link meanwhile.
          setHouse((now) => (now.read?.read?.via === "finder" && now.read.address === form.read?.address && !now.link.trim() ? browserRead(now, zillow) : now));
          for (const url of form.photoLinks.split(/\s+/).filter((u) => /^https?:\/\//.test(u))) photos.push({ url });
          if (photos.length) setShowLinks(true);
        } else setBrowserMiss(`Your browser button looked on Zillow: ${got.why}.`);
      }
      // Uploads go after the photo links, and the request takes MAX_PHOTOS: the uploads past that are not read.
      const uploadsSent = Math.max(0, Math.min(files.length, MAX_UPLOADS, MAX_PHOTOS - photos.length));
      if (files.length) {
        setStatus(`Preparing ${files.length} photo${files.length === 1 ? "" : "s"}…`);
        for (const { file } of files.slice(0, MAX_UPLOADS)) photos.push(await toJpeg(file));
      }
      // A home from the deal finder needs neither: the server looks for its photos by its address.
      const fromFinder = form.read?.read?.via === "finder";
      if (!listingUrl && photos.length === 0 && !fromFinder) throw new Error("Paste a listing link, add photos, or paste photo links.");
      setStatus(photos.length ? `Looking at ${photos.length} photo${photos.length === 1 ? "" : "s"} and running the numbers…` : home ? "Looking the house up in public records and running the numbers…" : fromFinder ? "Finding this listing's photos by its address, then reading them and running the numbers…" : "Reading the listing…");
      const listing = home ?? listingToSend(form);
      const askingPrice = on?.go.price ?? (form.price ? Number(form.price.replace(/[^0-9.]/g, "")) : listing?.price);
      const res = await fetch("/api/v1/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          // A home going on is sent as itself: its link is on it, and is not read again.
          listingUrl: home ? undefined : listingUrl || undefined,
          listing,
          // The photo links the listing reading filled in: the server says they are the listing's own (markListingLinks).
          listingPhotos: form.filled.photos.length ? form.filled.photos : undefined,
          photos: photos.length ? photos.slice(0, MAX_PHOTOS) : undefined,
          // The finder's profit target goes with its own home only: another house pasted since is held to the person's own.
          deal: askingPrice || (fromFinder && finderTarget) ? { ...(askingPrice ? { askingPrice } : {}), ...(fromFinder && finderTarget ? { targetProfit: finderTarget } : {}) } : undefined,
          // The finder's repair choice, for its own home only: what the work is if no photo of it can be had.
          // …or the choice just made on the panel, for a home whose site refused its link.
          repair: home ? on?.go.repair : fromFinder && finderRepair ? finderRepair : undefined,
        }),
      });
      const text = await res.text();
      let json: (AnalyzeResponse & { error?: string; blocked?: boolean }) | null = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      // A finished run and a turned-away one (429) both say where the month stands.
      if (json?.usage) setUsage(json.usage);
      // What the answer says this link's house is: a page pasted under the link later is told from it.
      const answered = json?.listing?.address;
      if (answered) setHouse((now) => (now.link.trim() === listingUrl ? houseLearned(now, listingUrl, answered) : now));
      if (!res.ok || !json) {
        if (res.status === 413) throw new Error("The photos are too large for one request. Use fewer or smaller photos.");
        // The site turned the server away and there is nothing to look at: show the other ways in.
        // Any other refusal (no asking price, say) is said in its own words, link read or not.
        if (res.status === 400 && json?.listing && json.blocked === true) {
          const found = json.listing;
          setBlocked(found);
          setKept({ home: found, price: null });
          return;
        }
        // (A home going on that was turned away, no sold prices say: its panel is still there, under the reason.)
        throw new Error(json?.error ?? `${res.status} ${res.statusText}`);
      }
      // The photo links the listing reading put in the form are the listing's own photos, though the server got them as links.
      setBlocked(null);
      setResult({ ...json, photoSources: markListingLinks(json.photoSources, form.filled.photos) });
      // The person's own photos this result was worked out from (only those sent), shown beside its verdict.
      const shown = files.slice(0, uploadsSent).map((f) => URL.createObjectURL(f.file));
      previewLinks.current.forEach((u) => URL.revokeObjectURL(u));
      previewLinks.current = shown;
      setPreviews(shown);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStatus(null);
      setRunningFor(null);
    }
  }

  /** From the panel of a home whose site refused its link: go on with the choice made there, or with the photos added. */
  const goOn = (homeNow: ListingInfo, go: GoOn) => void analyze(linkGiven(house, house.link, files.length), { home: homeNow, go });

  // Opened by the deal finder's "Full analysis" or Home's "Analyze this house": the analysis starts by itself,
  // once, when this browser holds the note of that click, which it takes (lib/finder/hand-off.ts): the finder's note
  // is the home's address (its photos are looked for on the server by it), Home's the link. A reload, Back,
  // a second tab, or a link from anywhere else finds no note: the form is filled and waits for the button.
  const autoRan = useRef(false);
  useEffect(() => {
    // Notes whose time is up go when this page opens, taken one or not (lib/finder/hand-off.ts sweepNotes).
    sweepNotes(browserNotes(), Date.now());
    const key = house.read?.read?.via === "finder" ? house.read.address : startLink && house.link === startLink ? startLink : undefined;
    if (autoRan.current || !key) return;
    autoRan.current = true;
    void takeFullAnalysisOnce(browserNotes(), key, Date.now()).then((clicked) => {
      if (clicked) void analyze(linkGiven(house, house.link, 0));
    });
    // Once, on arrival: what the form holds then is the finder's home.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * A pasted link's page, read through the person's own browser when the extension is there: its price, its facts and
   * its photo links go into the form, where the person sees them before pressing Analyze. It costs nothing: no
   * analysis, no lookup, nothing asked of RenoFlip's server. Without the extension there is nothing to read here, and
   * the server reads the link when the analysis runs.
   */
  async function readThroughBrowser(form: HouseForm) {
    const link = webLink(form.link);
    if (!extension || !link || form.photoLinks.trim() || files.length) return;
    setReading(true);
    try {
      const r = await fetchViaExtension(form.link);
      const fetched = r?.ok && r.html ? { ...parseFetchedListing(form.link, r.html), read: { at: new Date().toISOString(), via: "browser" as const } } : null;
      if (!fetched?.fetched) return;
      // Only while the form is still about this link, and has nothing the person put in since.
      setHouse((now) => (now.link.trim() === form.link.trim() && !now.photoLinks.trim() ? browserRead(now, fetched) : now));
      if (fetched.photos.length) setShowLinks(true);
    } catch {
      /* the analysis reads it when it runs */
    } finally {
      setReading(false);
    }
  }

  /** "Add photos" on a result no photos were read for: the form above takes them, and says how. */
  function addPhotos() {
    setHouse((now) => ({ ...now, notice: "Add this home's photos here: drag them from the listing's gallery into the drop zone, or paste photo links. Then press Analyze this house; running it again uses one analysis." }));
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handlePaste(e: React.ClipboardEvent) {
    const items = Array.from(e.clipboardData.files);
    if (items.length) { e.preventDefault(); addFiles(items); return; }
    const html = e.clipboardData.getData("text/html");
    const text = e.clipboardData.getData("text/plain");
    const tag = (e.target as HTMLElement).tagName;
    const singleLink = /^\s*https?:\/\/\S+\s*$/.test(text);
    // A link pasted into the listing field fills the form and waits: nothing starts without the Analyze button
    // (2026-11-30). What can be read of the listing for free is read at once: with the extension, its page through
    // the person's own browser.
    if (tag === "INPUT" && (e.target as HTMLInputElement).id === "listing" && singleLink) {
      e.preventDefault();
      const pasted = linkPasted(house, text.trim(), files.length);
      // While a run is going, the person is told what that run is for.
      if (status) setHouse({ ...pasted, notice: `An analysis is still running, for ${runningFor ?? "the house that was in the form before"}. When its result is up, press Analyze for this link.` });
      else {
        setHouse(pasted);
        void readThroughBrowser(pasted);
      }
      return;
    }
    // A link pasted into another field is just a link. Anything bigger is a copied listing page.
    if ((tag === "INPUT" || tag === "TEXTAREA") && singleLink) return;
    if ((html && /<img\b/i.test(html)) || text.length > 80) {
      if (addPastedPage(html, text)) { e.preventDefault(); setBlocked(null); return; }
    }
    if (tag !== "INPUT" && tag !== "TEXTAREA" && addUrls(text)) e.preventDefault();
  }

  // A result that does not say it is real is treated as a demo. A real one is built on real sold
  // prices: an estimate, which says how solid its own comparable sales are. One with no sold prices behind it is neither.
  const demo = result ? result.demo !== false : false;
  const untested = result ? !demo && isUntestedProvider(result.provider) : false;
  // What the box beside the form says about the listing as this browser read it.
  const read = house.read;
  const readPhotos = house.filled.photos.length;
  const readHow = read?.read?.via === "button" ? "From the listing page" : read?.read?.via === "browser" ? "Read through your browser" : read?.read?.via === "finder" ? "From the deal finder" : "Read from your paste";
  // A result no photos were read for: why, as the analysis and the browser button found it, and the way to add them.
  const noPhotosSaid = result?.noPhotos ? { why: [result.noPhotos.why, browserMiss].filter(Boolean).join(" ") || null, onAddPhotos: addPhotos } : undefined;

  return (
    <div className="space-y-8">
      <form ref={formRef} onSubmit={run} onPaste={handlePaste} className="card scroll-mt-24 p-5 shadow-[0_8px_30px_#10182008] sm:p-6 print:hidden">
        <div className="grid gap-5 lg:grid-cols-[1fr_220px]">
          <div className="space-y-5">
            <div>
              <label className="label" htmlFor="listing">Listing link</label>
              <input
                id="listing"
                className="input"
                placeholder="https://www.zillow.com/homedetails/…"
                value={house.link}
                onChange={(e) => {
                  const link = e.target.value;
                  setHouse((now) => ({ ...now, link }));
                  // Another link is being typed: the panel of the home whose site refused the last one goes (it would
                  // otherwise come back, and take the focus, when the field passes through that link again).
                  if (blocked && link.trim() !== blocked.url) setBlocked(null);
                }}
              />
              <p className="mt-1.5 text-xs text-ink-500">
                {/* While a run is going (one Home's box or the deal finder handed over, or one just pressed), it says so, by the
                    house it is for: another link may have been pasted into the field since. Otherwise how to start one. */}
                {status
                  ? `An analysis is running for ${runningFor ?? "the house you pressed Analyze for"}. Its result shows below when it is ready.`
                  : "Paste a link from Zillow, Redfin, Realtor, Movoto, Estately or a brokerage site, then press Analyze this house. Nothing runs until you press it."}
                {extension ? " Chrome extension detected: the listing is read through your browser as soon as you paste its link." : ""}
                {reading ? <span data-form-reading> Reading the listing through your browser…</span> : null}
              </p>
              {/* No link at hand, or a site that will not let its link be read: homes for sale on RenoFlip's own map,
                  analyzed from there with nothing to paste (2026-12-05, the owner: analyze from a map, no setup). */}
              <p className="mt-1.5 text-xs text-ink-500" data-form-map>
                No link?{" "}
                <Link href="/app/find" className="font-semibold text-[#b9411d] underline underline-offset-2">
                  Pick a home on RenoFlip&apos;s own map
                </Link>{" "}
                and analyze it from there.
              </p>
            </div>

            <div>
              <div className="mb-1.5 flex items-baseline justify-between">
                <span className="label mb-0">Photos <span className="font-normal text-ink-500">(up to {MAX_PHOTOS} per analysis)</span></span>
                <button type="button" onClick={() => setShowLinks((v) => !v)} className="text-xs font-medium text-ink-500 hover:text-ink-900">
                  {showLinks ? "Hide photo links" : "Paste photo links instead"}
                </button>
              </div>
              <label
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
                  else addUrls(e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain"));
                }}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors ${dragging ? "border-ink-950 bg-ink-100/60" : "border-ink-300 hover:border-ink-500"}`}
              >
                <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
                <svg className="mb-2 h-6 w-6 text-ink-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 16 5-5 4 4 3-3 6 6" /><circle cx="16" cy="9" r="1.5" />
                </svg>
                <span className="text-sm font-medium">Drop listing photos here, or click to choose</span>
                <span className="mt-1 text-xs text-ink-500">Drag them straight out of the Zillow or Redfin gallery, paste a screenshot, or upload files. Up to {MAX_UPLOADS} uploads; they are resized first.</span>
              </label>
              {files.length > 0 && (
                <ul className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {files.map(({ url }, i) => (
                    <li key={url} className="group relative aspect-[4/3] overflow-hidden rounded-lg border border-ink-200 bg-ink-100">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={url} alt="" className="h-full w-full object-cover" />
                      <button
                        type="button"
                        aria-label="Remove photo"
                        onClick={() => removeFile(i)}
                        className="absolute right-1 top-1 rounded-full bg-ink-950/80 px-1.5 text-xs text-white opacity-0 transition-opacity group-hover:opacity-100"
                      >
                        ×
                      </button>
                      <span className="absolute bottom-1 left-1 rounded bg-ink-950/70 px-1 text-[10px] text-white">{i + 1}</span>
                    </li>
                  ))}
                </ul>
              )}
              {showLinks && (
                <textarea
                  className="input mt-3 font-mono text-xs"
                  rows={3}
                  placeholder="One photo link per line"
                  value={house.photoLinks}
                  onChange={(e) => { const photoLinks = e.target.value; setHouse((now) => ({ ...now, photoLinks })); }}
                />
              )}
            </div>
          </div>

          <div className="flex flex-col gap-4 lg:border-l lg:border-ink-100 lg:pl-5">
            {house.notice && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800" data-form-notice>
                {house.notice}
              </p>
            )}
            {read && (
              <p className={`rounded-lg border p-3 text-xs ${readPhotos ? "border-[#cfe3c4] bg-[#eef6ea] text-[#2f5a24]" : "border-amber-200 bg-amber-50 text-amber-800"}`} data-form-read>
                {readHow}: {readPhotos} photo{readPhotos === 1 ? "" : "s"}
                {read.address ? ` · ${read.address}` : ""}
                {read.beds ? ` · ${read.beds} bd` : ""}
                {read.baths ? ` · ${read.baths} ba` : ""}
                {read.sqft ? ` · ${read.sqft.toLocaleString()} sqft` : ""}
                {read.read?.via === "finder" && readPhotos > 0 ? (
                  // The browser button found the home on Zillow and its photos are in the box.
                  " · its photos read on Zillow through your browser"
                ) : read.read?.via === "finder" ? (
                  // The deal finder hands over a listing record: it never has a description or photos. They are looked for by
                  // the address (on Zillow through the browser button first, where it is there); none found, the analysis
                  // runs on the search's repair choice (lib/finder/no-photos.ts), and the listing's own can be added here.
                  <>
                    . The deal finder gives no photos: RenoFlip looks for them by the address{extension ? ", on Zillow through your browser first" : ""}.{" "}
                    {finderRepair ? `If none can be found, the analysis runs on your ${finderRepair} repair choice and says so. ` : ""}
                    {finderTarget ? <span data-form-finder-target>{`It is held to the $${finderTarget.toLocaleString("en-US")} profit you asked for in Find deals. `}</span> : null}To use the listing&apos;s own photos, open it on{" "}
                    <a href={zillowHref(read.address ?? "")} target="_blank" rel="noreferrer noopener" className="underline" data-form-zillow>
                      Zillow
                    </a>{" "}
                    and drag them into the drop zone.
                  </>
                ) : (
                  <>
                    {read.description && read.description.source !== "meta" ? " · description kept" : " · no description came through"}
                    {read.details?.length ? ` · ${read.details.length} detail line${read.details.length === 1 ? "" : "s"}` : ""}
                    {readPhotos ? "" : ". No photos came through: drag them from the gallery into the drop zone, or use the Send to RenoFlip bookmark."}
                  </>
                )}
              </p>
            )}
            <div>
              <label className="label" htmlFor="asking">Asking price</label>
              <input id="asking" className="input" placeholder="from listing if readable" inputMode="numeric" value={house.price} onChange={(e) => { const price = e.target.value; setHouse((now) => ({ ...now, price })); }} />
            </div>
            {/* While a run is going the button keeps a short word, and the step it is on is said under it: a step's
                sentence is longer than this column is wide, and the button's text does not wrap. */}
            <button type="submit" disabled={!!status} aria-busy={status ? true : undefined} className="btn-accent mt-auto w-full">
              {status ? (
                <>
                  <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-ink-950/25 border-t-ink-950" aria-hidden />
                  Analyzing…
                </>
              ) : (
                "Analyze this house"
              )}
            </button>
            {status && (
              <p className="-mt-2 text-center text-xs text-ink-700" role="status" aria-live="polite" data-form-status>
                {status}
              </p>
            )}
            {/* What this run would use, said before it starts (2026-12-01), then where the allowance stands. */}
            {usage && (
              <p data-usage={nextRunUses(usage)} className={`-mt-2 text-center text-xs ${nextRunUses(usage) === "none" ? "font-medium text-pass" : "text-ink-500"}`}>
                {NEXT_RUN_WORDS[nextRunUses(usage)]} {allowanceWords(usage)}.
              </p>
            )}
            {/* Nothing left: how to continue, with the prices in force, open to this person or not yet (lib/billing/allowance.ts offersFor). */}
            {usage?.offers && nextRunUses(usage) === "none" && (
              <div className="-mt-1 rounded-lg border border-ink-200 bg-[#f6f7f3] px-3 py-2.5 text-xs leading-relaxed text-ink-700" data-choose-how={usage.offers.open ? "open" : "soon"}>
                <p className="font-semibold text-ink-900">Choose how to continue</p>
                <ul className="mt-1 list-disc pl-4">
                  {usage.offers.report && <li data-choose-single>{singleWords(usage.offers.report).replace(/^a /, "A ")}</li>}
                  {usage.offers.plan && <li data-choose-plan>The monthly plan, {usage.offers.plan.price} for {usage.offers.plan.analyses} analyses each billing cycle</li>}
                </ul>
                {usage.offers.open ? (
                  <Link href={usage.offers.href} className="mt-1.5 inline-block font-semibold text-ink-900 underline underline-offset-2" data-usage-offer>
                    Choose under Plan &amp; billing{usage.offers.test ? " (test mode)" : ""}
                  </Link>
                ) : (
                  <p className="mt-1.5 text-ink-500" data-choose-closed>Buying is not open yet. Your saved reports stay open, and Quick numbers still works.</p>
                )}
              </div>
            )}
          </div>
        </div>
      </form>

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {/* The listing site would not let the server read the link: the run goes on from here (2026-12-05). Shown while
          the form still holds that link: another house pasted since is not this home. */}
      {blocked && house.link.trim() === blocked.url && (
        <RefusedPanel
          key={`${blocked.url}|${blocked.address ?? ""}`}
          home={blocked}
          // Every photo the form holds goes with the run: the files added and the photo links in the box.
          photos={files.length + house.photoLinks.split(/\s+/).filter((u) => /^https?:\/\//.test(u)).length}
          // The asking price typed in the form's own field is not asked for a second time.
          formPrice={Number(house.price.replace(/[^0-9.]/g, "")) || null}
          busy={status !== null}
          usesFree={usage ? nextRunUses(usage) === "first" : false}
          onGo={(go) => goOn(blocked, go)}
          onAddPhotos={addFiles}
          onPaste={handlePaste}
        />
      )}

      {/* The free analysis was this run's (2026-12-01): said once, small, above the report. */}
      {result && usage?.usedFirst && (
        <p className="rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-700" data-used-first>
          {/* The server kept the report as a deal before it answered (lib/api/analyze.ts keptFree). */}
          {result.saved ? (
            <>
              <span className="font-semibold text-ink-900">Your free analysis is used. Your report is saved</span> in{" "}
              <Link href={`/app/deals/${result.saved.dealId}`} className="font-semibold text-ink-900 underline underline-offset-2" data-used-first-deal>
                My deals
              </Link>
              : reopening it, and changing it in Deal Studio, never use an analysis.
            </>
          ) : (
            <>
              <span className="font-semibold text-ink-900">Your free analysis is used.</span> Save this report to keep it in My deals: reopening it, and changing it in Deal Studio, never use an analysis.
            </>
          )}
        </p>
      )}

      {result && result.noSales && result.base && (
        <OwnResult
          base={result.base}
          resale={null}
          why={result.fallback?.message}
          whyCode={result.fallback?.code}
          plan={result.plan}
          assessment={result.assessment}
          listing={result.listing}
          sources={result.subjectSources}
          conditionFrom="photos"
          photosUsed={result.photosUsed}
          previews={previews}
          photoSources={result.photoSources}
          pictures={pictures ? { enabled: pictures.enabled, list: [], allowance: pictureAllowance, onAllowance: setPictureAllowance, resultId: result.resultId ?? null } : undefined}
          title={result.listing?.address ?? result.listing?.title ?? "This house"}
          noPhotos={noPhotosSaid}
          // Keyed on the analysis, not on its numbers: the resale value the person enters works the same result again.
          key={`${result.base.subject.id}-${result.base.askingPrice}-${result.base.asOf}-own`}
          save={{ kind: "new", payload: { plan: result.plan, assessment: result.assessment, listing: result.listing, subjectSources: result.subjectSources, photoSources: result.photoSources, ...(result.resultId ? { resultId: result.resultId } : {}) }, ...(result.saved ? { kept: result.saved.dealId } : {}) }}
        />
      )}
      {result && result.report && !result.noSales && (
        <ResultView
          report={result.report}
          plan={result.plan}
          assessment={result.assessment}
          listing={result.listing}
          demo={demo}
          untested={untested}
          sources={result.subjectSources}
          data={result.data}
          conditionFrom="photos"
          photosUsed={result.photosUsed}
          previews={previews}
          photoSources={result.photoSources}
          // AI pictures of the rooms: made from the room's photo, the person's own or the listing's (none yet for a new result).
          pictures={pictures ? { enabled: pictures.enabled, list: [], allowance: pictureAllowance, onAllowance: setPictureAllowance, resultId: result.resultId ?? null } : undefined}
          title={result.listing?.address ?? result.listing?.title ?? "This house"}
          noPhotos={noPhotosSaid}
          zipMarket={result.zipMarket ?? null}
          // Keyed on the result: a new analysis opens the Studio on its own numbers, not the last one's scenario.
          key={`${result.report.subject.id}-${result.report.deal.purchasePrice}-${result.report.deal.profit}`}
          save={{ kind: "new", payload: { report: result.report, plan: result.plan, assessment: result.assessment, listing: result.listing, ...(result.zipMarket ? { zipMarket: result.zipMarket } : {}), provider: result.provider, subjectSources: result.subjectSources, data: result.data, photoSources: result.photoSources, ...(result.seal ? { seal: result.seal } : {}), ...(result.resultId ? { resultId: result.resultId } : {}) }, ...(result.saved ? { kept: result.saved.dealId } : {}) }}
        />
      )}
    </div>
  );
}
