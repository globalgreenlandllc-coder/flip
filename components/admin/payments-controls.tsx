"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { CheckResult } from "@/app/app/admin/payments/actions";

/** A "Check connection" button: one read-only call, its answer in plain lines. */
export function CheckButton({ check, name, label = "Check connection" }: { check: () => Promise<CheckResult>; name: string; label?: string }) {
  const [result, setResult] = useState<CheckResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-3" data-check={name}>
      <button
        type="button"
        className="btn-secondary w-fit"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setResult(null);
            try {
              setResult(await check());
            } catch {
              setResult({ ok: false, message: "The check could not be run just now." });
            }
          })
        }
      >
        {pending ? "Working…" : label}
      </button>
      {result && (
        <div className={`rounded-lg border px-3 py-2.5 text-sm ${result.ok ? "border-good-line bg-good-soft text-good" : "border-bad-line bg-bad-soft text-bad"}`} role="status" data-check-result={result.ok ? "ok" : "failed"}>
          {result.ok ? result.lines.map((line) => <p key={line}>{line}</p>) : <p>{result.message}</p>}
        </div>
      )}
    </div>
  );
}

/** "Clear dispute", with a confirm step: the person may buy again; the dispute stays on record. */
export function ClearDisputeButton({ userId, clear }: { userId: string; clear: (userId: string) => Promise<CheckResult> }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [pending, start] = useTransition();
  if (result?.ok) return <span className="text-xs font-semibold text-good" role="status" data-dispute-cleared>{result.lines[0]}</span>;
  return (
    <span className="flex flex-wrap items-center gap-2" data-clear-dispute={userId}>
      {!asking ? (
        <button type="button" className="btn-secondary px-3 py-1 text-xs" onClick={() => setAsking(true)} data-clear-dispute-ask>
          Clear dispute
        </button>
      ) : (
        <>
          <span className="text-xs text-ink-700">Settled with them? They may buy again.</span>
          <button
            type="button"
            className="btn-primary px-3 py-1 text-xs"
            disabled={pending}
            data-clear-dispute-yes
            onClick={() =>
              start(async () => {
                const done = await clear(userId).catch(() => ({ ok: false as const, message: "That could not be saved just now." }));
                setResult(done);
                if (done.ok) router.refresh();
              })
            }
          >
            {pending ? "Clearing…" : "Yes, clear it"}
          </button>
          <button type="button" className="btn-secondary px-3 py-1 text-xs" disabled={pending} onClick={() => setAsking(false)}>
            Cancel
          </button>
        </>
      )}
      {result && !result.ok && (
        <span className="text-xs text-bad" role="alert">
          {result.message}
        </span>
      )}
    </span>
  );
}

/** The owner's switch, with a confirm step that says what it will do with the key that is connected. */
export function SellingSwitch({ on, turnOn, turnOff, set }: { on: boolean; turnOn: string; turnOff: string; set: (on: boolean) => Promise<{ ok: true; selling: boolean } | { ok: false; message: string }> }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-3" data-selling={on ? "on" : "off"}>
      <div className="flex flex-wrap items-center gap-3">
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${on ? "bg-good-soft text-good" : "bg-ink-100 text-ink-700"}`} data-selling-state>
          Selling is {on ? "ON" : "OFF"}
        </span>
        {!asking && (
          <button type="button" className="btn-secondary" onClick={() => setAsking(true)} data-selling-toggle>
            Switch selling {on ? "off" : "on"}
          </button>
        )}
      </div>
      {asking && (
        <div className="rounded-lg border border-thin-line bg-thin-soft p-4 text-sm text-ink-900" data-selling-confirm>
          <p className="font-semibold">Switch selling {on ? "OFF" : "ON"}?</p>
          <p className="mt-1.5 leading-relaxed">{on ? turnOff : turnOn}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary"
              disabled={pending}
              data-selling-yes
              onClick={() =>
                start(async () => {
                  setError(null);
                  const done = await set(!on).catch(() => ({ ok: false as const, message: "That could not be saved just now." }));
                  if (!done.ok) setError(done.message);
                  else {
                    setAsking(false);
                    router.refresh();
                  }
                })
              }
            >
              {pending ? "Saving…" : `Yes, switch it ${on ? "off" : "on"}`}
            </button>
            <button type="button" className="btn-secondary" disabled={pending} onClick={() => setAsking(false)}>
              Cancel
            </button>
          </div>
          {error && (
            <p className="mt-2 text-xs text-bad" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
