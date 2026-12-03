"use client";

/**
 * RenoFlip's own sign-in form (2026-12-03; lib/auth/flow.ts says why and what the steps are). It talks to the sign-in
 * service itself, through Clerk's own sign-in object (`useSignIn`): no form of Clerk's is on the page.
 *
 * What it does:
 *   - Continue with Google (the service's redirect; someone with an account lands where they were going, anyone else
 *     comes back through /sign-in/sso-callback: components/auth/sso-callback.tsx);
 *   - the email address and the password;
 *   - a code by email in place of the password ("Email me a code instead"), for an account made with Google or with
 *     a password nobody remembers;
 *   - forgot the password: a code by email, then a new password;
 *   - a second check where the account has one, or the device is new to it: a code from an app, by text or by email.
 * Anything else the service might ask for is not done here: the page says so and offers the plain form
 * (/sign-in/basic), which is the service's own.
 *
 * Every answer of the service is read the same way (signInStep): signed in, another step, or not ours.
 *
 * What keeps it from getting stuck (the independent review of 2026-12-03): a call that throws instead of answering
 * still frees the form (`guarded`); a way in the account does not have is said before it is asked for (`offers`);
 * "signed in already on this browser" goes on to the app; an error is always shown somewhere (`placed`); Google
 * that never opened, or was left with the Back button, frees the form (google-watch.ts).
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSignIn } from "@clerk/nextjs";
import { CODE_LENGTH, PASSWORD_MIN, alreadySignedIn, emailProblem, maskedEmail, offers, passwordProblem, placed, sayError, secondCheckOf, signInStep, type CodeFrom, type SaidError, type SecondFactor, type SignInStep } from "@/lib/auth/flow";
import { CodeField, Divider, ErrorNote, Field, GoogleButton, LINK, PasswordField, Resend, SubmitButton } from "./fields";
import { GOOGLE_DID_NOT_OPEN, useGoogleWatch } from "./google-watch";

type Busy = null | "google" | "password" | "send" | "code" | "reset";

const own = (text: string, field: SaidError["field"]): SaidError => ({ text, field, offer: null, code: "" });

const SECOND_WORDS: Record<SecondFactor, { title: string; lead: (to: string) => string; label: string; from: CodeFrom; again: string }> = {
  totp: { title: "One more step", lead: () => "Type the 6-digit code from your authenticator app.", label: "Code from your app", from: "app", again: "Use the code from your app" },
  phone_code: { title: "One more step", lead: () => "We sent a 6-digit code by text to the phone number on your account.", label: "Code from the text", from: "text", again: "Use the code sent by text" },
  email_code: { title: "Check your email", lead: (to) => `This device is new to your account, so we sent a 6-digit code to ${to}.`, label: "Code from the email", from: "email", again: "Use the code sent by email" },
  backup_code: { title: "One more step", lead: () => "Type one of the backup codes you saved when you turned on two-step sign-in.", label: "Backup code", from: "backup", again: "Use a backup code" },
};

/** Google said no on the way back (cancelled there, or not allowed), as far as this try of the service shows it. */
function googleRefusal(signIn: ReturnType<typeof useSignIn>["signIn"]): SaidError | null {
  const first = signIn.firstFactorVerification;
  if (!first?.error || signIn.isTransferable || !(first.strategy ?? "").startsWith("oauth_")) return null;
  return sayError(first.error, "sign-in");
}

