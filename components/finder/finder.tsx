"use client";

import { EstMark } from "@/components/ui/demo";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { RepairLevel } from "@/lib/engine/screen";
import { HEAT_RANK, heatShown, screenLowWords, type Heat } from "@/lib/engine/heat";
import type { DealSearch, DealSearchAnswer, DealSearchEstimate, FoundHome, HomeType } from "@/lib/data/deal-finder";
import { parseMoney } from "@/lib/finder/money";
import { typedZips } from "@/lib/finder/zips";
import { browserNotes, noteFullAnalysis } from "@/lib/finder/hand-off";
import { keepEarlierChecks } from "@/lib/finder/checked";
import { byShownPromise, readAtOf, shownScreen } from "@/lib/finder/compare";
import { SETUP_NAME_MAX, cleanName, defaultSetups, listAgainstTyped, readSetup, sameSearch, type FinderSetup, type FinderSetups } from "@/lib/finder/setups";
import { homePicture, type CoverByAddress } from "@/lib/finder/home-picture";
import { DealMap, type MapLooks } from "./deal-map";
import { CompareSetups } from "./compare";
import { HEAT_WORDS, adviceFor, analyzeHref, listingMarketOf, money, readWhen, zillowHref, type MapHome } from "./shared";
import { OpenAt } from "./open-at";
import { ListedBy } from "./listed-by";
import { HereLine } from "@/components/report/neighborhood";
import type { ZipGate } from "@/lib/billing/zip-gate";
import { untilWords } from "@/lib/billing/zip-pass";

import { HomePicture } from "./home-picture";
import { StandingChip, TONE } from "@/components/ui/tone";
import { Icon } from "@/components/ui/icon";
import { screenStanding, toneOf, wholeOffer, type Standing } from "@/lib/engine/deal-line";

type Answer = DealSearchAnswer & { untested: true; search: DealSearch };

/** A search (or a closer look) stopped at the ZIP codes' door (lib/billing/zip-gate.ts): what each ZIP code needs. */
type ZipNeeds = Extract<ZipGate, { ok: false }>;
class ZipGateStop extends Error {
  constructor(readonly gate: ZipNeeds) {
    super(gate.title);
  }
}
/** What the page knows of the person's ZIP codes before any search (lib/billing/zip-gate.ts zipStanding). */
export interface ZipAccess {
  open: { zip: string; until: string }[];
  freeLeft: boolean;
  priceCents: number;
  days: number;
  /** Homes that may be checked closer in each open ZIP code (Check homes). */
  checks: number;
  /** On the monthly plan: the ZIP codes it still includes this billing month, of how many. Null: no plan. */
  plan: { left: number; of: number } | null;
}
const centsWords = (cents: number) => (cents % 100 === 0 ? `$${(cents / 100).toLocaleString("en-US")}` : `$${(cents / 100).toFixed(2)}`);


const MAX_CHECK = 5;
/** Cards drawn at once; "Show more" draws the next ones (a search can find hundreds; the map has them all). */
const PAGE = 24;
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
/** The heat counts beside the heading, in the badges' own colours. */
const COUNT_STYLE: Partial<Record<Heat, string>> = { hot: "text-orange-700", check: "text-thin" };

const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** A setup as the form holds it (lib/finder/setups.ts): the money as it is typed ("250k"), read when it is searched. */
interface SetupForm {
  name: string;
  min: string;
  max: string;
  target: string;
  repair: RepairLevel;
  type: HomeType;
}
const formOf = (s: FinderSetup): SetupForm => ({ name: s.name, min: String(s.price[0]), max: String(s.price[1]), target: String(s.targetProfit), repair: s.repair, type: s.propertyType });
/** A search as the form sends it, as the search an answer names. */
const asSearch = (body: Record<string, unknown>): DealSearch => {
  const price = body.price as { min: number; max: number };
  return { zips: body.zips as string[], price: [price.min, price.max], targetProfit: body.targetProfit as number, repair: body.repair as RepairLevel, propertyType: body.propertyType as HomeType };
};
/** A search as the form sends it, as one setup of a comparison (POST /api/v1/deals/compare). */
const asSetup = (body: Record<string, unknown>) => ({ price: body.price, targetProfit: body.targetProfit, repair: body.repair, propertyType: body.propertyType });

