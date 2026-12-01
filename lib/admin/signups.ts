/**
 * Admin → Sign-ups (2026-12-01, for advertising): who signed up, where each came from, what they did next, and a
 * funnel per source and per campaign. Days are the area's (lib/area.ts).
 *
 * The funnel's steps, for the days shown:
 *   Visitors          visits that began signed out: one device's day (a fingerprint, lib/visits/visit.ts) whose first
 *                     page was seen signed out. A member coming back is not a new visitor.
 *   Reached sign-up   those visits that opened the sign-up form.
 *   Signed up         accounts made on those days, by where they came from (lib/visits/signup-source.ts).
 *   First analysis    those accounts that have had a full analysis give a result.
 *   Saved a deal      those accounts that saved a deal.
 *   Paying            those accounts with a monthly plan now, or a single report bought.
 * The first two count visits, the rest accounts: a person who came twice is two visits and one account.
 *
 * Pure: app/app/admin/signups/page.tsx reads the rows and draws what this returns.
 */
import { journeySource, type TrafficRow } from "./traffic";
import { keptTag, sourceWords, type SignupSourceFact } from "../visits/signup-source";

/** One account's source: kept with the account, or (an account made before keeping began) worked out now as a guess. */
export interface SourceFor {
  fact: SignupSourceFact;
  kept: boolean;
}

export interface Person {
  id: string;
  name: string | null;
  email: string | null;
  createdAt: Date;
  lastSignInAt: Date | null;
}

/** What is known of one account's use, read from the database. */
export interface Use {
  /** Full analyses that gave a result, and when the first did. */
  analyses: number;
  firstAnalysisAt: Date | null;
  deals: number;
  plan: "monthly" | "free";
  /** Report credits left. */
  credits: number;
  /** Paid real money: a monthly plan whose current month is paid (not a trial given by hand, not a failed renewal), or a single report paid and not refunded. */
  paying: boolean;
  /** The newest page counted while signed in. */
  lastSeenAt: Date | null;
}

export interface SignupRow extends Person, Use {
  source: SignupSourceFact | null;
  /** "Facebook · “Decks Nov” · ad", or "Probably from …" for a guess; null: not known (yet). */
  cameFrom: string | null;
  /**
   * "known": kept with the account. "probable": an account made before keeping began, worked out now. "not-yet": none
   * yet (the account is new). "unknown": its visit was not counted.
   */
  sourceState: "known" | "probable" | "not-yet" | "unknown";
  lastSeen: Date | null;
}

const NO_USE: Use = { analyses: 0, firstAnalysisAt: null, deals: 0, plan: "free", credits: 0, paying: false, lastSeenAt: null };

export function signupRows(people: Person[], sources: Map<string, SourceFor>, use: Map<string, Use>): SignupRow[] {
  return people.map((p) => {
    const found = sources.get(p.id) ?? null;
    const source = found?.fact ?? null;
    const u = use.get(p.id) ?? NO_USE;
    const words = sourceWords(source);
    const cameFrom = words && found && !found.kept ? `Probably from ${words}` : words;
    const lastSeen = [u.lastSeenAt, p.lastSignInAt].filter((d): d is Date => d instanceof Date).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    const sourceState = words ? (found?.kept ? "known" : "probable") : source ? "unknown" : "not-yet";
    return { ...p, ...u, source, cameFrom, sourceState, lastSeen };
  });
}

// ——— Sorting ———

export const SORTS = ["signedUp", "name", "source", "firstAnalysis", "analyses", "deals", "plan", "lastSeen"] as const;
export type Sort = (typeof SORTS)[number];

export function sortOf(raw: unknown): Sort {
  return typeof raw === "string" && (SORTS as readonly string[]).includes(raw) ? (raw as Sort) : "signedUp";
}
export const dirOf = (raw: unknown): "asc" | "desc" => (raw === "asc" ? "asc" : "desc");

const time = (d: Date | null) => (d ? d.getTime() : null);

/** The value a column sorts by: a number, or text; an empty cell (null) always goes last, whichever way. */
function value(r: SignupRow, s: Sort): number | string | null {
  switch (s) {
    case "signedUp":
      return r.createdAt.getTime();
    case "name":
      return (r.name || r.email || "").toLowerCase() || null;
    case "source":
      return r.cameFrom?.toLowerCase() ?? null;
    case "firstAnalysis":
      return time(r.firstAnalysisAt);
    case "analyses":
      return r.analyses;
    case "deals":
      return r.deals;
    case "plan":
      return (r.plan === "monthly" ? 2 : 0) + (r.credits > 0 ? 1 : 0);
    case "lastSeen":
      return time(r.lastSeen);
  }
}