export function SignInForm({
  to,
  signUpHref,
  basicHref,
  fromGoogle = false,
  title,
  subtitle,
}: {
  /** Where to go once signed in: a place on this site, already checked (lib/auth/return-to.ts). */
  to: string;
  signUpHref: string;
  /** The service's own form, for what this one does not do. */
  basicHref: string;
  /** The person has just come back from Google (the callback page sent them here). */
  fromGoogle?: boolean;
  title: string;
  subtitle: string;
}) {
  const { signIn } = useSignIn();
  const router = useRouter();
  // Back from Google with something still to prove (a second check): the form opens on that step.
  const [step, setStep] = useState<SignInStep>(() => (signIn.status === "needs_second_factor" || signIn.status === "needs_client_trust" ? "second-factor" : "start"));
  const [factor, setFactor] = useState<SecondFactor | null>(() => (signIn.status === "needs_second_factor" || signIn.status === "needs_client_trust" ? secondCheckOf(signIn.status, signIn.supportedSecondFactors) : null));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  // Just back from Google with a refusal (the callback sends a sign-in it cannot finish here): the form opens saying
  // so. Only then: an old refusal the service still remembers is not news on a later visit.
  const [said, setSaid] = useState<SaidError | null>(() => (fromGoogle ? googleRefusal(signIn) : null));
  const [busy, setBusy] = useState<Busy>(null);
  /** Counted up with every code sent: "send it again" waits from the newest. */
  const [sent, setSent] = useState(0);

  const fail = (error: unknown, at?: Parameters<typeof sayError>[2]) => {
    const what = sayError(error, "sign-in", at);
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

  /** Signed in: on to where the person was going. */
  async function finish() {
    const { error } = await signIn.finalize({
      navigate: ({ decorateUrl }) => {
        const url = decorateUrl(to);
        if (url.startsWith("http")) window.location.href = url;
        else router.push(url);
      },
    });
    if (error) fail(error);
  }

  /** After any answer without an error: signed in, the next step, or not ours. */
  async function proceed() {
    const next = signInStep(signIn.status);
    if (next === "done") return finish();
    if (next === "second-factor") {
      const which = secondCheckOf(signIn.status, signIn.supportedSecondFactors);
      if (!which) {
        setBusy(null);
        return setStep("unsupported");
      }
      if (which === "email_code" || which === "phone_code") {
        const { error } = which === "email_code" ? await signIn.mfa.sendEmailCode() : await signIn.mfa.sendPhoneCode();
        if (error) return fail(error);
        setSent((n) => n + 1);
      }
      setFactor(which);
    }
    if (next === "email-code" && step !== "email-code") {
      // The service knows who it is and nothing has proved it yet: the code by email, which has to be sent first.
      const { error } = await signIn.emailCode.sendCode();
      if (error) return fail(error);
      setSent((n) => n + 1);
    }
    setCode("");
    setSaid(null);
    setBusy(null);
    setStep(next);
  }

  async function withGoogle() {
    setSaid(null);
    setBusy("google");
    // A try left unfinished on this browser (a code asked for and never typed) is put away first: only a clean one
    // goes to Google. Nothing is sent by this: the service's own note of the try is cleared on this page only.
    if (signIn.id) await signIn.reset();
    // Someone with an account lands on `to`; anyone else comes back through the callback, which finishes it.
    const { error } = await signIn.sso({ strategy: "oauth_google", redirectUrl: to, redirectCallbackUrl: `/sign-in/sso-callback?redirect_url=${encodeURIComponent(to)}` });
    if (error) return fail(error);
    watchGoogle();
  }

  async function withPassword(e: React.FormEvent) {
    e.preventDefault();
    const wrong = emailProblem(email);
    if (wrong) return setSaid(own(wrong, "email"));
    if (!password) return setSaid(own("Type your password.", "password"));
    setSaid(null);
    setBusy("password");
    const { error } = await signIn.password({ emailAddress: email.trim(), password });
    if (error) return fail(error);
    await proceed();
  }

  /** A code by email in place of the password. */
  async function sendEmailCode() {
    const wrong = emailProblem(email);
    if (wrong) return setSaid(own(wrong, "email"));
    setSaid(null);
    setBusy("send");
    const started = await signIn.create({ identifier: email.trim() });
    if (started.error) return fail(started.error);
    if (!offers(signIn.supportedFirstFactors, "email_code")) {
      setBusy(null);
      return setSaid(own("A code by email is not set up for this account. Sign in with its password, or with Google.", null));
    }
    const { error } = await signIn.emailCode.sendCode();
    if (error) return fail(error);
    setSent((n) => n + 1);
    setCode("");
    setBusy(null);
    setStep("email-code");
  }

  async function verifyEmailCode(e: React.FormEvent) {
    e.preventDefault();
    // The code was taken and only the last step failed (the connection dropped): the same code is not sent twice.
    if (signIn.status === "complete") return finishAgain("code");
    if (code.length < CODE_LENGTH) return setSaid(own(`Type the ${CODE_LENGTH}-digit code from the email.`, "code"));
    setSaid(null);
    setBusy("code");
    const { error } = await signIn.emailCode.verifyCode({ code });
    if (error) return fail(error, { codeFrom: "email" });
    await proceed();
  }

  function finishAgain(kind: "code" | "reset") {
    setSaid(null);
    setBusy(kind);
    return finish();
  }

  /** Forgot the password: a code by email, to choose a new one with. Also "send it again" on that step. */
  async function sendResetCode() {
    const wrong = emailProblem(email);
    if (wrong) return setSaid(own(email.trim() ? wrong : "Type your email address first, then press Forgot password.", "email"));
    setSaid(null);
    setBusy("send");
    const started = await signIn.create({ identifier: email.trim() });
    if (started.error) return fail(started.error);
    if (!offers(signIn.supportedFirstFactors, "reset_password_email_code")) {
      // An account made with Google: there is no password to reset. Said here, with the way in it does have.
      setBusy(null);
      return setSaid({ text: "This account has no password to reset: it signs in with Google, or with a code by email.", field: null, offer: offers(signIn.supportedFirstFactors, "email_code") ? "email-code" : null, code: "no_password" });
    }
    const { error } = await signIn.resetPasswordEmailCode.sendCode();
    if (error) return fail(error);
    setSent((n) => n + 1);
    setCode("");
    // A new code asked for on the step itself keeps the new password already typed.
    if (step !== "reset") setNewPassword("");
    setBusy(null);
    setStep("reset");
  }

  async function finishReset(e: React.FormEvent) {
    e.preventDefault();
    if (signIn.status === "complete") return finishAgain("reset");
    // The code is checked once: with it accepted and the new password refused (too short, a leaked one), only the password is sent again.
    const codeAccepted = signIn.status === "needs_new_password";
    if (!codeAccepted && code.length < CODE_LENGTH) return setSaid(own(`Type the ${CODE_LENGTH}-digit code from the email.`, "code"));
    const weak = passwordProblem(newPassword);
    if (weak) return setSaid(own(weak, "password"));
    setSaid(null);
    setBusy("reset");
    if (!codeAccepted) {
      const checked = await signIn.resetPasswordEmailCode.verifyCode({ code });
      if (checked.error) return fail(checked.error, { resetting: true, codeFrom: "email" });
    }
    const { error } = await signIn.resetPasswordEmailCode.submitPassword({ password: newPassword, signOutOfOtherSessions: true });
    if (error) return fail(error, { resetting: true });
    await proceed();
  }

  async function verifySecond(e: React.FormEvent) {
    e.preventDefault();
    if (!factor) return;
    if (signIn.status === "complete") return finishAgain("code");
    if (factor !== "backup_code" && code.length < CODE_LENGTH) return setSaid(own(`Type the ${CODE_LENGTH}-digit code.`, "code"));
    if (factor === "backup_code" && !code) return setSaid(own("Type a backup code.", "code"));
    setSaid(null);
    setBusy("code");
    const { error } = factor === "totp" ? await signIn.mfa.verifyTOTP({ code }) : factor === "phone_code" ? await signIn.mfa.verifyPhoneCode({ code }) : factor === "email_code" ? await signIn.mfa.verifyEmailCode({ code }) : await signIn.mfa.verifyBackupCode({ code });
    if (error) return fail(error, { codeFrom: SECOND_WORDS[factor].from });
    await proceed();
  }

  async function sendSecond(which: SecondFactor | null = factor) {
    if (which !== "email_code" && which !== "phone_code") return;
    setSaid(null);
    setBusy("send");
    const { error } = which === "email_code" ? await signIn.mfa.sendEmailCode() : await signIn.mfa.sendPhoneCode();
    if (error) return fail(error);
    setSent((n) => n + 1);
    setBusy(null);
  }

  // The form opened on the second check (back from Google): its code has not been sent yet, so it is sent now. Once.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (step === "second-factor") guarded(() => sendSecond())();
    // As the form opens, and never again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Back to the first screen, with the email kept: a new try, nothing of the last one left over. */
  function startOver() {
    setSaid(null);
    setCode("");
    setPassword("");
    setNewPassword("");
    setFactor(null);
    setStep("start");
    void signIn.reset();
  }

  const codeAccepted = signIn.status === "needs_new_password";
  // An error is shown where the person can see it: one that belongs under a field this step does not have is said
  // over the form instead (flow.ts, placed).
  const here = placed(said, step === "start" ? ["email", "password"] : step === "reset" ? (codeAccepted ? ["password"] : ["code", "password"]) : ["code"]);
  const fieldError = (field: SaidError["field"]) => (here && here.field === field ? here.text : null);
  const formError = here && here.field === null ? here : null;
  /** The way on that fits what went wrong: shown under a field's own error too. */
  const offer = here?.offer ? (
    here.offer === "sign-up" ? (
      <Link href={signUpHref} className={LINK} data-auth-offer="sign-up">
        Create an account
      </Link>
    ) : here.offer === "reset" ? (
      <button type="button" className={LINK} onClick={guarded(sendResetCode)} disabled={busy !== null} data-auth-offer="reset">
        Reset the password
      </button>
    ) : here.offer === "email-code" ? (
      <button type="button" className={LINK} onClick={guarded(sendEmailCode)} disabled={busy !== null} data-auth-offer="email-code">
        Email me a code instead
      </button>
    ) : here.offer === "plain-form" ? (
      <Link href={basicHref} className={LINK} data-auth-offer="plain-form">
        Use the plain sign-in form
      </Link>
    ) : here.offer === "new-code" && (step === "email-code" || step === "reset" || (step === "second-factor" && (factor === "email_code" || factor === "phone_code"))) ? (
      <button type="button" className={LINK} onClick={guarded(step === "email-code" ? sendEmailCode : step === "reset" ? sendResetCode : () => sendSecond())} disabled={busy !== null} data-auth-offer="new-code">
        Send a new code
      </button>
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
  const back = (
    <button type="button" className="text-sm font-semibold text-[#596170] underline-offset-2 hover:text-[#141820] hover:underline disabled:opacity-60" onClick={startOver} disabled={busy !== null} data-auth-back>
      Use another way to sign in
    </button>
  );

  if (step === "email-code")
    return (
      <form onSubmit={guarded(verifyEmailCode)} noValidate className="space-y-5" data-auth-form="sign-in" data-auth-step="email-code">
        {heading("Check your email", `We sent a 6-digit code to ${maskedEmail(email || signIn.identifier || "your email address")}. Type it here to sign in.`)}
        <ErrorNote said={formError}>{offer}</ErrorNote>
        <CodeField label="Code from the email" value={code} onChange={setCode} error={fieldError("code")} />
        {here?.field === "code" && offer && <p className="text-sm">{offer}</p>}
        <SubmitButton busy={busy === "code"} disabled={busy !== null} busyWords="Signing in…">
          Sign in
        </SubmitButton>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
          <Resend key={sent} onResend={guarded(sendEmailCode)} busy={busy === "send"} disabled={busy !== null} />
          {back}
        </div>
      </form>
    );

  if (step === "reset")
    return (
      <form onSubmit={guarded(finishReset)} noValidate className="space-y-5" data-auth-form="sign-in" data-auth-step="reset" data-auth-code-accepted={codeAccepted ? "" : undefined}>
        {heading("Choose a new password", codeAccepted ? "The code was right. Now choose your new password." : `We sent a 6-digit code to ${maskedEmail(email)}. Type it with your new password.`)}
        <ErrorNote said={formError}>{offer}</ErrorNote>
        {/* For a password manager: whose password this is. Not shown; the address was typed on the first screen. */}
        <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
        {!codeAccepted && (
          <div>
            <CodeField label="Code from the email" value={code} onChange={setCode} error={fieldError("code")} />
            {here?.field === "code" && offer && <p className="mt-1.5 text-sm">{offer}</p>}
          </div>
        )}
        <PasswordField label="New password" value={newPassword} onChange={setNewPassword} autoComplete="new-password" name="new-password" hint={`At least ${PASSWORD_MIN} characters.`} error={fieldError("password")} />
        <SubmitButton busy={busy === "reset"} disabled={busy !== null} busyWords="Saving…">
          Save and sign in
        </SubmitButton>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
          {!codeAccepted ? <Resend key={sent} onResend={guarded(sendResetCode)} busy={busy === "send"} disabled={busy !== null} /> : <span />}
          {back}
        </div>
      </form>
    );

  if (step === "second-factor" && factor) {
    const words = SECOND_WORDS[factor];
    const has = (signIn.supportedSecondFactors ?? []).map((f) => f.strategy);
    // The account's own check (an app, a text, an email) and its backup codes: each view offers the other.
    const main = secondCheckOf(signIn.status, (signIn.supportedSecondFactors ?? []).filter((f) => f.strategy !== "backup_code"));
    const other: SecondFactor | null = factor === "backup_code" ? (main !== "backup_code" ? main : null) : has.includes("backup_code") ? "backup_code" : null;
    return (
      <form onSubmit={guarded(verifySecond)} noValidate className="space-y-5" data-auth-form="sign-in" data-auth-step="second-factor" data-auth-factor={factor}>
        {heading(words.title, words.lead(maskedEmail(email || signIn.identifier || "your email address")))}
        <ErrorNote said={formError}>{offer}</ErrorNote>
        <div>
          {factor === "backup_code" ? (
            <Field label={words.label} value={code} onChange={(e) => setCode(e.target.value.trim())} autoComplete="off" autoFocus error={fieldError("code")} data-auth-backup-code />
          ) : (
            <CodeField label={words.label} value={code} onChange={setCode} error={fieldError("code")} />
          )}
          {here?.field === "code" && offer && <p className="mt-1.5 text-sm">{offer}</p>}
        </div>
        <SubmitButton busy={busy === "code"} disabled={busy !== null} busyWords="Signing in…">
          Sign in
        </SubmitButton>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
          {factor === "email_code" || factor === "phone_code" ? <Resend key={sent} onResend={guarded(() => sendSecond())} busy={busy === "send"} disabled={busy !== null} /> : <span />}
          {back}
        </div>
        {other && (
          <p className="text-sm">
            <button type="button" className={`${LINK} disabled:opacity-60`} onClick={() => (setFactor(other), setCode(""), setSaid(null))} disabled={busy !== null} data-auth-use-backup={other === "backup_code" ? "" : undefined} data-auth-use-main={other === "backup_code" ? undefined : ""}>
              {SECOND_WORDS[other].again}
            </button>
          </p>
        )}
      </form>
    );
  }

  if (step === "unsupported" || step === "second-factor")
    return (
      <div className="space-y-5" data-auth-form="sign-in" data-auth-step="unsupported">
        {heading("One more step", "Your account needs a check this form does not do yet. The plain sign-in form finishes it.")}
        <Link href={basicHref} className="flex h-12 w-full items-center justify-center rounded-[10px] bg-[#141820] text-[15px] font-bold text-white hover:bg-[#283744]" data-auth-plain-form>
          Open the plain sign-in form
        </Link>
        {back}
      </div>
    );

  return (
    <form onSubmit={guarded(withPassword)} noValidate className="space-y-5" data-auth-form="sign-in" data-auth-step="start">
      {heading(title, subtitle)}
      <GoogleButton busy={busy === "google"} disabled={busy !== null} onClick={guarded(withGoogle)} />
      <Divider />
      <ErrorNote said={formError}>{offer}</ErrorNote>
      <div>
        <Field label="Email address" type="email" name="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} placeholder="you@example.com" error={fieldError("email")} data-auth-email />
        {here?.field === "email" && offer && <p className="mt-1.5 text-sm">{offer}</p>}
      </div>
      <div>
        <PasswordField
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          error={fieldError("password")}
          aside={
            <button type="button" className="text-[13px] font-semibold text-[#b9411d] underline-offset-2 hover:underline disabled:opacity-60" onClick={guarded(sendResetCode)} disabled={busy !== null} data-auth-forgot>
              Forgot password?
            </button>
          }
        />
        {here?.field === "password" && offer && <p className="mt-1.5 text-sm">{offer}</p>}
      </div>
      <SubmitButton busy={busy === "password"} disabled={busy !== null} busyWords="Signing in…">
        Sign in
      </SubmitButton>
      <p className="text-center text-sm text-[#596170]">
        <button type="button" className="font-semibold text-[#3d4452] underline decoration-[#c3c9c4] underline-offset-2 hover:text-[#141820] disabled:opacity-60" onClick={guarded(sendEmailCode)} disabled={busy !== null} data-auth-email-code>
          {busy === "send" ? "Sending a code…" : "Email me a code instead"}
        </button>
      </p>
    </form>
  );
}
