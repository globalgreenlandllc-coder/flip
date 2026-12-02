/**
 * The plans, in one place: what someone with no plan has, what the monthly plan costs and gives, what a single listing
 * analysis costs and gives, the ceilings on one day for everyone together, and whether anything is on sale. Every limit
 * that is enforced, every message that names a number, the pricing on the landing page and the sign-up page read these
 * and nothing else.
 *
 * The pricing (2026-12-01, the owner's choice "Use the design's pricing", replacing 5 free a month, $39 and $9; the
 * prices his of 2026-12-02: "$10 per listing, $15 per zip code", and the monthly plan at $129 with its package, after
 * $12, $79 and $99):
 *   - the first full analysis free, once per account, no card (`free.first`);
 *   - a single listing analysis, $10 (kept as "report" in the records and the keys);
 *   - the monthly plan, $129 (the owner's package of 2026-12-02, reviewed against the code and the providers' prices
 *     that day): in each billing cycle 20 full analyses and 5 ZIP codes in Find deals (`plan.zips`), no rollover; a
 *     subscriber may use `plan.lookups` sold-price lookups in 31 days, where anyone else has the project's share;
 *   - every open ZIP code, however it was opened, lets `zip.checks` of its homes be looked at closer (Check homes);
 *   - AI pictures as before: a small allowance each month without a plan, more with it.
 *   - a ZIP code in Find deals, $15 (`zip.priceCents`), sold since 2026-12-02 (lib/billing/zip-pass.ts: one ZIP code
 *     open for 7 days, the first one free once per account, never part of the monthly plan). Where nothing is on sale
 *     to the public (no live key, or the owner's switch off) Find deals is free as it was.
 *
 * Where a number comes from, first that has it:
 *   1. what an admin saved on Admin → Plans & limits (the PlanSetting table, read through store.ts);
 *   2. the project's setting (FLIP_FREE_ANALYSES, FLIP_MONTHLY_PICTURES, FLIP_MONTHLY_STAGING, FLIP_DAILY_ANALYSES_ALL,
 *      FLIP_DAILY_PICTURES_ALL); the paid plan's numbers never had one. FLIP_MONTHLY_ANALYSES is no longer read;
 *   3. the default written here.
 *
 * Pure: the shape, the defaults, the bounds and the words. Nothing here reads the database.
 */
import { DEFAULT_FIRST_ANALYSES, limitsFromEnv, type UsageLimits } from "../usage/limits";
import { pictureLimitsFromEnv, type PictureLimits } from "../usage/pictures";

export interface PlanSettings {
  /**
   * Someone with no plan: `first`, the full analyses free for life, once per account (it is not a month); `pictures`
   * and `staging`, AI pictures per calendar month (UTC).
   */
  free: { first: number; pictures: number; staging: number };
  /**
   * The monthly plan: its price in cents, and what a subscriber has in each of their billing cycles: full analyses, AI
   * pictures, and ZIP codes opened in Find deals (`zips`, each for the pass's 7 days: lib/billing/zip-pass.ts).
   * `lookups`: the sold-price lookups one subscriber may use in the data budget's window (31 days), in place of the
   * project's share for one person (lib/data/budget.ts): what the plan includes needs more than that share gives.
   */
  plan: { priceCents: number; analyses: number; pictures: number; staging: number; zips: number; lookups: number };
  /** A single listing analysis, bought once: its price in cents and the full analyses it gives. */
  report: { priceCents: number; analyses: number };
  /**
   * A ZIP code opened in Find deals (lib/billing/zip-pass.ts): its price for one ZIP code, open for 7 days. Sold since
   * 2026-12-02; the first ZIP code is free, once per account.
   */
  /** `checks`: how many homes of an open ZIP code may be looked at closer (Check homes), whoever opened it and however. */
  zip: { priceCents: number; checks: number };
  /** The most in one day (UTC), everyone together: what bounds a day's bill whatever the number of accounts. */
  daily: { analyses: number; pictures: number };
  /** The owner's switch. Off: nobody but an admin sees a way to buy, whatever key is connected. */
  selling: boolean;
}

