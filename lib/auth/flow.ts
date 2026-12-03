/**
 * RenoFlip's own sign-in and sign-up forms (2026-12-03, the owner: "the clerk signs is no good, we need to do the
 * custom ones"), the part of them that is not a screen: what a step is, what comes after an answer of the sign-in
 * service, what a field may hold, and what went wrong said in RenoFlip's words.
 *
 * The forms (components/auth/) talk to the sign-in service themselves (Clerk's own objects, `useSignIn` and
 * `useSignUp`): there is no Clerk form on the page, so none of its look and none of its badge. The service still
 * keeps the accounts, checks the passwords and sends the codes; nothing of that is done here.
 *
 * What a person may sign up with is the owner's choice of 2026-12-03: Google, or an email address and a password,
 * with a code sent to the address. No phone number.
 *
 * Pure: no React, no network.
 */

/** The shortest password the sign-in service takes, as it is set there (Clerk: password, minimum length). */
export const PASSWORD_MIN = 8;
/** A code the service emails or texts: six digits. */
export const CODE_LENGTH = 6;
/** How long before another code can be asked for, in seconds: the first one needs time to arrive. */
export const RESEND_AFTER_S = 30;

/** An email address as far as a form can tell: something, an @, a dot after it, no spaces. The service decides the rest. */
export function emailProblem(raw: string): string | null {
  const email = raw.trim();
  if (!email) return "Type your email address.";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return "That does not look like an email address. Check it and try again.";
  return null;
}

/** A new password as far as a form can tell: long enough. Whether it is a known leaked one is the service's to say. */
export function passwordProblem(password: string, min: number = PASSWORD_MIN): string | null {
  if (!password) return "Choose a password.";
  if (password.length < min) return `Use at least ${min} characters.`;
  return null;
}

/** The digits of what was typed or pasted as a code ("424 242", "424-242"), six at most. */
export function codeDigits(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, CODE_LENGTH);
}

/** The steps the sign-in form can stand on. */
export type SignInStep =
  /** The first screen: Google, or the email and the password. */
  | "start"
  /** A code was emailed to sign in with, in place of the password. */
  | "email-code"
  /** A second check after the password: a code by text, by email (a device not seen before), from an app, or a backup code. */
  | "second-factor"
  /** Forgot the password: a code was emailed; with it, a new password is chosen. */
  | "reset"
  /** The service asks for something this form does not do: the person is sent to the plain form. */
  | "unsupported"
  /** Signed in. */
  | "done";

/** A second check the form can do, and how its code is asked for. */
export type SecondFactor = "phone_code" | "email_code" | "totp" | "backup_code";

/**
 * Which second check to use, from the ones the service offers for this account: an authenticator app first (nothing
 * has to be sent), then a text, then an email, then a backup code. Null: none this form can do.
 */
export function secondFactorOf(supported: readonly { strategy: string }[] | null | undefined): SecondFactor | null {
  const have = new Set((supported ?? []).map((f) => f.strategy));
  for (const s of ["totp", "phone_code", "email_code", "backup_code"] as const) if (have.has(s)) return s;
  return null;
}

/**
 * The second check for this answer of the service: a device new to the account is checked by a code to its email
 * address where the service offers that; an account's own second check by what it has turned on. One rule for the
 * form as it opens (back from Google with a check still to do) and for every answer after that.
 */
export function secondCheckOf(status: string | null | undefined, supported: readonly { strategy: string }[] | null | undefined): SecondFactor | null {
  if (status === "needs_client_trust" && (supported ?? []).some((f) => f.strategy === "email_code")) return "email_code";
  return secondFactorOf(supported);
}

/** Whether the service offers this way of proving who is signing in, for the account just named. Unknown (no list) counts as offered: the service then says so itself. */
export function offers(supported: readonly { strategy: string }[] | null | undefined, strategy: string): boolean {
  const list = supported ?? [];
  return list.length === 0 || list.some((f) => f.strategy === strategy);
}

/**
 * Where the sign-in form goes on an answer of the service, by its status alone:
 *   complete               signed in
 *   needs_second_factor    a second check the account has turned on
 *   needs_client_trust     a device the service has not seen for this account: a code by email
 *   needs_new_password     the reset's code was right: the new password is next (the reset step asks for both)
 *   needs_first_factor     the identity is known and nothing proved it yet: the code by email
 *   anything else          not something this form does
 */
export function signInStep(status: string | null | undefined): SignInStep {
  switch (status) {
    case "complete":
      return "done";
    case "needs_second_factor":
    case "needs_client_trust":
      return "second-factor";
    case "needs_new_password":
      return "reset";
    case "needs_first_factor":
      return "email-code";
    default:
      return "unsupported";
  }
}

