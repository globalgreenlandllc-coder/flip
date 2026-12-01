import Link from "next/link";
import { notFound } from "next/navigation";
import { clerkClient, currentUser } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { kind } from "@/lib/data/asker";
import { adminEmails, isAdmin } from "@/lib/admin/access";
import { adminIdSet } from "@/lib/admin/who";
import { dayKeys, onDays } from "@/lib/admin/stats";
import { withoutOwnerRows, type TrafficRow } from "@/lib/admin/traffic";
import { STEPS, STEP_LABEL, dirOf, funnel, signupRows, sortOf, sortRows, stepShare, type FunnelRow, type Person, type Sort, type Use } from "@/lib/admin/signups";
import { sourcesFor } from "@/lib/visits/signup-source-store";
import { SIGNUP_SOURCE_FROM_WORDS } from "@/lib/visits/signup-source";
import { billingMode } from "@/lib/billing/me";
import { periodPaid, subscriptionActive } from "@/lib/billing/rules";
import { AdminSwitch } from "@/components/admin/admin-switch";
import { Icon } from "@/components/ui/icon";
import { shortDay } from "@/components/ui/format";

export const metadata = { title: "Admin · Sign-ups" };
export const dynamic = "force-dynamic";

const RANGES = [7, 30, 90] as const;
const DAY_MS = 86_400_000;
/** The sign-in service gives its accounts in pages of at most 500; the newest 500 are read. */
const PEOPLE_READ = 500;
/** The most visits read for the funnel; past it the page says so. */
const VISITS_READ = 200_000;
/** The most rows the table shows. */
const TABLE_MAX = 200;

/** A read that may fail: the page says which part could not be read instead of falling over. */
async function read<T>(what: string, get: () => Promise<T>): Promise<T | null> {
  try {
    return await get();
  } catch (err) {
    console.error(`[admin] could not read ${what}`, kind(err));
    return null;
  }
}

async function accounts(admins: Set<string>): Promise<{ list: (Person & { admin: boolean })[]; total: number }> {
  const client = await clerkClient();
  const res = await client.users.getUserList({ limit: PEOPLE_READ, orderBy: "-created_at" });
  return {
    total: res.totalCount,
    list: res.data.map((u) => ({
      id: u.id,
      name: [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username || null,
      email: u.primaryEmailAddress?.emailAddress ?? u.emailAddresses[0]?.emailAddress ?? null,
      createdAt: new Date(u.createdAt),
      lastSignInAt: u.lastSignInAt ? new Date(u.lastSignInAt) : null,
      admin: isAdmin(u, admins),
    })),
  };
}

const VISIT_SELECT = {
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

/** What each of these accounts did: analyses that gave a result, deals, the plan and single analyses left, the last page seen. */
async function activityOf(ids: string[], now: Date): Promise<Map<string, Use>> {
  const out = new Map<string, Use>();
  if (!ids.length) return out;
  const mode = billingMode();
  const [runs, deals, seen, subs, buys] = await Promise.all([
    db.usageRun.groupBy({ by: ["userId"], where: { userId: { in: ids }, kind: "analyze", status: "ok" }, _count: { _all: true }, _min: { createdAt: true } }),
    db.deal.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _count: { _all: true } }),
    db.visit.groupBy({ by: ["userId"], where: { userId: { in: ids }, signedIn: true }, _max: { createdAt: true } }),
    mode ? db.billingSubscription.findMany({ where: { userId: { in: ids }, mode }, select: { userId: true, status: true, periodStart: true, periodEnd: true, revokedAt: true, cancelAtPeriodEnd: true, paymentFailedAt: true, duplicateOf: true, stripeCreatedAt: true, paidThrough: true } }) : Promise.resolve([]),
    mode ? db.billingPurchase.findMany({ where: { userId: { in: ids }, mode, status: "paid" }, select: { userId: true, credits: true, used: true, expiresAt: true } }) : Promise.resolve([]),
  ]);
  for (const id of ids) {
    const r = runs.find((x) => x.userId === id);
    const mine = buys.filter((b) => b.userId === id);
    const mySubs = subs.filter((s) => s.userId === id);
    const monthly = mySubs.some((s) => subscriptionActive(s, now));
    // Real money only: a plan that is "active" (not a trial given by hand, not a renewal that failed) and whose current
    // month is paid (lib/billing/rules.ts periodPaid), or a single report paid and not refunded ("paid": a full refund
    // or a dispute changes its status; a part refund does not, and it still paid).
    const paidPlan = mySubs.some((s) => s.status === "active" && subscriptionActive(s, now) && periodPaid(s));
    out.set(id, {
      analyses: r?._count._all ?? 0,
      firstAnalysisAt: r?._min.createdAt ?? null,
      deals: deals.find((x) => x.userId === id)?._count._all ?? 0,
      plan: monthly ? "monthly" : "free",
      credits: mine.filter((b) => b.expiresAt > now).reduce((n, b) => n + Math.max(0, b.credits - b.used), 0),
      paying: paidPlan || mine.length > 0,
      lastSeenAt: seen.find((x) => x.userId === id)?._max.createdAt ?? null,
    });
  }
  return out;
}