/** "free.analyses" (the free month, until 2026-12-01) is no longer a key: a row of it that is still saved is passed over. */
export const SETTING_KEYS = [
  "free.first",
  "free.pictures",
  "free.staging",
  "plan.priceCents",
  "plan.analyses",
  "plan.pictures",
  "plan.staging",
  "plan.zips",
  "plan.lookups",
  "report.priceCents",
  "report.analyses",
  "zip.priceCents",
  "zip.checks",
  "daily.analyses",
  "daily.pictures",
  "selling",
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];
export type NumberKey = Exclude<SettingKey, "selling">;
export type SettingValue = number | boolean;
export type SavedSettings = Partial<Record<SettingKey, SettingValue>>;

/**
 * The owner's package of 2026-12-02: $129 a month for 20 analyses, 5 ZIP codes (and 40 pictures, 5 staged), with 300
 * sold-price lookups in 31 days for a subscriber; $10 for a single analysis ($79, then $99, and $12 before). A price an admin saved on Admin → Plans & limits still wins over these; someone
 * already on the plan keeps the price they started at (Stripe bills their own price: checkout.ts priceFor).
 */
export const DEFAULT_PLAN = { priceCents: 12900, analyses: 20, pictures: 40, staging: 5, zips: 5, lookups: 300 };
export const DEFAULT_REPORT = { priceCents: 1000, analyses: 1 };
/** The owner's price (2026-12-01, kept on 2026-12-02: "$15 per zip code"): one ZIP code in Find deals, open for 7 days. */
export const DEFAULT_ZIP = { priceCents: 1500, checks: 5 };

/** A single listing analysis bought is good for this long after the purchase. */
export const REPORT_CREDIT_MONTHS = 12;

/**
 * What a number may be. The upper ends are there to stop a slip of the keyboard from giving the site away (5,000
 * analyses for 50), not to say what is wise: a price is at least a dollar, a paid item gives at least one analysis.
 */
export const BOUNDS: Record<NumberKey, { min: number; max: number; label: string; unit: "count" | "cents" }> = {
  "free.first": { min: 0, max: 10, label: "No plan: free full analyses, once per account", unit: "count" },
  "free.pictures": { min: 0, max: 100, label: "No plan: renovation pictures a month", unit: "count" },
  "free.staging": { min: 0, max: 100, label: "No plan: staged pictures a month", unit: "count" },
  "plan.priceCents": { min: 100, max: 100_000, label: "Monthly plan: price", unit: "cents" },
  "plan.analyses": { min: 1, max: 300, label: "Monthly plan: full analyses each billing cycle", unit: "count" },
  "plan.pictures": { min: 0, max: 1_000, label: "Monthly plan: renovation pictures each billing cycle", unit: "count" },
  "plan.staging": { min: 0, max: 1_000, label: "Monthly plan: staged pictures each billing cycle", unit: "count" },
  "plan.zips": { min: 0, max: 50, label: "Monthly plan: ZIP codes included each billing cycle", unit: "count" },
  "plan.lookups": { min: 0, max: 5_000, label: "Monthly plan: sold-price lookups one subscriber may use in 31 days", unit: "count" },
  "report.priceCents": { min: 100, max: 50_000, label: "Single listing analysis: price", unit: "cents" },
  "report.analyses": { min: 1, max: 20, label: "Single listing analysis: full analyses it gives", unit: "count" },
  "zip.priceCents": { min: 100, max: 50_000, label: "ZIP-code search: price of one ZIP code (7 days)", unit: "cents" },
  "zip.checks": { min: 1, max: 25, label: "An open ZIP code: homes that may be checked closer (Check homes)", unit: "count" },
  "daily.analyses": { min: 0, max: 5_000, label: "Everyone together: full analyses a day", unit: "count" },
  "daily.pictures": { min: 0, max: 20_000, label: "Everyone together: AI pictures a day", unit: "count" },
};

