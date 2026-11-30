"use server";

import { currentUser } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { adminEmails } from "@/lib/admin/access";
import { priceEditor, type PriceEditor } from "@/lib/pricing/guard";
import { prices, prismaPriceDb } from "@/lib/pricing/prisma-price-db";
import { resetRow, saveEdit, saveFactor, type ChangeResult, type PriceValues } from "@/lib/pricing/store";

/**
 * Changes to the renovation price list (Admin → Renovation prices). Each one checks who is asking exactly as the admin
 * page does (lib/admin/access.ts): anyone else, signed in or not, is told there is nothing here. What may be saved is
 * checked again on the server (lib/engine/prices.ts editError), and every change is written to the list's history.
 *
 * A result, not a throw: the message of an error thrown from a server action never reaches the browser.
 */
async function admin(): Promise<PriceEditor | null> {
  const user = await currentUser().catch(() => null);
  return priceEditor(user, adminEmails());
}

const NOT_FOUND: ChangeResult = { ok: false, error: "Not found." };
const FAILED: ChangeResult = { ok: false, error: "The price list could not be saved just now. Nothing was changed; try again." };

async function change(run: (who: PriceEditor) => Promise<ChangeResult>): Promise<ChangeResult> {
  const who = await admin();
  if (!who) return NOT_FOUND;
  try {
    const result = await run(who);
    if (result.ok) {
      // This copy of the server reads the list again on its next analysis, and a read already under way here is not kept
      // (lib/pricing/store.ts createPriceReader). The other copies keep the list they read for up to a minute.
      prices.forget();
      revalidatePath("/app/admin/prices");
    }
    return result;
  } catch (err) {
    console.error("[prices] a change could not be saved", err instanceof Error ? err.name : err);
    return FAILED;
  }
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);

export async function savePrice(rowId: unknown, values: unknown, meanIt?: unknown): Promise<ChangeResult> {
  const v = (values ?? {}) as Partial<PriceValues>;
  const clean: PriceValues = { price: num(v.price), low: num(v.low), high: num(v.high), labor: num(v.labor) };
  return change((who) => saveEdit(prismaPriceDb, who, typeof rowId === "string" ? rowId.slice(0, 80) : "", clean, { meanIt: meanIt === true }));
}

export async function resetPrice(rowId: unknown): Promise<ChangeResult> {
  return change((who) => resetRow(prismaPriceDb, who, typeof rowId === "string" ? rowId.slice(0, 80) : ""));
}

export async function saveRegionFactor(factor: unknown): Promise<ChangeResult> {
  return change((who) => saveFactor(prismaPriceDb, who, num(factor)));
}
