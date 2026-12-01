/**
 * RentCast as this deployment has it, for the person asking. Everyone has a share of the request budget, so that one
 * account cannot use up what everyone's results depend on (budget.ts).
 *
 * The admins test the site with a pool of their own (2026-11-30, the owner: "Get unlimited for admin for testing", with
 * a ceiling of 300): an admin's lookups are written down under the admins' pool (FLIP_RENTCAST_ADMIN_REQUESTS, 300 in
 * any 31 days, all admins together, no share of their own) and counted only there; everyone else's under the
 * customers' 40, which never count the admins'. So testing never uses up what customers' results depend on.
 *
 * With the admins' pool set to 0 an admin's lookups go into the customers' 40, with no share of their own (bounded by
 * the 40 only). When the admins cannot be read just now (a minute, after the sign-in service failed or was slow), the
 * last list that was read decides the pool, so an admin's testing in that minute does not land in the customers' 40;
 * with no list read yet, nobody is an admin and the lookups go into the customers' 40, the safe side for money.
 */
import { adminIdSet, lastKnownAdminIdSet } from "@/lib/admin/who";
import { adminRequestsFromEnv, withoutPersonShare, type DataBudget } from "./budget";
import { rentcastFromEnv, type RentcastSettings } from "./house-data";

export async function rentcastFor(
  userId: string | null,
  admins: () => Promise<Set<string> | null> = adminIdSet,
  env: Record<string, string | undefined> = process.env,
  lastKnown: () => Promise<Set<string> | null> = lastKnownAdminIdSet,
): Promise<RentcastSettings | null> {
  const settings = rentcastFromEnv(env);
  if (!settings) return null;
  const ids = (await admins().catch(() => null)) ?? (await lastKnown().catch(() => null));
  const list = ids ? [...ids].sort() : [];
  const own = adminRequestsFromEnv(env);
  const admin = userId !== null && Boolean(ids?.has(userId));
  if (admin && own > 0) return { ...settings, budget: { requests: own, perPerson: own, windowDays: settings.budget.windowDays, pool: { name: "admins", admins: list } } };
  const customers: DataBudget = { ...settings.budget, pool: { name: "customers", admins: list } };
  return { ...settings, budget: admin ? withoutPersonShare(customers) : customers };
}
