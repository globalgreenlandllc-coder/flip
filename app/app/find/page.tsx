import { auth } from "@clerk/nextjs/server";
import { isAdminId } from "@/lib/admin/who";
import { Finder } from "@/components/finder/finder";
import { numbersOf } from "@/lib/numbers/store";
import { usesMoney } from "@/lib/numbers/terms";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { mapLooks } from "@/lib/map-tiles";
import { zipsFromParams } from "@/lib/finder/start";
import { db } from "@/lib/db";
import { dealCovers } from "@/lib/deal-covers";
import { coversByAddress, type CoverByAddress } from "@/lib/finder/home-picture";
import { appZipStanding, billingMode } from "@/lib/billing/me";
import { setupsOf } from "@/lib/finder/setups-store";

export const metadata = { title: "Find deals" };
export const dynamic = "force-dynamic";

/** The newest saved deals with a photo, for the cards of the same homes (lib/finder/home-picture.ts). */
const COVERS_READ = 200;

/**
 * The listing photos of the homes this person has analysed and saved, by address, each through RenoFlip's photo address
 * signed for them (lib/deal-covers.ts, as My deals shows them). Nothing is looked up: the photos are the ones their
 * analyses already read. None when the database cannot say: the cards are drawn without them.
 */
async function savedCovers(userId: string | null): Promise<CoverByAddress[]> {
  if (!userId) return [];
  try {
    const rows = await db.deal.findMany({ where: { userId, coverUrl: { not: null } }, orderBy: { createdAt: "desc" }, take: COVERS_READ, select: { id: true, title: true, coverUrl: true } });
    if (rows.length === 0) return [];
    const signed = await dealCovers(userId, rows);
    return coversByAddress(rows.map((r) => ({ title: r.title, cover: signed.get(r.id) ?? null })));
  } catch (err) {
    console.error("[find] the saved deals' photos could not be read", err instanceof Error ? err.name : err);
    return [];
  }
}

export default async function FindDealsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Zip codes from Home's Browse by ZIP or the landing page (?zips=): put in the field, nothing searched yet.
  const startZips = zipsFromParams(await searchParams);
  // The target starts on the person's own (My numbers); each home is held to it, or to their share of what homes like
  // it sold for where that is more (lib/data/deal-finder.ts screenTerms), and the page says so.
  const { userId } = await auth();
  const [person, covers] = await Promise.all([numbersOf(userId), savedCovers(userId)]);
  const target = { dollars: person.money.target.dollars, share: usesMoney(person) ? person.money.target.share : 0, saved: person.saved };
  // An admin gets a "Sources" link on each home: Admin → Listing sources, filled in with it. Nobody else sees one. Told
  // by the session's account and the admins' accounts the sign-in service is asked for at most every ten minutes
  // (lib/admin/who.ts, as the workspace's header does), not by asking it again on every load. The link only opens the
  // page; the page and its check ask the sign-in service themselves.
  const admin = await isAdminId(userId);
  // Where ZIP codes are on sale to this person (lib/billing/zip-gate.ts): the ones open to them and whether their free
  // one is left, said under the form. No door (selling off, an admin), or the records out of reach: nothing is said, and
  // the search itself still asks the door.
  const standing = userId ? await appZipStanding(userId) : null;
  // The person's three setups as their account keeps them (lib/finder/setups.ts), or the starting ones on their target.
  const { setups } = await setupsOf(userId, target.dollars);
  const zipAccess = standing?.gated ? { open: standing.open, freeLeft: standing.freeLeft, priceCents: standing.priceCents, days: standing.days, checks: standing.checks, plan: standing.plan } : null;
  return (
    <div>
      <div className="mb-7">
        <p className="eyebrow mb-2.5 text-[11px] text-ink-500">Browse by ZIP</p>
        <h1 className="text-[34px] font-bold leading-[1.05] tracking-[-0.055em] text-ink-950 sm:text-[46px]" data-finder-title>
          Find deals<span className="text-orange">.</span>
        </h1>
        <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-ink-500">Homes for sale in your ZIP codes, the most promising first.</p>
      </div>
      <Finder connected={rentcastFromEnv() !== null} looks={mapLooks()} startZips={startZips} target={target} sourcesCheck={admin} covers={covers} zipAccess={zipAccess} adminBuy={admin && billingMode() !== null} saved={setups} />
    </div>
  );
}