/** The steps the sign-up form can stand on. */
export type SignUpStep = "start" | "verify-email" | "unsupported" | "done";

/**
 * Where the sign-up form goes on an answer of the service: done; a code to the email address still to be typed; or
 * something asked that this form does not ask for (a phone number, say, while the service is still set to want one):
 * then the plain form takes over, and the page says so.
 */
export function signUpStep(s: { status: string | null | undefined; unverifiedFields?: readonly string[] | null; missingFields?: readonly string[] | null }): SignUpStep {
  if (s.status === "complete") return "done";
  if (s.status !== "missing_requirements") return "unsupported";
  const missing = s.missingFields ?? [];
  const unverified = s.unverifiedFields ?? [];
  if (missing.length > 0) return "unsupported";
  if (unverified.length === 1 && unverified[0] === "email_address") return "verify-email";
  return "unsupported";
}

/** What the form can offer beside an error: the way on that fits it. */
export type ErrorOffer = "sign-in" | "sign-up" | "email-code" | "reset" | "google" | "new-code" | "plain-form";

export interface SaidError {
  /** The sentence shown. */
  text: string;
  /** The field it belongs under, when it is one field's. */
  field: "email" | "password" | "code" | null;
  /** A way on that fits it, offered beside the sentence. */
  offer: ErrorOffer | null;
  /** The service's own code, for the page's attribute (nothing a person reads). */
  code: string;
}

interface ErrorLike {
  code?: unknown;
  message?: unknown;
  longMessage?: unknown;
  errors?: unknown;
  retryAfter?: unknown;
}

/** The first error the service named, whatever shape it came in (one error, or an answer holding several). */
function firstError(error: unknown): { code: string; message: string; retryAfter: number | null } {
  const e = (error && typeof error === "object" ? error : {}) as ErrorLike;
  const inner = Array.isArray(e.errors) && e.errors.length > 0 && e.errors[0] && typeof e.errors[0] === "object" ? (e.errors[0] as ErrorLike) : null;
  const code = typeof inner?.code === "string" ? inner.code : typeof e.code === "string" ? e.code : "";
  const text = [inner?.longMessage, inner?.message, e.longMessage, e.message].find((m): m is string => typeof m === "string" && m.trim().length > 0) ?? "";
  const retryAfter = typeof e.retryAfter === "number" && Number.isFinite(e.retryAfter) && e.retryAfter > 0 ? Math.ceil(e.retryAfter) : null;
  return { code, message: text.trim(), retryAfter };
}

/** Where the code being typed came from: the sentence about a wrong one names it. */
export type CodeFrom = "email" | "text" | "app" | "backup";

const WRONG_CODE: Record<CodeFrom, string> = {
  email: "That code is not right. Check the newest email and type it again.",
  text: "That code is not right. Check the newest text and type it again.",
  app: "That code is not right. Type the one your app shows now.",
  backup: "That backup code is not right. Each one works once.",
};

/** The codes that mean "this browser is signed in already": nothing to say, the form goes on to the app. */
export function alreadySignedIn(code: string): boolean {
  return code === "session_exists" || code === "identifier_already_signed_in";
}

/**
 * An error shown where the person can see it: one that belongs under a field the step on screen does not have (the
 * email address, on the step that asks only for a code) is said over the form instead of nowhere.
 */
export function placed(said: SaidError | null, shown: readonly NonNullable<SaidError["field"]>[]): SaidError | null {
  if (!said || said.field === null || shown.includes(said.field)) return said;
  return { ...said, field: null };
}

const waitWords = (seconds: number | null) => (seconds === null ? "a few minutes" : seconds < 90 ? `${seconds} second${seconds === 1 ? "" : "s"}` : `${Math.ceil(seconds / 60)} minutes`);

/**
 * What went wrong, said for the person: by the service's own code where RenoFlip knows it; for a code about what was
 * typed (`form_…`) the service's own sentence; else a plain one. `flow`: which form asks (the same code reads
 * differently on each). `at`: what the form is in the middle of, where that changes the sentence: choosing a new
 * password (`resetting`), and where the code being typed came from. Nothing of the service's name, and never a code,
 * a trace or one of its internal sentences on the page.
 */
