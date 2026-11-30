import { notFound } from "next/navigation";
import { currentUser } from "@clerk/nextjs/server";
import { kind } from "@/lib/data/asker";
import { adminEmails, isAdmin } from "@/lib/admin/access";
import { loadTraffic, parseQuery } from "@/lib/admin/traffic-server";
import { mapTiles } from "@/lib/map-tiles";
import { AdminSwitch } from "@/components/admin/admin-switch";
import { TrafficLive } from "@/components/admin/traffic-live";

export const metadata = { title: "Traffic" };
export const dynamic = "force-dynamic";

/**
 * Who is on RenoFlip right now and what each visitor does (the owner's ask of 2026-11-27, after JobFlex's Traffic
 * page). It is the admin's first view: the sidebar's Admin opens it (2026-11-30), and the statistics are the second
 * tab. Only for an admin, as the statistics: anyone else is told there is no such page.
 */
export default async function TrafficPage() {
  const user = await currentUser();
  if (!user || !isAdmin(user, adminEmails())) notFound();
  const initial = await loadTraffic(parseQuery(() => null), user.id).catch((err: unknown) => {
    console.error("[traffic] the first read failed", kind(err));
    return null;
  });

  return (
    <div className="flex min-w-0 flex-col gap-7" data-traffic>
      <AdminSwitch on="traffic" />
      <div className="min-w-0">
        <p className="kicker text-ink-500">Owner · Traffic</p>
        <h1 className="mt-5 text-[40px] font-bold leading-[1.02] tracking-[-0.055em] text-ink-950 sm:text-[52px] xl:text-[60px]">
          Who is here.
          <br />
          <span className="text-[#7d878c]">What they do.</span>
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-ink-500" data-traffic-intro>
          People signed in show by name; everyone else stays anonymous. Times are Pacific, and your own visits are left out.
        </p>
      </div>
      <TrafficLive initial={initial} tiles={mapTiles()} />
    </div>
  );
}
