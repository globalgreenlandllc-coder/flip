import { myPlan } from "@/lib/billing/me";
import { pictureAllowance, unreadAllowance, type PictureAllowance } from "@/lib/usage/pictures";
import { prismaPictureStore } from "@/lib/usage/pictures-store";

export { picturesSetUp } from "./enabled";

/**
 * Where a person's month of pictures stands. When the database cannot say, the page still shows: it gets the limits
 * in force, marked as unread, so what it states is the allowance the server enforces and nothing about what was used.
 */
export async function pictureMonth(userId: string): Promise<PictureAllowance> {
  // The person's own picture limits: the free plan's, or their paid plan's (lib/billing/allowance.ts).
  const limits = (await myPlan(userId)).pictures;
  const now = new Date();
  try {
    return await pictureAllowance(prismaPictureStore, limits, userId, now);
  } catch (err) {
    console.error("[pictures] could not read the month", err instanceof Error ? err.name : err);
    return unreadAllowance(limits, now);
  }
}
