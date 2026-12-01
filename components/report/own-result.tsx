"use client";

import { useMemo, useState } from "react";
import { ownPlan, ownResaleReport, type NoSalesBase } from "@/lib/engine/own-resale";
import type { DealPayload } from "@/lib/deals";
import { saveOwnResale } from "@/app/app/deals/actions";
import { ResultView, type ResultViewProps } from "./result-view";

/**
 * A result that has no sold prices behind it (2026-11-30, lib/engine/own-resale.ts): a house RenoFlip could get none
 * for, or Quick numbers on the person's own figures. It holds the resale value the person entered (none yet: the
 * result shows what is real and asks for it), works the report from it in the browser with the engine's own function,
 * and hands the result view that report: everything under it (the deal line, Deal Studio, the rooms, the export) is the
 * ordinary result, told that the resale is the person's own.
 *
 * A saved deal keeps a new value on the server (app/app/deals/actions.ts saveOwnResale), which works the deal out
 * again there; a result not saved yet carries it into the payload it is saved with. No report is ever sent to the
 * server: only the base and the number.
 */
export function OwnResult({
  base,
  resale: initial,
  why,
  whyCode,
  quick = false,
  save,
  ...rest
}: Omit<ResultViewProps, "report" | "demo" | "untested" | "own" | "save" | "data" | "fallbackWhy"> & {
  base: NoSalesBase;
  resale: number | null;
  /** Why no sold prices could be had (lib/data/house-data.ts Fallback), when a house was looked up. */
  why?: string;
  whyCode?: string;
  quick?: boolean;
  save: { kind: "new"; payload: Omit<DealPayload, "report" | "noSales" | "ownResale" | "provider">; kept?: string } | { kind: "saved"; dealId: string };
}) {
  const [resale, setResale] = useState<number | null>(initial);
  const [saving, setSaving] = useState<{ status: "idle" | "saving" | "saved" | "error"; message?: string }>({ status: "idle" });
  const report = useMemo(() => ownResaleReport(base, resale), [base, resale]);
  // The plan with no value side, on the resale in force (Deal Studio's advisor prices its scopes from it).
  const plan = useMemo(() => (rest.plan && resale !== null ? ownPlan(rest.plan, resale) : rest.plan), [rest.plan, resale]);

  function set(value: number, dealId: string | null) {
    setResale(value);
    if (!dealId) {
      setSaving({ status: "idle" });
      return;
    }
    setSaving({ status: "saving" });
    saveOwnResale(dealId, value)
      .then((result) => setSaving(result.ok ? { status: "saved" } : { status: "error", message: result.error }))
      .catch(() => setSaving({ status: "error", message: "Could not save the resale value just now. Try again." }));
  }

  return (
    <ResultView
      {...rest}
      report={report}
      plan={plan}
      demo={false}
      untested={false}
      own={{ resale, why, quick, set, saving }}
      save={
        save.kind === "saved"
          ? save
          : {
              kind: "new",
              // The base and the number, never a report: the server works the deal out from them (lib/deals.ts dealReport).
              payload: { ...save.payload, provider: "none", noSales: { why: why ? { code: whyCode ?? "", message: why } : null, base }, ...(resale !== null ? { ownResale: resale } : {}) },
              ...(save.kept ? { kept: save.kept } : {}),
            }
      }
    />
  );
}