const isNumberKey = (key: string): key is NumberKey => key in BOUNDS;
export const isSettingKey = (key: string): key is SettingKey => (SETTING_KEYS as readonly string[]).includes(key);

/**
 * Keys that were settings once and are no longer, with what Admin → Plans & limits calls them in the history of
 * changes: the free month, retired by the pricing of 2026-12-01 (its saved value was cleared by the migration of that
 * day, with a line of history).
 */
export const RETIRED_KEYS = { "free.analyses": "No plan: free full analyses a month (retired)" } as const;
export type RetiredKey = keyof typeof RETIRED_KEYS;
export const isRetiredKey = (key: string): key is RetiredKey => Object.prototype.hasOwnProperty.call(RETIRED_KEYS, key);

/** A value in the history of changes, in words: a retired key's last value, or "retired" where it was cleared. */
export function historyWords(key: SettingKey | RetiredKey, value: SettingValue | null): string {
  if (isRetiredKey(key)) return typeof value === "number" ? value.toLocaleString("en-US") : "retired";
  return value === null ? "none" : valueWords(key, value);
}

/** Is this a value the key may hold? */
export function validValue(key: SettingKey, value: unknown): value is SettingValue {
  if (key === "selling") return typeof value === "boolean";
  return typeof value === "number" && Number.isInteger(value) && value >= BOUNDS[key].min && value <= BOUNDS[key].max;
}

/** The numbers with nothing saved: the project's settings where they exist, the defaults elsewhere. */
export function settingsFromEnv(env: Record<string, string | undefined> = process.env): PlanSettings {
  const usage = limitsFromEnv(env);
  const pictures = pictureLimitsFromEnv(env);
  return {
    free: { first: usage.first ?? DEFAULT_FIRST_ANALYSES, pictures: pictures.monthlyPictures, staging: pictures.monthlyStaging },
    plan: { ...DEFAULT_PLAN },
    report: { ...DEFAULT_REPORT },
    zip: { ...DEFAULT_ZIP },
    daily: { analyses: usage.dailyAnalysesAll, pictures: pictures.dailyAll },
    selling: false,
  };
}

export function getSetting(s: PlanSettings, key: SettingKey): SettingValue {
  if (key === "selling") return s.selling;
  const [group, field] = key.split(".") as [keyof Omit<PlanSettings, "selling">, string];
  return (s[group] as Record<string, number>)[field];
}

function withSetting(s: PlanSettings, key: SettingKey, value: SettingValue): PlanSettings {
  if (key === "selling") return { ...s, selling: value === true };
  const [group, field] = key.split(".") as [keyof Omit<PlanSettings, "selling">, string];
  return { ...s, [group]: { ...s[group], [field]: value } };
}

/** The settings exactly as saved and set, before the rule of the whole is applied. */
function rawSettings(saved: SavedSettings, env: Record<string, string | undefined>): PlanSettings {
  let s = settingsFromEnv(env);
  for (const key of SETTING_KEYS) {
    const value = saved[key];
    if (value !== undefined && validValue(key, value)) s = withSetting(s, key, value);
  }
  return s;
}

/**
 * The settings in force. A saved value wins when it is one the key may hold; a saved value that is not (the bounds
 * were tightened since, a row was edited by hand) is passed over, so nothing out of bounds is ever enforced or shown.
 * And the paid plan never gives fewer pictures a month than someone with no plan has, however the numbers came to be
 * (a project setting can raise those): where it would, the paid plan is given the larger number, and Admin → Plans &
 * limits says so (settingsWarnings). The free first analyses are once for life, not a month: nothing to compare.
 */
export function resolveSettings(saved: SavedSettings, env: Record<string, string | undefined> = process.env): PlanSettings {
  const s = rawSettings(saved, env);
  return {
    ...s,
    plan: { ...s.plan, pictures: Math.max(s.plan.pictures, s.free.pictures), staging: Math.max(s.plan.staging, s.free.staging) },
  };
}

