"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClerkFailed, ClerkLoaded, ClerkLoading, SignIn, SignUp } from "@clerk/nextjs";
import { AUTH_FORM_APPEARANCE, HEADING, authStep } from "@/lib/auth/appearance";
import { Icon } from "@/components/ui/icon";

export interface AuthPanelProps {
  page: "sign-in" | "sign-up";
  /**
   * The address the service's form lives at, where it is not the page's own (2026-12-03: RenoFlip's own forms are at
   * /sign-in and /sign-up, and the service's form is kept at /sign-in/basic and /sign-up/basic as the way out for
   * what they do not do). Its later steps have addresses under it.
   */
  base?: `/${string}`;
  /**
   * The first step's heading. Clerk's form says these words in its own header once it has loaded (they are given to
   * the ClerkProvider as Clerk's words for that step: lib/auth/copy.ts authLocalization); the page says the same
   * words in the same place while the form loads, and over the message when it could not.
   */
  title: string;
  subtitle: string;
  /** What opens after signing in, when the visitor came from one of the landing page's forms (lib/auth/arrival.ts). */
  arrival: string | null;
  /** The sign-up page's three steps; none on the sign-in page. */
  steps: string[] | null;
  /** The policy pages (lib/auth/copy.ts LEGAL_PAGES): "By creating an account you agree to…" on sign-up, the three links on sign-in. */
  legal: { terms: string; privacy: string; refunds: string } | null;
}

/** How long the form may take to load before the page says so and offers to reload. */
const SLOW_AFTER_MS = 10_000;

const Bar = ({ className }: { className: string }) => <span className={`block rounded-[9px] bg-[#e9ecf1] motion-safe:animate-pulse ${className}`} />;

/** The heading as Clerk's header will say it: the same words, size and place (lib/auth/appearance.ts HEADING). */
function Heading({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="mb-8" data-auth-heading>
      <h1 className="font-bold leading-[1.1] tracking-[-0.045em] text-[#141820]" style={{ fontSize: HEADING.titleSize }}>
        {title}
      </h1>
      {subtitle && (
        <p className="mt-1.5 leading-[1.6] text-[#596170]" style={{ fontSize: HEADING.subtitleSize }} data-auth-subtitle>
          {subtitle}
        </p>
      )}
    </header>
  );
}

/**
 * The form's place while Clerk's script loads. On the first step: the heading the form will have, then the shapes of
 * what is coming (the Google button, the fields, the button). On a later step (the page loaded again at
 * "/sign-in/factor-one", say) nobody outside Clerk knows what that step shows, so the shapes are neutral ones and no
 * heading is claimed. After ten seconds it says so in words and offers to reload: a script a network blocked never
 * reports that it failed. Without JavaScript the form cannot come at all, and the page says that too.
 */
function FormSkeleton({ page, step, title, subtitle }: { page: "sign-in" | "sign-up"; step: "start" | "later"; title: string; subtitle: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(t);
  }, []);
  const what = page === "sign-in" ? "sign-in" : "sign-up";
  return (
    <div data-auth-skeleton={step}>
      {step === "start" ? (
        <>
          <Heading title={title} subtitle={subtitle} />
          <div className="space-y-5" aria-hidden>
            <Bar className="h-[46px]" />
            <div className="flex items-center gap-3">
              <span className="h-px flex-1 bg-[#dfe3e8]" />
              <span className="h-2.5 w-5 rounded bg-[#e9ecf1]" />
              <span className="h-px flex-1 bg-[#dfe3e8]" />
            </div>
            {(page === "sign-up" ? [0, 1] : [0]).map((i) => (
              <div key={i} className="space-y-2">
                <Bar className="h-3.5 w-28" />
                <Bar className="h-[46px]" />
              </div>
            ))}
            <Bar className="h-12" />
          </div>
        </>
      ) : (
        <div className="space-y-5" aria-hidden>
          <div className="mb-8 space-y-3">
            <Bar className="h-8 w-3/5" />
            <Bar className="h-4 w-4/5" />
          </div>
          <Bar className="h-[46px]" />
          <Bar className="h-12" />
        </div>
      )}
      <p className="sr-only" role="status">
        The {what} form is loading.
      </p>
      <noscript>
        <p className="mt-5 rounded-[9px] border border-[#dfe3e8] bg-[#f3f5f8] p-3.5 text-sm text-[#3d4452]" data-auth-noscript>
          The {what} form needs JavaScript. Turn it on in your browser, then load this page again.
        </p>
      </noscript>
      {slow && (
        <div className="mt-5 rounded-[9px] border border-[#dfe3e8] bg-[#f3f5f8] p-3.5 text-sm text-[#3d4452]" role="status" data-auth-slow>
          <p>The form is taking longer than usual to load. Check your connection, or load the page again.</p>
          <Reload className="mt-3" />
        </div>
      )}
    </div>
  );
}

function Reload({ className = "" }: { className?: string }) {
  return (
    <button type="button" onClick={() => window.location.reload()} className={`btn-secondary text-sm ${className}`} data-auth-reload>
      <Icon name="refresh" className="h-4 w-4" />
      Load the page again
    </button>
  );
}

/** Clerk's script said it could not load: said plainly, with a way to try again. Nothing was sent anywhere. */
function FormFailed({ page, step, title }: { page: "sign-in" | "sign-up"; step: "start" | "later"; title: string }) {
  return (
    <>
      {step === "start" && <Heading title={title} />}
      <div className="rounded-[9px] border border-[#e2a195] bg-[#fbe9e5] p-4 text-sm text-[#7d2014]" role="alert" data-auth-failed>
        <p className="font-bold">The {page === "sign-in" ? "sign-in" : "sign-up"} form could not load.</p>
        <p className="mt-1.5 leading-relaxed">RenoFlip&apos;s sign-in service did not answer. Nothing you typed was sent. Check your connection and load the page again.</p>
        <Reload className="mt-3" />
      </div>
    </>
  );
}

