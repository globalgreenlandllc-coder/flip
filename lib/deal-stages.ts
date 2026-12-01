/**
 * Deal stages (2026-12-01, the owner's design: My deals, "One deal. Every stage."): where a saved deal is, moved by
 * the person by hand, from saved to completed, or set aside as passed. A stage is the person's own record of progress:
 * it sends no offer, proves no purchase and records no sale (the design's brief), and moving a deal never changes its
 * analysis (the payload, the seal, the columns the analysis wrote).
 *
 * The design's stages hold no facts (the comparison of 2026-12-01 flagged it). Here each move may carry a few, all
 * optional and never required: the offer planned; the offer made and its day; the price paid and the day the work
 * started; the price it sold for, what the renovation really cost and the day it sold. With the last ones a completed
 * deal can say how the estimate compared (howItWent): the start of an accuracy record, built only on what the person
 * entered, never on a guess.
 *
 * Pure: no React, no database.
 */

/** The pipeline, in order. */
export const PIPELINE = ["saved", "offer-planned", "offer-made", "renovating", "completed"] as const;
export type PipelineStage = (typeof PIPELINE)[number];
/** Every stage a deal can be at: the pipeline, and passed (set aside: kept, not counted in the pipeline). */
export type Stage = PipelineStage | "passed";
export const STAGES: Stage[] = [...PIPELINE, "passed"];

export const isStage = (s: unknown): s is Stage => typeof s === "string" && (STAGES as string[]).includes(s);
/** A stage as stored, read safely: anything else reads as saved (a row written before stages, or a value not known). */
export const stageOf = (s: unknown): Stage => (isStage(s) ? s : "saved");

/** A tab of My deals: every deal in the pipeline ("all"), one stage, or the deals passed on. */
export type StageTab = "all" | Stage;
export const STAGE_TABS: StageTab[] = ["all", ...PIPELINE, "passed"];
/** The tab an address asks for (`?stage=`), All deals when it names none it knows. */
export const stageTabOf = (asked: unknown): StageTab => (typeof asked === "string" && (STAGE_TABS as string[]).includes(asked) ? (asked as StageTab) : "all");

/** What a stage is called, what it means (the design's words) and what its empty view says. */
export const STAGE_INFO: Record<Stage, { label: string; what: string; empty: { title: string; body: string } }> = {
  saved: {
    label: "Saved deals",
    what: "Deals you saved and are still considering.",
    empty: { title: "No saved deals here", body: "Save an analysis and it starts here. Move it on when you decide to go for it." },
  },
  "offer-planned": {
    label: "Offer planned",
    what: "Deals you want to make an offer on.",
    empty: { title: "No offers planned", body: "Move a saved deal here when you decide to make an offer. You can note the price you plan to offer." },
  },
  "offer-made": {
    label: "Offer made",
    what: "Offers you have submitted and are following up on.",
    empty: { title: "No offers made", body: "Move a deal here once your offer is in. RenoFlip sends nothing: it is your note of the offer and its day." },
  },
  renovating: {
    label: "Renovating",
    what: "Properties you have bought and are renovating.",
    empty: { title: "Nothing being renovated", body: "Move a deal here when you have bought it and the work has started. You can note the price you paid." },
  },
  completed: {
    label: "Completed",
    what: "Finished projects, kept together for reference.",
    empty: { title: "No finished projects yet", body: "Move a deal here when it has sold. Add the sale price and what the work cost, and the deal shows how the estimate compared." },
  },
  passed: {
    label: "Passed",
    what: "Deals you decided not to pursue. Kept, but out of the pipeline.",
    empty: { title: "Nothing passed on", body: "Deals you decide not to pursue can be set aside here, out of the pipeline. Nothing is deleted." },
  },
};

/** One fact a stage may hold: money in whole dollars, or a day. */
export interface FactField {
  key: "offer" | "date" | "paid" | "start" | "sale" | "cost";
  label: string;
  /** In a line of what was noted: "planned offer $410,000", "sold Dec 3, 2026". */
  short: string;
  kind: "money" | "date";
  /** How far ahead of today the day may be: a day that already happened (1: today, allowing for time zones), or one planned. */
  ahead?: number;
}

