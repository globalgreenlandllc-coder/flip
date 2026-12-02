"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { DealCard, type DealSummary } from "./deal-card";
import { Icon } from "@/components/ui/icon";
import { STAGE_INFO, STAGE_TABS, type Stage, type StageTab } from "@/lib/deal-stages";
import { STAGE_ICON } from "@/components/deals/stage-look";

const VERDICTS = [
  { key: "all", label: "Any verdict" },
  { key: "GO", label: "Go" },
  { key: "TIGHT", label: "Tight" },
  // The verdict's own name is PASS; it is shown as "No go" (lib/engine/verdict-words.ts).
  { key: "PASS", label: "No go" },
  { key: "CHECK THE COMPS", label: "Check the comps" },
  { key: "WORKS", label: "Works by your resale" },
  { key: "CHECK FIRST", label: "Check first" },
] as const;

const tabLabel = (t: StageTab) => (t === "all" ? "All deals" : STAGE_INFO[t].label);
const stageOfDeal = (d: DealSummary): Stage => d.stage ?? "saved";
const inTab = (d: DealSummary, t: StageTab) => (t === "all" ? stageOfDeal(d) !== "passed" : stageOfDeal(d) === t);

/**
 * Every saved deal as a card (the design's My deals, 2026-12-01): the stages as tabs with their counts (All deals is the
 * pipeline: every stage but Passed, which has its own tab), a search over the deals' names and links, and the verdicts
 * to narrow by. Each tab says what it holds when it is empty.
 */
export function DealsBrowser({ deals, initial = "all", finder = false }: { deals: DealSummary[]; initial?: StageTab; finder?: boolean }) {
  const [tab, setTab] = useState<StageTab>(initial);
  const [query, setQuery] = useState("");
  const [verdict, setVerdict] = useState<(typeof VERDICTS)[number]["key"]>("all");
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return deals.filter((d) => inTab(d, tab) && (verdict === "all" || d.verdict === verdict) && words.every((w) => `${d.title} ${d.source ?? ""}`.toLowerCase().includes(w)));
  }, [deals, query, verdict, tab]);
  const count = (t: StageTab) => deals.filter((d) => inTab(d, t)).length;
  const inThisTab = deals.filter((d) => inTab(d, tab));
  const verdictCount = (key: string) => (key === "all" ? inThisTab.length : inThisTab.filter((d) => d.verdict === key).length);

  function pick(t: StageTab) {
    setTab(t);
    setVerdict("all");
    // The tab is in the address, so the sidebar's stage links and a reload open the same view (no new history entry).
    try {
      const url = new URL(window.location.href);
      if (t === "all") url.searchParams.delete("stage");
      else url.searchParams.set("stage", t);
      window.history.replaceState(window.history.state, "", url);
    } catch {
      /* the view still changes */
    }
  }

  return (
    <div className="space-y-5">
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <div className="flex w-max gap-1.5" role="tablist" aria-label="Deals by stage">
          {STAGE_TABS.map((t) => {
            const active = tab === t;
            return (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => pick(t)}
                data-deals-stage={t}
                className={`inline-flex h-10 items-center gap-2 rounded-[9px] border px-3.5 text-sm font-semibold transition-colors ${t === "passed" ? "ml-2" : ""} ${
                  active ? "border-shell-900 bg-shell-900 text-white" : "border-ink-200 bg-white text-ink-900 hover:border-ink-400"
                }`}
              >
                {t !== "all" && <Icon name={STAGE_ICON[t]} className={`h-4 w-4 ${active ? "text-[#f7a17d]" : "text-ink-500"}`} />}
                {tabLabel(t)}
                <span className={`min-w-[20px] rounded-[5px] px-1.5 text-center text-[11px] font-bold leading-5 ${active ? "bg-white/15 text-white" : "bg-[#eef0ea] text-ink-700"}`} data-deals-stage-count>
                  {count(t)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-700" data-deals-showing>
          <span className="font-bold text-ink-950">
            {shown.length} {tab === "all" ? (shown.length === 1 ? "saved deal" : "saved deals") : shown.length === 1 ? "deal" : "deals"}
          </span>
          <span className="text-ink-500"> · {tab === "all" ? "Update the stage as each deal moves forward." : STAGE_INFO[tab].what}</span>
        </p>
        {inThisTab.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex w-full items-center gap-2.5 rounded-[10px] border border-ink-200 bg-white px-3.5 sm:w-64">
              <Icon name="search" className="h-[18px] w-[18px] text-ink-400" />
              <span className="sr-only">Search your deals</span>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your deals" className="w-full bg-transparent py-2.5 text-sm outline-none placeholder:text-[#98a0a3]" data-deals-search />
            </label>
            <div className="flex flex-wrap gap-1 rounded-[10px] bg-white/60 p-1" role="group" aria-label="Show deals by verdict">
              {VERDICTS.filter((f) => f.key === "all" || verdictCount(f.key) > 0).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={verdict === f.key}
                  onClick={() => setVerdict(f.key)}
                  data-deals-filter={f.key}
                  className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${verdict === f.key ? "bg-[#eef0ea] text-ink-950" : "text-[#67717a] hover:text-ink-950"}`}
                >
                  {f.label}
                  <span className="ml-1.5 text-xs font-medium text-ink-400">{verdictCount(f.key)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {shown.length > 0 ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((d) => (
            <DealCard key={d.id} deal={d} />
          ))}
        </div>
      ) : inThisTab.length > 0 ? (
        <p className="card px-6 py-10 text-center text-sm text-ink-500">No deal here matches. Clear the search or pick Any verdict.</p>
      ) : (
        <EmptyStage tab={tab} finder={finder} />
      )}
    </div>
  );
}

/** What an empty tab holds, in the design's words, and the way in. */
function EmptyStage({ tab, finder }: { tab: StageTab; finder: boolean }) {
  const title = tab === "all" ? "Your next deal starts here." : STAGE_INFO[tab].empty.title;
  const body = tab === "all" ? "Save an analysis to add it to My deals. Then update its stage as the project moves forward." : STAGE_INFO[tab].empty.body;
  return (
    <div className="rounded-[16px] border border-ink-200 bg-white px-6 py-12 text-center sm:py-14" data-deals-stage-empty={tab}>
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-[12px] border border-[#e4e9e6] bg-[#f5f7f6] text-shell-900">
        <Icon name={tab === "all" ? "bookmark" : STAGE_ICON[tab]} className="h-6 w-6" />
      </span>
      <p className="mt-4 text-xl font-bold tracking-tight text-ink-950">{title}</p>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-500">{body}</p>
      {tab === "all" && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link href="/app/analyze" className="btn-primary">
            <Icon name="plus" className="h-4 w-4" />
            Analyze a house
          </Link>
          {finder && (
            <Link href="/app/find" className="btn-secondary">
              <Icon name="map" className="h-4 w-4" />
              Find deals
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