/** Where the settings as saved and set put pictures without a plan above the paid plan's: what is in force instead, in words. */
export function settingsWarnings(saved: SavedSettings, env: Record<string, string | undefined> = process.env): string[] {
  const s = rawSettings(saved, env);
  const out: string[] = [];
  const pairs: [string, number, number][] = [
    ["renovation pictures", s.free.pictures, s.plan.pictures],
    ["staged pictures", s.free.staging, s.plan.staging],
  ];
  for (const [what, free, plan] of pairs) {
    if (free > plan) out.push(`Without a plan a person has ${free} ${what} a month and the monthly plan gives ${plan}: a paid plan never gives less, so the monthly plan gives ${free} until one of the two numbers is changed (a project setting such as FLIP_MONTHLY_PICTURES may be what raised it).`);
  }
  return out;
}

export type SettingsProblem = { key: SettingKey; message: string };

/**
 * What an admin asks to change, checked: each value against its bounds, and the whole against the two rules a plan
 * has to keep (a paid plan never gives less than the free one). Returns the settings as they would be, or what is wrong.
 */
export function checkChanges(current: PlanSettings, changes: Record<string, unknown>): { ok: true; next: PlanSettings; changed: { key: SettingKey; from: SettingValue; to: SettingValue }[] } | { ok: false; problems: SettingsProblem[] } {
  const problems: SettingsProblem[] = [];
  let next = current;
  const changed: { key: SettingKey; from: SettingValue; to: SettingValue }[] = [];
  for (const [key, value] of Object.entries(changes)) {
    if (!isSettingKey(key)) continue;
    if (!validValue(key, value)) {
      if (isNumberKey(key)) {
        const b = BOUNDS[key];
        problems.push({ key, message: b.unit === "cents" ? `${b.label} must be between ${money(b.min)} and ${money(b.max)}, in whole cents.` : `${b.label} must be a whole number from ${b.min} to ${b.max.toLocaleString("en-US")}.` });
      } else problems.push({ key, message: "Selling is on or off." });
      continue;
    }
    const from = getSetting(current, key);
    if (from === value) continue;
    next = withSetting(next, key, value);
    changed.push({ key, from, to: value });
  }
  if (next.plan.pictures < next.free.pictures) problems.push({ key: "plan.pictures", message: `The monthly plan cannot give fewer renovation pictures (${next.plan.pictures}) than a person has without a plan (${next.free.pictures}).` });
  if (next.plan.staging < next.free.staging) problems.push({ key: "plan.staging", message: `The monthly plan cannot give fewer staged pictures (${next.plan.staging}) than a person has without a plan (${next.free.staging}).` });
  return problems.length ? { ok: false, problems } : { ok: true, next, changed };
}

