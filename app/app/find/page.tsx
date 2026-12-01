import { auth } from "@clerk/nextjs/server";
import { isAdminId } from "@/lib/admin/who";
import { Finder } from "@/components/finder/finder";
import { numbersOf } from "@/lib/numbers/store";
import { usesMoney } from "@/lib/numbers/terms";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { mapLooks } from "@/lib/map-tiles";
import { zipsFromParams } from "@/lib/finder/start";

export const metadata = { title: "Find deals" };
export const dynamic = "force-dynamic";

export default async function FindDealsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Zip codes from the landing page's box (?zips=): put in the field, nothing searched yet.
  const startZips = zipsFromParams(await searchParams);
  // The target starts on the person's own (My numbers); each home is held to it, or to their share of what homes like
  // it sold for where that is more (lib/data/deal-finder.ts screenTerms), and the page says so.
  const { userId } = await auth();
  const person = await numbersOf(userId);
  const target = { dollars: person.money.target.dollars, share: usesMoney(person) ? person.money.target.share : 0, saved: person.saved };
  // An admin gets a "Sources" link on each home: Admin → Listing sources, filled in with it. Nobody else sees one. Told
  // by the session's account and the admins' accounts the sign-in service is asked for at most every ten minutes
  // (lib/admin/who.ts, as the workspace's header does), not by asking it again on every load. The link only opens the
  // page; the page and its check ask the sign-in service themselves.
  const admin = await isAdminId(userId);
  return (
    <div>
      <div className="mb-7">
        <p className="eyebrow mb-2.5">Find your next one</p>
        <h1 className="page-title">Find deals</h1>
        <p className="page-lede max-w-3xl">The homes for sale in an area, each given a first look: what homes like it have sold for around it, what the repair you expect would cost, and what that leaves you at the asking price.</p>
      </div>
      <Finder connected={rentcastFromEnv() !== null} looks={mapLooks()} startZips={startZips} target={target} sourcesCheck={admin} />
    </div>
  );
}
