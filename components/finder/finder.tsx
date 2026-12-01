"use client";

import { EstMark } from "@/components/ui/demo";
import { useMemo, useState } from "react";
import type { RepairLevel, ScreenResult } from "@/lib/engine/screen";
import { HEAT_RANK, heatShown, screenLowWords, type Heat } from "@/lib/engine/heat";
import type { DealSearch, DealSearchAnswer, DealSearchEstimate, FoundHome, HomeType } from "@/lib/data/deal-finder";
import { parseMoney } from "@/lib/finder/money";
import { typedZips } from "@/lib/finder/zips";
import { browserNotes, noteFullAnalysis } from "@/lib/finder/hand-off";
import { keepEarlierChecks } from "@/lib/finder/checked";
import { DealMap, type MapLooks } from "./deal-map";
import { HEAT_WORDS, adviceFor, analyzeHref, listingMarketOf, money, zillowHref, type MapHome } from "./shared";
import { OpenAt } from "./open-at";
import { StandingChip, TONE } from "@/components/ui/tone";
import { screenStanding, toneOf, wholeOffer, type Standing } from "@/lib/engine/deal-line";

type Answer = DealSearchAnswer & { untested: true; search: DealSearch };

const MAX_CHECK = 5;
// What each size of repair is taken to be: whole jobs of the renovation price list, priced for each home's own size
// and bathrooms (lib/engine/prices.ts REPAIR_RECIPES). No dollars per sq ft here: the list sets them, and can change.
const REPAIRS: { level: RepairLevel; label: string; hint: string }[] = [
  { level: "light", label: "Light", hint: "Kitchen and baths refreshed, floors refinished, paint, yard" },
  { level: "medium", label: "Medium", hint: "Kitchen remodeled, baths refreshed, new floors, paint" },
  { level: "heavy", label: "Heavy", hint: "Everything replaced, with roof, panel, pipes and furnace" },
];
const TYPES: HomeType[] = ["Single Family", "Townhouse", "Condo"];
const HEAT_STYLE: Record<Heat, string> = {
  hot: "bg-orange-600 text-white",
  // Reached only on weak comparable sales: the amber of a deal to check (app/globals.css --color-thin), never hot's orange.
  check: "bg-thin text-white",
  warm: "bg-amber-100 text-amber-900",
  cold: "bg-ink-100 text-ink-600",
  unknown: "bg-white text-ink-500 ring-1 ring-ink-200",
};

const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** The numbers a home is shown with: its closer look's when it has had one, its first look's otherwise. */
const shownScreen = (h: FoundHome): ScreenResult => (h.checked?.status === "ok" && h.checked.screen ? h.checked.screen : h.screen);

/**
 * `startZips`: zip codes handed over in the page's link (lib/finder/start.ts): they fill in the field, and nothing is
 * searched until the person searches. `target`: the person's own (My numbers): the profit field starts on its dollars,
 * and where they also hold a share of the resale, a home is held to the greater (the rule under the results says so).
 */