/** Is the window at least this wide? False on the server and before the page has run in the browser. */
function useMinWidth(px: number): boolean {
  const query = `(min-width: ${px}px)`;
  const subscribe = useCallback(
    (done: () => void) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", done);
      return () => m.removeEventListener("change", done);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

/**
 * Find deals (the design concept's "Browse by ZIP", 2026-12-01): a short form, then the homes for sale as photo cards,
 * the most promising first, beside the map (on a phone, the cards first and the map on a press). A list view keeps the
 * table. What a first look is, and how hot is worked out, is one line under the heading and the rest behind its "i".
 *
 * `startZips`: zip codes handed over in the page's link (lib/finder/start.ts, Home's Browse by ZIP): they fill in the
 * field and the Find deals button takes the focus; nothing is searched until the person searches. `target`: the
 * person's own (My numbers): the profit field starts on its dollars, and where they also hold a share of the resale, a
 * home is held to the greater (the rule under the results says so). `covers`: the photos of homes the person has saved
 * (lib/finder/home-picture.ts), for the cards of the same homes.
 *
 * Three setups (2026-12-02, lib/finder/setups.ts): the numbers of the form are one of three sets the person keeps, each
 * with its own list of homes; the ZIP codes are the same for the three. Moving between them searches nothing (a list
 * already worked out is shown as it was); "Compare" works out the ones still missing in one request and shows the three
 * side by side (components/finder/compare.tsx). `saved`: the setups as the account keeps them. Once a person has
 * changed a setup, its profit wanted is the setup's own: it no longer follows My numbers.
 *
 * A question a search has to put to the person (what it may cost, a ZIP code that is not open) is put only while its
 * own setup is still showing: moved to another one meanwhile, it is dropped, and nothing was spent or taken (the
 * review of 2026-12-02: the box of one setup's search could come up under another setup).
 */
export function Finder({
  connected,
  looks,
  startZips = "",
  target: mine = { dollars: 60_000, share: 0, saved: false },
  sourcesCheck = false,
  covers = [],
  zipAccess = null,
  adminBuy = false,
  saved = null,
}: {
  connected: boolean;
  looks: MapLooks | null;
  startZips?: string;
  target?: { dollars: number; share: number; saved: boolean };
  /** An admin: each home gets a "Sources" link to Admin → Listing sources. */
  sourcesCheck?: boolean;
  covers?: CoverByAddress[];
  /** Where ZIP codes are on sale to this person: the ones open to them, and whether their free one is left. Null: no door. */
  zipAccess?: ZipAccess | null;
  /** An admin, with payments set up: a way to try the ZIP-code purchase (they have no door of their own). */
  adminBuy?: boolean;
  /** The person's three setups as their account keeps them (lib/finder/setups-store.ts). Null: the starting ones. */
  saved?: FinderSetups | null;
}) {
  // The three setups: as the account keeps them, or the starting ones (the form as it always began, on the person's target).
  const [start] = useState<FinderSetups>(() => saved ?? defaultSetups(mine.dollars));
  // ZIP codes handed over in the page's link stand over the ones last typed.
  const [zips, setZips] = useState(startZips || start.zips.join(", "));
  const [setups, setSetups] = useState<SetupForm[]>(() => start.setups.map(formOf));
  const [active, setActive] = useState(start.active);
  const { min, max, target, repair, type } = setups[active];
  const edit = (patch: Partial<SetupForm>) => setSetups((all) => all.map((s, slot) => (slot === active ? { ...s, ...patch } : s)));
  const setMin = (v: string) => edit({ min: v });
  const setMax = (v: string) => edit({ max: v });
  const setTarget = (v: string) => edit({ target: v });
  const setRepair = (v: RepairLevel) => edit({ repair: v });
  const setType = (v: HomeType) => edit({ type: v });
  /** The three setups side by side, in place of one setup's list. */
  const [comparing, setComparing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  /** After a reload, where the lists could not be brought back for nothing: why, and what to press (RF-05). */
  const [restoreNote, setRestoreNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Each setup's own list of homes, as its last search (or the comparison) answered. */
  const [answers, setAnswers] = useState<(Answer | null)[]>(() => start.setups.map(() => null));
  const answer = answers[active];
  const putAnswer = (slot: number, next: Answer | null) => setAnswers((all) => all.map((a, i) => (i === slot ? next : a)));
  // The setup showing, for a search that answers after the person has moved to another one.
  const activeNow = useRef(active);
  useEffect(() => {
    activeNow.current = active;
  }, [active]);
  // Counted up by every search, comparison and move to another setup: what was asked before the last of them may still
  // fill in its own setup's list, but puts no question to the person and does not change what is showing.
  const turn = useRef(0);
  const [selected, setSelected] = useState<string | null>(null);
  // Counted up each time a home is chosen in the list, the same one again too: the map opens its card again.
  const [pick, setPick] = useState(0);
  /** The homes a closer look is about to be asked for, waiting for the person's yes: all the promising ones, or one card's. */
  const [asking, setAsking] = useState<{ ids: string[]; card: string | null; /** The ZIP codes of the list it is asked about. */ zips: string[] } | null>(null);
  /** The homes a closer look is being made of right now. */
  const [checking, setChecking] = useState<string[]>([]);
  /** A search that may cost lookups, waiting for the person's yes: what it is, and what it may cost. */
  const [pending, setPending] = useState<{ estimate: DealSearchEstimate; /** The ZIP codes it is asked for, and for which of the two: a search, or the three side by side. */ zips: string[]; what: "search" | "compare"; go: () => void } | null>(null);
  /** A search stopped at the ZIP codes' door, waiting for the person: their free ZIP code, or a purchase. */
  const [gate, setGate] = useState<{ body: Record<string, unknown>; needs: ZipNeeds; slot: number } | null>(null);
  // A question stands only under its own ZIP codes (the review of 2026-12-03: the cost question, the door's box or the
  // closer look's yes for one ZIP code stayed up while another was typed, and its button then acted on the first). So:
  //   - the moment the field holds anything but exactly the ZIP codes a waiting question is for (another set, or a
  //     code half typed), the question is dropped, as the field changes; nothing was spent or taken;
  //   - a question that arrives later (an estimate, a closer look stopped at the door) is put only if the field, as it
  //     is THEN, holds exactly its ZIP codes: `zipsNow` is the field as it stands, never the one a request began with.
  const zipsNow = useRef(zips);
  const putZips = (text: string) => {
    zipsNow.current = text;
    setZips(text);
  };
  const fieldHolds = (set: readonly string[], text: string = zipsNow.current) => listAgainstTyped(set, typedZips(text, 5)) === "same";
  /** The ZIP codes' field as the person types in it. */
  const typeZips = (text: string) => {
    putZips(text);
    const lost = (set: readonly string[]) => !fieldHolds(set, text);
    const dropCost = pending !== null && lost(pending.zips);
    const dropDoor = gate !== null && lost((gate.body.zips as string[] | undefined) ?? []);
    if (dropCost) setPending(null);
    if (dropDoor) setGate(null);
    if (asking !== null && lost(asking.zips)) setAsking(null);
    // What was asked before answers into nothing: no question of it is put later.
    if (dropCost || dropDoor) turn.current += 1;
  };
  /** What a search or a comparison may cost, asked before it runs: put only while the field holds exactly its ZIP codes. */
  const putCost = (q: { estimate: DealSearchEstimate; zips: string[]; what: "search" | "compare"; go: () => void }) => {
    if (fieldHolds(q.zips)) setPending(q);
  };
  /** The ZIP codes open to the person, as the page was given them and as each answer since has said. */
  const [openZips, setOpenZips] = useState<{ zip: string; until: string }[]>(zipAccess?.open ?? []);
  const [freeLeft, setFreeLeft] = useState(zipAccess?.freeLeft ?? false);
  /** The plan's included ZIP codes left this billing month: as the page was given them, then as each answer of the server says. */
  const [planLeft, setPlanLeft] = useState(zipAccess?.plan?.left ?? 0);
  /** Where each ZIP code's checked homes stand, as the last closer look said. */
  const [checksStand, setChecksStand] = useState<{ zip: string; used: number; of: number }[]>([]);
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(null);
    };
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);
  const noteOpen = (zipsOpen: { zip: string; until: string }[] | undefined, usedFree: boolean) => {
    if (zipsOpen) setOpenZips((had) => [...had.filter((h) => !zipsOpen.some((z) => z.zip === h.zip)), ...zipsOpen]);
    if (usedFree) setFreeLeft(false);
  };
  const [view, setView] = useState<"cards" | "list">("cards");
  const [shown, setShown] = useState(PAGE);
  // A phone (or a narrow window): the map waits under the cards until it is asked for.
  const [mapOpen, setMapOpen] = useState(false);
  const wide = useMinWidth(1024);
  const tableFits = useMinWidth(768);
  const findButton = useRef<HTMLButtonElement>(null);
  const mapBox = useRef<HTMLDivElement>(null);

  // Arrived from Home's Browse by ZIP with the codes filled in: the button that searches is next, and nothing more.
  useEffect(() => {
    if (startZips && connected) findButton.current?.focus({ preventScroll: true });
  }, [startZips, connected]);

  async function post<T = Answer>(path: string, body: unknown): Promise<T> {
    const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => null)) as (T & { error?: string; zipGate?: ZipGate }) | null;
    // A ZIP code that is not open to the person (402): nothing was searched or charged; the box under the form says what it needs.
    if (res.status === 402 && json?.zipGate && json.zipGate.gated && !json.zipGate.ok) throw new ZipGateStop(json.zipGate);
    if (!res.ok || !json) throw new Error(json?.error ?? `${res.status} ${res.statusText}`);
    return json;
  }

  /** A setup of the form (the one showing, unless another is named) as a search, or a sentence saying what is wrong with it. */
  function searchFromForm(slot: number = active): Record<string, unknown> | string {
    const form = setups[slot];
    // The ZIP codes are read as Home's box reads them (lib/finder/zips.ts): typed in a row as a phone's number pad
    // leaves them ("9810398117"), or as ZIP+4, they are the codes they are.
    const typed = typedZips(zips, 5);
    const list = typed.zips;
    if (list.length === 0 && typed.bad.length === 0) return "Type one or more zip codes, like 98103, 98117.";
    if (typed.bad.length > 0) return "A zip code is five digits.";
    if (typed.more > 0) return "Search at most 5 zip codes at a time.";
    const [low, high, wanted] = [parseMoney(form.min), parseMoney(form.max), parseMoney(form.target)];
    if (low === null || high === null) return "Type the prices as numbers, like 250000 or 250k.";
    if (low > high) return "The lowest price is above the highest.";
    if (wanted === null) return "Type the profit you want as a number, like 60000 or 60k.";
    if (wanted < 1_000) return "The profit you want must be at least $1,000.";
    return { zips: list, price: { min: low, max: high }, targetProfit: wanted, repair: form.repair, propertyType: form.type };
  }

  /**
   * Stopped at the ZIP codes' door: its box is shown, and its answer says what the plan has left this billing month. The
   * box is put only while the field holds exactly the ZIP codes it is for: the field has moved on meanwhile (a closer
   * look was in flight, an answer came late) and nothing is asked; nothing was taken or charged to get here.
   */
  const stopAtGate = (body: Record<string, unknown>, needs: ZipNeeds, slot: number) => {
    if (needs.plan) setPlanLeft(needs.plan.left);
    if (!fieldHolds((body.zips as string[] | undefined) ?? [])) return;
    setGate({ body, needs, slot });
  };

  /** A search of one setup: its answer is that setup's list, whichever setup is showing when it comes. */
  async function run(body: Record<string, unknown>, slot: number) {
    const mine = ++turn.current;
    setPending(null);
    const list = body.zips as string[];
    setBusy(`Searching ${list.join(", ")}: reading the homes for sale and the homes sold there in the last year…`);
    try {
      const found = await post<Answer & { zipsOpen?: { zip: string; until: string }[]; freeZipReturned?: boolean; zipsReturned?: string[]; zipPlan?: { left: number; of: number } }>("/api/v1/deals/find", body);
      putAnswer(slot, found);
      // A free ZIP code taken for a search that read nothing was given back (lib/api/deals.ts): it is still theirs.
      noteOpen(found.zipsOpen, typeof body.freeZip === "string" && !found.freeZipReturned);
      // What the plan still includes, as the server counts it after this search.
      if (found.zipPlan) setPlanLeft(found.zipPlan.left);
      if (found.zipsReturned?.length) setError(`That search could not read the homes of ${found.zipsReturned.join(", ")}, so ${found.freeZipReturned && found.zipsReturned.length === 1 ? "your free ZIP code was not used" : "what you had for it was not used"}. Try again in a little while.`);
      if (activeNow.current === slot) {
        setSelected(null);
        setShown(PAGE);
      }
    } catch (err) {
      if (!(err instanceof ZipGateStop)) setError(err instanceof Error ? err.message : String(err));
      else if (turn.current === mine) stopAtGate(body, err.gate, slot);
    } finally {
      setBusy(null);
    }
  }

  /** First what the search may cost (asking nothing); a search that costs nothing runs at once, any other waits for a yes. */
  async function search(e: React.FormEvent) {
    e.preventDefault();
    // While the three are side by side there is no one setup to search (Enter in the ZIP codes' field): they are compared.
    if (comparing) return compare();
    // What an earlier search left waiting goes first, whatever this one turns out to be.
    setError(null);
    setAsking(null);
    setPending(null);
    setGate(null);
    const body = searchFromForm();
    if (typeof body === "string") {
      setError(body);
      return;
    }
    setComparing(false);
    return searchWith(body, active);
  }

  async function searchWith(body: Record<string, unknown>, slot: number) {
    const mine = ++turn.current;
    setRestoreNote(null);
    setError(null);
    setAsking(null);
    setPending(null);
    setGate(null);
    setBusy("Working out what this search may cost…");
    try {
      const { estimate } = await post<{ estimate: DealSearchEstimate }>("/api/v1/deals/find", { ...body, estimate: true });
      setBusy(null);
      if (estimate.upTo === 0) return run(body, slot);
      // The person has moved to another setup meanwhile: the question is not put under it. Nothing was spent.
      if (turn.current !== mine) return;
      putCost({ estimate, zips: body.zips as string[], what: "search", go: () => void run(body, slot) });
    } catch (err) {
      setBusy(null);
      if (!(err instanceof ZipGateStop)) setError(err instanceof Error ? err.message : String(err));
      else if (turn.current === mine) stopAtGate(body, err.gate, slot);
    }
  }

  /** Another setup (or back from the comparison): its own list is shown as it was. Nothing is asked. */
  const show = (slot: number) => {
    turn.current += 1;
    setRestoreNote(null);
    setRenaming(false);
    setComparing(false);
    setAsking(null);
    setPending(null);
    setGate(null);
    if (slot === active) return;
    setActive(slot);
    setError(null);
    setSelected(null);
    setShown(PAGE);
  };

  /**
   * A setup's list is the one its numbers and the ZIP codes typed would give, with every ZIP code read: nothing to work
   * out again. A list with a ZIP code that could not be read (the lookups used up, the service down, out of time) is
   * worked out again by the next comparison, never left saying "search again" for good (the review of 2026-12-02).
   */
  const upToDate = (slot: number, body: Record<string, unknown>) => {
    const had = answers[slot];
    return had !== null && had.connected && had.areas.length > 0 && had.areas.every((a) => a.status === "ok") && sameSearch(had.search, asSearch(body));
  };

  /**
   * The three setups side by side. The ones whose list is not the one their numbers would give are worked out first, in
   * one request (POST /api/v1/deals/compare: the ZIP codes are read once for all of them); what that may cost is said
   * first, and a comparison that costs lookups waits for a yes. With nothing to work out, nothing is asked.
   */
  async function compare() {
    const asked = ++turn.current;
    setRestoreNote(null);
    setError(null);
    setAsking(null);
    setPending(null);
    setGate(null);
    setRenaming(false);
    const bodies = setups.map((_, slot) => searchFromForm(slot));
    const wrong = bodies.findIndex((b) => typeof b === "string");
    if (wrong >= 0) {
      // What is wrong with the ZIP codes is everyone's; anything else is that setup's.
      const zipsWrong = typeof searchFromForm(active) === "string" && /zip/i.test(String(bodies[wrong]));
      setError(zipsWrong ? String(bodies[wrong]) : `${cleanName(setups[wrong].name, wrong)}: ${bodies[wrong]}`);
      return;
    }
    const all = bodies as Record<string, unknown>[];
    const need = all.map((_, slot) => slot).filter((slot) => !upToDate(slot, all[slot]));
    if (need.length === 0) {
      setComparing(true);
      return;
    }
    const body = { zips: all[0].zips, setups: need.map((slot) => asSetup(all[slot])) };
    const go = async () => {
      const mine = ++turn.current;
      setPending(null);
      setBusy(`Comparing your setups in ${(all[0].zips as string[]).join(", ")}: the homes for sale and the homes sold there are read once for all of them…`);
      try {
        const got = await post<{ answers: Answer[]; zipsOpen?: { zip: string; until: string }[] }>("/api/v1/deals/compare", body);
        setAnswers((had) => had.map((a, slot) => (need.includes(slot) ? got.answers[need.indexOf(slot)] ?? a : a)));
        noteOpen(got.zipsOpen, false);
        // The lists are filled in whatever is showing; the three side by side only if the person has not moved on.
        if (turn.current !== mine) return;
        setSelected(null);
        setShown(PAGE);
        setComparing(true);
      } catch (err) {
        // A ZIP code that is not open: the setup showing is the search that opens it, and its own list is what comes next.
        if (!(err instanceof ZipGateStop)) setError(err instanceof Error ? err.message : String(err));
        else if (turn.current === mine && fieldHolds(all[0].zips as string[])) {
          setComparing(false);
          stopAtGate(all[activeNow.current], err.gate, activeNow.current);
        }
      } finally {
        setBusy(null);
      }
    };
    setBusy("Working out what comparing may cost…");
    try {
      const { estimate } = await post<{ estimate: DealSearchEstimate }>("/api/v1/deals/compare", { ...body, estimate: true });
      setBusy(null);
      if (estimate.upTo === 0) return go();
      if (turn.current !== asked) return;
      putCost({ estimate, zips: all[0].zips as string[], what: "compare", go: () => void go() });
    } catch (err) {
      setBusy(null);
      if (!(err instanceof ZipGateStop)) setError(err instanceof Error ? err.message : String(err));
      else if (turn.current === asked && fieldHolds(all[0].zips as string[])) {
        setComparing(false);
        stopAtGate(all[activeNow.current], err.gate, activeNow.current);
      }
    }
  }

  /** Stripe's checkout page for the ZIP codes a search needs (POST /api/v1/billing/checkout): paid there, opened by Stripe's own notice. */
  async function buyZips(list: string[], all: string[] = list) {
    setError(null);
    setBusy("Opening the payment page…");
    try {
      const { url } = await post<{ url: string }>("/api/v1/billing/checkout", { kind: "zip", zips: list, searchZips: all });
      window.location.assign(url);
    } catch (err) {
      setBusy(null);
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  /** The name typed is kept as a name is (one line, not empty, lib/finder/setups.ts cleanName). */
  const doneRenaming = () => {
    setSetups((all) => all.map((one, slot) => (slot === active ? { ...one, name: cleanName(one.name, slot) } : one)));
    setRenaming(false);
  };

  // The setups are kept on the account as they change (PUT /api/v1/deals/setups): a little after the last change, and
  // never what the page began with. Nothing is searched or looked up by it. What the review of 2026-12-02 asked of it:
  //   - a setup whose numbers cannot be kept as they stand (half typed, the lowest above the highest) is kept with the
  //     last numbers that could, so the names, the ZIP codes and the other setups are still saved;
  //   - a save that failed is tried again by itself a few times, and the form says it is not saved yet;
  //   - a change made just before the page is left is sent as it goes.
  const keptDoc = useRef<string | null>(null);
  const wantDoc = useRef<string | null>(null);
  const lastGood = useRef<FinderSetup[]>(start.setups);
  const saveTries = useRef(0);
  const [saveAgain, setSaveAgain] = useState(0);
  const [unsaved, setUnsaved] = useState(false);
  const sendSetups = useCallback(async (doc: string, leaving = false) => {
    try {
      const res = await fetch("/api/v1/deals/setups", { method: "PUT", headers: { "content-type": "application/json" }, body: doc, keepalive: leaving });
      if (!res.ok) throw new Error(String(res.status));
      keptDoc.current = doc;
      saveTries.current = 0;
      if (!leaving) setUnsaved(false);
    } catch {
      if (leaving) return;
      setUnsaved(true);
      if (saveTries.current >= 3) return;
      saveTries.current += 1;
      setTimeout(() => setSaveAgain((n) => n + 1), 5_000);
    }
  }, []);
  useEffect(() => {
    const kept = setups.map((one, slot) => {
      const good = readSetup({ name: one.name, price: [parseMoney(one.min), parseMoney(one.max)], targetProfit: parseMoney(one.target), repair: one.repair, propertyType: one.type }, slot);
      return good ?? { ...lastGood.current[slot], name: cleanName(one.name, slot), repair: one.repair, propertyType: one.type };
    });
    lastGood.current = kept;
    const doc = JSON.stringify({ zips: typedZips(zips, 5).zips, active, ...(comparing ? { comparing: true } : {}), setups: kept });
    wantDoc.current = doc;
    if (keptDoc.current === null) keptDoc.current = doc;
    if (doc === keptDoc.current) return;
    const timer = setTimeout(() => void sendSetups(doc), 1_200);
    return () => clearTimeout(timer);
  }, [setups, active, comparing, zips, saveAgain, sendSetups]);
  useEffect(() => {
    const flush = () => {
      if (wantDoc.current !== null && wantDoc.current !== keptDoc.current) void sendSetups(wantDoc.current, true);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [sendSetups]);

  // After a reload (the audit of 2026-12-02, RF-05: the names and numbers came back, the homes did not): the three lists
  // of the ZIP codes last typed are worked out again by themselves, in one request, ONLY from what is kept (the server
  // cannot look anything up on this path) and only for ZIP codes that are open: no lookup is used, no ZIP code opened
  // or taken, nothing noted as a search. Each setup by itself: one whose homes are kept has its list back, another
  // waits for its Find deals. What was showing comes back, the comparison where all three could be had. Where the
  // setup showing could not be had, a line says so and what to press. ZIP codes handed
  // over in the page's link are another search: nothing is brought back for them.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !connected || startZips || start.zips.length === 0) return;
    restored.current = true;
    const mine = turn.current;
    const zipList = start.zips;
    const body = { zips: zipList, setups: start.setups.map((one) => ({ price: { min: one.price[0], max: one.price[1] }, targetProfit: one.targetProfit, repair: one.repair, propertyType: one.propertyType })), free: true };
    const where = zipList.join(", ");
    setBusy(`Bringing back your lists for ${where}: nothing is charged and no lookup is used…`);
    post<{ answers?: (Answer | null)[]; estimate?: DealSearchEstimate; zipsOpen?: { zip: string; until: string }[] }>("/api/v1/deals/compare", body)
      .then((got) => {
        const lists = got.answers ?? [];
        // Each list that could be had for nothing fills its own setup, where nothing is there yet: a list the person
        // has worked out themselves meanwhile stands, and a setup whose homes are not kept stays without one.
        if (lists.some((a) => a)) setAnswers((had) => had.map((a, slot) => a ?? lists[slot] ?? null));
        noteOpen(got.zipsOpen, false);
        // The person has moved on meanwhile: what is showing is theirs to choose, and no note is put before them.
        if (turn.current !== mine) return;
        if (start.comparing && lists.length === start.setups.length && lists.every((a) => a)) setComparing(true);
        else if (!lists[start.active] && got.estimate?.connected) {
          setRestoreNote(`Your setups are back. The homes of ${where} are not listed for this setup yet: press Find deals, and RenoFlip says what it may use before it reads anything.`);
        }
      })
      .catch((err) => {
        if (turn.current !== mine) return;
        setRestoreNote(err instanceof ZipGateStop ? `Your setups are back. ${where} ${zipList.length === 1 ? "is" : "are"} not open to you right now, so the homes are not listed: press Find deals to see what opening ${zipList.length === 1 ? "it" : "them"} takes.` : `Your setups are back. The homes of ${where} could not be listed just now: press Find deals.`);
      })
      .finally(() => {
        setBusy((b) => (b !== null && b.startsWith("Bringing back") ? null : b));
      });
    // Once, as the page opens: what it began with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The list showing is for an earlier search when the form now says another one (the ZIP codes or the setup's numbers).
  const formNow = searchFromForm();
  const stale = answer !== null && typeof formNow !== "string" && !sameSearch(answer.search, asSearch(formNow));
  // A list is the result of its own ZIP codes only (2026-12-03: a list worked out for one ZIP code stayed on the screen
  // under another one typed since, in this setup and in the two others, and read as that one's homes). As soon as the
  // field holds a complete ZIP code that is not one of the list's, the list's homes are not shown: a box says what the
  // list is for (OtherZipsBox). A field with nothing foreign in it yet (empty, a code half typed) hides nothing.
  const typedNow = typedZips(zips, 5);
  const against = answer !== null ? listAgainstTyped(answer.search.zips, typedNow) : null;
  const listHidden = against === "other" || against === "unfinished";
  /** The field holds exactly the list's ZIP codes: only then is a closer look offered (its question is the list's). */
  const listTyped = against === "same";
  const foreignTo = (set: readonly string[]) => {
    const a = listAgainstTyped(set, typedNow);
    return a === "other" || a === "unfinished";
  };
  // The comparison likewise: side by side only while no list in it is for other ZIP codes than the field holds.
  const comparedHidden = comparing ? answers.find((a) => a !== null && foreignTo(a.search.zips)) ?? null : null;
  /**
   * Where the box stands: the page at work; the ZIP codes not finished (a code half typed, a word, more than five);
   * a door that cannot be passed now (nothing to answer); a question for the ZIP codes typed waiting above (a question
   * stands only under its own ZIP codes, so one that is there is theirs); or ready for Find deals (Compare).
   */
  const boxState = (set: readonly string[]): OtherZipsState =>
    busy !== null ? "busy" : listAgainstTyped(set, typedNow) === "unfinished" ? "unfinished" : gate?.needs.blocked ? "blocked" : pending !== null || gate !== null ? "waiting" : "ready";
  // The questions and the homes found, as one place the focus can go to: a button of the box is gone the moment it is
  // pressed, and the focus would fall to the page's top (never to the ZIP codes' field: a phone opens its keyboard).
  const area = useRef<HTMLDivElement>(null);
  const toArea = () => area.current?.focus({ preventScroll: true });
  /** What Find deals does, for the setup showing: what the search may cost first, then the search. */
  const searchTyped = () => {
    const body = searchFromForm();
    if (typeof body === "string") return setError(body);
    void searchWith(body, active);
  };
  /**
   * Back to the ZIP codes a list was worked out for: they are put in the field again, and the list (or the comparison)
   * shows as it was. Nothing is asked or used, and a question put for the other ZIP codes is dropped.
   */
  const backTo = (listZips: string[]) => {
    turn.current += 1;
    putZips(listZips.join(", "));
    setError(null);
    setPending(null);
    setGate(null);
    setRestoreNote(null);
  };
  /** The closer look's question: put only under the list's own ZIP codes. */
  const askCheck = (ids: string[], card: string | null) => {
    if (answer && fieldHolds(answer.search.zips)) setAsking({ ids, card, zips: answer.search.zips });
  };
  const readAt = answer ? readAtOf(answer) : null;

  const homes = useMemo(() => [...(answer?.homes ?? [])].sort(byShownPromise), [answer]);
  // The profit the search asked for: what a home's standing is told against (lib/engine/deal-line.ts screenStanding).
  const searchTarget = answer?.search.targetProfit ?? 0;
  const searchRepair = answer?.search.repair ?? repair;
  // A closer look: the hot ones first, then the ones whose target is reached only on weak comparable sales ("Check the
  // comps"), which it looks at again the way a full analysis does, wider where there are few sales
  // (lib/data/house-data.ts: it widens until five are found). Each by its first look.
  // A home whose ZIP code's checked homes are used up is not offered again (Check homes: lib/billing/zip-gate.ts).
  // ...until a place of its ZIP code is free again (a look that gave no result gave one back).
  const zipFull = (zip: string | null) => {
    const stand = checksStand.find((c) => c.zip === zip);
    return !stand || stand.used >= stand.of;
  };
  const promising = (h: FoundHome) => (heatShown(h.screen) === "hot" || heatShown(h.screen) === "check") && h.checked?.status !== "ok" && !(h.checked?.status === "limit" && zipFull(h.listing.zip));
  const toCheck = homes
    .filter(promising)
    .sort((a, b) => HEAT_RANK[heatShown(a.screen)] - HEAT_RANK[heatShown(b.screen)])
    .slice(0, MAX_CHECK);
  const hotToCheck = toCheck.filter((h) => heatShown(h.screen) === "hot").length;
  const weakToCheck = toCheck.length - hotToCheck;
  const checkLabel = weakToCheck === 0 ? `Check the ${toCheck.length} hot one${toCheck.length === 1 ? "" : "s"}` : hotToCheck === 0 ? `Check the comps of ${toCheck.length === 1 ? "1 home" : `${toCheck.length} homes`}` : `Check ${toCheck.length} homes: ${hotToCheck} hot, ${weakToCheck} to check the comps`;
  const left = answer?.lookups ? Math.max(0, Math.min(answer.lookups.of - answer.lookups.used, answer.lookups.myShare - answer.lookups.mine)) : null;
  const askingHomes = asking ? homes.filter((h) => asking.ids.includes(h.listing.id)) : [];

  async function check() {
    if (!answer || !asking) return;
    const asked = asking.ids;
    setAsking(null);
    setError(null);
    setChecking(asked);
    setBusy(`Looking at ${asked.length} home${asked.length === 1 ? "" : "s"} one by one: each one's own record and the homes sold right around it…`);
    const showing = answer;
    const slot = active;
    try {
      const next = await post("/api/v1/deals/check", { ...showing.search, price: { min: showing.search.price[0], max: showing.search.price[1] }, ids: asked });
      // A press marks only the homes it asked about: one checked by an earlier press of the same search stays checked
      // (lib/finder/checked.ts), so it is neither shown as its first look again nor offered again.
      putAnswer(slot, keepEarlierChecks(next, showing, asked));
      const stand = (next as { zipChecks?: { zip: string; used: number; of: number }[] }).zipChecks;
      if (stand) setChecksStand((had) => [...had.filter((h) => !stand.some((s) => s.zip === h.zip)), ...stand]);
    } catch (err) {
      // A ZIP code of the search has run out since: the same box, for the search as it was.
      if (err instanceof ZipGateStop) stopAtGate({ ...showing.search, price: { min: showing.search.price[0], max: showing.search.price[1] } }, err.gate, slot);
      else setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
      setChecking([]);
    }
  }

  const mapHomes: MapHome[] = useMemo(
    () =>
      homes.map((h) => {
        const s = shownScreen(h);
        const heat = heatShown(s);
        return { target: searchTarget, id: h.listing.id, address: h.listing.address, lat: h.listing.lat, lng: h.listing.lng, price: h.listing.price, beds: h.listing.beds, baths: h.listing.baths, sqft: h.listing.sqft, listingType: h.listing.listingType, heat, profit: s.profit, standing: screenStanding(s, h.listing.price, searchTarget), maxOffer: s.maxOffer, offer: adviceFor(h, s), market: answer ? listingMarketOf(h, answer.asOf) : undefined, agent: h.listing.agent, office: h.listing.office, value: s.arv ? { point: s.arv.point, low: s.arv.low, careful: !!s.careful, confidence: s.arv.confidence.toLowerCase(), sales: s.arv.comps } : null, ...(heat === "check" ? { weak: screenLowWords(s.arv) } : {}), why: h.why };
      }),
    [homes, searchTarget, answer],
  );
  const count = (heat: Heat) => mapHomes.filter((h) => h.heat === heat).length;
  // The zip codes that were searched: a zip code that could not be (lookups used up, the service down) says so in its
  // own notice, and is never said to have "nothing for sale" (2026-11-30: a search that never ran read "0 homes").
  const searched = answer ? answer.areas.filter((a) => a.status === "ok").map((a) => a.zip) : [];
  // How many homes are for sale outside the price range is a floor where a ZIP code had more for sale than is read at once.
  const outsideFloor = answer ? answer.areas.some((a) => a.status === "ok" && a.listings.sampled) : false;

  // The saved photos by address, and the map's satellite tiles: what each card's picture is drawn from.
  const coverMap = useMemo(() => new Map(covers.map((c) => [c.key, c.url])), [covers]);
  const satellite = looks?.satellite.tiles ?? null;
  const searchedKind = answer?.search.propertyType ?? null;
  const pictures = useMemo(() => new Map(homes.map((h) => [h.listing.id, homePicture(h.listing, coverMap, satellite, h.listing.propertyType ?? searchedKind)])), [homes, coverMap, satellite, searchedKind]);

  const listing = view === "list" && tableFits;
  // The map is drawn beside the cards on a wide screen, under them on a phone once asked for. It is ready once MapLibre
  // has made it (DealMap's onReady); a home chosen before that waits in `pendingPin` and opens then. A map put away
  // (a phone's "Hide the map") is no longer ready, and nothing waits for it.
  const mapShown = homes.length > 0 && (wide || mapOpen) && !listHidden;
  const mapReady = useRef(false);
  const pendingPin = useRef<string | null>(null);
  useEffect(() => {
    if (mapShown) return;
    mapReady.current = false;
    pendingPin.current = null;
  }, [mapShown]);
  /** A card chosen: it stands out, and its pin opens on the map (once the map is ready). */
  const choose = (id: string) => {
    setSelected(id);
    if (mapReady.current) setPick((n) => n + 1);
    else if (mapShown) pendingPin.current = id;
  };
  const onMapReady = () => {
    mapReady.current = true;
    const id = pendingPin.current;
    pendingPin.current = null;
    if (id) setPick((n) => n + 1);
  };
  /**
   * A pin chosen on the map: its card stands out. Beside the cards (a wide screen, the Cards view) the card is drawn if it
   * was further down and brought into view; on a phone the map's own card says it all, and the page stays where it is.
   */
  const fromMap = (id: string) => {
    setSelected(id);
    if (!wide || listing) return;
    const at = homes.findIndex((h) => h.listing.id === id);
    if (at >= shown) setShown(Math.ceil((at + 1) / PAGE) * PAGE);
    requestAnimationFrame(() => document.getElementById(`finder-home-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };
  /** "On the map" on a card (a phone): the map opens, comes into view, goes to the home and opens its pin. */
  const onMap = (id: string) => {
    setSelected(id);
    if (mapReady.current) setPick((n) => n + 1);
    else pendingPin.current = id;
    setMapOpen(true);
    requestAnimationFrame(() => mapBox.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  const cardProps = (h: FoundHome) => ({
    home: h,
    picture: pictures.get(h.listing.id) ?? ({ kind: "plain" } as const),
    selected: selected === h.listing.id,
    target: searchTarget,
    repair: searchRepair,
    asOf: answer?.asOf ?? "",
    sources: sourcesCheck,
    canCheck: promising(h) && !busy && listTyped,
    checking: checking.includes(h.listing.id),
    onChoose: choose,
    onCheck: (id: string) => askCheck([id], id),
    onMap,
  });

  const confirmBox = (place: "all" | "card") =>
    asking && (
      <ConfirmCheck
        homes={askingHomes}
        left={left}
        allowance={zipAccess && zipAccess.checks > 0 ? { per: zipAccess.checks, stand: checksStand } : null}
        inCard={place === "card"}
        onYes={check}
        onNo={() => setAsking(null)}
      />
    );

  const mapBlock = homes.length > 0 && (
    <div ref={mapBox} className="scroll-mt-24" data-finder-map-box>
      {!wide && (
        <button type="button" className="btn-secondary mb-3 w-full" aria-expanded={mapOpen} onClick={() => setMapOpen((o) => !o)} data-finder-map-toggle>
          <Icon name="map" className="h-4 w-4" />
          {mapOpen ? "Hide the map" : `Show the ${homes.length === 1 ? "home" : `${homes.length.toLocaleString("en-US")} homes`} on a map`}
        </button>
      )}
      {(wide || mapOpen) && answer && <DealMap homes={mapHomes} selected={selected} pick={pick} onSelect={fromMap} looks={looks} repair={answer.search.repair} onReady={onMapReady} className={listing ? "h-[460px]" : "h-[380px] lg:h-[calc(100vh-112px)] lg:min-h-[420px]"} />}
    </div>
  );

  return (
    <div className="space-y-6">
      {!connected && (
        <div className="card flex items-start gap-3 p-4 text-sm text-ink-700" data-finder-off>
          <Icon name="info" className="mt-0.5 h-4 w-4 text-ink-500" />
          Real sold prices are not connected on this site, so the deal finder cannot search.
        </div>
      )}

      <form onSubmit={search} className="rounded-[16px] border border-ink-200 bg-white p-5 sm:p-6" data-finder-form>
        {/* The ZIP codes: the same for the three setups. */}
        <div>
          <div className="md:max-w-md">
            <label className="label text-ink-900" htmlFor="zips">
              ZIP codes <span className="font-normal text-ink-500">(up to 5)</span>
            </label>
            <span className="relative block">
              <Icon name="pin" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-500" />
              <input id="zips" className="input rf-input-icon" value={zips} onChange={(e) => typeZips(e.target.value)} placeholder="98103, 98117" inputMode="numeric" autoComplete="off" />
            </span>
          </div>
        </div>

        {/* The three setups: each its own numbers and its own list of homes. Moving between them asks nothing. */}
        <div className="mt-4 border-t border-ink-100 pt-4" data-finder-setups>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="label mb-0 text-ink-900" id="finder-setups-label">
              Your setups
            </span>
            <div className="inline-flex max-w-full flex-wrap rounded-[10px] bg-[#eef0ea] p-1" role="group" aria-labelledby="finder-setups-label">
              {setups.map((one, slot) => {
                const on = !comparing && active === slot;
                return (
                  <button key={slot} type="button" aria-pressed={on} title={one.name} onClick={() => show(slot)} className={`max-w-[11rem] truncate rounded-[8px] px-3.5 py-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-1 focus-visible:outline-brand-700 ${on ? "bg-white text-ink-950 shadow-[0_1px_3px_rgb(16_24_32_/_0.14)]" : "text-ink-700 hover:text-ink-950"}`} data-finder-setup={slot}>
                    {cleanName(one.name, slot)}
                  </button>
                );
              })}
              <button type="button" aria-pressed={comparing} onClick={() => void compare()} disabled={Boolean(busy) || !connected} className={`inline-flex items-center gap-1.5 rounded-[8px] px-3.5 py-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-1 focus-visible:outline-brand-700 disabled:opacity-50 ${comparing ? "bg-white text-ink-950 shadow-[0_1px_3px_rgb(16_24_32_/_0.14)]" : "text-ink-700 hover:text-ink-950"}`} data-finder-compare>
                <Icon name="grid" className="h-4 w-4" />
                Compare
              </button>
            </div>
            {!comparing &&
              (renaming ? (
                <span className="flex items-center gap-2">
                  <label className="sr-only" htmlFor="finder-setup-name">
                    Name of this setup
                  </label>
                  <input
                    id="finder-setup-name"
                    className="input h-9 w-44 py-1 text-sm"
                    value={setups[active].name}
                    maxLength={SETUP_NAME_MAX}
                    autoFocus
                    onChange={(e) => edit({ name: e.target.value })}
                    onBlur={doneRenaming}
                    onKeyDown={(e) => {
                      // Enter names the setup: it does not search.
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      doneRenaming();
                    }}
                    data-finder-setup-name
                  />
                  <button type="button" className="text-xs font-semibold text-ink-900 underline underline-offset-2" onClick={doneRenaming}>
                    Done
                  </button>
                </span>
              ) : (
                <button type="button" className="text-xs font-semibold text-ink-700 underline decoration-ink-300 underline-offset-2 hover:text-ink-950" onClick={() => setRenaming(true)} data-finder-rename>
                  Rename
                </button>
              ))}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-ink-500" data-finder-setups-hint>
            {comparing
              ? "The three setups side by side. Choose a setup to change its numbers; change the ZIP codes and press Compare to compare them there."
              : `Three ways to look at the same ZIP codes: each setup keeps its own price range, profit, kind of home and repair, and its own list of homes. ${unsaved ? "Your last change is not saved yet: RenoFlip keeps trying." : "Saved to your account."}`}
          </p>
        </div>

        {!comparing && (
        <>
        <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)] md:gap-x-4">
          <div className="col-span-2 md:col-span-1">
            <label className="label text-ink-900" htmlFor="min">
              Price range
            </label>
            <div className="flex items-center gap-2">
              <Money id="min" value={min} onChange={setMin} label="Price from" />
              <span className="text-sm text-ink-500" aria-hidden>
                to
              </span>
              <Money id="max" value={max} onChange={setMax} label="Price to" />
            </div>
          </div>
          <div>
            <label className="label text-ink-900" htmlFor="target">
              Profit you want
            </label>
            <Money id="target" value={target} onChange={setTarget} />
          </div>
          <div>
            <label className="label text-ink-900" htmlFor="type">
              Kind of home
            </label>
            <select id="type" className="input" value={type} onChange={(e) => setType(e.target.value as HomeType)}>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="mt-4 flex flex-col gap-4 border-t border-ink-100 pt-4 md:flex-row md:items-end md:justify-between">
          <fieldset className="min-w-0">
            <legend className="label text-ink-900">Repair you expect</legend>
            <div className="inline-flex rounded-[10px] bg-[#eef0ea] p-1" data-finder-repair>
              {REPAIRS.map((r) => (
                <label key={r.level} className={`relative cursor-pointer rounded-[8px] px-4 py-2 text-sm font-semibold transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-brand-700 ${repair === r.level ? "bg-white text-ink-950 shadow-[0_1px_3px_rgb(16_24_32_/_0.14)]" : "text-ink-700 hover:text-ink-950"}`} title={r.hint}>
                  <input type="radio" name="repair" value={r.level} checked={repair === r.level} onChange={() => setRepair(r.level)} className="sr-only" />
                  {r.label}
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-ink-500" data-finder-repair-hint>
              {REPAIRS.find((r) => r.level === repair)?.hint}.
            </p>
          </fieldset>
          <div className="flex flex-col gap-1.5 md:items-end">
            <button ref={findButton} type="submit" className="btn-accent min-w-[180px] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-700" disabled={Boolean(busy) || !connected}>
              <Icon name="search" className="h-4 w-4" />
              Find deals
            </button>
          </div>
        </div>
        </>
        )}
        <p className="mt-3 text-xs leading-relaxed text-ink-500" data-finder-cost>
          A ZIP code and kind of home not searched today uses 2 to 4 sold-price lookups (its market figures once a week among them); the same again today uses none, whatever the prices, profit or repair, so your three setups of one kind of home cost what one does. RenoFlip says what a search may cost before it runs.
        </p>
      </form>

      {/* What the page asks and the homes it found: one place, always there, that the focus can be moved to. */}
      <div ref={area} tabIndex={-1} role="group" aria-label="Find deals: what it asks, and the homes found" className="space-y-6 outline-none empty:hidden" data-finder-area>
      {zipAccess && !gate && (
        <p className="text-xs leading-relaxed text-ink-500" data-finder-zips-open>
          {openZips.length > 0 && (
            <>
              Open to you:{" "}
              {openZips.map((z, i) => (
                <span key={z.zip}>
                  {i > 0 ? " · " : ""}
                  <strong className="font-semibold text-ink-900">{z.zip}</strong> until {untilWords(new Date(z.until))}
                </span>
              ))}
              .{" "}
            </>
          )}
          {freeLeft ? `Your first ZIP code is free for ${zipAccess.days} days. ` : ""}
          {zipAccess.plan ? (
            <span data-finder-plan-zips>
              Your monthly plan includes {zipAccess.plan.of} ZIP codes each billing month: {planLeft} left.{" "}
            </span>
          ) : null}
          {`${freeLeft || (zipAccess.plan && planLeft > 0) ? "After that, a" : "A"} ZIP code is ${centsWords(zipAccess.priceCents)} for ${zipAccess.days} days of searches.`}
          {zipAccess.checks > 0 ? ` Each open ZIP code lets you check up to ${zipAccess.checks} of its homes closer.` : ""}
          {checksStand.length > 0 && (
            <span data-finder-checks-stand>
              {" "}
              Checked so far: {checksStand.map((c) => `${c.zip} ${c.used} of ${c.of}`).join(" · ")}.
            </span>
          )}
        </p>
      )}

      {gate && (
        <ZipGateBox
          needs={gate.needs}
          busy={busy !== null}
          onUse={(mine, alone) => {
            // With ZIP codes left to buy, the search goes on without them: the ones open already, and these.
            const toBuy = gate.needs.needs.filter((n) => n.how === "buy").map((n) => n.zip);
            const keep = ((gate.body.zips as string[] | undefined) ?? mine).filter((z) => !toBuy.includes(z));
            if (alone) putZips(keep.join(", "));
            const free = gate.needs.needs.find((n) => n.how === "free" && mine.includes(n.zip))?.zip;
            void searchWith({ ...gate.body, ...(alone ? { zips: keep } : {}), use: mine, ...(free ? { freeZip: free } : {}) }, gate.slot);
          }}
          onBuy={(list) => void buyZips(list, (gate.body.zips as string[] | undefined) ?? list)}
          onCancel={() => setGate(null)}
        />
      )}

      {/* An admin has no door, so no box: this is their way to try the purchase itself (Stripe's page, the notice, the
          page after), with a test key or before selling is switched on (the review of 2026-12-02). */}
      {adminBuy && !gate && (
        <p className="text-xs text-ink-500" data-finder-admin-buy>
          Admin: you search every ZIP code free.{" "}
          <button
            type="button"
            className="font-semibold text-ink-900 underline underline-offset-2 disabled:opacity-50"
            disabled={busy !== null}
            onClick={() => {
              const body = searchFromForm();
              if (typeof body === "string") return setError(body);
              void buyZips(body.zips as string[]);
            }}
          >
            Try the ZIP-code purchase for the ZIP codes typed
          </button>
          , as a customer would pay it.
        </p>
      )}

      {pending && (
        <div className="flex flex-col gap-3 rounded-[14px] border border-ink-200 bg-white p-4 text-sm sm:flex-row sm:items-center sm:justify-between" data-finder-search-confirm>
          <p className="max-w-3xl leading-relaxed text-ink-700">
            {pending.what === "compare" ? "Comparing your setups in" : "Searching"} {zipWords(pending.zips)} may use up to {pending.estimate.upTo} sold-price lookup{pending.estimate.upTo === 1 ? "" : "s"}
            {pending.estimate.zips.length > 1 ? ` (${pending.estimate.zips.map((z) => `${z.zip}: ${z.upTo}`).join(", ")})` : ""}
            {pending.estimate.lookups
              ? pending.estimate.lookups.admins
                ? `. In the last 31 days ${pending.estimate.lookups.used} of the admins' ${pending.estimate.lookups.of} testing lookups were used, ${pending.estimate.lookups.mine} by you; customers' lookups are counted apart`
                : `. In the last 31 days ${pending.estimate.lookups.used} of RenoFlip's ${pending.estimate.lookups.of} were used, ${pending.estimate.lookups.mine} of your ${pending.estimate.lookups.myShare} by you`
              : ""}
            . The same {pending.what === "compare" ? "comparison" : "search"} again today will use none.
          </p>
          <div className="flex shrink-0 gap-2">
            <button type="button" className="btn-primary" onClick={pending.go}>
              Search
            </button>
            <button type="button" className="btn-secondary" onClick={() => setPending(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Before a first search: what the three presses are, where the homes will be listed. */}
      {restoreNote && !busy && !pending && !gate && !foreignTo(start.zips) && (
        <p className="rounded-[14px] border border-ink-200 bg-white p-4 text-sm leading-relaxed text-ink-700" data-finder-restore>
          {restoreNote}
        </p>
      )}

      {/* A setup with no list yet, beside ones that have theirs: one line, not the first steps again. */}
      {connected && !answer && !comparing && !pending && !busy && !gate && answers.some((a) => a !== null) && (
        <p className="rounded-[14px] border border-ink-200 bg-white p-4 text-sm leading-relaxed text-ink-700" data-finder-setup-empty>
          <span className="font-semibold text-ink-950">{cleanName(setups[active].name, active)} has no list of homes yet.</span> Set its numbers and press Find deals: an open ZIP code is not opened or charged again, and the same kind of home uses no more lookups today.
        </p>
      )}

      {connected && !answer && !comparing && !pending && !busy && answers.every((a) => a === null) && (
        <ol className="grid gap-3 sm:grid-cols-3" aria-label="How Find deals works" data-finder-first>
          {[
            { t: "Type your ZIP codes and your numbers", d: "The price range you buy in, the profit you want and how much repair you expect." },
            { t: "Press Find deals", d: "RenoFlip first says what the search may use, then looks through the homes for sale there." },
            { t: "Open the promising ones", d: "Hot homes come first, as cards and on a map. Full analysis reads a home's photos and prices its work; it uses one full analysis (without a plan, your free one first)." },
          ].map((s, i) => (
            <li key={s.t} className="flex gap-3 rounded-[14px] border border-ink-200 bg-white p-4 text-sm">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-shell-900 text-xs font-bold text-white" aria-hidden>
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

      {busy && (
        <p className="flex items-center gap-2.5 text-sm text-ink-700" data-finder-busy role="status">
          <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-ink-200 border-t-orange motion-reduce:animate-none" aria-hidden />
          {busy}
        </p>
      )}
      {error && (
        <p className="text-sm text-bad" data-finder-error role="alert">
          {error}
        </p>
      )}

      {comparing && comparedHidden && (
        <OtherZipsBox
          what="comparison"
          had={comparedHidden.search.zips}
          typed={typedNow.zips}
          state={boxState(comparedHidden.search.zips)}
          onGo={() => {
            toArea();
            void compare();
          }}
          onBack={() => {
            toArea();
            backTo(comparedHidden.search.zips);
          }}
        />
      )}

      {comparing && !comparedHidden && (
        <CompareSetups
          rows={setups.map((one, slot) => ({ slot, name: cleanName(one.name, slot), answer: answers[slot] }))}
          zips={zipWords(answers.find((a) => a !== null)?.search.zips ?? [])}
          doorOn={zipAccess !== null}
          onShow={show}
        />
      )}

      {answer && !comparing && listHidden && (
        <OtherZipsBox
          what="list"
          name={cleanName(setups[active].name, active)}
          had={answer.search.zips}
          typed={typedNow.zips}
          state={boxState(answer.search.zips)}
          onGo={() => {
            toArea();
            searchTyped();
          }}
          onBack={() => {
            toArea();
            backTo(answer.search.zips);
          }}
        />
      )}

      {answer && !comparing && !listHidden && (
        <section className="space-y-4" aria-label="The homes found" data-finder-results>
          {stale && (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[12px] border border-ink-200 bg-white px-3.5 py-3 text-sm text-ink-700" data-finder-stale>
              <span>These homes are for the numbers you searched before.</span>
              <button type="button" className="font-semibold text-ink-950 underline underline-offset-2 disabled:opacity-50" disabled={Boolean(busy)} onClick={searchTyped}>
                Update the list
              </button>
            </p>
          )}
          {answer.areas
            .filter((a) => a.status !== "ok")
            .map((a) => (
              <Notice key={a.zip} attr="data-finder-area-message">
                {a.message}
              </Notice>
            ))}

          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div className="min-w-0 max-w-3xl" data-finder-summary>
              {searched.length > 0 ? (
                <h2 className="text-[22px] font-bold leading-tight tracking-[-0.03em] text-ink-950 sm:text-[24px]">
                  {homes.length.toLocaleString("en-US")} home{homes.length === 1 ? "" : "s"} for sale in {zipWords(searched)}
                  {homes.length === 0 && answer.outOfRange > 0 ? " in your price range" : ""}
                  {homes.length > 0 && (
                    <span className="text-[15px] font-semibold tracking-normal text-ink-500">
                      {" · "}
                      <span className={COUNT_STYLE.hot}>{count("hot")} hot</span>
                      {count("check") > 0 && (
                        <>
                          {" · "}
                          <span className={COUNT_STYLE.check}>{count("check")} to check the comps</span>
                        </>
                      )}
                      {` · ${count("warm")} warm`}
                    </span>
                  )}
                </h2>
              ) : (
                <h2 className="text-[22px] font-bold leading-tight tracking-[-0.03em] text-ink-950" data-finder-not-searched>
                  Nothing was searched this time.
                </h2>
              )}
              {searched.length > 0 && (
                <p className="mt-1 text-sm text-ink-700" data-finder-search-line>
                  In {zipWords(searched)}, between {money(answer.search.price[0])} and {money(answer.search.price[1])} · {answer.search.repair} repair · {money(answer.search.targetProfit)} profit wanted
                </p>
              )}
              {/* Homes for sale there at other prices, with their count: a floor where a ZIP code had more for sale than is read at once. */}
              {searched.length > 0 && homes.length > 0 && answer.outOfRange > 0 && (
                <p className="mt-1 text-xs text-ink-500" data-finder-outside-more>
                  {outsideFloor ? "At least " : ""}
                  {answer.outOfRange === 1 ? "1 more home is" : `${answer.outOfRange.toLocaleString("en-US")} more homes are`} for sale there outside this price range.
                </p>
              )}
              {readAt && (
                <p className="mt-1 text-xs text-ink-500" data-finder-read-at>
                  Homes for sale as read {readWhen(readAt)}. Another price range, profit or repair is worked out from this same read; the homes are read again at most once a day.
                </p>
              )}
              <p className="mt-3 text-xs leading-relaxed text-ink-500" data-finder-rule>
                <span className="font-semibold text-ink-700">Hot:</span> at least {money(answer.search.targetProfit)}
                {mine.share > 0 ? ` (or ${Math.round(mine.share * 1000) / 10}% of what homes like it sold for, where more)` : ""} left at the asking price, on solid comparable sales.{" "}
                <span className="font-semibold text-ink-700">Check the comps:</span> the same profit on weak sales, worked from their low end. <span className="font-semibold text-ink-700">Full analysis</span> reads a home&apos;s photos and uses one analysis.
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-500" data-finder-first-look>
                A first look from real sold prices, by a method not yet tested against real flips: not a verdict, and no photos are read. Check a home with a Full analysis before you offer.
              </p>
              {answer.inRange > homes.length && <p className="mt-1 text-xs text-ink-500">Showing the {homes.length.toLocaleString("en-US")} most promising of {answer.inRange.toLocaleString("en-US")}.</p>}
              {answer.lookups && (
                <p className="mt-1 text-xs text-ink-500" data-finder-lookups>
                  {answer.lookups.admins
                    ? `Admins' testing lookups in the last 31 days: ${answer.lookups.used} of ${answer.lookups.of} used; yours: ${answer.lookups.mine}. Customers' lookups are counted apart.`
                    : `Sold-price lookups in the last 31 days: ${answer.lookups.used} of ${answer.lookups.of} used; yours: ${answer.lookups.mine} of ${answer.lookups.myShare}.`}
                </p>
              )}
              <details className="group/more mt-2 text-xs" data-finder-more>
                <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-md font-semibold text-ink-700 hover:text-ink-950 [&::-webkit-details-marker]:hidden">
                  <Icon name="info" className="h-4 w-4" />
                  <span className="underline decoration-ink-300 underline-offset-2">How this first look is worked out</span>
                </summary>
                <div className="mt-2 space-y-2 rounded-[12px] border border-ink-200 bg-white p-3.5 leading-relaxed text-ink-700">
                  <p data-finder-untested>
                    <span className="font-semibold text-ink-950">A first look, not a verdict.</span> Each home is compared with real homes of its kind sold within a mile of it in the last year, in the zip codes you search (public records run about three months behind, and do not say what shape a home sold in), by a method not yet tested against real flips. No photos are read: the repair is the one you choose, and the value is what homes like it sold for, as if the work brought it up to them. A full analysis may come out lower once its renovation plan is priced. A hot home is a home to look at, never a deal to make. Check it with a full analysis before you offer.
                  </p>
                  <p data-finder-rule-full>
                    Hot: at least {money(answer.search.targetProfit)}
                    {mine.share > 0 ? `, or ${Math.round(mine.share * 1000) / 10}% of what homes like it sold for where that is more (My numbers),` : ""} left at the asking price after a {answer.search.repair} repair and every cost of the deal, with {mine.saved ? "your numbers" : "typical numbers until you set your own in My numbers"}, on solid comparable sales: 5 or more homes like it sold within a mile in the last year, at prices close together. Check the comps: the same profit, but on weaker sales (fewer of them, or prices far apart), so it is worked from the low end of what they sold for; checking it looks again the way a full analysis does, wider where there are few sales. &quot;Full analysis&quot; opens a home in a new tab and runs the whole analysis, photos and all; it uses one full analysis: one of your plan&apos;s if you have one, else your free one, else a single analysis you bought. A home near the edge of a zip code is compared only with the zip codes searched: add the one next to it for a fuller look. The sales behind a value are listed when a home is checked.
                  </p>
                  {searched.length > 0 && (
                    <p data-finder-areas>
                      What was read:{" "}
                      {answer.areas
                        .filter((a) => a.status === "ok")
                        .map((a) => `${a.zip}: ${a.listings.found} for sale${a.listings.sampled ? " (more were for sale than RenoFlip reads at once: these are a part)" : ""}, ${a.sales.usable} sold in the last year${a.sales.sampled ? " (more sold than RenoFlip reads at once: a part)" : ""}${a.sales.newestSale ? `, newest sale ${day(a.sales.newestSale)}` : ""}`)
                        .join(" · ")}
                      .
                    </p>
                  )}
                  <p>The pictures: a home you have analysed and saved shows its listing photo; any other the satellite view of its spot (not a photo of the house); with no map on this site, a plain panel.</p>
                </div>
              </details>
            </div>
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              {toCheck.length > 0 && !asking && (
                <button type="button" className="btn-secondary rf-wrap max-w-full" onClick={() => askCheck(toCheck.map((h) => h.listing.id), null)} disabled={Boolean(busy) || !listTyped} data-finder-check>
                  <Icon name="check" className="h-4 w-4" />
                  {checkLabel}
                </button>
              )}
              {homes.length > 0 && tableFits && (
                <div className="inline-flex rounded-[10px] bg-[#eef0ea] p-1" role="group" aria-label="Show the homes as" data-finder-views>
                  {(["cards", "list"] as const).map((v) => (
                    <button key={v} type="button" aria-pressed={view === v} onClick={() => {
                        setView(v);
                        setAsking((a) => (a?.card ? null : a));
                      }} className={`inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-sm font-semibold ${view === v ? "bg-white text-ink-950 shadow-[0_1px_3px_rgb(16_24_32_/_0.14)]" : "text-ink-700 hover:text-ink-950"}`} data-finder-view={v}>
                      <Icon name={v === "cards" ? "grid" : "menu"} className="h-4 w-4" />
                      {v === "cards" ? "Cards" : "List"}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {answer.notFound && answer.notFound.length > 0 && (
            <Notice attr="data-finder-not-found">
              {answer.notFound.length === 1 ? "One of the homes you chose is" : `${answer.notFound.length} of the homes you chose are`} no longer in the search as it was kept today. Search again first.
            </Notice>
          )}

          {asking?.card === null && confirmBox("all")}

          {/* Homes for sale, but none that makes the target at the asking price (hot) or may on weak sales (check the comps):
              said plainly, before the list (the owner, 2026-11-30: "say … there is nothing at this time for sale that
              would give you opportunity to make money"). */}
          {homes.length > 0 && count("hot") === 0 && count("check") === 0 && (
            <p className="rounded-[14px] border border-ink-200 bg-white p-4 text-sm leading-relaxed text-ink-700" data-finder-no-deal>
              {count("warm") + count("cold") > 0 ? (
                <>
                  <span className="font-semibold text-ink-950">Nothing for sale here right now would make you money at your target.</span>{" "}
                  {count("warm") + count("cold") === 1 ? "The one home RenoFlip could value" : `None of the ${(count("warm") + count("cold")).toLocaleString("en-US")} homes RenoFlip could value`} between {money(answer.search.price[0])} and {money(answer.search.price[1])}{" "}
                  {count("warm") + count("cold") === 1 ? "does not make" : "make"} your target at the asking price
                  {count("warm") > 0 ? ` (${count("warm").toLocaleString("en-US")} ${count("warm") === 1 ? "makes" : "make"} some profit, short of it)` : ""}
                  {count("unknown") > 0 ? `; ${count("unknown").toLocaleString("en-US")} could not be valued from the sales nearby` : ""}.
                </>
              ) : (
                <>
                  <span className="font-semibold text-ink-950">RenoFlip could not value {homes.length === 1 ? "this home" : `any of these ${homes.length.toLocaleString("en-US")} homes`} from the sales nearby,</span> so it cannot say whether {homes.length === 1 ? "it" : "any"} would make you money.
                </>
              )}{" "}
              New homes come up for sale every week: search again in a few days, or try a wider price range{count("warm") + count("cold") > 0 ? ", a lower target" : ""} or the zip codes next to {searched.length > 1 ? "these" : "this one"}.
            </p>
          )}

          {homes.length > 0 ? (
            // The List view shows the map over the table (column-reverse: the table comes first in the page's order, as the
            // cards do); the Cards view beside them, its column held in view as the cards scroll by.
            <div className={listing ? "flex flex-col-reverse gap-4" : "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.72fr)] lg:gap-5"} data-finder-homes={listing ? "list" : "cards"}>
              {listing ? (
                <div className="min-w-0">
                  <HomesTable homes={homes} selected={selected} onChoose={choose} target={searchTarget} repair={searchRepair} asOf={answer.asOf} sources={sourcesCheck} />
                </div>
              ) : (
                <div className="min-w-0">
                  <p className="mb-3 flex items-center justify-between gap-3 text-xs font-semibold text-ink-500" data-finder-cards-head>
                    <span>Most promising first</span>
                    {homes.length > shown && (
                      <span className="font-normal">
                        {shown.toLocaleString("en-US")} of {homes.length.toLocaleString("en-US")} shown
                      </span>
                    )}
                  </p>
                  <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2" data-finder-cards>
                    {homes.slice(0, shown).map((h) => (
                      <HomeCard key={h.listing.id} {...cardProps(h)} confirm={asking?.card === h.listing.id ? confirmBox("card") : null} />
                    ))}
                  </ul>
                  {homes.length > shown && (
                    <button type="button" className="btn-secondary mt-4 w-full" onClick={() => setShown((n) => n + PAGE)} data-finder-more-homes>
                      Show {Math.min(PAGE, homes.length - shown)} more
                    </button>
                  )}
                </div>
              )}
              <div className={listing ? "" : "mt-5 lg:sticky lg:top-[88px] lg:mt-0 lg:self-start"} data-finder-map-col>
                {mapBlock}
              </div>
            </div>
          ) : (
            answer.connected &&
            searched.length > 0 && (
              <p className="rounded-[14px] border border-ink-200 bg-white p-4 text-sm leading-relaxed text-ink-700" data-finder-empty>
                <span className="font-semibold text-ink-950">Nothing for sale right now in {zipWords(searched)} between {money(answer.search.price[0])} and {money(answer.search.price[1])},</span> so no deal to make money on here today.{" "}
                {answer.outOfRange > 0 ? (
                  // Homes are for sale there, at other prices: said with their count, so "nothing" is not read as an empty ZIP code (2026-12-03).
                  <span data-finder-outside>
                    <span className="font-semibold text-ink-950">
                      {outsideFloor ? "At least " : ""}
                      {answer.outOfRange === 1 ? "1 home is" : `${answer.outOfRange.toLocaleString("en-US")} homes are`} for sale there outside this price range.
                    </span>{" "}
                    Change the price range above and press Find deals. The homes are already read: RenoFlip says first if a search would use any lookups.
                  </span>
                ) : (
                  <>New homes come up for sale every week: search again in a few days, or try a wider price range or the zip codes next to {searched.length > 1 ? "these" : "this one"}.</>
                )}
              </p>
            )
          )}
        </section>
      )}
      </div>
    </div>
  );
}

/** ZIP codes in words: "98103", "98103 and 98117", "98103, 98117 and 98115". */
const zipWords = (zips: readonly string[]) => (zips.length > 1 ? `${zips.slice(0, -1).join(", ")} and ${zips[zips.length - 1]}` : zips[0] ?? "");

type OtherZipsState = "ready" | "waiting" | "blocked" | "unfinished" | "busy";

/**
 * In place of a list of homes (or a comparison) worked out for other ZIP codes than the field holds now (the owner,
 * 2026-12-03: a search of one ZIP code "gives results for different zip codes"; they were the list of an earlier
 * search, left on the screen under the ZIP code typed since). A list is the result of its own ZIP codes only, so its
 * homes are not shown under others: what it is for, what is typed now, and the ways on.
 *   ready       "Find deals in …" (or "Compare in …"): what Find deals does, which says first if it would use any
 *               lookups or open a ZIP code, and opens or charges nothing without a yes; and "Back to …": the list's
 *               own ZIP codes go in the field again and the list shows as it was, nothing asked;
 *   waiting     that question is on the screen above (a question stands only under its own ZIP codes): only "Back";
 *   blocked     the door says the search cannot run now: nothing to answer, only "Back";
 *   unfinished  the field holds a ZIP code that is not the list's but is not finished (a code half typed, a word, more
 *               than five): finish it; only "Back";
 *   busy        the page is at work (the search itself, say): only what the list is for; the line above says the rest.
 * A column at every width (the sentence, then the buttons in a row that wraps), so long button words never squeeze the
 * sentence.
 */
function OtherZipsBox({ what, name, had, typed, state, onGo, onBack }: { what: "list" | "comparison"; /** The setup's name, for a list. */ name?: string; /** The ZIP codes it was worked out for, and the complete ones the field holds now. */ had: readonly string[]; typed: readonly string[]; state: OtherZipsState; onGo: () => void; onBack: () => void }) {
  const list = what === "list";
  const it = list ? "list" : "comparison";
  const press = list ? "Find deals" : "Compare";
  // Named in full once, in what the list is for; after that, more than two are "the ZIP codes typed" and "its ZIP codes".
  const there = typed.length <= 2 ? zipWords(typed) : "the ZIP codes typed";
  const back = had.length <= 2 ? zipWords(had) : "its ZIP codes";
  const todo = list ? `list the homes of ${there}` : `compare your setups in ${there}`;
  return (
    <div className="space-y-3 rounded-[14px] border border-ink-200 bg-white p-4 text-sm" data-finder-other-zips={what} data-finder-other-state={state}>
      <p className="max-w-3xl leading-relaxed text-ink-700">
        <span className="font-semibold text-ink-950">
          {list ? `${name}'s list` : "This comparison"} is for {zipWords(had)}
          {state === "unfinished" ? "." : `, not ${zipWords(typed)}.`}
        </span>{" "}
        {list ? "Its homes are not shown under other ZIP codes." : "It is not shown under other ZIP codes."}
        {state === "ready" && ` Press ${press} to ${todo}: RenoFlip says first if it would use any lookups or open a ZIP code. Or go back to ${back} for the ${it} as it was.`}
        {state === "waiting" && ` Answer the question above to ${todo}, or go back to ${back} for the ${it} as it was.`}
        {state === "unfinished" && ` Finish the ZIP codes (up to 5, five digits each) and press ${press}, or go back to ${back} for the ${it} as it was.`}
      </p>
      {state !== "busy" && (
        <div className="flex flex-wrap gap-2">
          {state === "ready" && (
            <button type="button" className="btn-primary rf-wrap max-w-full" onClick={onGo} data-finder-other-go>
              {press} in {there}
            </button>
          )}
          <button type="button" className="btn-secondary rf-wrap max-w-full" onClick={onBack} data-finder-other-back>
            Back to {back}
          </button>
        </div>
      )}
    </div>
  );
}

/** A money field: "$" in front, the number typed as the person likes it (250000, 250k). */
function Money({ id, value, onChange, label }: { id: string; value: string; onChange: (v: string) => void; label?: string }) {
  return (
    <span className="relative block min-w-0 flex-1">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-500" aria-hidden>
        $
      </span>
      <input id={id} className="input rf-input-lead tabular-nums" value={value} onChange={(e) => onChange(e.target.value)} inputMode="numeric" autoComplete="off" aria-label={label} />
    </span>
  );
}

/** A notice that belongs to this search (a zip code that could not be searched, a home no longer in it): quiet, not a banner. */
function Notice({ children, attr }: { children: React.ReactNode; attr: string }) {
  return (
    <p className="flex items-start gap-2.5 rounded-[12px] border border-thin-line bg-thin-soft px-3.5 py-3 text-sm text-ink-900" {...{ [attr]: "" }}>
      <Icon name="alert" className="mt-0.5 h-4 w-4 text-thin" />
      <span>{children}</span>
    </p>
  );
}

/**
 * A search stopped at the ZIP codes' door (2026-12-02, the owner: "$15 per zip code"; lib/billing/zip-gate.ts): which
 * ZIP codes are not open to the person, what each needs, and the ways on. Nothing was searched or charged to get here.
 *   - only the free one needed: "Use my free ZIP code and search";
 *   - ones to buy: "Pay $15" (Stripe's page; the ZIP codes open when Stripe says it was paid);
 *   - both: the free one alone, or the purchase (the free one is offered again once the others are open).
 */
function ZipGateBox({ needs, busy, onUse, onBuy, onCancel }: { needs: ZipNeeds; busy: boolean; /** Open these with what the person already has (the free one, the plan's); `alone`: the search goes on without the ones to buy. */ onUse: (zips: string[], alone: boolean) => void; onBuy: (zips: string[]) => void; onCancel: () => void }) {
  const free = needs.needs.find((n) => n.how === "free")?.zip ?? null;
  const included = needs.needs.filter((n) => n.how === "plan").map((n) => n.zip);
  const mine = needs.needs.filter((n) => n.how !== "buy").map((n) => n.zip);
  const buy = needs.needs.filter((n) => n.how === "buy").map((n) => n.zip);
  const useLabel =
    buy.length > 0
      ? `Search ${mine.join(", ")} only${free && included.length === 0 ? ", free" : ""}`
      : included.length === 0
        ? "Use my free ZIP code and search"
        : free
          ? "Open them and search"
          : included.length === 1
            ? "Use my included ZIP code and search"
            : "Use my included ZIP codes and search";
  // Wherever the page was (a closer look's button is far down it), the box is brought into view.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [needs]);
  // The search could not run right now (the lookups left): said, with nothing to take or to buy.
  if (needs.blocked) {
    return (
      <div ref={box} className="flex flex-col gap-3 rounded-[14px] border border-thin-line bg-thin-soft p-4 text-sm sm:p-5" role="alert" data-finder-zip-gate data-finder-zip-blocked>
        <p className="leading-relaxed text-ink-900">{needs.blocked}</p>
        <div>
          <button type="button" className="btn-secondary" onClick={onCancel}>
            OK
          </button>
        </div>
      </div>
    );
  }
  return (
    <div ref={box} className="flex flex-col gap-3 rounded-[14px] border border-ink-200 bg-white p-4 text-sm sm:p-5" role="alertdialog" aria-label={needs.title} data-finder-zip-gate>
      <p className="text-[15px] font-bold text-ink-950" data-finder-zip-gate-title>
        {needs.title}
      </p>
      <ul className="space-y-1 leading-relaxed text-ink-700" data-finder-zip-gate-lines>
        {needs.lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {needs.open.length > 0 && (
        <p className="text-xs text-ink-500">
          Already open to you: {needs.open.map((o) => `${o.zip} until ${untilWords(new Date(o.until))}`).join(" · ")}.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {buy.length > 0 && (
          <button type="button" className="btn-primary" disabled={busy} onClick={() => onBuy(buy)} data-finder-zip-buy>
            Pay {centsWords(needs.totalCents)}
          </button>
        )}
        {mine.length > 0 && (
          <button type="button" className={buy.length > 0 ? "btn-secondary" : "btn-primary"} disabled={busy} onClick={() => onUse(mine, buy.length > 0)} data-finder-zip-free data-finder-zip-use={included.length ? "plan" : "free"}>
            {useLabel}
          </button>
        )}
        <button type="button" className="btn-secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
      {buy.length > 0 && (
        <p className="text-xs leading-relaxed text-ink-500">
          Paid on Stripe&apos;s page. Nothing is charged until you pay there, and you come back here to search{mine.length ? `; what you already have for ${mine.join(", ")} stays yours` : ""}. Check the ZIP code before you pay: a search that works is not refunded, even if it finds no deals (
          <a href="/refunds" target="_blank" rel="noreferrer" className="underline underline-offset-2">
            Refund Policy
          </a>
          ,{" "}
          <a href="/terms" target="_blank" rel="noreferrer" className="underline underline-offset-2">
            Terms
          </a>
          ).
        </p>
      )}
    </div>
  );
}

/** What a closer look of these homes will do and use, and the yes: under the heading for all the promising ones, in a card for its own. */
function ConfirmCheck({ homes, left, allowance, inCard, onYes, onNo }: { homes: FoundHome[]; left: number | null; /** Where ZIP codes are on sale: the homes each open one lets be checked, and where they stand. */ allowance: { per: number; stand: { zip: string; used: number; of: number }[] } | null; inCard: boolean; onYes: () => void; onNo: () => void }) {
  const n = homes.length;
  const hot = homes.filter((h) => heatShown(h.screen) === "hot").length;
  const weak = n - hot;
  const what =
    weak === 0
      ? n === 1 ? "this hot home" : `these ${n} hot homes`
      : hot === 0
        ? n === 1 ? "this home, whose comparable sales are weak," : `these ${n} homes, whose comparable sales are weak,`
        : `these ${n} homes (${hot} hot, ${weak} whose comparable sales are weak)`;
  return (
    <div className={`space-y-3 text-sm ${inCard ? "mt-3 rounded-[10px] border border-ink-200 bg-desk p-3" : "rounded-[14px] border border-ink-200 bg-white p-4"}`} data-finder-confirm onClick={(e) => e.stopPropagation()}>
      <p className="leading-relaxed text-ink-700">
        RenoFlip will look at {what} one by one: each one&apos;s own public record and the homes sold right around it, searching wider where too few sold nearby, as a full analysis does. That uses about 2 lookups a home, up to 5, so about {n * 2} to {n * 5}
        {left !== null ? `, of the ${left} you have left` : ""}. It works from the search as it was kept, and does not read photos.
      </p>
      {allowance && (
        <p className="text-xs leading-relaxed text-ink-500" data-finder-confirm-allowance>
          Each open ZIP code lets you check up to {allowance.per} of its homes
          {allowance.stand.length > 0 ? ` (so far: ${allowance.stand.map((c) => `${c.zip} ${c.used} of ${c.of}`).join(" · ")})` : ""}. A home checked before does not count again, and one whose check gives no result does not count.
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" className="btn-primary" onClick={onYes}>
          Check {n === 1 ? "it" : "them"}
        </button>
        <button type="button" className="btn-secondary" onClick={onNo}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** The colour of a home's profit: the one rule (lib/engine/deal-line.ts). Green only where the target is reached and
 *  the downside still leaves a profit; a hot pin that loses on the downside is amber here, as in its full analysis. */
const profitTone = (standing: Standing | null) => (standing ? TONE[toneOf(standing)].text : "");

/** The most to pay as every screen shows the offer: whole dollars, rounded down; none below zero. */
const offerWords = (maxOffer: number) => (maxOffer < 0 ? "None" : money(wholeOffer(maxOffer)));

function HeatBadge({ heat, onPhoto = false }: { heat: Heat; onPhoto?: boolean }) {
  return (
    <span className={`inline-block shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${HEAT_STYLE[heat] ?? HEAT_STYLE.unknown} ${onPhoto ? "shadow-[0_1px_4px_rgb(16_24_32_/_0.25)]" : ""}`} data-finder-heat={heat}>
      {HEAT_WORDS[heat] ?? HEAT_WORDS.unknown}
    </span>
  );
}

/**
 * A home as a card (the design's sample-home cards): its picture with its heat, the address and facts, the profit at the
 * asking price in its colour and words, then the asking price, what similar homes sold for, the repair and the most to
 * pay, where to open; Full analysis, Zillow, a closer look of its own, and (an admin's) Sources.
 */
function HomeCard({
  home: h,
  picture,
  selected,
  target,
  repair,
  asOf,
  sources,
  canCheck,
  checking,
  onChoose,
  onCheck,
  onMap,
  confirm,
}: {
  home: FoundHome;
  picture: ReturnType<typeof homePicture>;
  selected: boolean;
  target: number;
  repair: RepairLevel;
  asOf: string;
  sources: boolean;
  canCheck: boolean;
  checking: boolean;
  onChoose: (id: string) => void;
  onCheck: (id: string) => void;
  onMap: (id: string) => void;
  confirm: React.ReactNode;
}) {
  const s = shownScreen(h);
  const l = h.listing;
  const standing = screenStanding(s, l.price, target);
  const heat = heatShown(s);
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <li
      id={`finder-home-${l.id}`}
      className={`group flex scroll-mt-24 flex-col rounded-[14px] border bg-white transition duration-200 motion-reduce:transition-none ${selected ? "border-ink-950 shadow-[0_0_0_1px_var(--color-ink-950),0_14px_30px_#153d3514]" : "border-ink-200 hover:-translate-y-0.5 hover:shadow-[0_14px_30px_#153d3512] motion-reduce:hover:translate-y-0"}`}
      data-finder-card={heat}
      data-selected={selected ? "true" : undefined}
      onClick={() => onChoose(l.id)}
    >
      <HomePicture picture={picture}>
        <HeatBadge heat={heat} onPhoto />
      </HomePicture>
      {/* The home's colour under its picture (2026-12-01, the owner: "in profit, green; in negative, red"): the same
          rule as its profit's own colour and words (lib/engine/deal-line.ts screenStanding). */}
      {standing && <span aria-hidden className={`block h-1.5 ${TONE[toneOf(standing)].bar}`} data-finder-card-tone={toneOf(standing)} />}
      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <h3 className="text-[16px] font-bold leading-snug tracking-tight text-ink-900" data-finder-address>
          {l.address}
        </h3>
        <HomeFacts home={h} inCard />

        <div className="mt-4">
          <p className="text-xs font-semibold text-ink-500">
            Profit at asking <EstMark className="ml-0.5" />
          </p>
          <div className={`mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 ${profitTone(standing)}`} data-finder-profit data-standing={standing ?? undefined}>
            <span className="tabular text-[26px] font-bold leading-none tracking-[-0.04em]">{s.profit !== null ? money(s.profit) : "—"}</span>
            {standing && <StandingChip standing={standing} />}
          </div>
          {s.profit !== null && <p className="mt-1.5 text-xs text-ink-500">After a {repair} repair and every cost of the deal</p>}
        </div>

        <dl className="mt-4 divide-y divide-ink-100 border-y border-ink-100 text-sm">
          <Row label="Asking">
            <span data-finder-asking>{money(l.price)}</span>
          </Row>
          <Row
            label={
              <>
                Similar homes sold for <EstMark className="ml-0.5" />
              </>
            }
            note={s.arv ? `${s.arv.confidence.toLowerCase()} confidence · ${s.arv.comps} sale${s.arv.comps === 1 ? "" : "s"}` : undefined}
            careful={s.careful && s.arv ? `worked from the low end, ${money(s.arv.low)}` : undefined}
          >
            {s.arv ? money(s.arv.point) : "—"}
          </Row>
          <Row label={`Repair (${repair})`}>{s.arv ? money(s.rehab.likely) : "—"}</Row>
          <Row
            label={
              <>
                Most to pay <EstMark className="ml-0.5" />
              </>
            }
          >
            <span data-finder-offer>{s.maxOffer !== null ? offerWords(s.maxOffer) : "—"}</span>
          </Row>
        </dl>
        {/* Its "Why" opens in place: a press on it is not a press on the card (which opens the home's pin). */}
        <div onClick={stop}>
          <OpenAt advice={adviceFor(h, s)} inCard />
        </div>
        <HereLine market={h.market} />
        <ListedBy agent={l.agent} office={l.office} />

        <div className="mt-auto pt-4">
          <FullAnalysisLink home={h} repair={repair} target={target} asOf={asOf} attr="data-finder-card-analyze" className="btn-primary w-full" />
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <a href={zillowHref(l.address)} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-semibold text-ink-700 underline decoration-ink-300 underline-offset-2 hover:text-ink-950" onClick={stop}>
              Zillow <Icon name="external" className="h-3.5 w-3.5" />
            </a>
            {canCheck && (
              <button type="button" className="inline-flex items-center gap-1 font-semibold text-ink-700 underline decoration-ink-300 underline-offset-2 hover:text-ink-950" onClick={(e) => { stop(e); onCheck(l.id); }} data-finder-card-check>
                <Icon name="check" className="h-3.5 w-3.5" />
                {heat === "check" ? "Check its comps" : "Check this one"}
              </button>
            )}
            {checking && (
              <span className="inline-flex items-center gap-1.5 text-ink-500" data-finder-card-checking>
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-ink-200 border-t-orange motion-reduce:animate-none" aria-hidden />
                Checking…
              </span>
            )}
            <button type="button" className="inline-flex items-center gap-1 font-semibold text-ink-700 underline decoration-ink-300 underline-offset-2 hover:text-ink-950 lg:hidden" onClick={(e) => { stop(e); onMap(l.id); }} data-finder-card-map>
              <Icon name="map" className="h-3.5 w-3.5" />
              On the map
            </button>
            {sources && <SourcesLink listing={l} />}
          </div>
          {confirm}
        </div>
      </div>
    </li>
  );
}

function Row({ label, children, note, careful }: { label: React.ReactNode; children: React.ReactNode; note?: string; /** Weak comparable sales: the first look is worked from the low end, said as on the table's row. */ careful?: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 py-2">
      <dt className="text-ink-500">{label}</dt>
      <dd className="text-right font-semibold tabular-nums text-ink-900">{children}</dd>
      {note && <dd className="col-span-2 mt-0.5 text-right text-[11px] text-ink-500">{note}</dd>}
      {careful && (
        <dd className="col-span-2 mt-0.5 text-right text-[11px] font-semibold text-thin" data-finder-card-careful>
          {careful}
        </dd>
      )}
    </div>
  );
}

/** The list view: the table of every home, a row each (wide screens). */
function HomesTable({ homes, selected, onChoose, target, repair, asOf, sources }: { homes: FoundHome[]; selected: string | null; onChoose: (id: string) => void; target: number; repair: RepairLevel; asOf: string; sources: boolean }) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm" data-finder-list>
        <thead className="bg-ink-50 text-left text-xs uppercase tracking-wide text-ink-500">
          <tr>
            <th className="px-3 py-2"> </th>
            <th className="px-3 py-2">Home</th>
            <th className="px-3 py-2 text-right">Asking</th>
            <th className="px-3 py-2 text-right">
              Similar homes sold for <EstMark className="normal-case" />
            </th>
            <th className="px-3 py-2 text-right">Repair</th>
            <th className="px-3 py-2 text-right">
              Profit at asking <EstMark className="normal-case" />
            </th>
            <th className="px-3 py-2 text-right">
              Most to pay <EstMark className="normal-case" />
            </th>
            <th className="px-3 py-2"> </th>
          </tr>
        </thead>
        <tbody>
          {homes.map((h) => {
            const s = shownScreen(h);
            const l = h.listing;
            const standing = screenStanding(s, l.price, target);
            const heat = heatShown(s);
            return (
              <tr key={l.id} className={`border-t border-ink-100 align-top ${selected === l.id ? "bg-ink-50" : ""}`} data-finder-home={heat} onClick={() => onChoose(l.id)}>
                <td className="px-3 py-2">
                  <HeatBadge heat={heat} />
                </td>
                <td className="px-3 py-2">
                  <div className="font-medium" data-finder-address>
                    {l.address}
                  </div>
                  <HomeFacts home={h} />
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{money(l.price)}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {s.arv ? (
                    <>
                      {money(s.arv.point)}
                      <div className="text-xs text-ink-500">
                        {s.arv.confidence.toLowerCase()} confidence · {s.arv.comps} sale{s.arv.comps === 1 ? "" : "s"}
                      </div>
                      {s.careful && (
                        <div className="text-xs font-semibold text-thin" data-finder-careful>
                          worked from the low end, {money(s.arv.low)}
                        </div>
                      )}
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
                  <HereLine market={h.market} look="row" />
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-xs">
                  <a href={zillowHref(l.address)} target="_blank" rel="noreferrer noopener" className="underline" onClick={(e) => e.stopPropagation()}>
                    Zillow
                  </a>
                  <FullAnalysisLink home={h} repair={repair} target={target} asOf={asOf} attr="data-finder-analyze" className="ml-3 font-medium underline" />
                  {sources ? <SourcesLink listing={l} className="ml-3" /> : null}
                  <ListedBy agent={l.agent} office={l.office} look="row" />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** A home's rooms, size, year and days listed; why it could not be valued; and what its closer look was against. */
function HomeFacts({ home: h, inCard = false }: { home: FoundHome; inCard?: boolean }) {
  const l = h.listing;
  return (
    <>
      <div className={`text-xs text-ink-500 ${inCard ? "mt-1" : ""}`}>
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

/**
 * Full analysis of a home, in a new tab, so that the search stays where it is. The click leaves the note that starts the
 * analysis there, once (lib/finder/hand-off.ts); the link alone starts nothing. The search's repair and the home's market
 * as the search read it go with it.
 */
function FullAnalysisLink({ home: h, repair, target, asOf, attr, className }: { home: FoundHome; repair: RepairLevel; /** The profit the search asked for: the analysis is held to it (RF-01). */ target: number; /** The search's day: its market goes with the link. */ asOf: string; attr: "data-finder-analyze" | "data-finder-card-analyze"; className: string }) {
  const l = h.listing;
  return (
    <a
      href={analyzeHref({ address: l.address, price: l.price, beds: l.beds, baths: l.baths, sqft: l.sqft }, repair, listingMarketOf(h, asOf), target)}
      target="_blank"
      rel="noopener"
      className={className}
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
  );
}

/** Admins only: which listing sites RenoFlip's server can read this home from (Admin → Listing sources), filled in with it. */
function SourcesLink({ listing: l, className = "" }: { listing: FoundHome["listing"]; className?: string }) {
  return (
    <a href={sourcesHref(l)} target="_blank" rel="noopener" className={`text-ink-500 underline ${className}`} onClick={(e) => e.stopPropagation()} data-finder-sources>
      Sources
    </a>
  );
}

/** Admin → Listing sources, filled in with this home: its address, asking price and MLS number (RentCast's listing record). */
function sourcesHref(l: FoundHome["listing"]): string {
  const params = new URLSearchParams({ address: l.address, price: String(Math.round(l.price)) });
  if (l.mlsNumber) params.set("mls", l.mlsNumber);
  return `/app/admin/sources?${params.toString()}`;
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
        <details className="mt-1" onClick={(e) => e.stopPropagation()}>
          <summary className="cursor-pointer text-ink-700 underline">
            The {comps.length} sale{comps.length === 1 ? "" : "s"} the value was drawn from
          </summary>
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
