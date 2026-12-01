/**
 * The plan settings as the app reads them: what an admin saved (the PlanSetting table), laid over the project's own
 * settings and the defaults (settings.ts). Remembered for half a minute by each copy of the server, so a page does not
 * ask the database on every view and a change shows everywhere within a minute. When the database cannot be asked, the
 * last answer is kept; with none, the project's settings and the defaults stand, which are the numbers the site had
 * before there was anything to save.
 */
import { db } from "@/lib/db";
import { SETTING_KEYS, checkChanges, getSetting, isRetiredKey, isSettingKey, resolveSettings, settingsWarnings, type PlanSettings, type RetiredKey, type SavedSettings, type SettingKey, type SettingValue, type SettingsProblem } from "./settings";

const KEPT_MS = 30_000;
/**
 * What is remembered, kept on the process itself and not in this module: the server's code is built into several
 * bundles (the pages, the routes, the admin's actions), each with its own copy of this file, and a change saved through
 * one of them must be the settings in force for the others in the same process at once. Across processes (each copy of
 * the server on Vercel) the half minute is the bound.
 */
const memory = globalThis as unknown as { __renoflipPlanSettings?: { held: { at: number; settings: PlanSettings } | null; reading: Promise<PlanSettings> | null } };
const kept = (memory.__renoflipPlanSettings ??= { held: null, reading: null });

function parse(rows: { key: string; value: string }[]): SavedSettings {
  const saved: SavedSettings = {};
  for (const row of rows) {
    if (!isSettingKey(row.key)) continue;
    try {
      const value: unknown = JSON.parse(row.value);
      if (typeof value === "number" || typeof value === "boolean") saved[row.key] = value;
    } catch {
      /* a row that is not JSON is passed over */
    }
  }
  return saved;
}

async function read(): Promise<PlanSettings> {
  return resolveSettings(parse(await db.planSetting.findMany({ select: { key: true, value: true } })));
}

/** The settings in force. Never throws: a database that cannot answer leaves the last answer, or the defaults. */
export async function planSettings(o: { fresh?: boolean } = {}): Promise<PlanSettings> {
  if (!o.fresh && kept.held && Date.now() - kept.held.at < KEPT_MS) return kept.held.settings;
  if (!o.fresh && kept.reading) return kept.reading;
  const mine = read()
    .then((settings) => {
      kept.held = { at: Date.now(), settings };
      return settings;
    })
    .catch((err) => {
      console.error("[plans] the settings could not be read", err instanceof Error ? err.name : err);
      // Not asked again on every request while the database is down.
      const settings = kept.held?.settings ?? resolveSettings({});
      kept.held = { at: Date.now(), settings };
      return settings;
    })
    .finally(() => {
      if (kept.reading === mine) kept.reading = null;
    });
  kept.reading = mine;
  return mine;
}

export type SaveResult = { ok: true; changed: { key: SettingKey; from: SettingValue; to: SettingValue }[]; settings: PlanSettings } | { ok: false; problems: SettingsProblem[] };

/**
 * Save an admin's changes: checked against the bounds (settings.ts checkChanges) on the settings as the database has
 * them right now, written with a line of history each, all or nothing. The caller has already made sure this is an admin.
 */
export async function saveSettings(changes: Record<string, unknown>, by: { userId: string; name: string | null }): Promise<SaveResult> {
  const result = await db.$transaction(async (tx) => {
    const current = resolveSettings(parse(await tx.planSetting.findMany({ select: { key: true, value: true } })));
    const checked = checkChanges(current, changes);
    if (!checked.ok) return checked;
    const at = new Date();
    for (const change of checked.changed) {
      const value = JSON.stringify(change.to);
      await tx.planSetting.upsert({ where: { key: change.key }, create: { key: change.key, value, updatedAt: at, updatedBy: by.userId }, update: { value, updatedAt: at, updatedBy: by.userId } });
      await tx.planSettingChange.create({ data: { at, key: change.key, oldValue: JSON.stringify(change.from), newValue: value, byUserId: by.userId, byName: by.name } });
    }
    return { ok: true as const, changed: checked.changed, settings: checked.next };
  });
  if (result.ok) kept.held = { at: Date.now(), settings: result.settings };
  return result;
}

export interface HistoryLine {
  at: Date;
  /** A setting, or one that was retired (the free month, 2026-12-01): its history stays readable. */
  key: SettingKey | RetiredKey;
  /** Null: a retired setting's value cleared. */
  from: SettingValue | null;
  to: SettingValue | null;
  byName: string | null;
}

/** The newest changes, for the page. */
export async function settingHistory(limit = 30): Promise<HistoryLine[]> {
  const rows = await db.planSettingChange.findMany({ orderBy: { at: "desc" }, take: limit });
  const lines: HistoryLine[] = [];
  for (const row of rows) {
    if (!isSettingKey(row.key) && !isRetiredKey(row.key)) continue;
    try {
      lines.push({ at: row.at, key: row.key, from: JSON.parse(row.oldValue) as SettingValue | null, to: JSON.parse(row.newValue) as SettingValue | null, byName: row.byName });
    } catch {
      /* skipped */
    }
  }
  return lines;
}

/** Where the numbers as saved and set put the free plan above the paid one (settings.ts settingsWarnings), for the admin page. */
export async function planWarnings(): Promise<string[]> {
  return settingsWarnings(parse(await db.planSetting.findMany({ select: { key: true, value: true } })));
}

/** Which keys an admin has saved (the rest come from the project's settings or the defaults), for the page to say so. */
export async function savedKeys(): Promise<Set<SettingKey>> {
  const rows = await db.planSetting.findMany({ select: { key: true } });
  return new Set(rows.map((r) => r.key).filter(isSettingKey));
}

export { SETTING_KEYS, getSetting };
