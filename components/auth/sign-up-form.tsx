"use client";

/**
 * RenoFlip's own sign-up form (2026-12-03; lib/auth/flow.ts says why and what the steps are). It talks to the sign-in
 * service itself, through Clerk's own sign-up object (`useSignUp`): no form of Clerk's is on the page.
 *
 * What a new person gives is the owner's choice of 2026-12-03: Google, or an email address and a password, then the
 * six-digit code sent to that address. No phone number, no name.
 *
 * If the service asks for something this form does not (a phone number, were it set to want one again), the page
 * says so and offers the plain form's own "finish it" step (/sign-up/basic/continue), the service's own, which picks
 * the sign-up up where it stands.
 *
 * What keeps it from getting stuck (the independent review of 2026-12-03): a call that throws instead of answering
 * still frees the form (`guarded`); "signed in already on this browser" goes on to the app; an error is always shown
 * somewhere (`placed`); Google that never opened, or was left with the Back button, frees the form (google-watch.ts);
 * a reload on the code step comes back to the code step (the service still holds the try; the tab remembers that it
 * was on it).
 */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSignUp } from "@clerk/nextjs";
import { CODE_LENGTH, PASSWORD_MIN, RESEND_AFTER_S, alreadySignedIn, emailProblem, maskedEmail, passwordProblem, placed, sayError, signUpStep, type SaidError, type SignUpStep } from "@/lib/auth/flow";
import { CodeField, Divider, ErrorNote, Field, GoogleButton, HumanCheck, LINK, PasswordField, Resend, SubmitButton } from "./fields";
import { GOOGLE_DID_NOT_OPEN, useGoogleWatch } from "./google-watch";

type Busy = null | "google" | "create" | "send" | "code";

const own = (text: string, field: SaidError["field"]): SaidError => ({ text, field, offer: null, code: "" });

/**
 * This tab was on the code step. A reload comes back to it; a fresh visit (another tab, another day) starts at the
 * first screen even if the service still holds an old try. Kept in the tab's own storage; where that is not allowed
 * (private mode in some browsers) a reload simply starts again.
 */
const ON_CODE_STEP = "rf-sign-up-code-step";
function wasOnCodeStep(): boolean {
  try {
    return window.sessionStorage.getItem(ON_CODE_STEP) === "1";
  } catch {
    return false;
  }
}
function noteCodeStep(on: boolean) {
  try {
    if (on) window.sessionStorage.setItem(ON_CODE_STEP, "1");
    else window.sessionStorage.removeItem(ON_CODE_STEP);
  } catch {
    // Not allowed here: nothing is remembered.
  }
}

