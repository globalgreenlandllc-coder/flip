"use server";

import { revalidatePath } from "next/cache";
import { adminUser } from "@/lib/admin/me";
import { prismaBillingStore } from "@/lib/billing/prisma-store";
import { checkSquare, squareConfig } from "@/lib/billing/square";
import { stripeConfig, stripeGateway, stripeProblem } from "@/lib/billing/stripe";
import { runTasks } from "@/lib/billing/tasks";
import { saveSettings } from "@/lib/plans/store";

/** What a check found, in lines for the page. Never a key, never a token. */
export type CheckResult = { ok: true; lines: string[] } | { ok: false; message: string };

const NOT_FOUND: CheckResult = { ok: false, message: "Not found." };

/** One read-only call to Stripe: whose account the key belongs to, and whether it can take payments. */
export async function checkStripeAction(): Promise<CheckResult> {
  if (!(await adminUser())) return NOT_FOUND;
  const config = stripeConfig();
  if (!config) return { ok: false, message: "No Stripe secret key is set on the project (STRIPE_SECRET_KEY), or what is set is not one." };
  try {
    const account = await stripeGateway(config).account();
    return {
      ok: true,
      lines: [
        config.standIn ? "This is a STAND-IN on this machine, not Stripe." : `Stripe answered, in ${config.mode === "live" ? "LIVE" : "TEST"} mode.`,
        `Account: ${account.name ?? "no business name set in Stripe yet"}.`,
        account.chargesEnabled ? "Charges are enabled: this account can take payments." : "Charges are NOT enabled yet: finish the account's set-up in Stripe before it can take real payments.",
        ...(config.webhookSecret ? [] : ["The webhook's signing secret (STRIPE_WEBHOOK_SECRET) is not set: a payment would be taken, but RenoFlip would never hear of it."]),
      ],
    };
  } catch (err) {
    const said = stripeProblem(err);
    return { ok: false, message: `${said.message}${said.status ? ` (HTTP ${said.status})` : ""}` };
  }
}

/** One read-only call to Square: the business the token belongs to. Nothing is sold through Square. */
export async function checkSquareAction(): Promise<CheckResult> {
  if (!(await adminUser())) return NOT_FOUND;
  const config = squareConfig();
  if (!config) return { ok: false, message: "No Square access token is set on the project (SQUARE_ACCESS_TOKEN)." };
  const found = await checkSquare(config);
  if (!found.ok) return { ok: false, message: found.message };
  return { ok: true, lines: [config.standIn ? "This is a STAND-IN on this machine, not Square." : `Square answered (${config.environment}).`, `Business: ${found.business ?? "no name given"}. Locations: ${found.locations}.`, "Taking payments through Square is not built yet. Stripe takes payments today."] };
}

/** The owner's switch. What it does depends on the key that is connected (lib/billing/rules.ts buying). */
export async function setSellingAction(on: boolean): Promise<{ ok: true; selling: boolean } | { ok: false; message: string }> {
  const admin = await adminUser();
  if (!admin) return { ok: false, message: "Not found." };
  if (typeof on !== "boolean") return { ok: false, message: "On or off." };
  try {
    const saved = await saveSettings({ selling: on }, { userId: admin.id, name: admin.name });
    if (!saved.ok) return { ok: false, message: saved.problems[0]?.message ?? "That could not be saved." };
    revalidatePath("/app/admin/payments");
    return { ok: true, selling: saved.settings.selling };
  } catch (err) {
    console.error("[plans] the selling switch could not be saved", err instanceof Error ? err.name : err);
    return { ok: false, message: "That could not be saved just now. Nothing changed; try again in a minute." };
  }
}

/**
 * "Try again now": the tasks at Stripe of the connected key's mode that are not done (a plan to stop, a second plan
 * to cancel and refund), at once, including ones still waiting for their next try and ones given up on.
 */
export async function retryTasksAction(): Promise<CheckResult> {
  if (!(await adminUser())) return NOT_FOUND;
  const config = stripeConfig();
  if (!config) return { ok: false, message: "No Stripe key is connected." };
  try {
    const done = await runTasks(prismaBillingStore, stripeGateway(config), { mode: config.mode, limit: 20, force: true });
    revalidatePath("/app/admin/payments");
    return done.failed ? { ok: false, message: `${done.done} done, ${done.failed} still failing: Stripe's reason is shown beside each.` } : { ok: true, lines: [done.done ? `${done.done} done.` : "Nothing was waiting."] };
  } catch (err) {
    return { ok: false, message: stripeProblem(err).message };
  }
}

/**
 * "Clear dispute": the owner settled a disputed payment with the person, and lets them buy again. Every open dispute of
 * theirs in the connected key's mode is cleared; the records stay, with who cleared them and when.
 */
export async function clearDisputeAction(userId: string): Promise<CheckResult> {
  const admin = await adminUser();
  if (!admin) return NOT_FOUND;
  if (typeof userId !== "string" || userId.length === 0 || userId.length > 200) return { ok: false, message: "Whose dispute?" };
  const config = stripeConfig();
  if (!config) return { ok: false, message: "No Stripe key is connected." };
  try {
    const cleared = await prismaBillingStore.clearDisputes(userId, config.mode, admin.name || admin.id, new Date());
    revalidatePath("/app/admin/payments");
    return cleared ? { ok: true, lines: [`Cleared: ${userId} may buy again.`] } : { ok: false, message: "Nothing was open for this person (another admin may have cleared it)." };
  } catch (err) {
    console.error("[billing] a dispute could not be cleared", err instanceof Error ? err.name : err);
    return { ok: false, message: "That could not be saved just now. Nothing changed; try again in a minute." };
  }
}
