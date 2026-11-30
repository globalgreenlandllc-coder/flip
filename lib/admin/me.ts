import { currentUser } from "@clerk/nextjs/server";
import { adminEmails, isAdmin } from "./access";

/**
 * The signed-in admin, or null. For the admin pages' actions: the page checks before it shows anything, and every
 * action checks again before it does anything (a server action can be called by anyone who knows its address).
 */
export async function adminUser(): Promise<{ id: string; name: string | null } | null> {
  const user = await currentUser();
  if (!user || !isAdmin(user, adminEmails())) return null;
  return { id: user.id, name: [user.firstName, user.lastName].filter(Boolean).join(" ") || user.username || null };
}
