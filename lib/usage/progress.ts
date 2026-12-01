/**
 * What the workspace's Home says about a person (2026-11-30, the owner: "still hard to understand flow at dash
 * boart"): the four steps the product is made of, which of them this person has done and which comes next, where their
 * month stands in plain words, and which of their saved deals come first.
 *
 * Everything is read from what the database already holds about them (their runs, their saved deals, their lookups):
 * no new table, and nothing here makes anything up. A thing that could not be read is not counted as done and is not
 * given a number.
 *
 * Pure: the rules and the words. app/app/page.tsx reads the database and shows them.
 */
import { allowanceWords, nextRunUses, offerWords, type NextRun, type UsageSummary } from "./limits";
import type { PictureAllowance } from "./pictures";
import { dealStanding, type Standing } from "../engine/deal-line";
import { NEEDS_RESALE, isDemoProvider } from "../data/demo";

/** What this person has done so far. */
export interface Done {
  /** A search of theirs in Find deals was answered: at least one ZIP code read, from the provider or from what was kept (lib/usage/progress-store.ts noteSearched). A search that failed is not one. */
  searched: boolean;
  /** A full analysis or a Quick numbers run of theirs finished. */
  analysed: boolean;
  /** How many deals they have saved. */
  saved: number;
  /** One of their saved deals holds a Deal Studio scenario. */
  scenario: boolean;
  /** An AI picture of a room was made for them. */
  pictured: boolean;
}

export const NOTHING_DONE: Done = { searched: false, analysed: false, saved: 0, scenario: false, pictured: false };

export type StepKey = "house" | "line" | "plan" | "save";
/** done: their own data says so. next: the first one that is not. later: after that. */
export type StepState = "done" | "next" | "later";

export interface PathStep {
  key: StepKey;
  n: 1 | 2 | 3 | 4;
  title: string;
  /** What happens in this step, in a sentence. */
  what: string;
  state: StepState;
  /** The state in words, so it is never the colour alone: "Done", "Start here", "Next", "Later". */
  stateWords: string;
  /** What their own data says about it, when it says anything. */
  note: string | null;
  /** Where it happens. */
  href: string;
  /** What that link is called. */
  go: string;
}

/**
 * The four steps, each marked from the person's own data:
 *
 *   1 Find or bring a house     done once a search of theirs in Find deals was answered, or step 2 is done
 *   2 Read the deal line        done once an analysis or Quick numbers run of theirs finished (a saved deal is one)
 *   3 Tune the plan (and see it renovated, where AI pictures are set up)
 *                               done once a deal of theirs holds a scenario, or a picture was made for them
 *   4 Save and compare          done once a deal is saved
 *
 * The first step that is not done is the next one; a person who has done nothing is told to start at step 1.
 * `latestDeal`: their most recent saved deal, where a step can be done on it. `pictures`: AI pictures are set up here.
 */
