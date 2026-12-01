import { clerkClient } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { kind } from "@/lib/data/asker";
import type { TrafficRow } from "@/lib/admin/traffic";
import type { SourceFor } from "@/lib/admin/signups";
import { factNow, factsFor, keepsSource, signupPage, signupWindow, type SignupSourceFact } from "./signup-source";

/**
 * Where an account first came from, read from the visits (lib/visits/signup-source.ts has the rules; model
 * SignupSource). Kept once, never changed, and only for accounts made from SIGNUP_SOURCE_FROM on: by the visit route,
 * the first time a signed-in page of the account is counted, and by Admin → Sign-ups for such accounts that have none
 * yet. An older account's is worked out each time the page asks, said as a guess, and never kept.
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

const asFact = (r: Omit<SignupSourceFact, "how"> & { how: string }): SignupSourceFact => ({
  how: r.how === "visit" ? "visit" : "unknown",
  platform: r.platform,
  label: r.label,
  ad: r.ad,
  utmSource: r.utmSource,
  utmMedium: r.utmMedium,
  utmCampaign: r.utmCampaign,
  utmContent: r.utmContent,
  clickFrom: r.clickFrom,
  adClick: r.adClick,
  referrer: r.referrer,
  landingPath: r.landingPath,
  firstSeenAt: r.firstSeenAt,
});

/** The accounts already handled on this server: kept, too old to keep, or asked within the last ten minutes. */
const asked = new Map<string, number>();
const ASK_AGAIN_MS = 10 * 60_000;

/**
 * The visit route, after a signed-in page of `userId` was counted: keep where the account came from, if it is not kept
 * yet and the account was made from SIGNUP_SOURCE_FROM on. The account's creation time is asked of the sign-in service
 * once. Nothing here can fail the visit.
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
    const madeAt = new Date(made);
    // An account made before the policy said so: nothing kept, ever.
    if (!keepsSource(madeAt)) {
      asked.set(userId, Infinity);
      return;
    }
    const { from, to } = signupWindow(madeAt);
    const signedIn = await db.visit.findMany({ where: { userId, signedIn: true, createdAt: { gte: from, lte: to } }, select: { createdAt: true, visitor: true, signedIn: true }, orderBy: { createdAt: "asc" }, take: 1 });
    const page = signupPage(signedIn, madeAt);
    const device: TrafficRow[] = page ? await db.visit.findMany({ where: { visitor: page.visitor, createdAt: { lte: page.createdAt } }, select: ROW_SELECT, orderBy: { createdAt: "asc" }, take: 500 }) : [];
    const fact = factNow(page, device, madeAt, now);
    if (!fact) return;
    await db.signupSource.createMany({ data: [{ userId, createdAt: now, ...fact }], skipDuplicates: true });
    asked.set(userId, Infinity);
  } catch (err) {
    console.error("[visit] where the account came from was not kept", kind(err));
  }
}

/** How long Admin → Sign-ups waits for the sources it works out; past it, the rest wait for the next load. */
export const WORK_OUT_MS = 3_000;
/** The most accounts worked out on one load. */
const WORK_OUT_MAX = 300;

/**
 * Admin → Sign-ups: each account's source. The kept ones are read; for the rest, the visits are read in two queries
 * (their signed-in pages, then the pages of the devices those were on) and worked out in memory: kept for an account
 * made from SIGNUP_SOURCE_FROM on (written in one statement; a fact written meanwhile stays), a guess for an older one.
 * What is not worked out within `capMs` waits for the next load. `accounts`: id and when it was made.
 */
export async function sourcesFor(accounts: { id: string; createdAt: Date }[], now: Date, capMs = WORK_OUT_MS): Promise<Map<string, SourceFor>> {
  const out = new Map<string, SourceFor>();
  if (!accounts.length) return out;
  for (const r of await db.signupSource.findMany({ where: { userId: { in: accounts.map((a) => a.id) } } })) out.set(r.userId, { fact: asFact(r), kept: true });
  const missing = accounts.filter((a) => !out.has(a.id)).slice(0, WORK_OUT_MAX);
  if (!missing.length) return out;

  // Filled in by the work below; read only once it is done, or as far as it got when the time is up.
  const worked = new Map<string, SourceFor>();
  const work = async () => {
    const windows = missing.map((a) => signupWindow(a.createdAt));
    const from = new Date(Math.min(...windows.map((w) => w.from.getTime())));
    const to = new Date(Math.max(...windows.map((w) => w.to.getTime())));
    const signedIn: TrafficRow[] = await db.visit.findMany({ where: { userId: { in: missing.map((a) => a.id) }, signedIn: true, createdAt: { gte: from, lte: to } }, select: ROW_SELECT, orderBy: { createdAt: "asc" }, take: 50_000 });
    // Each account's first page in its window names its device's day; only those devices' pages are read.
    const byUser = new Map<string, TrafficRow[]>();
    for (const r of signedIn) {
      if (!r.userId) continue;
      const list = byUser.get(r.userId);
      if (list) list.push(r);
      else byUser.set(r.userId, [r]);
    }
    const prints = new Set<string>();
    for (const a of missing) {
      const page = signupPage(byUser.get(a.id) ?? [], a.createdAt);
      if (page) prints.add(page.visitor);
    }
    const devicePages: TrafficRow[] = prints.size ? await db.visit.findMany({ where: { visitor: { in: [...prints] }, createdAt: { lte: to } }, select: ROW_SELECT, orderBy: { createdAt: "asc" }, take: 100_000 }) : [];
    const facts = factsFor(missing, signedIn, devicePages, now);
    const keep = missing.filter((a) => keepsSource(a.createdAt)).flatMap((a) => {
      const fact = facts.get(a.id);
      return fact ? [{ userId: a.id, createdAt: now, ...fact }] : [];
    });
    for (const a of missing) {
      const fact = facts.get(a.id);
      if (fact && !keepsSource(a.createdAt)) worked.set(a.id, { fact, kept: false });
    }
    if (keep.length) {
      await db.signupSource.createMany({ data: keep, skipDuplicates: true });
      // What is kept now, should another page have written one first.
      for (const r of await db.signupSource.findMany({ where: { userId: { in: keep.map((k) => k.userId) } } })) worked.set(r.userId, { fact: asFact(r), kept: true });
    }
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([work(), new Promise<void>((resolve) => (timer = setTimeout(resolve, capMs)))]);
  } catch (err) {
    console.error("[admin] where the sign-ups came from could not be worked out", kind(err));
  } finally {
    if (timer) clearTimeout(timer);
  }
  for (const [id, s] of worked) if (!out.has(id)) out.set(id, s);
  return out;
}
