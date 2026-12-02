import { notFound } from "next/navigation";
import { AdminSwitch } from "@/components/admin/admin-switch";
import { PlansForm } from "@/components/admin/plans-form";
import { adminUser } from "@/lib/admin/me";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { picturesSetUp } from "@/lib/pictures/setup";
import { BOUNDS, RETIRED_KEYS, historyWords, isRetiredKey, type NumberKey } from "@/lib/plans/settings";
import { planSettings, planWarnings, savedKeys, settingHistory, type HistoryLine } from "@/lib/plans/store";
import { DEFAULT_ADMIN_MONTHLY_ANALYSES } from "@/lib/usage/limits";
import { reviewPlanChanges, savePlanChanges } from "./actions";

export const metadata = { title: "Admin · Plans & limits" };
export const dynamic = "force-dynamic";

const when = (d: Date) => d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles", timeZoneName: "short" });
const what = (line: HistoryLine) => (line.key === "selling" ? "Selling" : isRetiredKey(line.key) ? RETIRED_KEYS[line.key] : BOUNDS[line.key as NumberKey].label);

/**
 * The prices and quotas, for the people who run the site to change (the owner's ask of 2026-11-30): the free first analyses, the
 * monthly plan, a single listing analysis, and the ceilings on one day. Saved here they win over the project's settings and the
 * code's defaults (lib/plans/settings.ts), each change with a line of history.
 */
export default async function PlansAdminPage() {
  if (!(await adminUser())) notFound();
  const settings = await planSettings({ fresh: true });
  const [keys, history, warnings] = await Promise.all([
    savedKeys().catch(() => new Set<never>()),
    settingHistory(30).catch((err: unknown) => {
      console.error("[admin] the plan history could not be read", err instanceof Error ? err.name : err);
      return null;
    }),
    planWarnings().catch(() => [] as string[]),
  ]);

  return (
    <div className="flex min-w-0 flex-col gap-7" data-admin-plans>
      <AdminSwitch on="plans" />
      <div className="min-w-0">
        <p className="kicker text-ink-500">Owner · Plans &amp; limits</p>
        <h1 className="mt-5 text-[40px] font-bold leading-[1.02] tracking-[-0.055em] text-ink-950 sm:text-[52px]">
          What each plan gives.
          <br />
          <span className="text-[#7d878c]">What it costs.</span>
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-ink-500">
          Every limit that is enforced and every number the site states comes from here. A change is in force everywhere within a minute. Admins keep their own allowance ({DEFAULT_ADMIN_MONTHLY_ANALYSES} analyses a month unless the project sets another): nothing here lowers it.
        </p>
      </div>

      {warnings.map((w) => (
        <p key={w} className="rounded-lg border border-thin-line bg-thin-soft px-4 py-3 text-sm text-ink-900" data-plans-warning>
          {w}
        </p>
      ))}

      <PlansForm settings={settings} savedKeys={[...keys]} pictures={picturesSetUp()} finder={rentcastFromEnv() !== null} review={reviewPlanChanges} save={savePlanChanges} />

      <section className="card p-5 sm:p-7" data-plans-history>
        <h2 className="text-[16px] font-bold tracking-tight text-ink-900">Changes</h2>
        {history === null ? (
          <p className="mt-3 text-sm text-ink-500">The history could not be read just now. Reload the page to try again.</p>
        ) : history.length === 0 ? (
          <p className="mt-3 text-sm text-ink-500">Nothing has been changed here yet: every number is the project&apos;s setting or the default.</p>
        ) : (
          <ul className="mt-3 divide-y divide-ink-100 text-sm">
            {history.map((line, i) => (
              <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-2.5" data-history-line={line.key}>
                <span className="text-ink-900">
                  {what(line)}: <span className="tabular">{historyWords(line.key, line.from)}</span> → <span className="tabular font-semibold">{historyWords(line.key, line.to)}</span>
                </span>
                <span className="text-xs text-ink-500">
                  {line.byName ?? "An admin"} · {when(line.at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