export const FACT_FIELDS: Record<Stage, FactField[]> = {
  saved: [],
  "offer-planned": [{ key: "offer", label: "The offer you plan", short: "planned offer", kind: "money" }],
  "offer-made": [
    { key: "offer", label: "The offer you made", short: "offer", kind: "money" },
    { key: "date", label: "The day you made it", short: "made", kind: "date", ahead: 1 },
  ],
  renovating: [
    { key: "paid", label: "The price you paid", short: "paid", kind: "money" },
    { key: "start", label: "The day the work started", short: "work started", kind: "date", ahead: 366 },
  ],
  completed: [
    { key: "sale", label: "The price it sold for", short: "sold for", kind: "money" },
    { key: "cost", label: "What the renovation really cost", short: "renovation", kind: "money" },
    // Also here, so a deal moved straight to Completed can still be compared in full (filled in from Renovating's).
    { key: "paid", label: "The price you paid", short: "paid", kind: "money" },
    { key: "date", label: "The day it sold", short: "sold", kind: "date", ahead: 1 },
  ],
  passed: [],
};

/** The facts one stage holds: whole dollars and days (YYYY-MM-DD), each only where the person entered it. */
export type Facts = Partial<Record<FactField["key"], number | string>>;
/** Every stage's facts a deal keeps, by stage. */
export type StageFacts = Partial<Record<Stage, Facts>>;

const MAX_MONEY = 100_000_000;
const EARLIEST = "2000-01-01";
const DAY_MS = 86_400_000;

/** A money figure as typed ("$425,000", "425000", 425000): whole dollars, 0 to 100 million; null when it is not one. */
export function readMoney(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[$,\s]/g, "")) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > MAX_MONEY) return null;
  return Math.round(n);
}

/** A day as YYYY-MM-DD that is a real calendar day, not before 2000 and at most `ahead` days after `today`; null otherwise. */
export function readDay(v: unknown, today: Date, ahead: number): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = Date.parse(`${v}T00:00:00Z`);
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== v) return null;
  if (v < EARLIEST) return null;
  const latest = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) + ahead * DAY_MS).toISOString().slice(0, 10);
  return v <= latest ? v : null;
}

/**
 * The facts sent with a move, checked for the stage moved to: only that stage's fields; each empty one left out; a
 * money figure that is not 0 to 100 million, or a day that is not a real day in range, refuses the move with a plain
 * message (nothing is half-kept).
 */
export function checkFacts(stage: Stage, sent: unknown, today: Date): { ok: true; facts: Facts } | { ok: false; error: string } {
  const fields = FACT_FIELDS[stage];
  const input = sent && typeof sent === "object" && !Array.isArray(sent) ? (sent as Record<string, unknown>) : {};
  const facts: Facts = {};
  for (const f of fields) {
    const raw = input[f.key];
    if (raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "")) continue;
    if (f.kind === "money") {
      const n = readMoney(raw);
      if (n === null) return { ok: false, error: `${f.label}: enter an amount in dollars, from $0 to $100,000,000.` };
      facts[f.key] = n;
    } else {
      const d = readDay(typeof raw === "string" ? raw.trim() : raw, today, f.ahead ?? 1);
      if (d === null) return { ok: false, error: `${f.label}: enter a real day${(f.ahead ?? 1) <= 1 ? ", not in the future" : " within the next year"}, from 2000 on.` };
      facts[f.key] = d;
    }
  }
  return { ok: true, facts };
}

/** The facts a deal keeps, read safely from the stored text: every value checked again; anything that does not read is dropped. */
export function readStageFacts(text: string | null | undefined, today = new Date()): StageFacts {
  if (!text) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const out: StageFacts = {};
  for (const stage of STAGES) {
    const sent = (parsed as Record<string, unknown>)[stage];
    if (sent === undefined) continue;
    if (FACT_FIELDS[stage].length === 0 || !sent || typeof sent !== "object" || Array.isArray(sent)) continue;
    // Days kept are read with room for any day already accepted (a stored day is never refused for having passed). A
    // stage kept with nothing in it is kept so: its details were saved, and emptied (keptFor reads that).
    const checked = checkFacts(stage, sent, new Date(today.getTime() + 366 * DAY_MS));
    if (checked.ok) out[stage] = checked.facts;
  }
  return out;
}

