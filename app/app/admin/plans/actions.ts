"use server";

import { revalidatePath } from "next/cache";
import { adminUser } from "@/lib/admin/me";
import { SETTING_KEYS, checkChanges, effectWords, type SettingKey, type SettingsProblem } from "@/lib/plans/settings";
import { planSettings, saveSettings } from "@/lib/plans/store";

export type Review = { ok: true; effects: { key: SettingKey; words: string }[] } | { ok: false; problems: SettingsProblem[] };

/** Only the numbers (the selling switch has its own place, on Admin → Payments), and only keys this knows. */
function numbersOnly(changes: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) return out;
  for (const key of SETTING_KEYS) if (key !== "selling" && key in (changes as Record<string, unknown>)) out[key] = (changes as Record<string, unknown>)[key];
  return out;
}

/** The confirm step: what these changes would do, in words, checked against the settings as the database has them now. */
export async function reviewPlanChanges(changes: unknown): Promise<Review> {
  if (!(await adminUser())) return { ok: false, problems: [{ key: "selling", message: "Not found." }] };
  const checked = checkChanges(await planSettings({ fresh: true }), numbersOnly(changes));
  if (!checked.ok) return checked;
  return { ok: true, effects: checked.changed.map((c) => ({ key: c.key, words: effectWords(c.key, c.from, c.to) })) };
}

export type Saved = { ok: true; changed: number } | { ok: false; problems: SettingsProblem[] };

/** Save them: checked again, written with a line of history each, all or nothing. */
export async function savePlanChanges(changes: unknown): Promise<Saved> {
  const admin = await adminUser();
  if (!admin) return { ok: false, problems: [{ key: "selling", message: "Not found." }] };
  try {
    const saved = await saveSettings(numbersOnly(changes), { userId: admin.id, name: admin.name });
    if (!saved.ok) return saved;
    revalidatePath("/app/admin/plans");
    return { ok: true, changed: saved.changed.length };
  } catch (err) {
    console.error("[plans] the changes could not be saved", err instanceof Error ? err.name : err);
    return { ok: false, problems: [{ key: "selling", message: "The changes could not be saved just now. Nothing changed; try again in a minute." }] };
  }
}