export function SignUpForm({
  to,
  signInHref,
  basicHref,
  continueHref,
  title,
  subtitle,
}: {
  /** Where to go once the account is made: a place on this site, already checked (lib/auth/return-to.ts). */
  to: string;
  signInHref: string;
  /** The service's own form, for what this one does not do. */
  basicHref: string;
  /** The service's own "finish it" step, which picks up a sign-up that needs something this form does not ask for. */
  continueHref: string;
  title: string;
  subtitle: string;
}) {
  const { signUp } = useSignUp();
  const router = useRouter();
  // A reload on the code step: the service still holds the try, so the form opens where the person was.
  const [resumed] = useState(() => wasOnCodeStep() && !!signUp.emailAddress && signUpStep({ status: signUp.status, unverifiedFields: signUp.unverifiedFields, missingFields: signUp.missingFields }) === "verify-email");
  const [step, setStep] = useState<SignUpStep>(resumed ? "verify-email" : "start");
  const [email, setEmail] = useState(resumed ? (signUp.emailAddress ?? "") : "");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [said, setSaid] = useState<SaidError | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  /** Counted up with every code sent: "send it again" waits from the newest. */
  const [sent, setSent] = useState(0);

  const fail = (error: unknown, at?: Parameters<typeof sayError>[2]) => {
    const what = sayError(error, "sign-up", at);
    // Signed in already on this browser (another tab did it): nothing to read, on to the app.
    if (alreadySignedIn(what.code)) return window.location.assign(to);
    setBusy(null);
    setSaid(what);
  };
  /** The service answers `{ error }`; should a call throw instead, the form is still freed and says so. */
  const guarded =
    <A extends unknown[]>(fn: (...a: A) => Promise<unknown>) =>
    (...a: A) =>
      void fn(...a).catch((e) => fail(e));

  const watchGoogle = useGoogleWatch((why) => {
    setBusy((b) => (b === "google" ? null : b));
    if (why === "never-left") setSaid(own(GOOGLE_DID_NOT_OPEN, null));
  });

  /** The account is made: on to where the person was going. */
  async function finish() {
    noteCodeStep(false);
    const { error } = await signUp.finalize({
      navigate: ({ decorateUrl }) => {
        const url = decorateUrl(to);
        if (url.startsWith("http")) window.location.href = url;
        else router.push(url);
      },
    });
    if (error) fail(error);
  }

  /** After any answer without an error: done, the code to the email, or something this form does not ask for. */
  async function proceed() {
    const next = signUpStep({ status: signUp.status, unverifiedFields: signUp.unverifiedFields, missingFields: signUp.missingFields });
    if (next === "done") return finish();
    if (next === "verify-email" && step !== "verify-email") {
      const { error } = await signUp.verifications.sendEmailCode();
      if (error) return fail(error);
      setSent((n) => n + 1);
      setCode("");
      noteCodeStep(true);
    }
    setSaid(null);
    setBusy(null);
    setStep(next);
  }

  async function withGoogle() {
    setSaid(null);
    setBusy("google");
    // A try left unfinished on this browser is put away first: only a clean one goes to Google. Nothing is sent by this.
    if (signUp.id) await signUp.reset();
    noteCodeStep(false);
    // Someone who already has an account is signed in; a new person's account is made on the way back
    // (/sign-up/sso-callback, components/auth/sso-callback.tsx).
    const { error } = await signUp.sso({ strategy: "oauth_google", redirectUrl: to, redirectCallbackUrl: `/sign-up/sso-callback?redirect_url=${encodeURIComponent(to)}` });
    if (error) return fail(error);
    watchGoogle();
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const wrong = emailProblem(email);
    if (wrong) return setSaid(own(wrong, "email"));
    const weak = passwordProblem(password);
    if (weak) return setSaid(own(weak, "password"));
    setSaid(null);
    setBusy("create");
    const { error } = await signUp.password({ emailAddress: email.trim(), password });
    if (error) return fail(error);
    await proceed();
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    // The code was taken and only the last step failed (the connection dropped): the same code is not sent twice.
    if (signUp.status === "complete") {
      setSaid(null);
      setBusy("code");
      return finish();
    }
    if (code.length < CODE_LENGTH) return setSaid(own(`Type the ${CODE_LENGTH}-digit code from the email.`, "code"));
    setSaid(null);
    setBusy("code");
    const { error } = await signUp.verifications.verifyEmailCode({ code });
    if (error) return fail(error, { codeFrom: "email" });
    await proceed();
  }

  async function resend() {
    setSaid(null);
    setBusy("send");
    const { error } = await signUp.verifications.sendEmailCode();
    if (error) return fail(error);
    setSent((n) => n + 1);
    setCode("");
    setBusy(null);
  }

  /** Another address: back to the first screen, nothing of this try left over. */
  function startOver() {
    noteCodeStep(false);
    setSaid(null);
    setCode("");
    setPassword("");
    setStep("start");
    void signUp.reset();
  }

  // An error is shown where the person can see it: one that belongs under a field this step does not have (the
  // address, on the code step) is said over the form instead (flow.ts, placed).
  const here = placed(said, step === "start" ? ["email", "password"] : ["code"]);
  const fieldError = (field: SaidError["field"]) => (here && here.field === field ? here.text : null);
  const formError = here && here.field === null ? here : null;
  const offer = here?.offer ? (
    here.offer === "sign-in" ? (
      <Link href={signInHref} className={LINK} data-auth-offer="sign-in">
        Sign in instead
      </Link>
    ) : here.offer === "new-code" ? (
      <button type="button" className={LINK} onClick={guarded(resend)} disabled={busy !== null} data-auth-offer="new-code">
        Send a new code
      </button>
    ) : here.offer === "plain-form" ? (
      <Link href={basicHref} className={LINK} data-auth-offer="plain-form">
        Use the plain sign-up form
      </Link>
    ) : null
  ) : null;

  const heading = (h: string, lead: string) => (
    <header className="mb-7" data-auth-heading>
      <h1 className="text-[28px] font-bold leading-[1.1] tracking-[-0.045em] text-[#141820]">{h}</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-[#596170]" data-auth-subtitle>
        {lead}
      </p>
    </header>
  );

  if (step === "verify-email")
    return (
      <form onSubmit={guarded(verify)} noValidate className="space-y-5" data-auth-form="sign-up" data-auth-step="verify-email">
        {heading("Check your email", `We sent a 6-digit code to ${maskedEmail(email)}. Type it here to finish your account.`)}
        <ErrorNote said={formError}>{offer}</ErrorNote>
        <CodeField label="Code from the email" value={code} onChange={setCode} error={fieldError("code")} />
        {here?.field === "code" && offer && <p className="text-sm">{offer}</p>}
        <SubmitButton busy={busy === "code"} disabled={busy !== null} busyWords="Creating your account…">
          Create my account
        </SubmitButton>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
          {/* Picked up after a reload, no code was just sent: another can be asked for at once. */}
          <Resend key={sent} onResend={guarded(resend)} busy={busy === "send"} disabled={busy !== null} wait={resumed && sent === 0 ? 0 : RESEND_AFTER_S} />
          <button type="button" className="font-semibold text-[#596170] underline-offset-2 hover:text-[#141820] hover:underline disabled:opacity-60" onClick={startOver} disabled={busy !== null} data-auth-back>
            Use another email address
          </button>
        </div>
        <p className="text-xs leading-relaxed text-[#69717c]">Nothing in the inbox? Look in spam or promotions: the email comes from RenoFlip&apos;s sign-in service.</p>
      </form>
    );

  if (step === "unsupported")
    return (
      <div className="space-y-5" data-auth-form="sign-up" data-auth-step="unsupported">
        {heading("One more step", "Your account needs one more detail this form does not ask for. The plain sign-up form finishes it from here.")}
        <Link href={continueHref} className="flex h-12 w-full items-center justify-center rounded-[10px] bg-[#141820] text-[15px] font-bold text-white hover:bg-[#283744]" data-auth-plain-form>
          Open the plain sign-up form
        </Link>
        <button type="button" className="text-sm font-semibold text-[#596170] underline-offset-2 hover:text-[#141820] hover:underline" onClick={startOver} data-auth-back>
          Start again
        </button>
      </div>
    );

  return (
    <form onSubmit={guarded(create)} noValidate className="space-y-5" data-auth-form="sign-up" data-auth-step="start">
      {heading(title, subtitle)}
      <GoogleButton busy={busy === "google"} disabled={busy !== null} onClick={guarded(withGoogle)} />
      <Divider />
      <ErrorNote said={formError}>{offer}</ErrorNote>
      <div>
        <Field label="Email address" type="email" name="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false} placeholder="you@example.com" error={fieldError("email")} data-auth-email />
        {here?.field === "email" && offer && <p className="mt-1.5 text-sm">{offer}</p>}
      </div>
      <PasswordField label="Password" value={password} onChange={setPassword} autoComplete="new-password" hint={`At least ${PASSWORD_MIN} characters.`} error={fieldError("password")} />
      {/* The service's own "are you a robot" check, when it is switched on and wants to be seen (fields.tsx). */}
      <HumanCheck waiting={busy === "google" || busy === "create"} />
      <SubmitButton busy={busy === "create"} disabled={busy !== null} busyWords="Sending your code…">
        Create account
      </SubmitButton>
    </form>
  );
}