export function pathSteps(done: Done, at: { latestDeal?: string | null; pictures: boolean }): PathStep[] {
  const deal = at.latestDeal ? `/app/deals/${at.latestDeal}` : null;
  const brought = done.analysed || done.saved > 0;
  const is: Record<StepKey, boolean> = {
    house: done.searched || brought,
    line: brought,
    plan: done.scenario || (at.pictures && done.pictured),
    save: done.saved > 0,
  };
  const order: StepKey[] = ["house", "line", "plan", "save"];
  const next = order.find((k) => !is[k]) ?? null;
  const nothing = !order.some((k) => is[k]);
  const state = (k: StepKey): StepState => (is[k] ? "done" : k === next ? "next" : "later");
  const words = (k: StepKey): string => (is[k] ? "Done" : k === next ? (nothing ? "Start here" : "Next") : "Later");

  const planNote = (() => {
    const made = at.pictures && done.pictured;
    if (done.scenario && made) return "You saved a scenario and made a picture.";
    if (done.scenario) return "You saved a scenario.";
    if (made) return "You made a picture.";
    return null;
  })();

  const steps: Omit<PathStep, "state" | "stateWords" | "n">[] = [
    {
      key: "house",
      title: "Find or bring a house",
      what: "Search the homes for sale in your ZIP codes, or paste the link of one you found.",
      note: brought ? "You have brought a house." : done.searched ? "You have searched Find deals." : null,
      // "Start here" stands above the steps on the page.
      href: "#start",
      go: is.house ? "Start another house" : "Go to Start here",
    },
    {
      key: "line",
      title: "Read the deal line",
      what: "For sale at, offer up to, put in, sells for about, you make about. Green makes your target, amber is thin, red loses money.",
      note: brought ? (done.saved > 0 ? "It is at the top of each saved deal." : "It is at the top of every result.") : null,
      href: deal ?? "/app/analyze",
      go: deal ? "Open your latest deal" : "Check a house",
    },
    {
      key: "plan",
      title: at.pictures ? "Tune the plan and see it renovated" : "Tune the plan",
      what: at.pictures
        ? "On a result, change the price, the work and the timeline, and ask for an AI concept picture of a room after the work."
        : "On a result, change the price, the work and the timeline, and watch the numbers follow.",
      note: planNote,
      href: deal ?? "/app/analyze",
      go: deal ? "Open your latest deal" : "It is on every result",
    },
    {
      key: "save",
      title: "Save and compare",
      what: "Save a result and it stays in My deals with its numbers, so you can put houses side by side.",
      note: done.saved > 0 ? `${done.saved} deal${done.saved === 1 ? "" : "s"} saved.${done.saved === 1 ? " Save a second one to compare." : ""}` : null,
      href: done.saved > 0 ? "/app/deals" : "/app/analyze",
      go: done.saved > 0 ? "Open My deals" : "Save is under every result",
    },
  ];
  return steps.map((s, i) => ({ ...s, n: (i + 1) as PathStep["n"], state: state(s.key), stateWords: words(s.key) }));
}

const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