/** "$99", "$9.50": a price in cents as the page writes it. */
export function money(cents: number): string {
  const dollars = cents / 100;
  return `$${Number.isInteger(dollars) ? dollars.toLocaleString("en-US") : dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const many = (n: number, one: string, more: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : more}`;
export const analysesWords = (n: number) => many(n, "full analysis", "full analyses");

/** A value as the history and the confirm step write it. */
export function valueWords(key: SettingKey, value: SettingValue): string {
  if (key === "selling") return value ? "on" : "off";
  return BOUNDS[key].unit === "cents" ? money(value as number) : (value as number).toLocaleString("en-US");
}

/** What a change does, in words, for the confirm step: quotas reach everyone on the plan at once, a price only new purchases. */
export function effectWords(key: SettingKey, from: SettingValue, to: SettingValue): string {
  const was = valueWords(key, from);
  const now = valueWords(key, to);
  switch (key) {
    case "selling":
      return to ? "Selling is switched ON. With a live Stripe key connected, everyone sees the buy buttons and can pay; with a test key, still only admins." : "Selling is switched OFF. Nobody but an admin sees a way to buy. People who already pay keep what they bought.";
    case "plan.priceCents":
      return `The monthly plan's price goes from ${was} to ${now} for NEW subscribers only. Everyone already subscribed keeps paying the price they signed up at.`;
    case "report.priceCents":
      return `A single listing analysis's price goes from ${was} to ${now} for purchases from now on. Analyses already bought are not touched.`;
    case "zip.priceCents":
      return `A ZIP code in Find deals goes from ${was} to ${now} for the next one bought. ZIP codes already open stay open until their day.`;
    case "zip.checks":
      return `Each open ZIP code lets ${now} of its homes be checked closer (it was ${was}), for everyone, in the ZIP codes they have open now too.`;
    case "plan.lookups":
      return `One subscriber may use ${now} sold-price lookups in any 31 days (it was ${was}). Everyone together is still held to the project's own number (FLIP_RENTCAST_REQUESTS).`;
    case "report.analyses":
      return `A single listing analysis bought from now on gives ${analysesWords(to as number)} (it was ${was}). Ones already bought keep what they gave.`;
    case "free.first":
      return `Someone with no plan has ${analysesWords(to as number)} free for life, once per account (it was ${was}). It counts the free analyses each person has already used: raising it gives them more, lowering it takes back none already used.`;
    case "daily.analyses":
      return `Everyone together may run ${now} full analyses a day (it was ${was}). Past that, analyses close for everyone until the next day, paying customers included.`;
    case "daily.pictures":
      return `Everyone together may make ${now} AI pictures a day (it was ${was}).`;
    default: {
      const who = key.startsWith("free.") ? "Everyone without a plan" : "Every subscriber of the monthly plan";
      const when = key.startsWith("free.") ? "in the month they are already in too" : "in the billing cycle they are already in too";
      return `${BOUNDS[key as NumberKey].label}: ${was} becomes ${now}. ${who} has the new number from now on, ${when}.`;
    }
  }
}

/** "Your first full analysis free", "Your first 3 full analyses free"; "Full analyses are paid" when none is free. */
export function firstWords(n: number): string {
  if (!(n > 0)) return "Full analyses are paid";
  return n === 1 ? "Your first full analysis free" : `Your first ${n} full analyses free`;
}

/** The sentences the pricing section says about each offer: the page and the admin's preview show these same words. */
export function pricingWords(s: PlanSettings, pictures: boolean, /** Find deals runs here (real sold prices are connected): false, and the plan's ZIP codes are not named. */ finder = true): { free: string; freePictures: string | null; plan: { price: string; gives: string }; report: { price: string; gives: string } } {
  const planPictures = pictures ? `, ${many(s.plan.pictures, "renovation picture", "renovation pictures")} and ${many(s.plan.staging, "staged picture", "staged pictures")}` : "";
  return {
    free: `${firstWords(s.free.first)}, once per account. No card needed.`,
    freePictures: pictures ? `AI concept pictures without a plan: ${s.free.pictures} of a room after the work and ${s.free.staging} staged, each month` : null,
    plan: {
      price: money(s.plan.priceCents),
      gives: `${analysesWords(s.plan.analyses)}${s.plan.zips > 0 && finder ? `, ${many(s.plan.zips, "ZIP code", "ZIP codes")} in Find deals` : ""}${planPictures} in each billing cycle, no rollover. Cancel any time; the plan runs to the end of the cycle paid for.`,
    },
    report: {
      price: money(s.report.priceCents),
      gives: `${s.report.analyses === 1 ? "One full analysis" : analysesWords(s.report.analyses)}, bought once, when you need one more. Used only after a plan's own analyses are spent, and good for ${REPORT_CREDIT_MONTHS} months.`,
    },
  };
}

/** The usage limits with the plan settings laid over the project's: the free first analyses and the day's ceiling. */
export function usageLimitsOf(s: PlanSettings, env: Record<string, string | undefined> = process.env): UsageLimits {
  return { ...limitsFromEnv(env), monthlyAnalyses: 0, first: s.free.first, dailyAnalysesAll: s.daily.analyses };
}

/** The same for AI pictures. */
export function pictureLimitsOf(s: PlanSettings, env: Record<string, string | undefined> = process.env): PictureLimits {
  return { ...pictureLimitsFromEnv(env), monthlyPictures: s.free.pictures, monthlyStaging: s.free.staging, dailyAll: s.daily.pictures };
}
