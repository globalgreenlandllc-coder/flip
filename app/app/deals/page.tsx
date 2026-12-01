import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { DemoBanner, UntestedBanner } from "@/components/ui/demo";
import { isDemoProvider, isUntestedProvider } from "@/lib/data/demo";
import { DealsBrowser } from "@/components/app/deals-browser";
import { Icon } from "@/components/ui/icon";
import { dealsWithScenario, verdictsToday } from "@/lib/deal-scenarios";
import { PIPELINE, STAGE_INFO, readStageFacts, stageOf, stageTabOf } from "@/lib/deal-stages";
import { dealCovers } from "@/lib/deal-covers";

export const metadata = { title: "My deals" };
export const dynamic = "force-dynamic";

/**
 * My deals (the owner's design, 2026-12-01): every saved deal, by the stage it is at (lib/deal-stages.ts), each card with
 * its first listing photo, its verdict and its stage, which its foot moves. `?stage=` opens one stage's tab (the
 * sidebar's stage links). Under the deals, what the stages are.
 */
export default async function DealsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ userId }, params] = await Promise.all([auth(), searchParams]);
  const initial = stageTabOf(params.stage);
  // The list needs the summary columns only (with the card's photo address, kept in its own column); a deal's full
  // payload is read when it is opened.
  const rows = userId
    ? await db.deal.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        select: { id: true, title: true, source: true, askingPrice: true, verdict: true, arv: true, maxOffer: true, profit: true, provider: true, createdAt: true, stage: true, stageFacts: true, stageVersion: true, coverUrl: true },
      })
    : [];
  const [withScenario, today, covers] = userId
    ? await Promise.all([dealsWithScenario(userId, rows.map((d) => d.id)), verdictsToday(userId, rows), dealCovers(userId, rows)])
    : [new Set<string>(), new Map<string, string>(), new Map<string, string>()];
  // A deal saved on real sold prices before 2026-11-30 shows the verdict today's rule gives it (lib/deals.ts verdictToday).
  const deals = rows.map(({ stageFacts, stage, stageVersion, coverUrl, ...d }) => ({ ...d, verdict: today.get(d.id) ?? d.verdict, scenario: withScenario.has(d.id), stage: stageOf(stage), facts: readStageFacts(stageFacts), version: stageVersion, cover: coverUrl ? (covers.get(d.id) ?? null) : null }));
  const anyDemo = deals.some((d) => isDemoProvider(d.provider));
  const anyUntested = deals.some((d) => isUntestedProvider(d.provider));
  // Find deals needs real sold prices: the empty page offers it only where it can search.
  const finder = rentcastFromEnv() !== null;

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="eyebrow mb-2.5 text-[11px] text-ink-500">From first look to finished project</p>
          <h1 className="text-[34px] font-bold leading-[1.05] tracking-[-0.055em] text-ink-950 sm:text-[46px]" data-deals-title>
            My deals<span className="text-orange">.</span>
          </h1>
          <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-ink-500">Your saved properties, organized by what happens next.</p>
        </div>
        <Link href="/app/analyze" className="btn-primary">
          <Icon name="plus" className="h-4 w-4" />
          Analyze a house
        </Link>
      </div>

      {deals.length === 0 ? (
        <div className="rounded-[16px] border border-ink-200 bg-white px-6 py-12 text-center sm:py-14" data-deals-empty>
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-[12px] border border-[#e4e9e6] bg-[#f5f7f6] text-shell-900">
            <Icon name="bookmark" className="h-6 w-6" />
          </span>
          <p className="mt-4 text-xl font-bold tracking-tight text-ink-950">Your next deal starts here.</p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-500">
            Save an analysis to add it to My deals. Then update its stage as the project moves forward: each house kept with what it is for sale at, the most to offer and what you would make, side by side.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3" data-deals-empty-ways>
            <Link href="/app/analyze" className="btn-primary">
              <Icon name="link" className="h-4 w-4" />
              Analyze a house
            </Link>
            {finder && (
              <Link href="/app/find" className="btn-secondary">
                <Icon name="map" className="h-4 w-4" />
                Find flips in my area
              </Link>
            )}
          </div>
        </div>
      ) : (
        <>
          {anyUntested && <UntestedBanner kind="list" />}
          {anyDemo && <DemoBanner kind="list" realDataOn={finder} />}
          {/* Keyed by the tab asked for: the sidebar's stage links open their tab even from another tab of this page. */}
          <DealsBrowser key={initial} deals={deals} initial={initial} finder={finder} />
        </>
      )}

      <section aria-labelledby="stages-title" className="grid gap-6 border-t border-desk-line pt-8 lg:grid-cols-[1fr_1.2fr]" data-deals-stages-explained>
        <div>
          <p className="eyebrow text-[11px] text-ink-500">A simple way to stay organized</p>
          <h2 id="stages-title" className="mt-2 text-[26px] font-bold leading-tight tracking-[-0.04em] text-ink-950">
            One deal. Every stage.
          </h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-500">
            You choose the stage. Change it whenever the project moves forward or plans change. It is your own record: RenoFlip sends no offer and records no sale, and moving a deal never changes its numbers.
          </p>
        </div>
        <ol className="space-y-3">
          {PIPELINE.map((s, i) => (
            <li key={s} className="flex gap-3">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-desk-line bg-white text-xs font-bold text-ink-700">{i + 1}</span>
              <span>
                <span className="block text-sm font-bold text-ink-950">{STAGE_INFO[s].label}</span>
                <span className="block text-sm text-ink-500">{STAGE_INFO[s].what}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
