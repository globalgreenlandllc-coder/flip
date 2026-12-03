"use client";

/**
 * The pieces RenoFlip's own sign-in and sign-up forms are made of (2026-12-03): the Google button, a field with its
 * label and what is wrong with it, the password with a way to see it, the six-digit code, the main button, the line
 * that says what went wrong, and "send it again" with its wait. Each is plain HTML in the app's own look: nothing of
 * the sign-in service is drawn here.
 */
import { useEffect, useId, useState } from "react";
import { RESEND_AFTER_S, codeDigits, type SaidError } from "@/lib/auth/flow";

/** Google's own mark, as its brand rules ask it to be shown on a "Continue with Google" button. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0" aria-hidden>
      <path fill="#4285F4" d="M23.52 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.81Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.8.14-1.57.38-2.29v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4.01-3.1Z" />
      <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4.01 3.1C6.23 6.88 8.88 4.77 12 4.77Z" />
    </svg>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return <span className={`inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none ${className}`} aria-hidden />;
}

export function GoogleButton({ busy, disabled, onClick }: { busy: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy}
      className="flex h-12 w-full items-center justify-center gap-3 rounded-[10px] border border-[#cfd5d0] bg-white text-[15px] font-semibold text-[#141820] transition-colors hover:border-[#141820] hover:bg-[#f7f8f6] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#b9411d] disabled:cursor-not-allowed disabled:opacity-60 aria-busy:cursor-progress aria-busy:opacity-100"
      data-auth-google
    >
      {busy ? <Spinner className="text-[#596170]" /> : <GoogleMark />}
      {busy ? "Opening Google…" : "Continue with Google"}
    </button>
  );
}

/**
 * Where the sign-in service's own "are you a robot" check is drawn, when it is switched on and wants to be seen: the
 * service looks for this element by its id before an account is made. Empty otherwise (and always empty while the
 * check is off, as it is on the live site today).
 *
 * While the form is waiting for the service and the check is showing, a line above it says so. Without it the form
 * looks stuck on its spinner ("Opening Google…") while the box that needs a tick sits further down the card
 * (seen on the practice copy, 2026-12-03).
 */
export function HumanCheck({ waiting }: { /** The form has asked the service for something and has no answer yet. */ waiting: boolean }) {
  const showing = useHumanCheckShowing();
  useEffect(() => {
    if (waiting && showing) document.getElementById(HUMAN_CHECK_ID)?.scrollIntoView({ block: "nearest" });
  }, [waiting, showing]);
  return (
    <div>
      {waiting && showing && <HumanCheckLine />}
      <div id={HUMAN_CHECK_ID} data-cl-theme="light" data-cl-size="flexible" />
    </div>
  );
}

/** The id the sign-in service looks for to draw its check in (its own name for it). */
const HUMAN_CHECK_ID = "clerk-captcha";

/** The line over a waiting check: what the box is and what to do with it. */
export function HumanCheckLine() {
  return (
    <p className="mb-2 text-sm font-semibold leading-relaxed text-[#141820]" role="status" data-auth-human-check>
      One quick check first: tick the box below to go on.
    </p>
  );
}

/**
 * Whether the service's check is on the page and showing (it has height: an invisible one has none). The element is
 * this form's own (HumanCheck) or, on the way back from Google, the one the service's own callback draws, which
 * arrives after the page: it is looked for until it is there, then watched.
 */
export function useHumanCheckShowing(): boolean {
  const [showing, setShowing] = useState(false);
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    let seen: ResizeObserver | null = null;
    const watch = () => {
      const el = document.getElementById(HUMAN_CHECK_ID);
      if (!el) return false;
      seen = new ResizeObserver(() => setShowing(el.getBoundingClientRect().height > 20));
      seen.observe(el);
      return true;
    };
    const looking = watch() ? null : setInterval(() => watch() && looking && clearInterval(looking), 300);
    return () => {
      if (looking) clearInterval(looking);
      seen?.disconnect();
    };
  }, []);
  return showing;
}

export function Divider() {
  return (
    <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.12em] text-[#8a929a]" aria-hidden>
      <span className="h-px flex-1 bg-[#e3e7e4]" />
      or
      <span className="h-px flex-1 bg-[#e3e7e4]" />
    </div>
  );
}

/** 16px type: with anything smaller an iPhone zooms the whole page in when a field is tapped. */
const FIELD = "h-12 w-full rounded-[10px] border bg-white px-3.5 text-base text-[#141820] placeholder:text-[#98a0a3] transition-shadow focus:border-[#141820] focus:ring-[3px] focus:ring-[#ff6a3d]/30";
/**
 * A field's focus is shown by its border and ring (FIELD). The page's own outline for a focused control (app/globals.css,
 * outside the layers, so no class takes it off) would be drawn round it as well, and in its dark orange reads as an
 * error on an empty field: it is taken off here, on the fields only.
 */
const NO_OUTLINE = { outline: "none" } as const;

