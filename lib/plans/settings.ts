/**
 * The plans, in one place (2026-11-30, the owner's choices): what the free plan gives, what the monthly plan costs and
 * gives, what a single report costs and gives, the ceilings on one day for everyone together, and whether anything is
 * on sale. Every limit that is enforced, every message that names a number, the pricing on the landing page and the
 * sign-up page read these and nothing else.
 *
 * Where a number comes from, first that has it:
 *   1. what an admin saved on Admin → Plans & limits (the PlanSetting table, read through store.ts);
 *   2. the project's setting that existed before this (FLIP_MONTHLY_ANALYSES, FLIP_MONTHLY_PICTURES, FLIP_MONTHLY_STAGING,
 *      FLIP_DAILY_ANALYSES_ALL, FLIP_DAILY_PICTURES_ALL); the paid plan's numbers never had one;
 *   3. the default written here.
 *
 * Pure: the shape, the defaults, the bounds and the words. Nothing here reads the database.
 */
import { limitsFromEnv, type UsageLimits } from "../usage/limits";
import { pictureLimitsFromEnv, type PictureLimits } from "../usage/pictures";

export interface PlanSettings {
  /** The free plan, per person per calendar month (UTC). */
  free: { analyses: number; pictures: number; staging: number };
  /** The monthly plan: its price in cents, and what a subscriber has in each of their billing months. */
  plan: { priceCents: number; analyses: number; pictures: number; staging: number };
  /** A single report, bought once: its price in cents and the full analyses it gives. */
  report: { priceCents: number; analyses: number };
  /** The most in one day (UTC), everyone together: what bounds a day's bill whatever the number of accounts. */
  daily: { analyses: number; pictures: number };
  /** The owner's switch. Off: nobody but an admin sees a way to buy, whatever key is connected. */
  selling: boolean;
}

export const SETTING_KEYS = [
  "free.analyses",
  "free.pictures",
  "free.staging",
  "plan.priceCents",
  "plan.analyses",
  "plan.pictures",
  "plan.staging",
  "report.priceCents",
  "report.analyses",
  "daily.analyses",
  "daily.pictures",
  "selling",
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];
export type NumberKey = Exclude<SettingKey, "selling">;
export type SettingValue = number | boolean;
export type SavedSettings = Partial<Record<SettingKey, SettingValue>>;

/** The owner's choices of 2026-11-30: $39 a month for 20 analyses and 40 pictures, $9 for one more analysis, 5 free. */
export const DEFAULT_PLAN = { priceCents: 3900, analyses: 20, pictures: 40, staging: 5 };
export const DEFAULT_REPORT = { priceCents: 900, analyses: 1 };

/** A report's credits are good for this long after the purchase. */
export const REPORT_CREDIT_MONTHS = 12;

/**
 * What a number may be. The upper ends are there to stop a slip of the keyboard from giving the site away (5,000
 * analyses for 50), not to say what is wise: a price is at least a dollar, a paid item gives at least one analysis.
 */
export const BOUNDS: Record<NumberKey, { min: number; max: number; label: string; unit: "count" | "cents" }> = {
  "free.analyses": { min: 0, max: 50, label: "Free plan: full analyses a month", unit: "count" },
  "free.pictures": { min: 0, max: 100, label: "Free plan: renovation pictures a month", unit: "count" },
  "free.staging": { min: 0, max: 100, label: "Free plan: staged pictures a month", unit: "count" },
  "plan.priceCents": { min: 100, max: 100_000, label: "Monthly plan: price", unit: "cents" },
  "plan.analyses": { min: 1, max: 300, label: "Monthly plan: full analyses a billing month", unit: "count" },
  "plan.pictures": { min: 0, max: 1_000, label: "Monthly plan: renovation pictures a billing month", unit: "count" },
  "plan.staging": { min: 0, max: 1_000, label: "Monthly plan: staged pictures a billing month", unit: "count" },
  "report.priceCents": { min: 100, max: 50_000, label: "Single report: price", unit: "cents" },
  "report.analyses": { min: 1, max: 20, label: "Single report: full analyses it gives", unit: "count" },
  "daily.analyses": { min: 0, max: 5_000, label: "Everyone together: full analyses a day", unit: "count" },
  "daily.pictures": { min: 0, max: 20_000, label: "Everyone together: AI pictures a day", unit: "count" },
};

const isNumberKey = (key: string): key is NumberKey => key in BOUNDS;
export const isSettingKey = (key: string): key is SettingKey => (SETTING_KEYS as readonly string[]).includes(key);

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
    free: { analyses: usage.monthlyAnalyses, pictures: pictures.monthlyPictures, staging: pictures.monthlyStaging },
    plan: { ...DEFAULT_PLAN },
    report: { ...DEFAULT_REPORT },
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
 * And a paid plan never gives less than the free one, however the numbers came to be (a project setting can raise
 * the free plan past what was saved for the paid one): where it would, the paid plan is given the free number, and
 * Admin → Plans & limits says so (settingsWarnings).
 */
