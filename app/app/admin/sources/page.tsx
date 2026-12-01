import { notFound } from "next/navigation";
import { currentUser } from "@clerk/nextjs/server";
import { adminEmails, isAdmin } from "@/lib/admin/access";
import { CHECKS_PER_HOUR } from "@/lib/admin/sources-limit";
import { AdminSwitch } from "@/components/admin/admin-switch";
import { SourcesCheck } from "@/components/admin/sources-check";

export const metadata = { title: "Admin · Listing sources" };
export const dynamic = "force-dynamic";
// The check runs in this page's server action: up to 45 seconds of asking sites, with room to answer.
export const maxDuration = 60;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/**
 * Admin → Listing sources (2026-11-30, step 1 of the owner's "Test, then add"): which listing sites RenoFlip's own
 * server can read a home's listing from, found by its address, besides Estately. The check asks each site once and
 * says what it answered; nothing an analysis does changes, and nothing is kept. Only an admin sees the page.
 *
 * Opened from Find deals (an admin's "Sources" link on a home), the form comes filled in: the address, the asking
 * price and the MLS number RentCast's listing record gives (lib/data/rentcast.ts ListingRecord.mlsNumber).
 */
export default async function SourcesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  let user: Awaited<ReturnType<typeof currentUser>> = null;
  try {
    user = await currentUser();
  } catch (err) {
    console.error("[sources] the sign-in service could not say who is asking", err instanceof Error ? err.name : err);
    return (
      <div className="mx-auto w-full max-w-[720px] px-4 py-16 sm:px-8" data-admin-sources-unknown>
        <h1 className="text-2xl font-bold text-ink-950">This page could not be opened just now.</h1>
        <p className="mt-2 text-sm text-ink-700">RenoFlip could not check who is signed in. Reload the page in a minute.</p>
      </div>
    );
  }
  if (!user || !isAdmin(user, adminEmails())) notFound();

  const params = await searchParams;
  // What the link filled in: shown in the form only, and read again by the server when the check runs.
  const start = {
    address: (one(params.address) ?? "").slice(0, 160),
    mls: (one(params.mls) ?? "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 20),
    price: (one(params.price) ?? "").replace(/[^0-9]/g, "").slice(0, 9),
  };

  return (
    <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-8 px-4 py-8 sm:px-8 lg:py-10" data-admin-sources>
      <AdminSwitch on="sources" />
      <div className="min-w-0">
        <p className="kicker text-ink-500">Owner · Listing sources</p>
        <h1 className="mt-5 text-[36px] font-bold leading-[1.04] tracking-[-0.05em] text-ink-950 sm:text-[46px]">
          Where else can RenoFlip read a listing?
          <br />
          <span className="text-[#7d878c]">Ask the sites, from RenoFlip&apos;s own server.</span>
        </h1>
        <p className="mt-4 max-w-3xl text-sm leading-relaxed text-ink-700">
          Zillow, Redfin, Realtor.com and Trulia turn RenoFlip&apos;s server away, so today it reads the same listing on Estately. This check asks a few other sites that carry the same MLS listings whether RenoFlip&apos;s server can find this home there and read its photos. The ones that work for several homes can become backups after Estately. Nothing an analysis does changes, and nothing is kept.
        </p>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-700" data-sources-rules>
          Each site is asked for public pages only, along the paths its robots.txt allows: its robots.txt, then at most two pages. Only these sites are asked. A check takes up to 45 seconds. {CHECKS_PER_HOUR} checks an hour.
        </p>
      </div>
      <SourcesCheck start={start} />
    </div>
  );
}