/** A field: its label, the input, and under it what is wrong with it (said to a screen reader as it appears). */
export function Field({
  label,
  error,
  aside,
  hint,
  ...input
}: { label: string; error?: string | null; /** A link beside the label ("Forgot password?"). */ aside?: React.ReactNode; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const describedBy = [error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-semibold text-[#2b323c]">
          {label}
        </label>
        {aside}
      </div>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className={`${FIELD} ${error ? "border-[#c8442f]" : "border-[#cfd5d0]"}`} style={NO_OUTLINE} {...input} />
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-[#69717c]">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-[13px] font-medium text-[#a8321f]" role="alert" data-auth-field-error>
          {error}
        </p>
      )}
    </div>
  );
}

/** The password, with a way to see what was typed. */
export function PasswordField({ label, error, aside, hint, value, onChange, autoComplete, name = "password" }: { label: string; error?: string | null; aside?: React.ReactNode; hint?: string; value: string; onChange: (v: string) => void; autoComplete: "current-password" | "new-password"; name?: string }) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const describedBy = [error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-semibold text-[#2b323c]">
          {label}
        </label>
        {aside}
      </div>
      <div className="relative">
        <input id={id} name={name} type={shown ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className={`${FIELD} pr-16 ${error ? "border-[#c8442f]" : "border-[#cfd5d0]"}`} style={NO_OUTLINE} data-auth-password />
        <button type="button" onClick={() => setShown((s) => !s)} aria-pressed={shown} aria-label={shown ? "Hide the password" : "Show the password"} className="absolute inset-y-0 right-0 flex items-center px-3.5 text-[13px] font-semibold text-[#596170] hover:text-[#141820] focus-visible:outline focus-visible:outline-[3px] focus-visible:-outline-offset-2 focus-visible:outline-[#b9411d]" data-auth-password-toggle>
          {shown ? "Hide" : "Show"}
        </button>
      </div>
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-[#69717c]">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-[13px] font-medium text-[#a8321f]" role="alert" data-auth-field-error>
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The six-digit code: one field a phone's keyboard and its "code from Messages / Mail" both fill, digits only. No
 * `maxLength`: the browser would cut a pasted "Your code is 424242" before its digits are picked out (codeDigits).
 */
export function CodeField({ label, value, onChange, error, autoFocus = true }: { label: string; value: string; onChange: (v: string) => void; error?: string | null; autoFocus?: boolean }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold text-[#2b323c]">
        {label}
      </label>
      <input
        id={id}
        name="code"
        value={value}
        onChange={(e) => onChange(codeDigits(e.target.value))}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        placeholder="••••••"
        autoFocus={autoFocus}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`${FIELD} tabular text-center text-[22px] font-bold tracking-[0.5em] placeholder:tracking-[0.5em] ${error ? "border-[#c8442f]" : "border-[#cfd5d0]"}`}
        style={NO_OUTLINE}
        data-auth-code
      />
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-[13px] font-medium text-[#a8321f]" role="alert" data-auth-field-error>
          {error}
        </p>
      )}
    </div>
  );
}

export function SubmitButton({ busy, disabled = false, children, busyWords }: { busy: boolean; disabled?: boolean; children: React.ReactNode; busyWords: string }) {
  return (
    <button type="submit" disabled={busy || disabled} aria-busy={busy} className="flex h-12 w-full items-center justify-center gap-2.5 rounded-[10px] bg-[#ff6a3d] text-[15px] font-bold text-[#111416] transition-colors hover:bg-[#ff7f58] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#b9411d] disabled:cursor-not-allowed disabled:opacity-60 aria-busy:cursor-progress aria-busy:opacity-100" data-auth-submit>
      {busy && <Spinner />}
      {busy ? busyWords : children}
    </button>
  );
}

/** What went wrong that is not one field's: a quiet red box over the form, read out as it appears. */
export function ErrorNote({ said, children }: { said: SaidError | null; /** The way on that fits it, as a link or a button. */ children?: React.ReactNode }) {
  if (!said) return null;
  return (
    <div className="rounded-[10px] border border-[#e9b9af] bg-[#fdf0ed] px-3.5 py-3 text-sm leading-relaxed text-[#7d2014]" role="alert" data-auth-error={said.code || "form"}>
      <p>{said.text}</p>
      {children && <p className="mt-1.5">{children}</p>}
    </div>
  );
}

export const LINK = "font-semibold text-[#b9411d] underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#b9411d]";

/**
 * "Send it again", after a wait: the first code needs time to arrive, and asking at once only sends two. The wait
 * counts from when this is drawn: the form draws it anew (a new `key`) with every code sent. It is counted by the
 * clock, not by ticks: a phone that put the page to sleep while the person read their mail still shows the truth
 * when they come back.
 */
export function Resend({ onResend, busy, disabled = false, wait = RESEND_AFTER_S }: { onResend: () => void | Promise<void>; /** A code is being sent. */ busy: boolean; /** Something else is in flight: not now. */ disabled?: boolean; /** Seconds to wait; 0 where no code was just sent (a step picked up again). */ wait?: number }) {
  const [until] = useState(() => Date.now() + wait * 1_000);
  const leftNow = () => Math.max(0, Math.ceil((until - Date.now()) / 1_000));
  const [left, setLeft] = useState(wait);
  useEffect(() => {
    const tick = () => setLeft(leftNow());
    const timer = setInterval(tick, 1_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
    // `until` is set once, when this is drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (left > 0)
    return (
      <span className="text-[#69717c]" data-auth-resend-wait>
        Send it again in {left}s
      </span>
    );
  return (
    <button type="button" className={`${LINK} disabled:opacity-60`} disabled={busy || disabled} onClick={() => void onResend()} data-auth-resend>
      {busy ? "Sending…" : "Send it again"}
    </button>
  );
}