export function resolveSettings(saved: SavedSettings, env: Record<string, string | undefined> = process.env): PlanSettings {
  const s = rawSettings(saved, env);
  return {
    ...s,
    plan: { ...s.plan, analyses: Math.max(s.plan.analyses, s.free.analyses), pictures: Math.max(s.plan.pictures, s.free.pictures), staging: Math.max(s.plan.staging, s.free.staging) },
  };
}

/** Where the settings as saved and set put the free plan above the paid one: what is in force instead, in words. */
export function settingsWarnings(saved: SavedSettings, env: Record<string, string | undefined> = process.env): string[] {
  const s = rawSettings(saved, env);
  const out: string[] = [];
  const pairs: [string, number, number][] = [
    ["full analyses", s.free.analyses, s.plan.analyses],
    ["renovation pictures", s.free.pictures, s.plan.pictures],
    ["staged pictures", s.free.staging, s.plan.staging],
  ];
  for (const [what, free, plan] of pairs) {
    if (free > plan) out.push(`The free plan gives ${free} ${what} a month and the monthly plan ${plan}: a paid plan never gives less than the free one, so the monthly plan gives ${free} until one of the two numbers is changed (a project setting such as FLIP_MONTHLY_ANALYSES may be what raised the free plan).`);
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
  if (next.plan.analyses < next.free.analyses) problems.push({ key: "plan.analyses", message: `The monthly plan cannot give fewer analyses (${next.plan.analyses}) than the free plan (${next.free.analyses}).` });
  if (next.plan.pictures < next.free.pictures) problems.push({ key: "plan.pictures", message: `The monthly plan cannot give fewer renovation pictures (${next.plan.pictures}) than the free plan (${next.free.pictures}).` });
  if (next.plan.staging < next.free.staging) problems.push({ key: "plan.staging", message: `The monthly plan cannot give fewer staged pictures (${next.plan.staging}) than the free plan (${next.free.staging}).` });
  return problems.length ? { ok: false, problems } : { ok: true, next, changed };
}

/** "$39", "$9.50": a price in cents as the page writes it. */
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
      return `A single report's price goes from ${was} to ${now} for purchases from now on. Reports already bought are not touched.`;
    case "report.analyses":
      return `A single report bought from now on gives ${analysesWords(to as number)} (it was ${was}). Reports already bought keep what they gave.`;
    case "daily.analyses":
      return `Everyone together may run ${now} full analyses a day (it was ${was}). Past that, analyses close for everyone until the next day, paying customers included.`;
    case "daily.pictures":
      return `Everyone together may make ${now} AI pictures a day (it was ${was}).`;
    default: {
      const who = key.startsWith("free.") ? "Everyone on the free plan" : "Every subscriber of the monthly plan";
      return `${BOUNDS[key as NumberKey].label}: ${was} becomes ${now}. ${who} has the new number from now on, in the month they are already in too.`;
    }
  }
}

/** The sentences the pricing section says about each plan: the page and the admin's preview show these same words. */
export function pricingWords(s: PlanSettings, pictures: boolean): { free: string; freePictures: string | null; plan: { price: string; gives: string }; report: { price: string; gives: string } } {
  const planPictures = pictures ? `, ${many(s.plan.pictures, "renovation picture", "renovation pictures")} and ${many(s.plan.staging, "staged picture", "staged pictures")}` : "";
  return {
    free: `${analysesWords(s.free.analyses)} a month`,
    freePictures: pictures ? `AI concept pictures: ${s.free.pictures} of a room after the work and ${s.free.staging} staged, each month` : null,
    plan: { price: money(s.plan.priceCents), gives: `${analysesWords(s.plan.analyses)}${planPictures} in each billing month. Cancel any time; the plan runs to the end of the month paid for.` },
    report: {
      price: money(s.report.priceCents),
      gives: `${analysesWords(s.report.analyses)} more, bought once. It is used only after your month's own analyses are spent, and is good for ${REPORT_CREDIT_MONTHS} months.`,
    },
  };
}

/** The usage limits with the plan settings laid over the project's: the free month and the day's ceiling. */
export function usageLimitsOf(s: PlanSettings, env: Record<string, string | undefined> = process.env): UsageLimits {
  return { ...limitsFromEnv(env), monthlyAnalyses: s.free.analyses, dailyAnalysesAll: s.daily.analyses };
}

/** The same for AI pictures. */
export function pictureLimitsOf(s: PlanSettings, env: Record<string, string | undefined> = process.env): PictureLimits {
  return { ...pictureLimitsFromEnv(env), monthlyPictures: s.free.pictures, monthlyStaging: s.free.staging, dailyAll: s.daily.pictures };
}