/**
 * A deal's facts with one stage's replaced by its form as it was sent: a field left empty is no longer kept (clearing a
 * figure removes it), and a form sent empty keeps the stage as saved with nothing in it. `entered` null: no form was
 * sent (Skip the details, or a stage with no fields), and that stage's facts are kept as they were.
 */
export function withFacts(kept: StageFacts, stage: Stage, entered: Facts | null): StageFacts {
  if (entered === null || FACT_FIELDS[stage].length === 0) return kept;
  return { ...kept, [stage]: entered };
}

/**
 * What a stage's form starts from: its own figures; Completed's, until its details are first saved, with the price
 * paid noted at Renovating filled in for the person to keep or change. A fill in the form only: the comparison never
 * takes Renovating's figure (howItWent), so a price paid cleared at Completed stays cleared.
 */
export function keptFor(stage: Stage, facts: StageFacts): Facts | undefined {
  if (stage === "completed" && facts.completed === undefined && facts.renovating?.paid !== undefined) return { paid: facts.renovating.paid };
  return facts[stage];
}

/** How many deals are at each stage, and `all`: the pipeline's (every stage but passed). */
export function stageCounts(rows: { stage: string | null | undefined }[]): Record<Stage, number> & { all: number } {
  const counts = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  for (const r of rows) counts[stageOf(r.stage)]++;
  return { ...counts, all: rows.length - counts.passed };
}

/** The same from a grouped count (the database's groupBy). */
export function stageCountsFrom(groups: { stage: string; _count: { _all: number } }[]): Record<Stage, number> & { all: number } {
  const counts = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  let total = 0;
  for (const g of groups) {
    counts[stageOf(g.stage)] += g._count._all;
    total += g._count._all;
  }
  return { ...counts, all: total - counts.passed };
}

/**
 * The analysis' own figures a completed deal is compared with (the report's deal), each null when the deal was saved
 * without it (an older deal, or one still waiting for its resale value).
 */
export interface Estimate {
  /** The resale the deal was worked out on. */
  resale: number | null;
  /** The asking price the deal was worked out at. */
  price: number | null;
  /** The renovation with its reserve: the report's own "put in" figure. */
  renovation: number | null;
}

export interface Compared {
  key: "resale" | "price" | "renovation" | "spread";
  label: string;
  /** What the row's two figures are, where the label alone does not say. */
  note?: string;
  /** Null: the deal has no such estimate. */
  estimate: number | null;
  /** Null: not entered (nothing is guessed). */
  actual: number | null;
}

/**
 * How a completed deal went against its estimate: the sale against the resale, the price paid against the asking
 * price the deal was worked out at, the renovation against the plan's (with its reserve, as the report shows it), and,
 * only when all three were entered, what was left between them ("sale − price − renovation", before the costs of
 * buying, holding, financing and selling, which are not entered). Only Completed's own figures are compared: the price
 * paid noted at Renovating fills Completed's form, never this. An estimate the deal does not have is null (its row
 * says so). `missing`: what to add to compare more. Nothing is worked out from a figure that was not entered.
 */
export function howItWent(est: Estimate, facts: StageFacts): { rows: Compared[]; missing: string[] } {
  const sale = typeof facts.completed?.sale === "number" ? facts.completed.sale : null;
  const cost = typeof facts.completed?.cost === "number" ? facts.completed.cost : null;
  const paid = typeof facts.completed?.paid === "number" ? facts.completed.paid : null;
  const rows: Compared[] = [
    { key: "resale", label: "Sold for", note: "against the resale it was worked out on", estimate: est.resale, actual: sale },
    { key: "price", label: "Asking price", note: "against the price you paid", estimate: est.price, actual: paid },
    { key: "renovation", label: "Renovation, with reserve", note: "against what the work cost", estimate: est.renovation, actual: cost },
  ];
  if (sale !== null && paid !== null && cost !== null) {
    const estimate = est.resale !== null && est.price !== null && est.renovation !== null ? est.resale - est.price - est.renovation : null;
    rows.push({ key: "spread", label: "Left after price and work", note: "Before the costs of buying, holding, financing and selling", estimate, actual: sale - paid - cost });
  }
  const missing = [sale === null ? "the sale price" : null, cost === null ? "what the renovation cost" : null, paid === null ? "the price you paid" : null].filter((m): m is string => m !== null);
  return { rows, missing };
}

