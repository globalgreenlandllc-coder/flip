import { isAdmin, type EmailHolder } from "@/lib/admin/access";

/** Who is changing the price list, for its history: the account, and the name as it is now. Never an email address. */
export interface PriceEditor {
  userId: string;
  userName: string | null;
}

/**
 * The person as the price list's editor, or null when they may not change it: only an admin, by the same rule as the
 * admin page (lib/admin/access.ts: an email in FLIP_ADMIN_EMAILS that the sign-in service has verified as theirs).
 */
export function priceEditor(user: (EmailHolder & { id: string; firstName?: string | null; lastName?: string | null }) | null | undefined, admins: Set<string>): PriceEditor | null {
  if (!user || !isAdmin(user, admins)) return null;
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ").trim().slice(0, 80);
  return { userId: user.id, userName: name || null };
}
