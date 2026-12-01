import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { DemoBanner, UntestedBanner } from "@/components/ui/demo";
import { isDemoProvider, isUntestedProvider } from "@/lib/data/demo";
import { DealsBrowser } from "@/components/app/deals-browser";
import { Icon } from "@/components/ui/icon";
import { dealsWithScenario, verdictsToday } from "@/lib/deal-scenarios";

export const metadata = { title: "My deals" };
export const dynamic = "force-dynamic";

export default async function DealsPage() {
  const { userId } = await auth();
  // The list needs the summary columns only; a deal's full payload is read when it is opened.
  const rows = userId
    ? await db.deal.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        select: { id: true, title: true, source: true, askingPrice: true, verdict: true, arv: true, maxOffer: true, profit: true, provider: true, createdAt: true },
      })
    : [];
  const withScenario = userId ? await dealsWithScenario(userId, rows.map((d) => d.id)) : new Set<string>();
  // A deal saved on real sold prices before 2026-11-30 shows the verdict today's rule gives it (lib/deals.ts verdictToday).
  const today = userId ? await verdictsToday(userId, rows) : new Map<string, string>();
  const deals = rows.map((d) => ({ ...d, verdict: today.get(d.id) ?? d.verdict, scenario: withScenario.has(d.id) }));
  const anyDemo = deals.some((d) => isDemoProvider(d.provider));
  const anyUntested = deals.some((d) => isUntestedProvider(d.provider));
  // Find deals needs real sold prices: the empty page offers it only where it can search.
  const finder = rentcastFromEnv() !== null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="eyebrow mb-2.5">Your investment pipeline</p>
          <h1 className="page-title">My deals</h1>
          <p className="page-lede">Every house you saved: the opportunity, the numbers, and what to check next, together.</p>
        </div>
        <Link href="/app/analyze" className="btn-primary">
          <Icon name="plus" className="h-4 w-4" />
          Analyze a house
        </Link>
      </div>

      {deals.length === 0 ? (
        <div className="card px-6 py-12 text-center sm:py-14" data-deals-empty>
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-lime text-ink-950">
            <Icon name="home" className="h-6 w-6" />
          </span>
          <p className="mt-4 text-lg font-bold tracking-tight text-ink-900">No deals yet</p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-500">
            This is where the houses you save are kept, each with what it is for sale at, the most to offer and what you would make, so you can put them side by side. Save is under every result.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3" data-deals-empty-ways>
            {finder && (
              <Link href="/app/find" className="btn-secondary">
                <Icon name="map" className="h-4 w-4" />
                Find flips in my area
              </Link>
            )}
            <Link href="/app/analyze" className="btn-primary">
              <Icon name="link" className="h-4 w-4" />
              Check a house I found
            </Link>
          </div>
        </div>
      ) : (
        <>
          {anyUntested && <UntestedBanner kind="list" />}
          {anyDemo && <DemoBanner kind="list" realDataOn={finder} />}
          <DealsBrowser deals={deals} />
        </>
      )}
    </div>
  );
}
