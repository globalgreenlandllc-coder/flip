"use client";

import { useState } from "react";

/** Ask the server for a Stripe page (checkout or the billing portal) and go there. Nothing is granted by pressing this. */
function useStripePage(path: "/api/v1/billing/checkout" | "/api/v1/billing/portal", body?: unknown) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The way out the server offered with a refusal: the billing portal (a plan payment still open). */
  const [portal, setPortal] = useState(false);
  async function go() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
      const json = (await res.json().catch(() => null)) as { url?: string; error?: string; portal?: boolean } | null;
      if (res.ok && json?.url) {
        window.location.assign(json.url);
        return;
      }
      setError(json?.error ?? "That could not be opened just now. Nothing was charged; try again in a minute.");
      setPortal(json?.portal === true);
    } catch {
      setError("That could not be opened just now. Nothing was charged; try again in a minute.");
    }
    setBusy(false);
  }
  return { busy, error, portal, go };
}

export function BuyButton({ kind, label, accent = false }: { kind: "report" | "plan"; label: string; accent?: boolean }) {
  const { busy, error, portal, go } = useStripePage("/api/v1/billing/checkout", { kind });
  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={go} disabled={busy} className={`${accent ? "btn-accent" : "btn-primary"} w-full sm:w-fit`} data-buy={kind}>
        {busy ? "Opening Stripe…" : label}
      </button>
      {error && (
        <p className="text-xs text-bad" role="alert" data-buy-error>
          {error}
        </p>
      )}
      {portal && <PortalButton label="Manage billing" />}
    </div>
  );
}

export function PortalButton({ label }: { label: string }) {
  const { busy, error, go } = useStripePage("/api/v1/billing/portal");
  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={go} disabled={busy} className="btn-secondary w-full sm:w-fit" data-portal>
        {busy ? "Opening Stripe…" : label}
      </button>
      {error && (
        <p className="text-xs text-bad" role="alert" data-portal-error>
          {error}
        </p>
      )}
    </div>
  );
}