export function sortRows(rows: SignupRow[], s: Sort, dir: "asc" | "desc"): SignupRow[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a, s);
    const y = value(b, s);
    if (x === null && y === null) return b.createdAt.getTime() - a.createdAt.getTime();
    if (x === null) return 1;
    if (y === null) return -1;
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return c !== 0 ? sign * c : b.createdAt.getTime() - a.createdAt.getTime();
  });
}

// ——— The funnel ———

export const STEPS = ["visitors", "reachedSignUp", "signedUp", "firstAnalysis", "savedDeal", "paying"] as const;
export type Step = (typeof STEPS)[number];
export const STEP_LABEL: Record<Step, string> = {
  visitors: "Visitors",
  reachedSignUp: "Reached sign-up",
  signedUp: "Signed up",
  firstAnalysis: "First analysis",
  savedDeal: "Saved a deal",
  paying: "Paying",
};

export interface FunnelRow extends Record<Step, number> {
  key: string;
  /** The source's name ("Facebook", "Direct", "google.com"), or "Not known" for accounts whose visit was not counted. */
  label: string;
  /** The campaign tag, in the by-campaign table; null there is "No campaign". */
  campaign: string | null;
  /** Some of it came from an ad. */
  ad: boolean;
}

const empty = (key: string, label: string, campaign: string | null): FunnelRow => ({ key, label, campaign, ad: false, visitors: 0, reachedSignUp: 0, signedUp: 0, firstAnalysis: 0, savedDeal: 0, paying: 0 });

const isSignUpPage = (path: string) => path === "/sign-up" || path.startsWith("/sign-up/");

/**
 * The funnel, all together and split by source and by campaign. `visits`: the days' visit rows, the owner's left out;
 * `people`: the accounts made on the days, the owner's left out.
 */
export function funnel(visits: TrafficRow[], people: SignupRow[]): { total: FunnelRow; bySource: FunnelRow[]; byCampaign: FunnelRow[] } {
  const total = empty("all", "Everyone", null);
  const bySource = new Map<string, FunnelRow>();
  const byCampaign = new Map<string, FunnelRow>();
  const rowsOf = (platform: string, label: string, campaign: string | null): FunnelRow[] => {
    const s = bySource.get(platform) ?? empty(platform, label, null);
    bySource.set(platform, s);
    const ck = `${platform}|${campaign ?? ""}`;
    const c = byCampaign.get(ck) ?? empty(ck, label, campaign);
    byCampaign.set(ck, c);
    return [total, s, c];
  };

  // Visits: one device's day (a fingerprint), its pages in order; one whose first page was seen signed in is a member back.
  const devices = new Map<string, TrafficRow[]>();
  for (const r of visits) {
    const list = devices.get(r.visitor);
    if (list) list.push(r);
    else devices.set(r.visitor, [r]);
  }
  for (const list of devices.values()) {
    list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    if (list[0].signedIn) continue;
    const src = journeySource(list);
    const reached = list.some((r) => isSignUpPage(r.path));
    // A campaign tag that could be a person's (an address, a phone number) is not shown: lib/visits/signup-source.ts keptTag.
    for (const row of rowsOf(src.platform, src.label, keptTag(src.campaign))) {
      row.visitors += 1;
      if (reached) row.reachedSignUp += 1;
      if (src.ad) row.ad = true;
    }
  }

  for (const p of people) {
    const known = p.source && p.source.how === "visit" && p.source.platform;
    const rows = known ? rowsOf(p.source!.platform!, p.source!.label ?? p.source!.platform!, p.source!.utmCampaign) : rowsOf("not-known", "Not known", null);
    for (const row of rows) {
      row.signedUp += 1;
      if (p.analyses > 0) row.firstAnalysis += 1;
      if (p.deals > 0) row.savedDeal += 1;
      if (p.paying) row.paying += 1;
      if (known && p.source!.ad) row.ad = true;
    }
  }

  const order = (a: FunnelRow, b: FunnelRow) => b.signedUp - a.signedUp || b.visitors - a.visitors || a.label.localeCompare(b.label) || (a.campaign ?? "").localeCompare(b.campaign ?? "");
  return { total, bySource: [...bySource.values()].sort(order), byCampaign: [...byCampaign.values()].sort(order) };
}

/**
 * One step's share of the step before it, as a whole percent: "40%"; "—" when the step before is 0. None for the first
 * step, and none for Signed up: the steps before it count visits, it and those after it count accounts (a person who
 * came twice is two visits and one account; an account whose visit was not counted has no visit), so a share across
 * that line would mean nothing (it could read "300%").
 */
export function stepShare(row: FunnelRow, step: Step): string | null {
  const i = STEPS.indexOf(step);
  if (i === 0 || step === "signedUp") return null;
  const before = row[STEPS[i - 1]];
  return before > 0 ? `${Math.round((row[step] / before) * 100)}%` : "—";
}