/**
 * The form's side of the sign-in and sign-up pages: Clerk's form set into the page (lib/auth/appearance.ts), with
 * what the page adds round it.
 *
 * The heading is Clerk's own header, always: on the first step it says RenoFlip's words (title, subtitle), on every
 * other step and state Clerk's (a code to type, sign-ups closed). The page shows a heading of its own only while
 * Clerk's is not there yet (loading) or will not come (failed), in the same words and place, so there is one heading
 * at any moment and never an empty box.
 *
 * What the page adds on the first step only: the note about what opens next, and the sign-up page's three steps.
 * It tells the first step from the later ones by the address (authStep), which works because the forms below are
 * given routing="path": Clerk then moves a sign-in through addresses under the page's own. The one link to the other
 * sign page is not here but at the top of the page (components/app/auth-shell.tsx), where the form's height cannot
 * move it.
 */
export function AuthPanel({ page, base, title, subtitle, arrival, steps, legal }: AuthPanelProps) {
  const path = base ?? (`/${page}` as const);
  const step = authStep(usePathname(), path);
  return (
    <div className="flex w-full max-w-[400px] flex-col" data-auth-panel={page} data-auth-step={step}>
      {arrival && step === "start" && (
        <p className="mb-6 flex gap-2.5 rounded-[9px] border border-[#f3cdbf] bg-[#fff3ee] px-3.5 py-3 text-sm leading-relaxed text-[#5b2a17]" data-auth-arrival>
          <Icon name="arrow" className="mt-0.5 h-4 w-4 shrink-0 text-[#b9411d]" strokeWidth={2} />
          <span>{arrival}</span>
        </p>
      )}

      {/*
        Room is kept for the form while it loads, so what stands under it moves as little as can be when it arrives.
        The heights are estimates of Clerk's form on its first step (heading, Google, the fields, the button, Clerk's
        own footer): the real form has not been measured on the stand, where Clerk is replaced. A shorter form leaves
        a little air; a taller one pushes the lines below it down once.
      */}
      <div className={page === "sign-up" ? "min-h-[32rem]" : "min-h-[26.5rem]"} data-auth-form>
        <ClerkLoading>
          <FormSkeleton page={page} step={step} title={title} subtitle={subtitle} />
        </ClerkLoading>
        <ClerkFailed>
          <FormFailed page={page} step={step} title={title} />
        </ClerkFailed>
        <ClerkLoaded>
          {/* routing="path" is what authStep above relies on: with it, each later step has an address under `path`. */}
          {page === "sign-in" ? (
            <SignIn routing="path" path={path} signUpUrl={base ? "/sign-up/basic" : "/sign-up"} fallbackRedirectUrl="/app" appearance={AUTH_FORM_APPEARANCE} />
          ) : (
            <SignUp routing="path" path={path} signInUrl={base ? "/sign-in/basic" : "/sign-in"} fallbackRedirectUrl="/app" appearance={AUTH_FORM_APPEARANCE} />
          )}
        </ClerkLoaded>
      </div>

      {steps && step === "start" && (
        <ol className="mt-7 grid grid-cols-1 gap-2.5 border-t border-[#e6e9ee] pt-6 text-[13px] text-[#3d4452] min-[440px]:grid-cols-3 min-[440px]:gap-3" aria-label="What happens next" data-auth-steps>
          {steps.map((s, i) => (
            <li key={s} className="flex items-start gap-2.5 min-[440px]:block">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#141820] text-[11px] font-bold text-white min-[440px]:mb-2">{i + 1}</span>
              <span className="pt-0.5 leading-snug min-[440px]:block min-[440px]:pt-0">{s}</span>
            </li>
          ))}
        </ol>
      )}

      {/* The policy pages (lib/auth/copy.ts LEGAL_PAGES): what creating an account agrees to, or where they are. */}
      {legal && page === "sign-up" && (
        <p className="mt-6 text-xs leading-relaxed text-[#596170]" data-auth-legal>
          By creating an account you agree to RenoFlip&apos;s{" "}
          <Link href={legal.terms} className="font-semibold text-[#3d4452] underline underline-offset-2" data-auth-legal-link="terms">
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link href={legal.privacy} className="font-semibold text-[#3d4452] underline underline-offset-2" data-auth-legal-link="privacy">
            Privacy Policy
          </Link>
          .
        </p>
      )}
      {legal && page === "sign-in" && (
        <p className="mt-6 text-xs leading-relaxed text-[#596170]" data-auth-legal>
          <Link href={legal.terms} className="underline-offset-2 hover:text-[#141820] hover:underline" data-auth-legal-link="terms">
            Terms of Service
          </Link>
          <span aria-hidden> · </span>
          <Link href={legal.privacy} className="underline-offset-2 hover:text-[#141820] hover:underline" data-auth-legal-link="privacy">
            Privacy Policy
          </Link>
          <span aria-hidden> · </span>
          <Link href={legal.refunds} className="underline-offset-2 hover:text-[#141820] hover:underline" data-auth-legal-link="refunds">
            Refund Policy
          </Link>
        </p>
      )}

      <p className="mt-7 text-sm text-[#596170]">
        <Link href="/" className="inline-flex items-center gap-1.5 hover:text-[#141820]">
          <Icon name="chevron-left" className="h-3.5 w-3.5" strokeWidth={2} />
          Back to RenoFlip&apos;s home page
        </Link>
      </p>
    </div>
  );
}
