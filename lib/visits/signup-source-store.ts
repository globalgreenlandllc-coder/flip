import { clerkClient } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { kind } from "@/lib/data/asker";
import type { TrafficRow } from "@/lib/admin/traffic";
import { factNow, signupPage, signupWindow, type SignupSourceFact } from "./signup-source";

/**
 * Where an account first came from, read from the visits and kept (lib/visits/signup-source.ts has the rules; model
 * SignupSource). Written once and never changed: by the visit route, the first time a signed-in page of the account is
 * counted, and by Admin → Sign-ups for the accounts that have none yet (made before this was kept, or whose first page
 * came on a server that could not ask the sign-in service).
 */

const ROW_SELECT = {
  createdAt: true,
  visitor: true,
  own: true,
  path: true,
  referrer: true,
  country: true,
  region: true,
  city: true,
  lat: true,
  lng: true,
  signedIn: true,
  userId: true,
  device: true,
  browser: true,
  utmSource: true,
  utmMedium: true,
  utmCampaign: true,
  utmContent: true,
  clickFrom: true,
  adClick: true,
} as const;

/** The fact for one account, from the visits kept: null while there is none to keep yet. */
export async function factFor(userId: string, madeAt: Date, now: Date): Promise<SignupSourceFact | null> {
  const { from, to } = signupWindow(madeAt);
  const signedIn = await db.visit.findMany({ where: { userId, signedIn: true, createdAt: { gte: from, lte: to } }, select: { createdAt: true, visitor: true, signedIn: true }, orderBy: { createdAt: "asc" }, take: 1 });
  const page = signupPage(signedIn, madeAt);
  const device: TrafficRow[] = page ? await db.visit.findMany({ where: { visitor: page.visitor, createdAt: { lte: page.createdAt } }, select: ROW_SELECT, orderBy: { createdAt: "asc" }, take: 500 }) : [];
  return factNow(page, device, madeAt, now);
}

/** Keep it; a fact already kept (written at the same moment by another page) stays as it was. */
async function keep(userId: string, fact: SignupSourceFact, now: Date): Promise<boolean> {
  try {
    await db.signupSource.create({ data: { userId, createdAt: now, ...fact } });
    return true;
  } catch (err) {
    // P2002: the account's fact exists. Never overwritten.
    if ((err as { code?: string }).code === "P2002") return false;
    throw err;
  }
}

/** The accounts already handled on this server: kept, or asked within the last ten minutes. */
const asked = new Map<string, number>();
const ASK_AGAIN_MS = 10 * 60_000;

/**
 * The visit route, after a signed-in page of `userId` was counted: keep where the account came from, if it is not kept
 * yet. The account's creation time is asked of the sign-in service once. Nothing here can fail the visit.
 */
export async function noteSignupSource(userId: string, now: Date): Promise<void> {
  const last = asked.get(userId);
  if (last !== undefined && (last === Infinity || now.getTime() - last < ASK_AGAIN_MS)) return;
  if (asked.size > 5_000) asked.clear();
  asked.set(userId, now.getTime());
  try {
    if (await db.signupSource.findUnique({ where: { userId }, select: { userId: true } })) {
      asked.set(userId, Infinity);
      return;
    }
    const client = await clerkClient();
    const res = await client.users.getUserList({ userId: [userId], limit: 1 });
    const made = res.data.find((u) => u.id === userId)?.createdAt;
    if (typeof made !== "number") return;
    const fact = await factFor(userId, new Date(made), now);
    if (!fact) return;
    await keep(userId, fact, now);
    asked.set(userId, Infinity);
  } catch (err) {
    console.error("[visit] where the account came from was not kept", kind(err));
  }
}

export type KeptSource = SignupSourceFact & { userId: string };

/**
 * Admin → Sign-ups: the kept facts of these accounts, keeping first, from the visits, those of the accounts that have
 * none yet (at most `limit` a page view). `accounts`: id and when it was made.
 */
export async function sourcesFor(accounts: { id: string; createdAt: Date }[], now: Date, limit = 100): Promise<Map<string, KeptSource>> {
  const ids = accounts.map((a) => a.id);
  const out = new Map<string, KeptSource>();
  if (!ids.length) return out;
  for (const r of await db.signupSource.findMany({ where: { userId: { in: ids } } })) out.set(r.userId, { ...r, how: r.how === "visit" ? "visit" : "unknown" });
  const missing = accounts.filter((a) => !out.has(a.id)).slice(0, limit);
  for (const a of missing) {
    try {
      const fact = await factFor(a.id, a.createdAt, now);
      if (!fact) continue;
      await keep(a.id, fact, now);
      const row = await db.signupSource.findUnique({ where: { userId: a.id } });
      if (row) out.set(a.id, { ...row, how: row.how === "visit" ? "visit" : "unknown" });
    } catch (err) {
      console.error("[admin] where an account came from could not be worked out", kind(err));
    }
  }
  return out;
}
