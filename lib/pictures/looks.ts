/**
 * The looks a room's picture viewer offers (2026-11-30, the owner's "show alternative pictures… full or cosmetic"):
 * beside the photo as it is ("Now") and a staged picture, the room after a COSMETIC refresh, after a FULL REMODEL, and
 * after the work the plan does there when that is neither. Each look is the lines a picture of it draws, and, where
 * the result has Deal Studio's advisor, what it costs and what it does to the deal.
 *
 * What a look is:
 *  - Cosmetic: every line of the room that the photos show needs work, refreshed.
 *  - Full remodel: each of them brought all the way to par: replaced where the photos show it needs a full replace,
 *    refreshed where a refresh already brings it to par (the engine's own rule: a full replace there "costs more and
 *    adds no more"). It is offered only where something needs replacing; where a refresh brings every line to par,
 *    Cosmetic is the whole of it and there is no Full remodel to show.
 *  - The room's other lines stay as the plan has them (a system the plan must redo stays "required"; a part at par the
 *    person chose to redo anyway stays as they chose), so a look differs from the plan only where the room needs work.
 *  - A look is "in the plan" when the plan does exactly that in this room. "Your plan" is a look of its own only when
 *    the plan's work here is neither of the two (a kitchen replaced on refreshed floors, say, or new siding where a
 *    repaint would do).
 *  - A room where nothing the photos show needs work offers no Cosmetic and no Full remodel: there is nothing to redo.
 *
 * The figures are the engine's own, never typed here: the cost of each of the room's lines at that level (the
 * advisor's costs: a cost the person typed for that option, or the standard one less their crew discount), what the
 * plan's arithmetic says they add to the resale (after the block's ceiling), and the deal with the look in the plan,
 * worked exactly as "Use this look in my plan" then works it (advisor.ts applyWholeScope: the scope's estimated
 * resale). A line that covers the whole house (flooring, paint, the outside) is named as that: its cost is the whole
 * house's, counted once in the plan.
 *
 * Pure: no React, no network.
 */
import { isChoiceLine, type CategoryKey, type PlanAction, type PlanItem, type RenovationPlan } from "../engine/renovation";
import { roomLines, SHARED_LINE, type RoomKind } from "../engine/rooms";
import { advisorLive, applyWholeScope, resaleIsEstimate, type AdvisorBase, type AdvisorLive, type AdvisorState, type ScopeMap } from "../engine/advisor";
import type { StudioInputs } from "../engine/studio";
import type { DealResult } from "../engine/types";
import { drawableLines, pictureSignature, type LineWork, type PictureLine } from "./prompt";

export type LookId = "cosmetic" | "full" | "plan";

export const LOOK_LABEL: Record<LookId, string> = { cosmetic: "Cosmetic", full: "Full remodel", plan: "Your plan" };

/** One of the room's lines a look does work on, with the engine's figures for it. */
export interface LookLine {
  key: CategoryKey;
  label: string;
  action: PlanAction;
  /** The cost the deal uses for it (the advisor's: typed for this option, or standard less the crew discount). */
  cost: number;
  /** What the plan's arithmetic says it adds to the resale, after the block's ceiling. */
  valueAdded: number;
  /** "One line for the whole house": the cost is not this room's alone. Null: the room's own line. */
  shared: string | null;
}

export interface LookFigures {
  lines: LookLine[];
  /** The sum of the lines' costs, before the reserve for what photos cannot show. */
  cost: number;
  valueAdded: number;
  /** The deal with this look in the plan (the deal on screen when it already is). */
  deal: DealResult;
  /** The resale that deal is worked on rests on the plan's placeholder shares (advisor.ts resaleIsEstimate). */
  resaleEstimated: boolean;
  /**
   * Its profit against the deal on screen. Null when the look is in the plan, or when the deal on screen uses a resale
   * that is not its scope's own (kept or typed): the look is worked on its estimate, and the two are not like for like.
   */
  vsPlan: number | null;
}

export interface RoomLook {
  id: LookId;
  label: string;
  /** What a picture of it draws: the room's lines with work a photo can show (prompt.ts drawableLines). */
  lines: PictureLine[];
  /** The same picture is the same signature (prompt.ts pictureSignature): a look drawn once is shown, not drawn again. */
  signature: string;
  /** The work in words: each line's label and what is done to it. */
  work: { key: CategoryKey; label: string; work: LineWork }[];
  /** The plan does exactly this in the room. */
  inPlan: boolean;
  /** The scope that puts it in the plan. Null: it is in the plan, or the result has no advisor to change it. */
  choices: ScopeMap | null;
  /** Null: the result has no advisor (Quick numbers, a plan saved before it), so the look is a picture only. */
  figures: LookFigures | null;
}

/** Deal Studio's advisor as the looks need it (components/report/studio.tsx AdvisorUi and the Studio's inputs). */
export interface LooksAdvisor {
  base: AdvisorBase;
  state: AdvisorState;
  inputs: StudioInputs;
  now: AdvisorLive;
  /** The analysed price, so another price is called "your price" (studio.ts liveNumbers). */
  asking?: number;
}

const LINE_LABEL: Record<CategoryKey, string> = {
  kitchen: "Kitchen",
  baths: "Bathrooms",
  flooring: "Floors",
  paint: "Paint",
  exterior: "Outside",
  landscaping: "Yard",
  windows: "Windows",
  roof: "Roof",
  electrical: "Electrical",
  plumbing: "Plumbing",
  hvac: "Heating and cooling",
  basement: "Basement",
};

const works = (a: PlanAction): a is LineWork => a === "refresh" || a === "replace" || a === "required";

