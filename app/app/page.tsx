import Link from "next/link";
import { redirect } from "next/navigation";
import { auth, currentUser } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { isDemoProvider } from "@/lib/data/demo";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { analysesLeft, nextRunUses, type UsageSummary } from "@/lib/usage/limits";
import { myUsage } from "@/lib/billing/me";
import type { PictureAllowance } from "@/lib/usage/pictures";
import { LOOK_WORDS, NOTHING_DONE, bestDeals, monthWords, needsALook, pathSteps } from "@/lib/usage/progress";
import { readDone, scenarioFacts, type ScenarioFacts } from "@/lib/usage/progress-store";
import { scenarioVerdictsToday, verdictsToday } from "@/lib/deal-scenarios";
import { adminEmails, isAdmin } from "@/lib/admin/access";
import { isAdminId } from "@/lib/admin/who";
import { pictureMonth, picturesSetUp } from "@/lib/pictures/setup";
import type { DealSummary } from "@/components/app/deal-card";
import { HomeStart } from "@/components/app/home-start";
import { HomePath } from "@/components/app/home-path";
import { NumbersNudge } from "@/components/numbers/nudge";
import { numbersOf } from "@/lib/numbers/store";
import { MiniDeal } from "@/components/app/mini-deal";
import { dealGroups, type DealGroups } from "@/lib/usage/deal-groups";
import { stageCountsOf } from "@/lib/deal-stages-store";
import { PIPELINE, STAGE_INFO, stageOf, type Stage } from "@/lib/deal-stages";
import { STAGE_ICON } from "@/components/deals/stage-look";
import { DemoTag } from "@/components/ui/demo";
import { Icon } from "@/components/ui/icon";

// "Overview", the design's name for this page (2026-12-01).
export const metadata = { title: "Overview" };
export const dynamic = "force-dynamic";

/** What a link to the analysis carries. Links made before it had its own address (the browser button, the bookmark, the deal finder) still reach it. */
const ANALYSIS_PARAMS = ["listing", "photos", "text", "price", "from", "address", "link"];

/**
 * Where this person's month stands, on the limits that are theirs: the free plan's, the monthly plan's, or an admin's
 * own (lib/billing/me.ts), with the report credits they bought.
 */
async function monthSoFar(userId: string | null): Promise<UsageSummary | null> {
  if (!userId) return null;
  try {
    return await myUsage(userId);
  } catch (err) {
    console.error("[home] could not read usage", err);
    return null;
  }
}

/** The latest deals (up to 200: enough to pick the best and the ones to look at), and how many there are in all. */
async function savedDeals(userId: string | null): Promise<{ list: DealSummary[]; total: number } | null> {
  if (!userId) return { list: [], total: 0 };
  try {
    const [list, total] = await Promise.all([
      db.deal.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 200,
        select: { id: true, title: true, source: true, askingPrice: true, verdict: true, arv: true, maxOffer: true, profit: true, provider: true, createdAt: true, stage: true },
      }),
      db.deal.count({ where: { userId } }),
    ]);
    return { list: list.map((d) => ({ ...d, stage: stageOf(d.stage) })), total };
  } catch (err) {
    console.error("[home] could not read deals", err);
    return null;
  }
}

