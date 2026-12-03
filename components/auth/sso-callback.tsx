"use client";

/**
 * Back from Google (2026-12-03, RenoFlip's own sign-in forms). Someone who already has an account never sees this
 * page: the sign-in service sends them straight to where they were going. This page is for the rest: a sign-in with
 * a Google account RenoFlip does not know yet (the account is made here), a sign-up with one it knows (signed in
 * here), or a second check still to do.
 *
 * The finishing is the service's own (Clerk's HandleSSOCallback); this page says what is happening while it works,
 * and where each ending goes:
 *   - a session: on to where the person was going;
 *   - a sign-in that needs another check: the sign-in form, which opens on that step;
 *   - a sign-up that needs something more: the plain form's own "finish it" step (/sign-up/basic/continue), which
 *     picks it up where it stands (its first screen would look as if Google had done nothing).
 *
 * What the service's own finishing has no ending for (the independent review of 2026-12-03):
 *   - Google said no (the person pressed Cancel there, or the account is not let in): said here at once, with the
 *     way back, in place of a spinner that never ends;
 *   - the service's "are you a robot" check wants a tick before a new account is made: the page says so (the box is
 *     drawn by the service's own callback, in its own element) and does not call the wait "stuck".
 * If nothing has happened after a while (the page opened by hand, a link gone stale), it says so and offers the way back.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { HandleSSOCallback, useSignIn, useSignUp } from "@clerk/nextjs";
import { sayError } from "@/lib/auth/flow";
import { ErrorNote, HumanCheckLine, LINK, Spinner, useHumanCheckShowing } from "./fields";

/** How long the finishing may take before the page offers the way back. */
const STUCK_AFTER_MS = 12_000;

export function SsoCallback({ to, page }: { /** Where to go once signed in: a place on this site, already checked. */ to: string; page: "sign-in" | "sign-up" }) {
  const router = useRouter();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const checking = useHumanCheckShowing();
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setStuck(true), STUCK_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  const q = `redirect_url=${encodeURIComponent(to)}`;
  const backHref = `/${page}?${q}`;
  const backWords = page === "sign-up" ? "Back to sign up" : "Back to sign in";

  // Google said no, and nothing of what the service's finishing goes on with is there (a session, an account to be
  // made or signed in to from this try, a further check): this try is over.
  const goesOn = signIn.status === "complete" || signUp.status === "complete" || signIn.isTransferable || signUp.isTransferable || signIn.status === "needs_first_factor" || signIn.status === "needs_second_factor" || signIn.status === "needs_new_password" || !!signIn.existingSession || !!signUp.existingSession;
  const error = signIn.firstFactorVerification?.error ?? signUp.verifications?.externalAccount?.error ?? null;
  const refused = !goesOn && error ? sayError(error, page) : null;

  if (refused)
    return (
      <div className="space-y-5" data-auth-form={page} data-auth-step="sso-refused">
        <header data-auth-heading>
          <h1 className="text-[28px] font-bold leading-[1.1] tracking-[-0.045em] text-[#141820]">Google sign-in did not finish</h1>
        </header>
        <ErrorNote said={refused}>
          {refused.offer === "sign-up" ? (
            <Link href={`/sign-up?${q}`} className={LINK} data-auth-offer="sign-up">
              Create an account
            </Link>
          ) : refused.offer === "sign-in" ? (
            <Link href={`/sign-in?${q}`} className={LINK} data-auth-offer="sign-in">
              Sign in instead
            </Link>
          ) : null}
        </ErrorNote>
        <Link href={backHref} className="flex h-12 w-full items-center justify-center rounded-[10px] bg-[#141820] text-[15px] font-bold text-white hover:bg-[#283744]" data-auth-stuck-back>
          {backWords}
        </Link>
      </div>
    );

  return (
    <div data-auth-form={page} data-auth-step="sso-callback">
      <header className="mb-6" data-auth-heading>
        <h1 className="text-[28px] font-bold leading-[1.1] tracking-[-0.045em] text-[#141820]">Signing you in…</h1>
        <p className="mt-2 flex items-center gap-2.5 text-[15px] leading-relaxed text-[#596170]" role="status">
          <Spinner className="text-[#ff6a3d]" />
          Finishing with Google. This takes a moment.
        </p>
      </header>
      {/* The service's check, when it wants a tick: its own callback (below) draws the box in its own element. */}
      {checking && <HumanCheckLine />}
      <HandleSSOCallback
        navigateToApp={({ decorateUrl }) => {
          const url = decorateUrl(to);
          if (url.startsWith("http")) window.location.href = url;
          else router.push(url);
        }}
        navigateToSignIn={() => router.push(`/sign-in?${q}&google=back`)}
        navigateToSignUp={() => router.push(`/sign-up/basic/continue?${q}`)}
      />
      {stuck && !checking && (
        <div className="mt-2 rounded-[10px] border border-[#dfe3e8] bg-[#f3f5f8] p-3.5 text-sm leading-relaxed text-[#3d4452]" role="status" data-auth-stuck>
          <p>This is taking longer than it should. Nothing was lost: start again from the {page === "sign-up" ? "sign-up" : "sign-in"} page.</p>
          <Link href={backHref} className="mt-2 inline-block font-semibold text-[#b9411d] underline-offset-2 hover:underline" data-auth-stuck-back>
            {backWords}
          </Link>
        </div>
      )}
    </div>
  );
}