/** The room's lines that the photos show need work and that can be chosen (not a system, not unseen). */
export function linesNeedingWork(kind: RoomKind, plan: RenovationPlan): CategoryKey[] {
  return roomLines(kind).filter((k) => {
    const item = plan.items.find((i) => i.key === k);
    return !!item && (item.need === "refresh" || item.need === "replace") && isChoiceLine(k, item.need);
  });
}

/** The work the plan does on the room's lines, as a picture of it draws it. */
export function planLines(kind: RoomKind, plan: RenovationPlan | null | undefined): PictureLine[] {
  if (!plan) return [];
  return drawableLines(
    kind,
    roomLines(kind).flatMap((k) => {
      const item = plan.items.find((i) => i.key === k);
      return item && works(item.action) ? [{ key: k, work: item.action }] : [];
    }),
  );
}

type Level = "refresh" | "replace";

/** What a look does to one of the room's lines needing work: Cosmetic refreshes it; Full remodel does what the photos call for. */
function levelFor(id: "cosmetic" | "full", item: PlanItem): Level {
  return id === "full" && item.need === "replace" ? "replace" : "refresh";
}

/** A look's lines: the room's lines needing work at the look's level, the rest as the plan has them. */
function lookLines(kind: RoomKind, plan: RenovationPlan, needing: CategoryKey[], id: "cosmetic" | "full"): PictureLine[] {
  return drawableLines(
    kind,
    roomLines(kind).flatMap((k): PictureLine[] => {
      const item = plan.items.find((i) => i.key === k);
      if (!item) return [];
      if (needing.includes(k)) return [{ key: k, work: levelFor(id, item) }];
      return works(item.action) ? [{ key: k, work: item.action }] : [];
    }),
  );
}

const workOf = (lines: PictureLine[]) => lines.map((l) => ({ key: l.key, label: LINE_LABEL[l.key], work: l.work }));

/** The engine's figures for the room's lines in a plan, with the deal that plan gives. */
function figuresOf(kind: RoomKind, a: LooksAdvisor, live: AdvisorLive, state: AdvisorState, inPlan: boolean): LookFigures {
  const lines = roomLines(kind).flatMap((k): LookLine[] => {
    const item: PlanItem | undefined = live.plan.items.find((i) => i.key === k);
    const cost = live.cost.lines.find((l) => l.key === k);
    if (!item || !cost || !works(item.action)) return [];
    return [{ key: k, label: item.label, action: item.action, cost: cost.used, valueAdded: item.valueAdded, shared: SHARED_LINE[k] ?? null }];
  });
  // Like for like only: the look is worked on its scope's estimated resale, so it is set against the deal on screen
  // only when that deal is on its own scope's resale too (not one kept from another scope, or typed).
  const likeForLike = Math.abs(a.now.resale - a.now.estimate) < 1;
  return {
    lines,
    cost: lines.reduce((s, l) => s + l.cost, 0),
    valueAdded: lines.reduce((s, l) => s + l.valueAdded, 0),
    deal: live.live.deal,
    resaleEstimated: resaleIsEstimate(a.base, state),
    vsPlan: inPlan || !likeForLike ? null : live.live.deal.profit - a.now.live.deal.profit,
  };
}

/**
 * The looks of one room, in the order shown: Cosmetic, Full remodel, then "Your plan" when the plan's work here is
 * neither. `plan`: the plan as analysed, used where there is no advisor (then the looks carry no figures).
 */
export function roomLooks(kind: RoomKind, plan: RenovationPlan | null | undefined, advisor: LooksAdvisor | null): RoomLook[] {
  const now = advisor ? advisor.now.plan : (plan ?? null);
  if (!now) return [];
  const needing = linesNeedingWork(kind, now);
  const inPlanLines = planLines(kind, now);
  const planSig = pictureSignature("renovate", inPlanLines);
  const out: RoomLook[] = [];

  if (needing.length > 0) {
    // A full remodel only where something needs a full replace: elsewhere a refresh already brings every line to par.
    const replaceable = needing.some((k) => now.items.find((i) => i.key === k)?.need === "replace");
    for (const id of ["cosmetic", "full"] as const) {
      if (id === "full" && !replaceable) continue;
      const lines = lookLines(kind, now, needing, id);
      if (lines.length === 0) continue;
      const signature = pictureSignature("renovate", lines);
      const inPlan = inPlanLines.length > 0 && signature === planSig;
      let choices: ScopeMap | null = null;
      let figures: LookFigures | null = null;
      if (advisor) {
        if (inPlan) {
          figures = figuresOf(kind, advisor, advisor.now, advisor.state, true);
        } else {
          choices = { ...advisor.state.choices };
          for (const k of needing) choices[k] = levelFor(id, now.items.find((i) => i.key === k)!);
          const next = applyWholeScope(advisor.base, advisor.state, choices);
          figures = figuresOf(kind, advisor, advisorLive(advisor.base, advisor.inputs, next, advisor.asking), next, false);
        }
      }
      out.push({ id, label: LOOK_LABEL[id], lines, signature, work: workOf(lines), inPlan, choices, figures });
    }
  }
  if (inPlanLines.length > 0 && !out.some((l) => l.inPlan)) {
    out.push({ id: "plan", label: LOOK_LABEL.plan, lines: inPlanLines, signature: planSig, work: workOf(inPlanLines), inPlan: true, choices: null, figures: advisor ? figuresOf(kind, advisor, advisor.now, advisor.state, true) : null });
  }
  return out;
}

/** The look the plan is in this room (Cosmetic, Full remodel or its own), or null when the plan does no work a photo of the room shows. */
export function lookInPlan(looks: RoomLook[]): RoomLook | null {
  return looks.find((l) => l.inPlan) ?? null;
}