export function sayError(error: unknown, flow: "sign-in" | "sign-up", at: { resetting?: boolean; codeFrom?: CodeFrom } = {}): SaidError {
  const { code, message, retryAfter } = firstError(error);
  const said = (text: string, field: SaidError["field"] = null, offer: ErrorOffer | null = null): SaidError => ({ text, field, offer, code });
  switch (code) {
    // Who is signing in.
    case "form_identifier_not_found":
    case "invitation_account_not_exists":
      return said("There is no RenoFlip account with this email address.", "email", "sign-up");
    case "form_identifier_exists":
    case "form_identifier_exists__email_address":
      return said("This email address already has a RenoFlip account.", "email", "sign-in");
    case "form_param_format_invalid":
    case "form_param_format_invalid__email_address":
    case "form_param_nil":
    case "form_param_missing":
      return said(message || "Check what you typed and try again.", flow === "sign-up" || /email/i.test(message) ? "email" : null);
    // The password.
    case "form_password_incorrect":
      return said("That password is not right. Try again, or reset it.", "password", "reset");
    case "strategy_for_user_invalid":
    case "form_password_or_identifier_incorrect":
      return code === "strategy_for_user_invalid"
        ? said("This account has no password: it was made with Google or signs in with a code.", "password", "email-code")
        : said("That email address or password is not right.", "password", "reset");
    case "factor_not_found":
      // A way in the account does not have (a code by email switched off, a password to reset that was never set).
      return said("That way of signing in is not set up for this account. Try another one.");
    case "form_password_pwned":
    case "form_password_pwned__sign_in":
    case "form_password_compromised":
      // Someone choosing a password (a new account, or the reset's new one) picks another; someone signing in with
      // one that leaked since has to reset it.
      return flow === "sign-up" || at.resetting
        ? said("This password has appeared in a data leak elsewhere. Choose a different one.", "password")
        : said("This password has appeared in a data leak, so it cannot be used any more. Reset it to sign in.", "password", "reset");
    case "form_password_length_too_short":
    case "form_password_not_strong_enough":
    case "form_password_size_in_bytes_exceeded":
    case "form_password_validation_failed":
      return said(message || `Use at least ${PASSWORD_MIN} characters.`, "password");
    // A code.
    case "form_code_incorrect":
      return said(WRONG_CODE[at.codeFrom ?? "email"], "code");
    case "verification_expired":
      return said("That code has expired. Ask for a new one.", "code", "new-code");
    case "verification_failed":
      return said("Too many wrong codes. Ask for a new one.", "code", "new-code");
    case "verification_already_verified":
      return said("That is already confirmed. Try signing in.", null, "sign-in");
    // Held back.
    case "too_many_requests":
    case "rate_limit_exceeded":
    case "signup_rate_limit_exceeded":
      return said(`Too many tries. Wait ${waitWords(retryAfter)} and try again.`);
    case "user_locked":
      // The lock is the account's, whatever the way in: a reset does not lift it, so none is offered.
      return said(`Too many wrong tries, so this account is locked for now. Wait ${waitWords(retryAfter)} and try again.`);
    case "user_banned":
    case "user_deactivated":
    case "not_allowed_access":
    case "not_allowed_to_sign_up":
    case "device_blocked":
    case "action_blocked":
    case "sign_up_restricted":
    case "sign_up_mode_restricted":
    case "sign_up_restricted_waitlist":
      return said(flow === "sign-up" ? "RenoFlip is not taking new accounts with this address right now. Write to info@renoflip.app." : "This account cannot sign in right now. Write to info@renoflip.app.");
    case "session_exists":
    case "identifier_already_signed_in":
      // The forms do not show this: they go on to the app (alreadySignedIn).
      return said("You are already signed in on this browser.", null, null);
    case "captcha_invalid":
    case "captcha_unavailable":
    case "captcha_missing_token":
      return said("The check that you are not a robot did not go through. Turn off ad blockers for this page, load it again and try once more.", null, "plain-form");
    case "external_account_not_found":
      return said("There is no RenoFlip account for this Google account yet.", null, "sign-up");
    case "external_account_exists":
      return said("This Google account already has a RenoFlip account.", null, "sign-in");
    case "oauth_access_denied":
      return said("Google sign-in was cancelled. Try again, or use your email address.");
    case "network_error":
    case "clerk_offline":
      return said("RenoFlip could not be reached. Check your connection and try again.");
    default:
      // A code about what was typed that RenoFlip has no words for: the service's own sentence, which is about the
      // typing ("Passwords must be 72 characters or less"). Anything else it says ("Resource not found", an internal
      // error) is not for a person: a plain line. Never its name.
      return said(code.startsWith("form_") && message && message.length <= 240 && !/clerk/i.test(message) ? message : "That did not work. Try again in a moment.");
  }
}

/** An email address with its middle put away, for "we sent a code to …": j•••@gmail.com. */
export function maskedEmail(raw: string): string {
  const email = raw.trim();
  const at = email.lastIndexOf("@");
  if (at < 1) return email;
  const name = email.slice(0, at);
  return `${name.slice(0, name.length <= 2 ? 1 : 2)}•••${email.slice(at)}`;
}