export interface MonthWords {
  /** "Your free analysis: available · 10 pictures and 5 staged pictures left", "3 of 20 full analyses used · …" */
  sentence: string;
  /** The period's analyses, for the bar (a plan, an admin). Null without a plan, or when it could not be read. */
  bar: { used: number; limit: number } | null;
  /** "17 left. Your plan renews on December 30." Null when it could not be read. */
  detail: string | null;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * A person's allowance in plain words (2026-12-01: the free first analysis, once per account; a plan's billing cycle;
 * an admin's month). `analyses`: null when it could not be read. `pictures`: null where AI pictures are not set up
 * (nothing is said about them); an allowance marked unread says only what the month allows.
 * The numbers are the ones the limits enforce (lib/usage/limits.ts usageSummary, lib/usage/pictures.ts), an admin's
 * own month included: nothing is typed here.
 */
export function monthWords(analyses: UsageSummary | null, pictures: PictureAllowance | null): MonthWords {
  const parts: string[] = [];
  let bar: MonthWords["bar"] = null;
  let detail: string | null = null;
  if (!analyses) {
    parts.push("Your full analyses could not be read just now");
  } else if (analyses.first) {
    parts.push(allowanceWords(analyses));
    const next = nextRunUses(analyses);
    detail =
      next === "first"
        ? "Once per account. It counts only when a run gives a result."
        : next === "single"
          ? "Each full analysis from here uses one of the single analyses you bought."
          : `Your report stays in your workspace.${offerWords(analyses.offers)}`;
  } else if (analyses.limit === 0) {
    parts.push("Full analyses are switched off just now");
  } else {
    parts.push(`${analyses.used} of ${count(analyses.limit, "full analysis", "full analyses")} used`);
    bar = { used: analyses.used, limit: analyses.limit };
    const left = Math.max(0, analyses.limit - analyses.used);
    detail = `${left === 0 ? "None left" : `${left} left`}. ${analyses.plan === "plan" ? `Your plan renews on ${longDate(analyses.resetsOn)}; unused ones do not roll over.` : `The count starts again on ${longDate(analyses.resetsOn)}.`}`;
  }
  if (pictures) {
    if (pictures.unread) {
      parts.push(`up to ${count(pictures.picture.limit, "picture", "pictures")} and ${count(pictures.stage.limit, "staged picture", "staged pictures")} a month`);
    } else {
      const p = Math.max(0, pictures.picture.limit - pictures.picture.used);
      const s = Math.max(0, pictures.stage.limit - pictures.stage.used);
      parts.push(`${count(p, "picture", "pictures")} and ${count(s, "staged picture", "staged pictures")} left`);
    }
  }
  return { sentence: parts.join(" · "), bar, detail };
}

/**
 * What Home's link box says under its button: what the press uses (2026-12-01: shown before a run starts), or, when it
 * would be turned away, why and how to continue. `left`: everything left to run on (null when it could not be read).
 * `off`: full analyses are switched off on this site. `next`: what the next run would use (lib/usage/limits.ts
 * nextRunUses).
 */
export function linkBoxNote(left: number | null, off: boolean, next: NextRun | null = null): string {
  if (off) return "Full analyses are switched off just now, so this one will be turned away. Quick numbers still works.";
  if (left === 0 || next === "none") return "You have no full analyses left, so this one will be turned away: choose how to continue under Plan & billing. Quick numbers still works.";
  if (next === "first") return "The button starts your free analysis. It counts only when it gives a result.";
  if (next === "single") return "The button starts a full analysis: it uses one of the single analyses you bought.";
  if (next === "plan") return "The button starts a full analysis: one of your plan's this cycle.";
  if (next === "month") return "The button starts a full analysis: one of this month's.";
  return "The button starts a full analysis.";
}

/** What a list needs of a saved deal to say where it stands (the Deal table's columns). */
export interface DealFigures {
  askingPrice: number;
  maxOffer: number;
  profit: number;
  verdict: string;
  provider: string | null;
}

/**
 * Where a saved deal stands, as its card and its own page say it (lib/engine/deal-line.ts): a list keeps neither the
 * target nor the downside figure, so the target is told by the price against the most to offer, and the downside by
 * the saved verdict (TIGHT with the target made is the engine's "not on the downside"). The verdict that says to
 * check is never beside green: CHECK THE COMPS is "comps", CHECK FIRST "check" (both amber). Pass the verdict as it
 * reads today (lib/deal-scenarios.ts verdictsToday) for a deal saved before 2026-11-30.
 */
export const savedStanding = (d: DealFigures): Standing => dealStanding({ profit: d.profit, purchasePrice: d.askingPrice, maxAllowableOffer: d.maxOffer, holdsOnDownside: d.verdict !== "TIGHT", verdict: d.verdict });

/** A deal with no sold prices behind it whose person has not entered a resale value yet: no figure to rank it by. */
export const waitsForResale = (d: Pick<DealFigures, "verdict">): boolean => d.verdict === NEEDS_RESALE;

const RANK: Record<Standing, number> = { makes: 0, comps: 1, check: 1, downside: 2, short: 3, none: 4, loss: 5 };

/**
 * The deals to show first: those on real sold prices before those on made-up demo sales (a demo's profit is not a
 * profit), then by where they stand (on target first, then the ones to check), then by profit. A deal still waiting
 * for the person's resale value has no profit to rank by: after every one that has. Never more than `most`.
 */
export function bestDeals<T extends DealFigures>(deals: T[], most = 3): T[] {
  return deals
    .map((d, i) => ({ d, i, demo: isDemoProvider(d.provider) ? 1 : 0, rank: waitsForResale(d) ? 9 : RANK[savedStanding(d)] }))
    .sort((a, b) => a.demo - b.demo || a.rank - b.rank || b.d.profit - a.d.profit || a.i - b.i)
    .slice(0, Math.max(0, most))
    .map((x) => x.d);
}

/** Why a saved deal is on Home's "To check" list. */
export type LookReason = "check-the-comps" | "check-first" | "check-first-open" | "needs-resale" | "scenario-check-the-comps" | "scenario-resale-above-full" | "scenario-check-first" | "review-resale";

/** What Home knows of a saved deal's scenario (lib/usage/progress-store.ts scenarioFacts). */
export interface ScenarioMarks {
  reviewOpen: boolean;
  /** The verdict the scenario's own numbers came to, when it says one (as it reads today: lib/deals.ts scenarioVerdictToday). */
  verdict: string | null;
  /** Why it came to CHECK FIRST, where that is known. */
  why?: "resale-above-full" | "saved-before" | null;
}

/**
 * The saved deals with something to check, each with why (2026-11-30, confidence per house):
 *
 *   check-the-comps            the verdict is CHECK THE COMPS: the numbers work, on weak comparable sales;
 *   check-first                the verdict is CHECK FIRST: a deal saved before 28 November, worked on the fully
 *                              renovated value (lib/engine/gate.ts regated keeps it so);
 *   check-first-open           the verdict is CHECK FIRST and it could not be read again today: no reason is given;
 *   needs-resale               no sold prices were found, and the person has not entered their resale value yet;
 *   scenario-check-the-comps   the analysis says something else, and the person's own scenario comes to CHECK THE COMPS;
 *   scenario-resale-above-full … or to CHECK FIRST for a resale they typed above the fully renovated value;
 *   scenario-check-first       … or to CHECK FIRST for a reason not known here: no reason is given;
 *   review-resale              the scenario changed the work and the resale it is worked on has not been confirmed.
 *
 * Pass the deals with their verdicts as they read today (lib/deal-scenarios.ts verdictsToday), and the scenarios with
 * theirs (scenarioVerdictsToday). `read`: the ids whose verdict was read again today; a CHECK FIRST not among them
 * (the read failed) is given no reason. Absent: every one was. In the order given, never more than `most`.
 */
export function needsALook<T extends { id: string; verdict: string }>(deals: T[], scenarios: ReadonlyMap<string, ScenarioMarks>, most = 4, read?: ReadonlySet<string>): { deal: T; why: LookReason[] }[] {
  const out: { deal: T; why: LookReason[] }[] = [];
  for (const deal of deals) {
    const why: LookReason[] = [];
    const scenario = scenarios.get(deal.id);
    if (deal.verdict === "CHECK THE COMPS") why.push("check-the-comps");
    else if (deal.verdict === "CHECK FIRST") why.push(!read || read.has(deal.id) ? "check-first" : "check-first-open");
    else if (deal.verdict === NEEDS_RESALE) why.push("needs-resale");
    else if (scenario?.verdict === "CHECK THE COMPS") why.push("scenario-check-the-comps");
    else if (scenario?.verdict === "CHECK FIRST") why.push(scenario.why === "resale-above-full" ? "scenario-resale-above-full" : "scenario-check-first");
    if (scenario?.reviewOpen) why.push("review-resale");
    if (why.length) out.push({ deal, why });
    if (out.length === most) break;
  }
  return out;
}

export const LOOK_WORDS: Record<LookReason, string> = {
  "check-the-comps": "Check the comps: the numbers work, but the comparable sales are weak. How weak, and the range, are on its resale.",
  "check-first": "Check first: worked out before 28 November, on the fully renovated value. Analyse the house again for today's rule.",
  "needs-resale": "Needs your resale value: no sold prices were found, so the offer and the profit wait for the one you expect.",
  "scenario-check-the-comps": "Your scenario says check the comps: its comparable sales are weak.",
  "scenario-resale-above-full": "Your scenario says check first: its resale is above the house's fully renovated value.",
  "scenario-check-first": "Your scenario says check first: open it to see why.",
  "check-first-open": "Check first: open it to see why.",
  "review-resale": "Your scenario changed the work: confirm the resale it is worked on.",
};
