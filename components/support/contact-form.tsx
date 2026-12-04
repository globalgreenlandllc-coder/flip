"use client";

/**
 * The Contact us form (2026-12-03): what the message is about, the message, and, listed before it is sent, what goes
 * with it. A message becomes a ticket (POST /api/v1/support); the page then says its number and where the answer
 * will come.
 *
 * Smart in two plain ways, both on the page: while the person writes, a link to the page that most often answers it
 * (lib/support/hints.ts: by words, nothing sent anywhere); and what the app saw go wrong in this tab shortly before
 * (components/support/trouble-watch.tsx), which the person sees and may leave off.
 */
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/icon";
import { troubleWords } from "@/lib/support/context";
import { hintsFor } from "@/lib/support/hints";
import { KINDS, KIND_INFO, MESSAGE_MAX, readMessage, type Kind } from "@/lib/support/ticket";
import { NOTHING_KEPT, forgetTrouble, keptSnapshot, subscribeTrouble, type Kept } from "./trouble-watch";

/** "2:14 PM", on the person's own clock (drawn in the browser only: the server has none of these). */
const clock = (at: number) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

interface Sent {
  number: string;
  same: boolean;
}

export function ContactForm({ email, contact, about }: { /** The account's address: where the answer goes. */ email: string | null; /** RenoFlip's own address, for when sending fails. */ contact: string; /** The kind to start on (a link from an error page asks for "problem"). */ about: Kind | null }) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind | null>(about);
  const [message, setMessage] = useState("");
  const [details, setDetails] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ field: "kind" | "message" | null; error: string } | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const done = useRef<HTMLDivElement>(null);
  const id = useId();

  // What this tab noted (the server has none of it: there the form is drawn with nothing kept).
  const snapshot = useSyncExternalStore(subscribeTrouble, keptSnapshot, () => NOTHING_KEPT);
  const kept = useMemo(() => JSON.parse(snapshot) as Kept, [snapshot]);
  // The answer to "sent?" is read out, and is where the keys are next.
  useEffect(() => {
    if (sent) done.current?.focus();
  }, [sent]);

  const hints = hintsFor(message, kind);
  const left = MESSAGE_MAX - message.length;
  const hasDetails = !!kept.page || kept.trouble.length > 0;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const read = readMessage({ kind, message });
    if (!read.ok) {
      setProblem({ field: read.field, error: read.error });
      if (read.field === "message") box.current?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch("/api/v1/support", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: read.kind, message: read.message, details, context: details ? { page: kept.page, screen: `${window.innerWidth}×${window.innerHeight}`, trouble: kept.trouble } : undefined }),
      });
      const data = (await res.json().catch(() => null)) as { ticket?: { number?: string }; same?: boolean; error?: string; field?: "kind" | "message" } | null;
      if (!res.ok || !data?.ticket?.number) {
        setProblem({ field: data?.field ?? null, error: data?.error ?? `Your message could not be sent. Try again in a minute, or email us at ${contact}.` });
        return;
      }
      setSent({ number: data.ticket.number, same: data.same === true });
      setMessage("");
      // The same troubles do not go out again with the next message.
      if (details) forgetTrouble();
      // The list under the form now has it.
      router.refresh();
    } catch {
      setProblem({ field: null, error: `Your message did not reach us: check your connection and try again, or email us at ${contact}.` });
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div ref={done} tabIndex={-1} role="status" className="card flex flex-col gap-4 p-6 outline-none sm:p-7" data-contact-sent={sent.number}>
        <div className="flex items-start gap-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-good-soft text-good">
            <Icon name="check" className="h-5 w-5" strokeWidth={2.2} />
          </span>
          <div className="min-w-0">
            <p className="text-lg font-bold tracking-[-0.02em] text-ink-950">We got your message.</p>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-700">
              It is ticket <strong className="tabular font-bold text-ink-950">{sent.number}</strong>
              {sent.same ? " (you had already sent it: it is there once)" : ""}. A person reads every message. {email ? (
                <>
                  We answer by email at <strong className="font-semibold text-ink-950">{email}</strong>, and the answer also shows on this page.
                </>
              ) : (
                "The answer shows on this page."
              )}
            </p>
          </div>
        </div>
        <div>
          <button type="button" className="btn-secondary" onClick={() => setSent(null)} data-contact-again>
            Write another message
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={send} noValidate className="card flex flex-col gap-6 p-6 sm:p-7" data-contact-form>
      <fieldset className="min-w-0" aria-describedby={problem?.field === "kind" ? `${id}-kind-error` : undefined}>
        <legend className="label">What is it about?</legend>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {KINDS.map((k) => {
            const on = kind === k;
            return (
              <label
                key={k}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors duration-150 motion-reduce:transition-none has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#b9411d] ${on ? "border-ink-950 bg-[#fff7f3]" : "border-ink-200 bg-white hover:border-ink-300"}`}
                data-contact-kind={k}
              >
                <input
                  type="radio"
                  name="kind"
                  value={k}
                  checked={on}
                  onChange={() => {
                    setKind(k);
                    setProblem((p) => (p?.field === "kind" ? null : p));
                  }}
                  className="mt-1 h-4 w-4 shrink-0"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-ink-950">{KIND_INFO[k].label}</span>
                  <span className="mt-0.5 block text-[13px] leading-snug text-ink-500">{KIND_INFO[k].hint}</span>
                </span>
              </label>
            );
          })}
        </div>
        {problem?.field === "kind" && (
          <p id={`${id}-kind-error`} role="alert" className="mt-2 text-sm font-semibold text-bad" data-contact-error="kind">
            {problem.error}
          </p>
        )}
      </fieldset>

      <div className="min-w-0">
        <label htmlFor={`${id}-message`} className="label">
          {kind ? KIND_INFO[kind].ask : "Your message"}
        </label>
        <textarea
          ref={box}
          id={`${id}-message`}
          name="message"
          rows={6}
          // input-write: 16px, so an iPhone does not zoom the page when the box is tapped (app/globals.css).
          className="input input-write min-h-[150px] resize-y"
          value={message}
          maxLength={MESSAGE_MAX + 500}
          aria-invalid={problem?.field === "message" ? true : undefined}
          aria-describedby={`${problem?.field === "message" ? `${id}-message-error ` : ""}${id}-message-note`}
          onChange={(e) => {
            setMessage(e.target.value);
            setProblem((p) => (p?.field === "message" ? null : p));
          }}
          data-contact-message
        />
        <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p id={`${id}-message-note`} className="text-xs text-ink-500">
            {email ? (
              <>
                We answer at <span className="font-semibold text-ink-700" data-contact-answer-at>{email}</span>, and on this page.
              </>
            ) : (
              "The answer shows on this page."
            )}
          </p>
          {left < 500 && (
            <p className={`tabular text-xs ${left < 0 ? "font-semibold text-bad" : "text-ink-500"}`} data-contact-left>
              {left < 0 ? `${(-left).toLocaleString("en-US")} too many characters` : `${left.toLocaleString("en-US")} characters left`}
            </p>
          )}
        </div>
        {problem?.field === "message" && (
          <p id={`${id}-message-error`} role="alert" className="mt-2 text-sm font-semibold text-bad" data-contact-error="message">
            {problem.error}
          </p>
        )}
      </div>

      {hints.length > 0 && (
        <div className="rounded-xl border border-[#f3d2c4] bg-[#fff7f3] p-4" data-contact-hints>
          <p className="text-[13px] font-bold text-ink-950">This may help right away</p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {hints.map((h) => (
              <li key={h.key} className="text-sm leading-snug text-ink-700">
                <Link href={h.href} className="font-bold text-[#b9411d] underline underline-offset-2" data-contact-hint={h.key}>
                  {h.label}
                </Link>
                : {h.why}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-ink-500">You can still send your message.</p>
        </div>
      )}

      <details className="group rounded-xl border border-ink-200 bg-desk px-4 py-3" data-contact-details>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[13px] font-semibold text-ink-700 [&::-webkit-details-marker]:hidden">
          <span>
            What goes with your message
            {kept.trouble.length > 0 && details && (
              <span className="ml-2 rounded-full bg-[#fff1ea] px-2 py-0.5 text-[11px] font-bold text-[#b9411d]" data-contact-trouble-count>
                {kept.trouble.length} {kept.trouble.length === 1 ? "thing" : "things"} that went wrong
              </span>
            )}
          </span>
          <Icon name="chevron-down" className="h-4 w-4 shrink-0 text-ink-500 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-3 flex flex-col gap-3 text-[13px] leading-relaxed text-ink-700">
          <p>So that we can help without writing back to ask, your message comes with your plan, your browser and device, and any analysis of yours that did not finish in the last two days.</p>
          {hasDetails ? (
            <>
              <ul className="flex list-disc flex-col gap-1 pl-5" data-contact-kept>
                {kept.page && (
                  <li>
                    The page you were on: <span className="font-semibold text-ink-900">{kept.page}</span>
                  </li>
                )}
                {kept.trouble.map((t, i) => (
                  <li key={`${t.at}-${i}`}>
                    {troubleWords(t)} <span className="text-ink-500">(at {clock(t.at)})</span>
                  </li>
                ))}
              </ul>
              <label className="flex cursor-pointer items-start gap-2.5">
                <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={details} onChange={(e) => setDetails(e.target.checked)} data-contact-details-on />
                <span>Send {kept.trouble.length > 0 ? "the page I was on and what went wrong" : "the page I was on"} with it</span>
              </label>
            </>
          ) : (
            <p className="text-ink-500">Nothing went wrong in this tab that the app noticed.</p>
          )}
          <p className="text-xs text-ink-500">A page and a request are sent as their address only, without the search or the link in it.</p>
        </div>
      </details>

      {problem && problem.field === null && (
        <p role="alert" className="rounded-xl border border-bad-line bg-bad-soft px-4 py-3 text-sm font-semibold text-bad" data-contact-error="send">
          {problem.error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <button type="submit" className="btn-accent min-w-[168px]" disabled={busy} aria-busy={busy} data-contact-send>
          {busy ? "Sending…" : "Send message"}
        </button>
        <p className="text-xs text-ink-500">A person reads every message.</p>
      </div>
    </form>
  );
}