/**
 * Home (2026-11-30, the owner: "still hard to understand flow at dash boart make better"): what RenoFlip is in one
 * line; for someone with a saved deal, that deal first ("Continue where you left off"); the two ways to bring a house
 * in; the four steps a deal goes through with the person's own progress; then the rest of what is theirs: their other
 * deals, best first, their month, and a plain list of what to check.
 *
 * Every number on it is the person's own (their saved deals as analysed, their month as the limits count it) and
 * keeps its mark: DEMO on made-up sales, "est." on real sold prices, "by your resale value" where none were found
 * (and no money figure but the price while the person has entered no resale value). Every verdict and every count
 * is the deal's verdict as it reads today (lib/deal-scenarios.ts verdictsToday: a deal saved before 2026-11-30 under
 * the old rule); the one colour rule is the deal line's (lib/engine/deal-line.ts). Opening Home
 * runs nothing: no analysis, no lookup. What could not be read is said as that, never as a zero.
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ userId }, params] = await Promise.all([auth(), searchParams]);
  if (ANALYSIS_PARAMS.some((k) => params[k] !== undefined)) {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) for (const one of Array.isArray(v) ? v : v === undefined ? [] : [v]) query.append(k, one);
    redirect(`/app/analyze?${query.toString()}`);
  }
  const pictures = picturesSetUp();
  const finder = rentcastFromEnv() !== null;
  // The month's limits are an admin's own where the limits say so (lib/admin/who.ts, as the analysis asks it).
  const adminMonth = await isAdminId(userId);
  // Whether the person has saved numbers of their own (My numbers): the offer to set them shows only when not.
  const numbersSaved = userId ? (await numbersOf(userId)).saved : true;
  const [deals, usage, pictureLeft, user, stages] = await Promise.all([
    savedDeals(userId),
    monthSoFar(userId),
    userId && pictures ? pictureMonth(userId) : Promise.resolve<PictureAllowance | null>(null),
    currentUser(),
    stageCountsOf(userId),
  ]);
  // Each deal with its verdict as it reads today: a deal saved on real sold prices before 2026-11-30 holds CHECK FIRST
  // in its column where today's rule gives it GO or CHECK THE COMPS (only those rows are read again, by id).
  const saved = deals?.list ?? [];
  const today = userId && saved.length > 0 ? await verdictsToday(userId, saved) : new Map<string, string>();
  const list = saved.map((d) => ({ ...d, verdict: today.get(d.id) ?? d.verdict }));
  // A database that could not be read says nothing rather than "0".
  const unread = deals === null;
  const latest = list[0] ?? null;
  const rest = bestDeals(list.slice(1), 3);
  // The scenarios of the deals this page reads (all of them, up to 200: the ones shown and the ones "To check" looks
  // through), in one question (lib/usage/progress-store.ts), asked beside the steps': the badge, the third step and
  // the list of what to check all read from it.
  const [facts, steps0] = await Promise.all([
    userId && list.length > 0 ? scenarioFacts(userId, list.map((d) => d.id)) : Promise.resolve(new Map<string, ScenarioFacts>()),
    userId ? readDone(userId, deals?.total ?? 0) : Promise.resolve(NOTHING_DONE),
  ]);
  // A scenario that came to CHECK FIRST reads by today's rule, with why where it is known (lib/deals.ts
  // scenarioVerdictToday): only those deals are read again.
  const checkFirst = [...facts].filter(([, f]) => f.verdict === "CHECK FIRST").map(([id]) => id);
  const scenarioToday = userId ? await scenarioVerdictsToday(userId, checkFirst) : new Map();
  const scenarios = new Map([...facts].map(([id, f]) => [id, scenarioToday.has(id) ? { ...f, ...scenarioToday.get(id)! } : f] as const));
  const done = { ...steps0, scenario: [...scenarios.values()].some((f) => f.scenario) };
  const withBadge = (d: DealSummary): DealSummary => ({ ...d, scenario: scenarios.get(d.id)?.scenario === true });
  const steps = pathSteps(done, { latestDeal: latest?.id ?? null, pictures });
  const month = monthWords(usage, pictureLeft);
  // A CHECK FIRST whose deal could not be read again today is given no reason (`read`: the ids that were).
  const look = needsALook(list, scenarios, 4, new Set(today.keys()));
  const returning = steps.some((s) => s.state === "done");
  // The Admin strip shows to whoever the Admin link shows to; the pages themselves check again.
  const admin = isAdmin(user, adminEmails());
  const pct = month.bar ? Math.min(100, Math.round((month.bar.used / month.bar.limit) * 100)) : 0;
  // The "My deals" strip: the saved deals by where each stands today, only when there are some. The pipeline's only, as
  // its stage tiles and View all count them: the deals passed on are their own link beside it.
  const groups = deals && deals.total > 0 ? dealGroups(list.filter((d) => d.stage !== "passed")) : null;
  // What a DEMO mark means, once, in a line over the deals it concerns. The marks themselves stay on each figure.
  const demoLine = (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-relaxed text-ink-500" data-home-demo-line>
      <DemoTag />
      <span>Worked out from made-up sales, not a real valuation: a demo deal&apos;s offer, profit and verdict are not real.</span>
    </p>
  );

  return (
    <div className="space-y-9" data-home={returning ? "returning" : "new"}>
      {/* The design's heading (2026-12-01): the workspace's name, then what RenoFlip does for you in one line. */}
      <header>
        <div className="min-w-0">
          <p className="eyebrow text-[11px] text-ink-500">A clearer path to your next deal</p>
          <h1 className="mt-3 text-[34px] font-bold leading-[1.05] tracking-[-0.055em] text-ink-950 sm:text-[46px]">
            Your deal workspace<span className="text-orange">.</span>
          </h1>
          <p className="mt-3 max-w-2xl text-[15px] font-semibold leading-relaxed text-ink-900" data-home-line>
            {finder ? "Find a flip and know the numbers before you offer." : "Check a flip and know the numbers before you offer."}
          </p>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-500">Bring a house in, read what to offer and what you would make, tune the plan, and keep the ones worth a second look.</p>
        </div>
      </header>

      {admin && (
        <Link href="/app/admin/traffic" className="on-night flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-shell-950 px-5 py-4 text-white transition-colors hover:bg-shell-850" data-home-admin>
          <span className="flex min-w-0 items-center gap-3">
            <span className="rf-live-dot h-2.5 w-2.5 shrink-0 rounded-full bg-orange" aria-hidden />
            <span className="min-w-0">
              <span className="block text-sm font-bold">Admin · Live traffic</span>
              <span className="block text-xs text-shell-text">Who is on RenoFlip right now, on a map with a pin for each visitor. It updates every 15 seconds.</span>
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-sm font-bold">
            Open Traffic <Icon name="chevron-right" className="h-4 w-4" />
          </span>
        </Link>
      )}

      {unread && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-home-unread>
          Your saved deals could not be read just now. Reload the page in a minute.
        </p>
      )}

      {groups && <DealStrip groups={groups} stages={stages} latestOnly={(deals?.total ?? 0) > list.length} />}

      {latest && (
        <section aria-labelledby="continue-title" className="space-y-4" data-home-continue>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="continue-title" className="text-xl font-bold tracking-tight text-ink-900">
                Continue where you left off
              </h2>
              <p className="mt-1 text-sm text-ink-500">The deal you saved last, as it was analysed.</p>
            </div>
            <Link href="/app/deals" className="inline-flex items-center gap-1 text-sm font-bold text-ink-950 underline-offset-4 hover:underline" data-home-all>
              View all {deals && deals.total > 1 ? `${deals.total} deals` : "deals"} <Icon name="chevron-right" className="h-4 w-4" />
            </Link>
          </div>
          {/* One small line where a demo deal is shown (2026-11-30, the owner: no banners here); each figure keeps its mark. */}
          {isDemoProvider(latest.provider) && demoLine}
          <MiniDeal deal={withBadge(latest)} lead />
        </section>
      )}

      {/* The free analysis and a single analysis bought are ones the box can start too: "turned away" is said only when nothing is left. */}
      <HomeStart finder={finder} left={usage ? analysesLeft(usage) : null} off={usage ? usage.limit === 0 && !usage.first && !usage.credits : false} next={usage ? nextRunUses(usage) : null} returning={returning} />

      {/* "Set my numbers", offered once to a person who has saved none (the analysis page offers it too; one skip hides both). */}
      <NumbersNudge saved={numbersSaved} className="mt-6" />

      <HomePath steps={steps} />

      {rest.length > 0 && (
        <section aria-labelledby="deals-title" className="space-y-4" data-home-deals>
          <div>
            <h2 id="deals-title" className="text-xl font-bold tracking-tight text-ink-900">
              Your other deals, best first
            </h2>
            <p className="mt-1 text-sm text-ink-500">Deals on real sold prices come before demo ones; then the ones on target, then the ones to check, then by profit.</p>
          </div>
          {/* Said once on the page: not again here when the deal above is a demo too. */}
          {!(latest && isDemoProvider(latest.provider)) && rest.some((d) => isDemoProvider(d.provider)) && demoLine}
          <div className="grid gap-3">
            {rest.map((d) => (
              <MiniDeal key={d.id} deal={withBadge(d)} />
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="month-title" className="rounded-[14px] border border-ink-200 bg-white p-5 sm:p-6" data-home-month>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="month-title" className="text-lg font-bold tracking-tight text-ink-900">
            {usage?.plan === "plan" ? "This billing cycle" : adminMonth ? "This month" : "Your analyses"}
          </h2>
          <span className="rounded-full border border-ink-200 px-3 py-1 text-xs text-ink-700" data-home-plan>
            {adminMonth ? "Admin" : usage?.plan === "plan" ? "Monthly plan" : "No plan"}
          </span>
        </div>
        <p className="mt-3 text-[15px] font-semibold leading-relaxed text-ink-900" data-home-month-sentence>
          {month.sentence}
        </p>
        {month.bar && (
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#eceee9]" role="img" aria-label={`${month.bar.used} of ${month.bar.limit} full analyses used`} data-home-month-bar data-used={month.bar.used} data-limit={month.bar.limit}>
            <div className="h-full rounded-full bg-ink-950" style={{ width: `${pct}%` }} />
          </div>
        )}
        <p className="mt-3 text-xs leading-relaxed text-ink-500" data-home-month-detail>
          {month.detail ? `${month.detail} ` : ""}
          {usage?.credits && !usage.first ? `On top of that, ${usage.credits === 1 ? "1 single analysis you bought is" : `${usage.credits} single analyses you bought are`} left. ` : ""}
          Quick numbers, Find deals, your saved reports and Deal Studio use none of your full analyses.
        </p>
      </section>

      {look.length > 0 && (
        <section aria-labelledby="look-title" className="rounded-[14px] border border-ink-200 bg-white p-5 sm:p-6" data-home-look>
          <h2 id="look-title" className="text-lg font-bold tracking-tight text-ink-900">
            To check
          </h2>
          <p className="mt-1 text-sm text-ink-500">Saved deals with something open before you offer.</p>
          <ul className="mt-3 divide-y divide-ink-200 border-t border-ink-200">
            {look.map(({ deal: d, why }) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3" data-home-look-deal={why.join(" ")}>
                <div className="flex min-w-0 items-start gap-3">
                  <Icon name="file" className="mt-0.5 h-[18px] w-[18px] text-ink-500" />
                  <div className="min-w-0">
                    <p className="break-words text-sm font-bold text-ink-900">{d.title}</p>
                    {why.map((w) => (
                      <p key={w} className="text-xs leading-relaxed text-ink-700">
                        {LOOK_WORDS[w]}
                      </p>
                    ))}
                  </div>
                </div>
                <Link href={`/app/deals/${d.id}`} className="inline-flex shrink-0 items-center gap-1 text-sm font-bold text-ink-950 underline-offset-4 hover:underline">
                  Open <Icon name="chevron-right" className="h-4 w-4" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/**
 * "My deals" (the design concept's strip, 2026-12-01): where the person's deals are, stage by stage, as the design has
 * it (Saved deals → Offer planned → Offer made → Renovating → Completed: lib/deal-stages.ts), each opening My deals at
 * that stage; under it, the same deals by where each stands today, coloured by the deal line's rule. Real counts only:
 * a count that could not be read is not shown as 0.
 */
function DealStrip({ groups, stages, latestOnly }: { groups: DealGroups; stages: (Record<Stage, number> & { all: number }) | null; latestOnly: boolean }) {
  const standing: { key: string; label: string; n: number; dot: string }[] = [
    { key: "on-target", label: "on target", n: groups.onTarget, dot: "bg-good" },
    { key: "short", label: "short of target", n: groups.short, dot: "bg-thin" },
    { key: "to-check", label: "to check", n: groups.toCheck, dot: "bg-thin" },
    { key: "no-profit", label: "no profit at asking", n: groups.noProfit, dot: "bg-bad" },
  ];
  return (
    <section aria-labelledby="strip-title" className="rounded-[16px] border border-desk-line bg-white p-5 sm:p-6" data-home-strip>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="strip-title" className="text-xl font-bold tracking-tight text-ink-900">My deals</h2>
          <p className="mt-1 text-sm text-ink-500">Save an analysis, then track the deal from offer to completion.</p>
        </div>
        <Link href="/app/deals" className="inline-flex items-center gap-2 rounded-[8px] border border-desk-line px-3 py-1.5 text-sm font-bold text-ink-950 hover:border-ink-300" data-home-all-deals>
          View all
          {stages && <span className="min-w-[20px] rounded-[5px] bg-[#eef0ea] px-1.5 text-center text-[11px] font-bold leading-5 text-ink-700">{stages.all}</span>}
          <Icon name="chevron-right" className="h-4 w-4" />
        </Link>
      </div>
      {stages && (
        <ol className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5" data-home-stages>
          {PIPELINE.map((s, i) => (
            <li key={s}>
              <Link href={`/app/deals?stage=${s}`} className="group block h-full rounded-[12px] border border-desk-line bg-desk px-4 py-3.5 transition-colors hover:border-ink-300" data-home-stage-tile={s}>
                <p className="flex items-center gap-2 text-[12.5px] font-semibold text-ink-700">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-desk-line bg-white text-[10.5px] font-bold text-ink-700">{i + 1}</span>
                  <span className="min-w-0 leading-tight">{STAGE_INFO[s].label}</span>
                  <Icon name={STAGE_ICON[s]} className="ml-auto hidden h-3.5 w-3.5 shrink-0 text-ink-400 group-hover:text-ink-700 sm:block" />
                </p>
                <p className={`mt-1.5 text-[26px] font-bold leading-none tracking-[-0.04em] tabular-nums ${stages[s] > 0 ? "text-ink-950" : "text-ink-400"}`} data-home-stage-n>
                  {stages[s]}
                </p>
              </Link>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500" data-home-standing>
        <span className="font-semibold text-ink-700">Where they stand today{latestOnly ? " (your latest 200)" : ""}:</span>
        {standing.map((t) => (
          <span key={t.key} className="inline-flex items-center gap-1.5" data-home-strip-tile={t.key}>
            <span className={`h-2 w-2 shrink-0 rounded-full ${t.dot}`} aria-hidden />
            <span data-home-strip-n className="tabular-nums font-semibold text-ink-900">{t.n}</span> {t.label}
          </span>
        ))}
        {stages && stages.passed > 0 && (
          <Link href="/app/deals?stage=passed" className="underline-offset-4 hover:underline" data-home-passed>
            {stages.passed} passed on
          </Link>
        )}
      </p>
    </section>
  );
}
