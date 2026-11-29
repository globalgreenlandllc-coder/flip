/**
 * RentCast as this deployment has it, for the person asking. Everyone has a share of the request budget, so that one
 * account cannot use up what everyone's results depend on (budget.ts); an admin has none of their own and is bounded
 * by the whole budget only: the people who run the site test it, and a result of theirs that fell back to made-up
 * numbers because "their share" ran out would only mislead them.
 */
import { isAdminId } from "@/lib/admin/who";
import { withoutPersonShare } from "./budget";
import { rentcastFromEnv, type RentcastSettings } from "./house-data";

export async function rentcastFor(userId: string | null, admin: (userId: string | null) => Promise<boolean> = isAdminId, env: Record<string, string | undefined> = process.env): Promise<RentcastSettings | null> {
  const settings = rentcastFromEnv(env);
  if (!settings || !(await admin(userId))) return settings;
  return { ...settings, budget: withoutPersonShare(settings.budget) };
}