export function Finder({ connected, looks, startZips = "", target: mine = { dollars: 60_000, share: 0, saved: false }, sourcesCheck = false }: { connected: boolean; looks: MapLooks | null; startZips?: string; target?: { dollars: number; share: number; saved: boolean }; /** An admin: each home gets a "Sources" link to Admin → Listing sources. */ sourcesCheck?: boolean }) {
  const [zips, setZips] = useState(startZips);
  const [min, setMin] = useState("150000");
  const [max, setMax] = useState("600000");
  const [target, setTarget] = useState(String(Math.round(mine.dollars)));
  const [repair, setRepair] = useState<RepairLevel>("medium");
  const [type, setType] = useState<HomeType>("Single Family");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  // Counted up each time a home is chosen in the list, the same one again too: the map opens its card again.
  const [pick, setPick] = useState(0);
  const choose = (id: string) => {
    setSelected(id);
    setPick((n) => n + 1);
  };
  const [confirming, setConfirming] = useState(false);
  /** A search that may cost lookups, waiting for the person's yes: what it is, and what it may cost. */
  const [pending, setPending] = useState<{ body: Record<string, unknown>; estimate: DealSearchEstimate } | null>(null);

  async function post<T = Answer>(path: string, body: unknown): Promise<T> {
    const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!res.ok || !json) throw new Error(json?.error ?? `${res.status} ${res.statusText}`);
    return json;
  }

  /** The form as a search, or a sentence saying what is wrong with it. */
  function searchFromForm(): Record<string, unknown> | string {
    // The ZIP codes are read as Home's box reads them (lib/finder/zips.ts): typed in a row as a phone's number pad
    // leaves them ("9810398117"), or as ZIP+4, they are the codes they are.
    const typed = typedZips(zips, 5);
    const list = typed.zips;
    if (list.length === 0 && typed.bad.length === 0) return "Type one or more zip codes, like 98103, 98117.";
    if (typed.bad.length > 0) return "A zip code is five digits.";
    if (typed.more > 0) return "Search at most 5 zip codes at a time.";
    const [low, high, wanted] = [parseMoney(min), parseMoney(max), parseMoney(target)];
    if (low === null || high === null) return "Type the prices as numbers, like 250000 or 250k.";
    if (low > high) return "The lowest price is above the highest.";
    if (wanted === null) return "Type the profit you want as a number, like 60000 or 60k.";
    if (wanted < 1_000) return "The profit you want must be at least $1,000.";
    return { zips: list, price: { min: low, max: high }, targetProfit: wanted, repair, propertyType: type };
  }

  async function run(body: Record<string, unknown>) {
    setPending(null);
    const list = body.zips as string[];
    setBusy(`Searching ${list.join(", ")}: reading the homes for sale and the homes sold there in the last year…`);
    try {
      setAnswer(await post("/api/v1/deals/find", body));
      setSelected(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  /** First what the search may cost (asking nothing); a search that costs nothing runs at once, any other waits for a yes. */
  async function search(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setConfirming(false);
    setPending(null);
    const body = searchFromForm();
    if (typeof body === "string") return setError(body);
    setBusy("Working out what this search may cost…");
    try {
      const { estimate } = await post<{ estimate: DealSearchEstimate }>("/api/v1/deals/find", { ...body, estimate: true });
      setBusy(null);
      if (estimate.upTo === 0) return run(body);
      setPending({ body, estimate });
    } catch (err) {
      setBusy(null);
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const homes = useMemo(() => answer?.homes ?? [], [answer]);
  // The profit the search asked for: what a home's standing is told against (lib/engine/deal-line.ts screenStanding).
  const searchTarget = answer?.search.targetProfit ?? 0;
  // A closer look: the hot ones first, then the ones whose target is reached only on weak comparable sales ("Check the
  // comps"), which it looks at again the way a full analysis does, wider where there are few sales
  // (lib/data/house-data.ts: it widens until five are found). Each by its first look.
  const toCheck = homes
    .filter((h) => (heatShown(h.screen) === "hot" || heatShown(h.screen) === "check") && h.checked?.status !== "ok")
    .sort((a, b) => HEAT_RANK[heatShown(a.screen)] - HEAT_RANK[heatShown(b.screen)])
    .slice(0, MAX_CHECK);
  const hotToCheck = toCheck.filter((h) => heatShown(h.screen) === "hot").length;
  const weakToCheck = toCheck.length - hotToCheck;
  const checkLabel = weakToCheck === 0 ? `Check the ${toCheck.length} hot one${toCheck.length === 1 ? "" : "s"}` : hotToCheck === 0 ? `Check the comps of ${toCheck.length === 1 ? "1 home" : `${toCheck.length} homes`}` : `Check ${toCheck.length} homes: ${hotToCheck} hot, ${weakToCheck} to check the comps`;
  const checkWhat =
    weakToCheck === 0
      ? toCheck.length === 1 ? "this hot home" : `these ${toCheck.length} hot homes`
      : hotToCheck === 0
        ? toCheck.length === 1 ? "this home, whose comparable sales are weak," : `these ${toCheck.length} homes, whose comparable sales are weak,`
        : `these ${toCheck.length} homes (${hotToCheck} hot, ${weakToCheck} whose comparable sales are weak)`;
  const left = answer?.lookups ? Math.max(0, Math.min(answer.lookups.of - answer.lookups.used, answer.lookups.myShare - answer.lookups.mine)) : null;

  async function check() {
    if (!answer) return;
    setConfirming(false);
    setError(null);
    setBusy(`Looking at ${toCheck.length} home${toCheck.length === 1 ? "" : "s"} one by one: each one's own record and the homes sold right around it…`);
    const showing = answer;
    const asked = toCheck.map((h) => h.listing.id);
    try {
      const next = await post("/api/v1/deals/check", { ...showing.search, price: { min: showing.search.price[0], max: showing.search.price[1] }, ids: asked });
      // A press marks only the homes it asked about: one checked by an earlier press of the same search stays checked
      // (lib/finder/checked.ts), so it is neither shown as its first look again nor offered again.
      setAnswer(keepEarlierChecks(next, showing, asked));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  const mapHomes: MapHome[] = useMemo(
    () =>
      homes.map((h) => {
        const s = shownScreen(h);
        const heat = heatShown(s);
        return { id: h.listing.id, address: h.listing.address, lat: h.listing.lat, lng: h.listing.lng, price: h.listing.price, beds: h.listing.beds, baths: h.listing.baths, sqft: h.listing.sqft, listingType: h.listing.listingType, heat, profit: s.profit, standing: screenStanding(s, h.listing.price, searchTarget), maxOffer: s.maxOffer, offer: adviceFor(h, s), market: answer ? listingMarketOf(h, answer.asOf) : undefined, value: s.arv ? { point: s.arv.point, low: s.arv.low, careful: !!s.careful, confidence: s.arv.confidence.toLowerCase(), sales: s.arv.comps } : null, ...(heat === "check" ? { weak: screenLowWords(s.arv) } : {}), why: h.why };
      }),
    [homes, searchTarget, answer],
  );
  const count = (heat: Heat) => mapHomes.filter((h) => h.heat === heat).length;
  // The zip codes that were searched: a zip code that could not be (lookups used up, the service down) says so in its
  // own notice, and is never said to have "nothing for sale" (2026-11-30: a search that never ran read "0 homes").
  const searched = answer ? answer.areas.filter((a) => a.status === "ok").map((a) => a.zip) : [];
  const zipWords = (zips: string[]) => (zips.length > 1 ? `${zips.slice(0, -1).join(", ")} and ${zips[zips.length - 1]}` : zips[0] ?? "");

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900" data-finder-untested>
        <span className="font-semibold">A first look, not a verdict.</span> Each home is compared with real homes of its kind sold within a mile of it in the last year, in the zip codes you search (public records run about three months behind, and do not say what shape a home sold in), by a method not yet tested against real flips. No photos are read: the repair is the one you choose below, and the value is what homes like it sold for, as if the work brought it up to them. A full analysis may come out lower once its renovation plan is priced. A hot home is a home to look at, never a deal to make. Check it with a full analysis before you offer.
      </div>

      {!connected && (
        <div className="card p-4 text-sm text-ink-700" data-finder-off>
          Real sold prices are not connected on this site, so the deal finder cannot search.
        </div>
      )}

      <form onSubmit={search} className="card grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-6" data-finder-form>
        <div className="sm:col-span-2 lg:col-span-2">
          <label className="label" htmlFor="zips">Zip codes (up to 5)</label>
          <input id="zips" className="input" value={zips} onChange={(e) => setZips(e.target.value)} placeholder="98103, 98117" inputMode="numeric" />
        </div>
        <div>
          <label className="label" htmlFor="min">Price from</label>
          <input id="min" className="input" value={min} onChange={(e) => setMin(e.target.value)} inputMode="numeric" />
        </div>
        <div>
          <label className="label" htmlFor="max">Price to</label>
          <input id="max" className="input" value={max} onChange={(e) => setMax(e.target.value)} inputMode="numeric" />
        </div>
        <div>
          <label className="label" htmlFor="target">Profit you want</label>
          <input id="target" className="input" value={target} onChange={(e) => setTarget(e.target.value)} inputMode="numeric" />
        </div>
        <div>
          <label className="label" htmlFor="type">Kind of home</label>
          <select id="type" className="input" value={type} onChange={(e) => setType(e.target.value as HomeType)}>
            {TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
        <fieldset className="sm:col-span-2 lg:col-span-6">
          <legend className="label">How much repair you expect</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {REPAIRS.map((r) => (
              <label key={r.level} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm ${repair === r.level ? "border-ink-950 bg-ink-50" : "border-ink-200"}`}>
                <input type="radio" name="repair" value={r.level} checked={repair === r.level} onChange={() => setRepair(r.level)} className="mt-1" />
                <span>
                  <span className="font-medium">{r.label}</span>
                  <span className="block text-xs text-ink-500">{r.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-6">
          <button type="submit" className="btn-accent" disabled={Boolean(busy) || !connected}>
            Find deals
          </button>
          <span className="text-xs text-ink-500">A zip code and kind of home not searched today uses 2 or 3 sold-price lookups; the same again today uses none, whatever the prices, profit or repair. RenoFlip says what a search may cost before it runs.</span>
        </div>
      </form>

      {pending && (
        <div className="card space-y-3 p-4 text-sm" data-finder-search-confirm>
          <p>
            This search may use up to {pending.estimate.upTo} sold-price lookup{pending.estimate.upTo === 1 ? "" : "s"}
            {pending.estimate.zips.length > 1 ? ` (${pending.estimate.zips.map((z) => `${z.zip}: ${z.upTo}`).join(", ")})` : ""}
            {pending.estimate.lookups
              ? pending.estimate.lookups.admins
                ? `. In the last 31 days ${pending.estimate.lookups.used} of the admins' ${pending.estimate.lookups.of} testing lookups were used, ${pending.estimate.lookups.mine} by you; customers' lookups are counted apart`
                : `. In the last 31 days ${pending.estimate.lookups.used} of RenoFlip's ${pending.estimate.lookups.of} were used, ${pending.estimate.lookups.mine} of your ${pending.estimate.lookups.myShare} by you`
              : ""}
            . The same search again today will use none.
          </p>
          <div className="flex gap-2">
            <button type="button" className="btn-primary" onClick={() => run(pending.body)}>Search</button>
            <button type="button" className="btn-secondary" onClick={() => setPending(null)}>Cancel</button>
          </div>
        </div>
      )}

      {/* Before a first search: what the three presses are, where the homes will be listed. */}
      {connected && !answer && !pending && !busy && (
        <ol className="grid gap-3 rounded-[14px] border border-dashed border-ink-300 bg-white/60 p-5 text-sm sm:grid-cols-3" aria-label="How Find deals works" data-finder-first>
          {[
            { t: "Type your ZIP codes and your numbers", d: "The price range you buy in, the profit you want and how much repair you expect." },
            { t: "Press Find deals", d: "RenoFlip first says what the search may use, then looks through the homes for sale there." },
            { t: "Open the promising ones", d: "Hot homes come first, on a map and in a list, then the ones whose comparable sales to check. Full analysis on a home reads its photos and prices its work; it uses one full analysis (without a plan, your free one first)." },
          ].map((s, i) => (
            <li key={s.t} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink-950 text-xs font-bold text-white" aria-hidden>
                {i + 1}
              </span>
              <span>
                <span className="block font-bold text-ink-900">
                  <span className="sr-only">Step {i + 1}: </span>
                  {s.t}
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-ink-500">{s.d}</span>
              </span>
            </li>
          ))}
        </ol>
      )}

      {busy && <p className="text-sm text-ink-700" data-finder-busy>{busy}</p>}
      {error && <p className="text-sm text-red-700" data-finder-error>{error}</p>}

      {answer && (
        <section className="space-y-4" data-finder-results>
          {answer.areas.filter((a) => a.status !== "ok").map((a) => (
            <p key={a.zip} className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-finder-area-message>
              {a.message}
            </p>
          ))}

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="text-sm text-ink-700" data-finder-summary>
              {searched.length > 0 ? (
                <span className="font-medium text-ink-950">
                  {homes.length} home{homes.length === 1 ? "" : "s"} for sale between {money(answer.search.price[0])} and {money(answer.search.price[1])}
                </span>
              ) : (
                <span className="font-medium text-ink-950" data-finder-not-searched>
                  Nothing was searched this time.
                </span>
              )}
              {homes.length > 0 && ` · ${count("hot")} hot${count("check") > 0 ? ` · ${count("check")} to check the comps` : ""} · ${count("warm")} warm`}
              <span className="block text-xs text-ink-500" data-finder-rule>
                Hot: at least {money(answer.search.targetProfit)}{mine.share > 0 ? `, or ${Math.round(mine.share * 1000) / 10}% of what homes like it sold for where that is more (My numbers),` : ""} left at the asking price after a {answer.search.repair} repair and every cost of the deal, with {mine.saved ? "your numbers" : "typical numbers until you set your own in My numbers"}, on solid comparable sales: 5 or more homes like it sold within a mile in the last year, at prices close together. Check the comps: the same profit, but on weaker sales (fewer of them, or prices far apart), so it is worked from the low end of what they sold for; checking it looks again the way a full analysis does, wider where there are few sales. &quot;Full analysis&quot; opens a home in a new tab and runs the whole analysis, photos and all; it uses one full analysis: one of your plan&apos;s if you have one, else your free one, else a single analysis you bought. A home near the edge of a zip code is compared only with the zip codes searched: add the one next to it for a fuller look. The sales behind a value are listed when a home is checked.
              </span>
              {answer.inRange > homes.length && <span className="block text-xs text-ink-500">Showing the {homes.length.toLocaleString("en-US")} most promising of {answer.inRange.toLocaleString("en-US")}.</span>}
              <span className="block text-xs text-ink-500">
                {answer.areas.filter((a) => a.status === "ok").map((a) => `${a.zip}: ${a.listings.found} for sale${a.listings.sampled ? " (more were for sale than RenoFlip reads at once: these are a part)" : ""}, ${a.sales.usable} sold in the last year${a.sales.sampled ? " (more sold than RenoFlip reads at once: a part)" : ""}${a.sales.newestSale ? `, newest sale ${day(a.sales.newestSale)}` : ""}`).join(" · ")}
              </span>
              {answer.lookups && (
                <span className="block text-xs text-ink-500" data-finder-lookups>
                  {answer.lookups.admins
                    ? `Admins' testing lookups in the last 31 days: ${answer.lookups.used} of ${answer.lookups.of} used; yours: ${answer.lookups.mine}. Customers' lookups are counted apart.`
                    : `Sold-price lookups in the last 31 days: ${answer.lookups.used} of ${answer.lookups.of} used; yours: ${answer.lookups.mine} of ${answer.lookups.myShare}.`}
                </span>
              )}
            </div>
            {toCheck.length > 0 && !confirming && (
              <button type="button" className="btn-secondary" onClick={() => setConfirming(true)} disabled={Boolean(busy)} data-finder-check>
                {checkLabel}
              </button>
            )}
          </div>

          {answer.notFound && answer.notFound.length > 0 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-finder-not-found>
              {answer.notFound.length === 1 ? "One of the homes you chose is" : `${answer.notFound.length} of the homes you chose are`} no longer in the search as it was kept today. Search again first.
            </p>
          )}

          {confirming && (
            <div className="card space-y-3 p-4 text-sm" data-finder-confirm>
              <p>
                RenoFlip will look at {checkWhat} one by one: each one&apos;s own public record and the homes sold right around it, searching wider where too few sold nearby, as a full analysis does. That uses about 2 lookups a home, up to 5, so about {toCheck.length * 2} to {toCheck.length * 5}
                {left !== null ? `, of the ${left} you have left` : ""}. It works from the search as it was kept, and does not read photos.
              </p>
              <div className="flex gap-2">
                <button type="button" className="btn-primary" onClick={check}>Check them</button>
                <button type="button" className="btn-secondary" onClick={() => setConfirming(false)}>Cancel</button>
              </div>
            </div>
          )}

          {/* Homes for sale, but none that makes the target at the asking price (hot) or may on weak sales (check the comps):
              said plainly, before the list (the owner, 2026-11-30: "say … there is nothing at this time for sale that
              would give you opportunity to make money"). */}
          {homes.length > 0 && count("hot") === 0 && count("check") === 0 && (
            <p className="rounded-lg border border-ink-200 bg-white p-3 text-sm text-ink-700" data-finder-no-deal>
              {count("warm") + count("cold") > 0 ? (
                <>
                  <span className="font-medium text-ink-950">Nothing for sale here right now would make you money at your target.</span>{" "}
                  {count("warm") + count("cold") === 1 ? "The one home RenoFlip could value" : `None of the ${(count("warm") + count("cold")).toLocaleString("en-US")} homes RenoFlip could value`} between {money(answer.search.price[0])} and {money(answer.search.price[1])}{" "}
                  {count("warm") + count("cold") === 1 ? "does not make" : "make"} your target at the asking price
                  {count("warm") > 0 ? ` (${count("warm").toLocaleString("en-US")} ${count("warm") === 1 ? "makes" : "make"} some profit, short of it)` : ""}
                  {count("unknown") > 0 ? `; ${count("unknown").toLocaleString("en-US")} could not be valued from the sales nearby` : ""}.
                </>
              ) : (
                <>
                  <span className="font-medium text-ink-950">RenoFlip could not value {homes.length === 1 ? "this home" : `any of these ${homes.length.toLocaleString("en-US")} homes`} from the sales nearby,</span> so it cannot say whether {homes.length === 1 ? "it" : "any"} would make you money.
                </>
              )}{" "}
              New homes come up for sale every week: search again in a few days, or try a wider price range{count("warm") + count("cold") > 0 ? ", a lower target" : ""} or the zip codes next to {searched.length > 1 ? "these" : "this one"}.
            </p>
          )}

          {homes.length > 0 && <DealMap homes={mapHomes} selected={selected} pick={pick} onSelect={setSelected} looks={looks} repair={answer.search.repair} />}

          {homes.length > 0 ? (
            <>
              {/* Wide screens: a table. */}
              <div className="card hidden overflow-x-auto md:block">
                <table className="w-full text-sm" data-finder-list>
                  <thead className="bg-ink-50 text-left text-xs uppercase tracking-wide text-ink-500">
                    <tr>
                      <th className="px-3 py-2"> </th>
                      <th className="px-3 py-2">Home</th>
                      <th className="px-3 py-2 text-right">Asking</th>
                      <th className="px-3 py-2 text-right">Similar homes sold for <EstMark className="normal-case" /></th>
                      <th className="px-3 py-2 text-right">Repair</th>
                      <th className="px-3 py-2 text-right">Profit at asking <EstMark className="normal-case" /></th>
                      <th className="px-3 py-2 text-right">Most to pay <EstMark className="normal-case" /></th>
                      <th className="px-3 py-2"> </th>
                    </tr>
                  </thead>
                  <tbody>
                    {homes.map((h) => {
                      const s = shownScreen(h);
                      const l = h.listing;
                      const standing = screenStanding(s, l.price, searchTarget);
                      const heat = heatShown(s);
                      return (
                        <tr key={l.id} className={`border-t border-ink-100 align-top ${selected === l.id ? "bg-ink-50" : ""}`} data-finder-home={heat} onClick={() => choose(l.id)}>
                          <td className="px-3 py-2">
                            <HeatBadge heat={heat} />
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-medium">{l.address}</div>
                            <HomeFacts home={h} />
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{money(l.price)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {s.arv ? (
                              <>
                                {money(s.arv.point)}
                                <div className="text-xs text-ink-500">{s.arv.confidence.toLowerCase()} confidence · {s.arv.comps} sale{s.arv.comps === 1 ? "" : "s"}</div>
                                {s.careful && <div className="text-xs font-semibold text-thin" data-finder-careful>worked from the low end, {money(s.arv.low)}</div>}
                              </>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{s.arv ? money(s.rehab.likely) : "—"}</td>
                          <td className={`px-3 py-2 text-right font-semibold tabular-nums ${profitTone(standing)}`} data-finder-profit data-standing={standing ?? undefined}>
                            {s.profit !== null ? money(s.profit) : "—"}
                            {standing && (
                              <div className="mt-1">
                                <StandingChip standing={standing} />
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            <span data-finder-offer>{s.maxOffer !== null ? offerWords(s.maxOffer) : "—"}</span>
                            <OpenAt advice={adviceFor(h, s)} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-xs">
                            <HomeLinks home={h} repair={answer.search.repair} attr="data-finder-analyze" sources={sourcesCheck} asOf={answer.asOf} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {/* Phones: a card for each home. */}
              <ul className="space-y-3 md:hidden" data-finder-cards>
                {homes.map((h) => {
                  const s = shownScreen(h);
                  const l = h.listing;
                  const standing = screenStanding(s, l.price, searchTarget);
                  const heat = heatShown(s);
                  return (
                    <li key={l.id} className={`card p-4 text-sm ${selected === l.id ? "ring-2 ring-ink-950" : ""}`} data-finder-card={heat} onClick={() => choose(l.id)}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-medium">{l.address}</div>
                          <HomeFacts home={h} inCard />
                        </div>
                        <HeatBadge heat={heat} />
                      </div>
                      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
                        <CardFigure label="Asking" value={money(l.price)} />
                        <CardFigure label="Similar homes sold for" est value={s.arv ? money(s.arv.point) : "—"} note={s.arv ? `${s.arv.confidence.toLowerCase()} confidence · ${s.arv.comps} sale${s.arv.comps === 1 ? "" : "s"}` : undefined} careful={s.careful && s.arv ? `worked from the low end, ${money(s.arv.low)}` : undefined} />
                        <CardFigure label="Repair" value={s.arv ? money(s.rehab.likely) : "—"} />
                        <CardFigure label="Profit at asking" est value={s.profit !== null ? money(s.profit) : "—"} tone={profitTone(standing)} chip={standing} />
                        <CardFigure label="Most to pay" est value={s.maxOffer !== null ? offerWords(s.maxOffer) : "—"} />
                      </dl>
                      <OpenAt advice={adviceFor(h, s)} inCard />
                      <div className="mt-3 text-xs">
                        <HomeLinks home={h} repair={answer.search.repair} attr="data-finder-card-analyze" sources={sourcesCheck} asOf={answer.asOf} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            answer.connected &&
            searched.length > 0 && (
              <p className="rounded-lg border border-ink-200 bg-white p-3 text-sm text-ink-700" data-finder-empty>
                <span className="font-medium text-ink-950">Nothing for sale right now in {zipWords(searched)} between {money(answer.search.price[0])} and {money(answer.search.price[1])},</span> so no deal to make money on here today. New homes come up for sale every week: search again in a few days, or try a wider price range or the zip codes next to {searched.length > 1 ? "these" : "this one"}.
              </p>
            )
          )}
        </section>
      )}
    </div>
  );
}

/** The colour of a home's profit: the one rule (lib/engine/deal-line.ts). Green only where the target is reached and
 *  the downside still leaves a profit; a hot pin that loses on the downside is amber here, as in its full analysis. */
const profitTone = (standing: Standing | null) => (standing ? TONE[toneOf(standing)].text : "");

/** The most to pay as every screen shows the offer: whole dollars, rounded down; none below zero. */
const offerWords = (maxOffer: number) => (maxOffer < 0 ? "None" : money(wholeOffer(maxOffer)));

function HeatBadge({ heat }: { heat: Heat }) {
  return <span className={`inline-block shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${HEAT_STYLE[heat] ?? HEAT_STYLE.unknown}`}>{HEAT_WORDS[heat] ?? HEAT_WORDS.unknown}</span>;
}

/** A home's rooms, size, year and days listed; why it could not be valued; and what its closer look was against. */
function HomeFacts({ home: h, inCard = false }: { home: FoundHome; inCard?: boolean }) {
  const l = h.listing;
  return (
    <>
      <div className="text-xs text-ink-500">
        {[l.beds !== null ? `${l.beds} bd` : null, l.baths !== null ? `${l.baths} ba` : null, l.sqft !== null ? `${l.sqft.toLocaleString("en-US")} sqft` : null, l.yearBuilt ? `built ${l.yearBuilt}` : null, l.daysOnMarket !== null ? `${l.daysOnMarket} days listed` : null].filter(Boolean).join(" · ")}
        {l.listingType && l.listingType !== "Standard" ? <span className="font-medium text-ink-700"> · {l.listingType}</span> : null}
      </div>
      {h.why && <div className="text-xs text-ink-500">{h.why}</div>}
      <WeakComps home={h} inCard={inCard} />
      {h.checked && (
        <div className="mt-1 text-xs" {...{ [inCard ? "data-finder-card-checked" : "data-finder-checked"]: h.checked.status }}>
          {h.checked.status === "ok" && h.checked.source ? <CheckedLine checked={h.checked} /> : h.checked.message}
        </div>
      )}
    </>
  );
}

/**
 * A home whose target is reached only on weak comparable sales (lib/engine/heat.ts "check"): why they are weak, and
 * what to do. Before a closer look, the closer look; after one, the sales themselves (listed under it).
 */
function WeakComps({ home: h, inCard }: { home: FoundHome; inCard: boolean }) {
  const s = shownScreen(h);
  if (heatShown(s) !== "check") return null;
  const words = screenLowWords(s.arv);
  const checked = h.checked?.status === "ok";
  return (
    <div className="mt-1 text-xs font-semibold text-thin" {...{ [inCard ? "data-finder-card-weak" : "data-finder-weak"]: checked ? "checked" : "first-look" }}>
      Check the comps: {words.length ? words.join(", ") : "the comparable sales are weak"}.{" "}
      {checked ? "Look at the sales below before you offer." : "Checking it looks again the way a full analysis does, wider where there are few sales."}
    </div>
  );
}

function HomeLinks({ home: h, repair, attr, sources = false, asOf }: { home: FoundHome; repair: DealSearch["repair"]; attr: "data-finder-analyze" | "data-finder-card-analyze"; sources?: boolean; /** The search's day: its market goes with the link. */ asOf: string }) {
  const l = h.listing;
  return (
    <>
      <a href={zillowHref(l.address)} target="_blank" rel="noreferrer noopener" className="underline" onClick={(e) => e.stopPropagation()}>
        Zillow
      </a>
      {/* A new tab, so that the search stays where it is. The click leaves the note that starts the analysis there (lib/finder/hand-off.ts). */}
      <a
        href={analyzeHref({ address: l.address, price: l.price, beds: l.beds, baths: l.baths, sqft: l.sqft }, repair, listingMarketOf(h, asOf))}
        target="_blank"
        rel="noopener"
        className="ml-3 font-medium underline"
        onClick={(e) => {
          e.stopPropagation();
          noteFullAnalysis(browserNotes(), l.address, Date.now());
        }}
        // The middle button opens a tab too; a right click (which some browsers also report here) leaves no note.
        onAuxClick={(e) => {
          if (e.button === 1) noteFullAnalysis(browserNotes(), l.address, Date.now());
        }}
        {...{ [attr]: "" }}
      >
        Full analysis
      </a>
      {/* Admins only: which listing sites RenoFlip's server can read this home from (Admin → Listing sources). */}
      {sources ? (
        <a href={sourcesHref(l)} target="_blank" rel="noopener" className="ml-3 text-ink-500 underline" onClick={(e) => e.stopPropagation()} data-finder-sources>
          Sources
        </a>
      ) : null}
    </>
  );
}

/** Admin → Listing sources, filled in with this home: its address, asking price and MLS number (RentCast's listing record). */
function sourcesHref(l: FoundHome["listing"]): string {
  const params = new URLSearchParams({ address: l.address, price: String(Math.round(l.price)) });
  if (l.mlsNumber) params.set("mls", l.mlsNumber);
  return `/app/admin/sources?${params.toString()}`;
}

function CardFigure({ label, value, note, careful, tone = "", chip, est = false }: { label: string; value: string; note?: string; /** Weak comparable sales: the first look is worked from the low end, said as on the table's row. */ careful?: string; tone?: string; chip?: Standing | null; /** Rests on the value estimated from real sold prices. */ est?: boolean }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-ink-500">
        {label}
        {est && <EstMark className="ml-1 normal-case" />}
      </dt>
      <dd className={`font-medium tabular-nums ${tone}`}>
        {value}
        {chip && <StandingChip standing={chip} className="ml-2 align-middle" />}
        {note && <span className="block text-[11px] font-normal text-ink-500">{note}</span>}
        {careful && <span className="block text-[11px] font-semibold text-thin" data-finder-card-careful>{careful}</span>}
      </dd>
    </div>
  );
}

/** What a closer look was against, as an analysis would say it: the record, how far and how far back the sales were read, whether they were a part, when; and the sales the value was drawn from. */
function CheckedLine({ checked }: { checked: NonNullable<FoundHome["checked"]> }) {
  const search = checked.source!.search;
  const comps = checked.screen?.comps ?? [];
  return (
    <>
      Checked: its own public record, and {search.usable} home{search.usable === 1 ? "" : "s"} sold within {search.radiusMiles} mile{search.radiusMiles === 1 ? "" : "s"} in the last {search.months} months, read {day(search.readAt)}.
      {search.sampled ? " More had sold than RenoFlip reads at once: these are a part." : ""}
      {search.stoppedEarly ? " The search could not be taken wider this time." : ""}
      {comps.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-ink-700 underline">The {comps.length} sale{comps.length === 1 ? "" : "s"} the value was drawn from</summary>
          <ul className="mt-1 space-y-0.5 text-ink-600" data-finder-comps>
            {comps.map((c, i) => (
              <li key={i}>
                {c.address ?? "Address not on record"}: {money(c.price)} on {day(c.saleDate)}, {c.distanceMiles} mi away
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
