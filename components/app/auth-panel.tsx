"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClerkFailed, ClerkLoaded, ClerkLoading, SignIn, SignUp } from "@clerk/nextjs";
import { authAppearance, authStep } from "@/lib/auth/appearance";
import { Icon } from "@/components/ui/icon";

export interface AuthPanelProps {
  page: "sign-in" | "sign-up";
  title: string;
  subtitle: string;
  /** What happens after signing in, when the visitor came from one of the landing page's forms (lib/auth/arrival.ts). */
  arrival: string | null;
  /** The sign-up page's three steps; none on the sign-in page. */
  steps: string[] | null;
  /** The one link to the other sign page; it carries the place the visitor was going (lib/auth/return-to.ts). */
  swap: { text: string; href: string; label: string };
  /** "By creating an account you agree to…": shown only when both pages exist (lib/auth/copy.ts LEGAL_PAGES). */
  legal: { terms: string; privacy: string } | null;
}

/** How long the form may take to load before the page says so and offers to reload. */
const SLOW_AFTER_MS = 10_000;

const Bar = ({ className }: { className: string }) => <span className={`block rounded-[9px] bg-[#e9ecf1] motion-safe:animate-pulse ${className}`} />;

/**
 * The form's place while Clerk's script loads: the shapes of what is coming (the Google button, the fields, the
 * button), in the height the form takes, so nothing under it jumps when the form arrives. After ten seconds it says
 * so in words and offers to reload: a script a network blocked never reports that it failed.
 */
function FormSkeleton({ page }: { page: "sign-in" | "sign-up" }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(t);
  }, []);
  return (
    <div data-auth-skeleton>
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
      <p className="sr-only" role="status">
        The {page === "sign-in" ? "sign-in" : "sign-up"} form is loading.
      </p>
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
function FormFailed({ page }: { page: "sign-in" | "sign-up" }) {
  return (
    <div className="rounded-[9px] border border-[#e2a195] bg-[#fbe9e5] p-4 text-sm text-[#7d2014]" role="alert" data-auth-failed>
      <p className="font-bold">The {page === "sign-in" ? "sign-in" : "sign-up"} form could not load.</p>
      <p className="mt-1.5 leading-relaxed">RenoFlip&apos;s sign-in service did not answer. Nothing you typed was sent. Check your connection and load the page again.</p>
      <Reload className="mt-3" />
    </div>
  );
}

/**
 * The right side of the sign-in and sign-up pages: the page's own heading, Clerk's form set into the page
 * (lib/auth/appearance.ts), one link to the other sign page.
 *
 * It tells the first step from the later ones by the address: Clerk moves a sign-in through addresses under the
 * page's own ("/sign-in/factor-one" for a password, "/sign-up/verify-email-address" for the code). On the first step
 * the page's heading is shown and Clerk's is not; on a later step it is the other way round, because Clerk's heading
 * is what says what to do there ("Check your email").
 */
export function AuthPanel({ page, title, subtitle, arrival, steps, swap, legal }: AuthPanelProps) {
  const path = `/${page}` as const;
  const step = authStep(usePathname(), path);
  const appearance = authAppearance(step);
  return (
    // One column. In the page's own order it reads heading, steps, form, link; on a phone the steps are shown after
    // the link, so the form is the first thing under the heading and the button stays above the keyboard.
    <div className="flex w-full max-w-[400px] flex-col" data-auth-panel={page} data-auth-step={step}>
      {step === "start" && (
        <header className="order-1 mb-6">
          <h1 className="text-[30px] font-bold leading-[1.1] tracking-[-0.045em] text-[#141820]">{title}</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-[#596170]" data-auth-subtitle>
            {subtitle}
          </p>
          {arrival && (
            <p className="mt-4 flex gap-2.5 rounded-[9px] border border-[#f3cdbf] bg-[#fff3ee] px-3.5 py-3 text-sm leading-relaxed text-[#5b2a17]" data-auth-arrival>
              <Icon name="arrow" className="mt-0.5 h-4 w-4 shrink-0 text-[#b9411d]" strokeWidth={2} />
              <span>{arrival}</span>
            </p>
          )}
        </header>
      )}

      {steps && step === "start" && (
        <ol className="order-4 mt-6 grid grid-cols-1 gap-2.5 text-[13px] text-[#3d4452] lg:order-2 lg:mb-7 lg:mt-0 lg:grid-cols-3 lg:gap-3" aria-label="What happens next" data-auth-steps>
          {steps.map((s, i) => (
            <li key={s} className="flex items-start gap-2.5 lg:block lg:border-t-2 lg:border-[#141820] lg:pt-2.5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#141820] text-[11px] font-bold text-white lg:mb-1.5 lg:h-auto lg:w-auto lg:justify-start lg:bg-transparent lg:text-[11px] lg:uppercase lg:tracking-[0.1em] lg:text-[#596170]">
                <span className="hidden lg:inline">Step&nbsp;</span>
                {i + 1}
              </span>
              <span className="pt-0.5 leading-snug lg:block lg:pt-0 lg:font-semibold lg:text-[#141820]">{s}</span>
            </li>
          ))}
        </ol>
      )}

      {/* The form keeps its height while it loads, so the link under it does not jump. */}
      <div className={`order-2 lg:order-3 ${page === "sign-up" ? "min-h-[25rem]" : "min-h-[20.5rem]"}`} data-auth-form>
        <ClerkLoading>
          <FormSkeleton page={page} />
        </ClerkLoading>
        <ClerkFailed>
          <FormFailed page={page} />
        </ClerkFailed>
        <ClerkLoaded>
          {page === "sign-in" ? (
            <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" fallbackRedirectUrl="/app" appearance={appearance} />
          ) : (
            <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" fallbackRedirectUrl="/app" appearance={appearance} />
          )}
        </ClerkLoaded>
      </div>

      <p className="order-3 mt-6 border-t border-[#e6e9ee] pt-5 text-[15px] text-[#596170] lg:order-4">
        {swap.text}{" "}
        <Link href={swap.href} className="font-bold text-[#b9411d] underline-offset-2 hover:underline" data-auth-swap>
          {swap.label}
        </Link>
      </p>

      {/* The Terms and Privacy line goes here once both pages exist (lib/auth/copy.ts LEGAL_PAGES). */}
      {legal && page === "sign-up" && (
        <p className="order-5 mt-6 text-xs leading-relaxed text-[#596170]" data-auth-legal>
          By creating an account you agree to RenoFlip&apos;s{" "}
          <Link href={legal.terms} className="font-semibold text-[#3d4452] underline underline-offset-2">
            Terms
          </Link>{" "}
          and{" "}
          <Link href={legal.privacy} className="font-semibold text-[#3d4452] underline underline-offset-2">
            Privacy policy
          </Link>
          .
        </p>
      )}

      <p className="order-6 mt-7 text-sm text-[#596170]">
        <Link href="/" className="inline-flex items-center gap-1.5 hover:text-[#141820]">
          <Icon name="chevron-left" className="h-3.5 w-3.5" strokeWidth={2} />
          Back to RenoFlip&apos;s home page
        </Link>
      </p>
    </div>
  );
}