function Unread({ what }: { what: string }) {
  return <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-admin-unread>{what} could not be read just now. Reload the page to try again.</p>;
}

const n = (v: number) => v.toLocaleString("en-US");

/** The funnel as bars: each step's width against the first, its count, and its share of the step before. */
function FunnelBars({ row }: { row: FunnelRow }) {
  const top = Math.max(1, ...STEPS.map((s) => row[s]));
  return (
    <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3" data-signups-funnel>
      {STEPS.map((s, i) => (
        <li key={s} className="min-w-0 rounded-[12px] border border-ink-200 bg-white p-4" data-funnel-step={s}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] font-semibold text-ink-700">
              <span className="mr-1.5 text-ink-400">{i + 1}</span>
              {STEP_LABEL[s]}
            </span>
            {stepShare(row, s) && <span className="tabular text-xs font-semibold text-ink-500" data-funnel-share>{stepShare(row, s)}</span>}
          </div>
          <p className="tabular mt-1.5 text-[30px] font-bold leading-none tracking-[-0.05em] text-ink-950" data-funnel-count>
            {n(row[s])}
          </p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#eef0ec]" aria-hidden>
            <div className="h-full rounded-full bg-orange motion-safe:transition-[width] motion-safe:duration-700" style={{ width: `${Math.max(row[s] > 0 ? 3 : 0, Math.round((row[s] / top) * 100))}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

/** One table of the funnel: a row per source, or per campaign. */
function FunnelTable({ title, rows, campaign, id }: { title: string; rows: FunnelRow[]; campaign: boolean; id: string }) {
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-labelledby={id} data-signups-table={campaign ? "campaign" : "source"}>
      <h2 id={id} className="text-[19px] font-bold tracking-[-0.03em] text-ink-950">
        {title}
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-500">Nobody came on these days.</p>
      ) : (
        <div className="overflow-x-auto rounded-[14px] border border-ink-200 bg-white">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-[#f6f7f3] text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">
              <tr>
                <th className="px-4 py-3 font-medium">{campaign ? "Source · campaign" : "Source"}</th>
                {STEPS.map((s) => (
                  <th key={s} className="px-3 py-3 text-right font-medium">
                    {STEP_LABEL[s]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {rows.map((r) => (
                <tr key={r.key} data-funnel-row={r.key}>
                  <td className="max-w-[260px] px-4 py-3">
                    <span className="font-semibold text-ink-900">{r.label}</span>
                    {campaign && <> <span className="ml-1 text-ink-500">{r.campaign ? `“${r.campaign}”` : "No campaign"}</span></>}
                    {r.ad && <> <span className="ml-1.5 rounded bg-[#fff1ea] px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#b9411d]">Ad</span></>}
                  </td>
                  {STEPS.map((s) => (
                    <td key={s} className="tabular px-3 py-3 text-right">
                      <span className="text-ink-900">{n(r[s])}</span>
                      {stepShare(r, s) && <> <span className="ml-1 text-xs text-ink-500">{stepShare(r, s)}</span></>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const COLUMNS: { sort: Sort; label: string; right?: boolean }[] = [
  { sort: "name", label: "Person" },
  { sort: "signedUp", label: "Signed up" },
  { sort: "source", label: "Came from" },
  { sort: "firstAnalysis", label: "First analysis" },
  { sort: "analyses", label: "Analyses", right: true },
  { sort: "deals", label: "Deals saved", right: true },
  { sort: "plan", label: "Plan" },
  { sort: "lastSeen", label: "Last seen" },
];

export default async function SignupsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [user, params] = await Promise.all([currentUser(), searchParams]);
  const admins = adminEmails();
  // Anyone else is told there is no such page.
  if (!user || !isAdmin(user, admins)) notFound();

  const one = (k: string) => (Array.isArray(params[k]) ? params[k][0] : params[k]);
  const asked = Number(one("days"));
  const range: number = (RANGES as readonly number[]).includes(asked) ? asked : 30;
  const sort = sortOf(one("sort"));
  const dir = dirOf(one("dir"));
  const now = new Date();
  const days = dayKeys(now, range);
  const since = new Date(now.getTime() - (range + 1) * DAY_MS);

  const [who, ownIds, visits] = await Promise.all([
    read("the sign-ups", () => accounts(admins)),
    adminIdSet(),
    read("the visits", () => db.visit.findMany({ where: { createdAt: { gte: since } }, select: VISIT_SELECT, orderBy: { createdAt: "desc" }, take: VISITS_READ })),
  ]);

  // The owner is left out everywhere: their accounts, and every device they were signed in on (with its pages before).
  const own = new Set<string>([user.id, ...(ownIds ?? []), ...(who?.list.filter((p) => p.admin).map((p) => p.id) ?? [])]);
  const people = who ? onDays(who.list, days, (p) => p.createdAt).filter((p) => !own.has(p.id)) : null;
  const seen: TrafficRow[] | null = visits ? onDays(withoutOwnerRows(visits, own), days, (v) => v.createdAt) : null;
  const visitsCut = visits?.length === VISITS_READ;

  const [sources, use] = people
    ? await Promise.all([read("where the sign-ups came from", () => sourcesFor(people, now)), read("what the sign-ups did", () => activityOf(people.map((p) => p.id), now))])
    : [null, null];
  const rows = people ? signupRows(people, sources ?? new Map(), use ?? new Map()) : null;
  const f = rows && seen ? funnel(seen, rows) : null;
  const sorted = rows ? sortRows(rows, sort, dir) : null;
  const selling = billingMode() !== null;

  const href = (o: { days?: number; sort?: Sort; dir?: "asc" | "desc" }) => {
    const q = new URLSearchParams({ days: String(o.days ?? range) });
    const s = o.sort ?? sort;
    const d = o.dir ?? dir;
    if (s !== "signedUp" || d !== "desc") {
      q.set("sort", s);
      q.set("dir", d);
    }
    return `/app/admin/signups?${q.toString()}`;
  };

  return (
    <div className="flex flex-col gap-7" data-admin-signups>
      <AdminSwitch on="signups" />
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="min-w-0">
          <p className="kicker text-ink-500">Owner · Sign-ups</p>
          <h1 className="mt-5 text-[40px] font-bold leading-[1.02] tracking-[-0.055em] text-ink-950 sm:text-[52px] xl:text-[60px]">
            Who signed up.
            <br />
            <span className="text-[#7d878c]">Where from.</span>
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-ink-500">Each account&apos;s source, what it did next, and the funnel for every source and ad campaign. Days are Pacific time, and your own account is left out.</p>
        </div>
        <nav aria-label="Days shown" className="flex rounded-[10px] bg-[#e9ebe5] p-1 text-sm">
          {RANGES.map((r) => (
            <Link key={r} href={href({ days: r })} aria-current={r === range ? "page" : undefined} className={`rounded-[7px] px-3.5 py-2 ${r === range ? "bg-ink-950 font-bold text-white" : "font-medium text-ink-700 hover:text-ink-950"}`} data-admin-range={r}>
              {r} days
            </Link>
          ))}
        </nav>
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="signups-funnel">
        <h2 id="signups-funnel" className="text-[22px] font-bold tracking-[-0.04em] text-ink-950">
          From visit to paying
        </h2>
        {!who && <Unread what="The sign-ups" />}
        {!visits && <Unread what="The visits" />}
        {visitsCut && <p className="text-xs text-amber-900" data-admin-cut>Only the newest {VISITS_READ.toLocaleString("en-US")} pages of these days are counted: the earliest days may show fewer visitors than they had.</p>}
        {f && <FunnelBars row={f.total} />}
        <p className="text-xs leading-relaxed text-ink-500">
          Visitors and Reached sign-up count visits that began signed out (one device&apos;s day). The rest count the accounts made on these days. The percent beside a step is its share of the step before; none for Signed up, where the count moves from visits to accounts.
          {selling ? " Paying: a monthly plan whose current billing cycle is paid (not a trial given by hand, not a renewal that failed), or a single listing analysis paid and not refunded." : " Paying stays at 0 while nothing can be bought on this site."}
        </p>
      </section>

      {f && (
        <div className="grid min-w-0 gap-7">
          <FunnelTable id="signups-by-source" title="By source" rows={f.bySource} campaign={false} />
          <FunnelTable id="signups-by-campaign" title="By ad campaign" rows={f.byCampaign} campaign />
        </div>
      )}

      <section className="flex min-w-0 flex-col gap-3" aria-labelledby="signups-people">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="signups-people" className="text-[22px] font-bold tracking-[-0.04em] text-ink-950">
            Every sign-up
          </h2>
          {rows && <p className="text-xs text-ink-500" data-signups-count>{`${n(rows.length)} in ${range} days`}</p>}
        </div>
        {!sorted ? (
          <Unread what="The sign-ups" />
        ) : sorted.length === 0 ? (
          <p className="text-sm text-ink-500">Nobody signed up on these days.</p>
        ) : (
          <div className="overflow-x-auto rounded-[14px] border border-ink-200 bg-white">
            <table className="w-full min-w-[920px] text-left text-sm" data-signups-people>
              <thead className="bg-[#f6f7f3] text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">
                <tr>
                  {COLUMNS.map((c) => {
                    const on = c.sort === sort;
                    const next = on ? (dir === "desc" ? "asc" : "desc") : c.sort === "name" || c.sort === "source" ? "asc" : "desc";
                    return (
                      <th key={c.sort} className={`px-4 py-3 font-medium ${c.right ? "text-right" : ""}`} aria-sort={on ? (dir === "asc" ? "ascending" : "descending") : undefined}>
                        <Link href={href({ sort: c.sort, dir: next })} className={`inline-flex items-center gap-1 hover:text-ink-950 ${on ? "text-ink-950" : ""}`} data-sort={c.sort}>
                          {c.label}
                          {on && <Icon name={dir === "asc" ? "arrow" : "arrow-down"} className={`h-3 w-3 ${dir === "asc" ? "-rotate-90" : ""}`} />}
                        </Link>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {sorted.slice(0, TABLE_MAX).map((p) => (
                  <tr key={p.id} data-signup-person={p.id}>
                    <td className="max-w-[240px] px-4 py-3">
                      <div className="truncate font-semibold text-ink-900">{p.name || p.email || "No name"}</div>
                      {p.name && p.email && <div className="truncate text-xs text-ink-500">{p.email}</div>}
                    </td>
                    <td className="px-4 py-3 text-ink-700">{shortDay(p.createdAt)}</td>
                    <td className="max-w-[240px] px-4 py-3" data-signup-source={p.sourceState}>
                      {p.cameFrom ? <span className={p.sourceState === "probable" ? "text-ink-700" : "text-ink-900"}>{p.cameFrom}</span> : <span className="text-ink-500">{p.sourceState === "unknown" ? "Not known" : "Not seen yet"}</span>}
                      {p.source?.landingPath && p.cameFrom && <div className="truncate text-xs text-ink-500">First page {p.source.landingPath}</div>}
                    </td>
                    <td className="px-4 py-3" data-signup-first>
                      {p.firstAnalysisAt ? <span className="text-ink-900">{shortDay(p.firstAnalysisAt)}</span> : <span className="text-ink-500">Not yet</span>}
                    </td>
                    <td className="tabular px-4 py-3 text-right">{use ? n(p.analyses) : "—"}</td>
                    <td className="tabular px-4 py-3 text-right">{use ? n(p.deals) : "—"}</td>
                    <td className="px-4 py-3 text-ink-700" data-signup-plan>
                      {p.plan === "monthly" ? "Monthly" : "No plan"}
                      {p.credits > 0 && <span className="text-ink-500">{` + ${n(p.credits)} single analys${p.credits === 1 ? "is" : "es"}`}</span>}
                    </td>
                    <td className="px-4 py-3 text-ink-700">{p.lastSeen ? shortDay(p.lastSeen) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs leading-relaxed text-ink-500">
          Came from: the source of the visit the account was made on (its first page with campaign tags or an ad&apos;s click, else the site that sent it), read once and kept with the account for accounts made from {SIGNUP_SOURCE_FROM_WORDS} (UTC) on. For an older account it is worked out again each time and said as &quot;Probably from&quot;. On a shared network it can be another visitor&apos;s visit. &quot;Not known&quot;: that visit was not counted. Analyses count full analyses that gave a result.
          {who && who.total > PEOPLE_READ ? ` The newest ${PEOPLE_READ} accounts are read.` : ""}
        </p>
      </section>
    </div>
  );
}