/** Where the moves are kept (lib/deal-stages-store.ts on the database; a map in the tests). */
export interface StageStore {
  /** The deal's stage, kept facts and their version, when it is this person's; null when it is not (or does not exist). */
  read(userId: string, dealId: string): Promise<{ stage: string; stageFacts: string | null; stageVersion: number } | null>;
  /**
   * Write the move (raising the version by one) only if the deal is still at `from` and at `version`; false when it is
   * not (moved, or its details saved, since).
   */
  write(move: { userId: string; dealId: string; from: Stage; to: Stage; version: number; stageFacts: string | null; facts: Facts | null; at: Date }): Promise<boolean>;
}

export type MoveResult = { ok: true; stage: Stage; facts: StageFacts; version: number } | { ok: false; error: string };

const NOT_FOUND = "That deal could not be found.";
const movedSince = (at: Stage) => `This deal was moved to ${STAGE_INFO[at].label} in another tab or window. Reload the page to see it.`;
const changedSince = "This deal's details were changed in another tab or window. Reload the page to see them.";
const OUT_OF_DATE = "This page is out of date. Reload it to see the deal as it is now.";

/**
 * Move a saved deal from one stage to another, for its owner only, with the facts entered at the move (all optional).
 * A move touches the stage only: the analysis (the payload, its seal, the columns it wrote) is never read or written.
 *
 * Another tab or person may have moved the deal, or saved its details, since the page was drawn: the move names the
 * stage it moves FROM and the version of the deal's stage and facts the page showed, and is written only while the deal
 * is still at both (the store's conditional write); otherwise nothing is written and the person is told, so a stale page
 * never silently replaces a newer move or newer figures.
 *
 * `facts`: the stage's form as sent, each field as typed (an empty one clears that figure); absent when no form was
 * sent (Skip the details, a stage with no fields), when the stage's figures are kept as they were.
 */
export async function moveStage(store: StageStore, userId: string | null, input: { dealId: unknown; from: unknown; to: unknown; facts?: unknown; version?: unknown }, now = new Date()): Promise<MoveResult> {
  if (!userId) return { ok: false, error: "Sign in to move a deal." };
  const { dealId, from, to, version } = input;
  if (typeof dealId !== "string" || dealId.length === 0 || dealId.length > 100) return { ok: false, error: NOT_FOUND };
  if (!isStage(to) || !isStage(from)) return { ok: false, error: "That stage is not one RenoFlip knows." };
  if (typeof version !== "number" || !Number.isInteger(version) || version < 0) return { ok: false, error: OUT_OF_DATE };
  const sent = input.facts === undefined || input.facts === null ? null : input.facts;
  const checked = checkFacts(to, sent, now);
  if (!checked.ok) return checked;
  const entered = sent === null ? null : checked.facts;
  const deal = await store.read(userId, dealId);
  if (!deal) return { ok: false, error: NOT_FOUND };
  const at = stageOf(deal.stage);
  if (at !== from) return { ok: false, error: movedSince(at) };
  if (deal.stageVersion !== version) return { ok: false, error: changedSince };
  // Staying at the same stage with no form sent changes nothing.
  if (from === to && (entered === null || FACT_FIELDS[to].length === 0)) return { ok: true, stage: at, facts: readStageFacts(deal.stageFacts, now), version };
  const kept = withFacts(readStageFacts(deal.stageFacts, now), to, entered);
  const text = Object.keys(kept).length > 0 ? JSON.stringify(kept) : null;
  const written = await store.write({ userId, dealId, from, to, version, stageFacts: text, facts: FACT_FIELDS[to].length > 0 ? entered : null, at: now });
  if (!written) {
    const again = await store.read(userId, dealId);
    if (!again) return { ok: false, error: NOT_FOUND };
    return { ok: false, error: stageOf(again.stage) !== from ? movedSince(stageOf(again.stage)) : changedSince };
  }
  return { ok: true, stage: to, facts: kept, version: version + 1 };
}
