import { notFound } from "next/navigation";
import { currentUser } from "@clerk/nextjs/server";
import { adminEmails, isAdmin } from "@/lib/admin/access";
import { RESEARCHED_AT, RESEARCHED_LIST, RESEARCHED_PRICES, type PriceList } from "@/lib/engine/prices";
import { prismaPriceDb } from "@/lib/pricing/prisma-price-db";
import { FACTOR_ROW, readPriceList, type StoredChange } from "@/lib/pricing/store";
import { listDay } from "@/lib/pricing/words";
import { AdminSwitch } from "@/components/admin/admin-switch";
import { PriceTable, type HistoryRow } from "@/components/admin/price-table";
import { AREA_TIME_ZONE } from "@/lib/area";

export const metadata = { title: "Admin · Renovation prices" };
export const dynamic = "force-dynamic";

const HISTORY_SHOWN = 40;
const labels = new Map(RESEARCHED_PRICES.map((r) => [r.id, r.label]));
const when = (d: Date) => d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: AREA_TIME_ZONE });

/**
 * Admin → Renovation prices (2026-11-30): the price list every new analysis is priced from. The researched starting
 * values ship in code; what the owner changes here is kept in the database on top of them, with its history. Only an
 * admin sees the page (lib/admin/access.ts); anyone else is told there is no such page.
 */
export default async function PricesPage() {
  // Who is asking. If the sign-in service cannot say, the page fails closed: a plain message, never the list.
  let user: Awaited<ReturnType<typeof currentUser>> = null;
  try {
    user = await currentUser();
  } catch (err) {
    console.error("[prices] the sign-in service could not say who is asking", err instanceof Error ? err.name : err);
    return (
      <div className="mx-auto w-full max-w-[720px] px-4 py-16 sm:px-8" data-admin-prices-unknown>
        <h1 className="text-2xl font-bold text-ink-950">This page could not be opened just now.</h1>
        <p className="mt-2 text-sm text-ink-700">RenoFlip could not check who is signed in. Reload the page in a minute.</p>
      </div>
    );
  }
  if (!user || !isAdmin(user, adminEmails())) notFound();

  let list: PriceList = RESEARCHED_LIST;
  let history: StoredChange[] = [];
  let historyTotal = 0;
  let unread = false;
  try {
    [list, history, historyTotal] = await Promise.all([readPriceList(prismaPriceDb), prismaPriceDb.history(HISTORY_SHOWN), prismaPriceDb.historyCount()]);
  } catch (err) {
    console.error("[prices] the price list could not be read for the admin page", err instanceof Error ? err.name : err);
    unread = true;
  }
  const rows: HistoryRow[] = history.map((c) => ({
    id: c.id,
    when: when(c.createdAt),
    who: c.userName || "An admin",
    what: c.rowId === FACTOR_ROW ? "Region factor" : (labels.get(c.rowId) ?? c.rowId),
    factor: c.rowId === FACTOR_ROW,
    kind: c.kind,
    rowId: c.rowId,
    before: c.before,
    after: c.after,
  }));

  return (
    <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-8 px-4 py-8 sm:px-8 lg:py-10" data-admin-prices>
      <AdminSwitch on="prices" />
      <div className="min-w-0">
        <p className="kicker text-ink-500">Owner · Renovation prices</p>
        <h1 className="mt-5 text-[36px] font-bold leading-[1.04] tracking-[-0.05em] text-ink-950 sm:text-[46px]">
          What the work costs.
          <br />
          <span className="text-[#7d878c]">Correct what is off.</span>
        </h1>
        <p className="mt-4 max-w-3xl text-sm leading-relaxed text-ink-700">
          Every new analysis prices its renovation from this list: typical Seattle–Tacoma prices at flip-grade finishes. The starting values were researched on {listDay(RESEARCHED_AT)} from public cost guides; each row says where its number comes from and how sure it is. None is a quote. Rows marked <strong>Please check</strong> are rough or a guess: those are the ones to correct first.
        </p>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-700" data-prices-rule>
          <strong>New analyses use a change from the next minute. Saved deals keep the prices they were analysed with.</strong> This copy of the server takes a change up at once; the others within a minute. A person can still type their own cost for any line of their own plan.
        </p>
      </div>
      {unread ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-admin-unread>
          The price list could not be read just now, so the researched values are shown and nothing can be changed. Reload the page to try again.
        </p>
      ) : null}
      <PriceTable list={list} history={rows} historyTotal={historyTotal} updated={listDay(list.updatedAt)} readOnly={unread} />
    </div>
  );
}
