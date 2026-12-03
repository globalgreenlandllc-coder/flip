import { test } from "node:test";
import assert from "node:assert/strict";
import { ClerkAPIResponseError, ClerkRuntimeError } from "@clerk/shared/error";
import { CODE_LENGTH, PASSWORD_MIN, alreadySignedIn, codeDigits, emailProblem, maskedEmail, offers, passwordProblem, placed, sayError, secondCheckOf, secondFactorOf, signInStep, signUpStep } from "./flow.ts";

test("flow: an email address is checked only as far as a form can tell, and what is wrong is said in words", () => {
  for (const good of ["you@example.com", "  you@example.com  ", "first.last+tag@sub.example.co"]) assert.equal(emailProblem(good), null);
  assert.equal(emailProblem(""), "Type your email address.");
  assert.equal(emailProblem("   "), "Type your email address.");
  for (const bad of ["you", "you@", "@example.com", "you@example", "you @example.com", "you@exa mple.com", `${"x".repeat(250)}@a.io`]) assert.equal(emailProblem(bad), "That does not look like an email address. Check it and try again.");
});

test("flow: a new password is long enough or the form says how long; the rest is the service's to say", () => {
  assert.equal(PASSWORD_MIN, 8);
  assert.equal(passwordProblem(""), "Choose a password.");
  assert.equal(passwordProblem("1234567"), "Use at least 8 characters.");
  assert.equal(passwordProblem("12345678"), null);
  assert.equal(passwordProblem("short-for-fifteen", 15), null);
  assert.equal(passwordProblem("fourteen-chars", 15), "Use at least 15 characters.");
});

test("flow: a code is its digits, six at most, however it was typed or pasted", () => {
  assert.equal(CODE_LENGTH, 6);
  assert.deepEqual([codeDigits("424242"), codeDigits("424 242"), codeDigits("424-242 "), codeDigits("code: 4242429"), codeDigits("abc")], ["424242", "424242", "424242", "424242", ""]);
});

test("flow: every answer of the service puts the sign-in form on one step: signed in, another step, or not ours", () => {
  assert.equal(signInStep("complete"), "done");
  assert.equal(signInStep("needs_second_factor"), "second-factor");
  assert.equal(signInStep("needs_client_trust"), "second-factor");
  assert.equal(signInStep("needs_new_password"), "reset");
  assert.equal(signInStep("needs_first_factor"), "email-code");
  // What this form does not do is never guessed at: the plain form takes over.
  for (const other of ["needs_protect_check", "needs_identifier", "something_new", "", null, undefined]) assert.equal(signInStep(other), "unsupported");
});

test("flow: the second check is the one the account has: an app first, then a text, an email, a backup code; none it can do is none", () => {
  const f = (...names: string[]) => names.map((strategy) => ({ strategy }));
  assert.equal(secondFactorOf(f("backup_code", "phone_code", "totp")), "totp");
  assert.equal(secondFactorOf(f("backup_code", "phone_code")), "phone_code");
  assert.equal(secondFactorOf(f("email_code")), "email_code");
  assert.equal(secondFactorOf(f("backup_code")), "backup_code");
  assert.equal(secondFactorOf(f("email_link", "passkey")), null);
  assert.equal(secondFactorOf([]), null);
  assert.equal(secondFactorOf(null), null);
});

test("flow: a device new to the account is checked by email where the service offers it; an account's own second check by what it has", () => {
  const f = (...names: string[]) => names.map((strategy) => ({ strategy }));
  // The same rule as the form opens (back from Google) and after every answer.
  assert.equal(secondCheckOf("needs_client_trust", f("totp", "email_code")), "email_code");
  assert.equal(secondCheckOf("needs_client_trust", f("totp", "phone_code")), "totp");
  assert.equal(secondCheckOf("needs_second_factor", f("totp", "email_code")), "totp");
  assert.equal(secondCheckOf("needs_second_factor", f("phone_code", "backup_code")), "phone_code");
  assert.equal(secondCheckOf("needs_second_factor", []), null);
});

test("flow: a way in is asked of the service only where the account has it; an unknown list is left to the service", () => {
  const f = (...names: string[]) => names.map((strategy) => ({ strategy }));
  // An account made with Google has no password to reset.
  assert.equal(offers(f("oauth_google", "email_code"), "reset_password_email_code"), false);
  assert.equal(offers(f("password", "email_code", "reset_password_email_code"), "reset_password_email_code"), true);
  assert.equal(offers(f("password"), "email_code"), false);
  for (const unknown of [[], null, undefined]) assert.equal(offers(unknown, "email_code"), true);
});

test("flow: an error under a field the step does not show is said over the form, not nowhere", () => {
  const taken = sayError({ code: "form_identifier_exists" }, "sign-up");
  assert.equal(taken.field, "email");
  // The sign-up's code step shows only the code: the sentence moves over the form, with its way on.
  assert.deepEqual(placed(taken, ["code"]), { ...taken, field: null });
  assert.equal(placed(taken, ["email", "password"]), taken);
  const formWide = sayError({ code: "too_many_requests" }, "sign-in");
  assert.equal(placed(formWide, ["code"]), formWide);
  assert.equal(placed(null, ["code"]), null);
});

test("flow: a sign-up goes on to the email's code, or is done; anything else the service asks for is not this form's", () => {
  assert.equal(signUpStep({ status: "complete", unverifiedFields: [], missingFields: [] }), "done");
  assert.equal(signUpStep({ status: "missing_requirements", unverifiedFields: ["email_address"], missingFields: [] }), "verify-email");
  // The service still set to want a phone number, or a field more: the plain form finishes it.
  assert.equal(signUpStep({ status: "missing_requirements", unverifiedFields: ["email_address"], missingFields: ["phone_number"] }), "unsupported");
  assert.equal(signUpStep({ status: "missing_requirements", unverifiedFields: ["email_address", "phone_number"], missingFields: [] }), "unsupported");
  assert.equal(signUpStep({ status: "missing_requirements", unverifiedFields: [], missingFields: [] }), "unsupported");
  assert.equal(signUpStep({ status: "abandoned" }), "unsupported");
  assert.equal(signUpStep({ status: null }), "unsupported");
});

test("flow: what went wrong is said in RenoFlip's words, under the field it belongs to, with the way on that fits it", () => {
  const said = (code: string, flow: "sign-in" | "sign-up" = "sign-in", more: Record<string, unknown> = {}) => {
    const s = sayError({ code, message: "the service's own words", ...more }, flow);
    return [s.text, s.field, s.offer];
  };
  assert.deepEqual(said("form_password_incorrect"), ["That password is not right. Try again, or reset it.", "password", "reset"]);
  assert.deepEqual(said("form_identifier_not_found"), ["There is no RenoFlip account with this email address.", "email", "sign-up"]);
  assert.deepEqual(said("form_identifier_exists", "sign-up"), ["This email address already has a RenoFlip account.", "email", "sign-in"]);
  assert.deepEqual(said("strategy_for_user_invalid"), ["This account has no password: it was made with Google or signs in with a code.", "password", "email-code"]);
  assert.deepEqual(said("form_code_incorrect"), ["That code is not right. Check the newest email and type it again.", "code", null]);
  assert.deepEqual(said("verification_expired"), ["That code has expired. Ask for a new one.", "code", "new-code"]);
  assert.deepEqual(said("form_password_pwned", "sign-up"), ["This password has appeared in a data leak elsewhere. Choose a different one.", "password", null]);
  assert.deepEqual(said("form_password_pwned", "sign-in"), ["This password has appeared in a data leak, so it cannot be used any more. Reset it to sign in.", "password", "reset"]);
  assert.deepEqual(said("form_password_compromised", "sign-in"), ["This password has appeared in a data leak, so it cannot be used any more. Reset it to sign in.", "password", "reset"]);
  // How long to wait is said where the service says it (it does on "too many tries").
  assert.deepEqual(said("too_many_requests", "sign-in", { retryAfter: 45 }), ["Too many tries. Wait 45 seconds and try again.", null, null]);
  assert.deepEqual(said("too_many_requests"), ["Too many tries. Wait a few minutes and try again.", null, null]);
  assert.deepEqual(said("signup_rate_limit_exceeded", "sign-up"), ["Too many tries. Wait a few minutes and try again.", null, null]);
  // A locked account: the service gives no number of seconds, and a reset does not lift the lock, so none is offered.
  assert.deepEqual(said("user_locked"), ["Too many wrong tries, so this account is locked for now. Wait a few minutes and try again.", null, null]);
  // A way in the account does not have.
  assert.deepEqual(said("factor_not_found"), ["That way of signing in is not set up for this account. Try another one.", null, null]);
  for (const shut of ["user_banned", "user_deactivated", "not_allowed_access"]) assert.deepEqual(said(shut), ["This account cannot sign in right now. Write to info@renoflip.app.", null, null]);
  assert.deepEqual(said("not_allowed_to_sign_up", "sign-up"), ["RenoFlip is not taking new accounts with this address right now. Write to info@renoflip.app.", null, null]);
});

test("flow: the same code reads by what the form is in the middle of: a new password being chosen, and where the code came from", () => {
  const at = (code: string, where: Parameters<typeof sayError>[2]) => {
    const s = sayError({ code }, "sign-in", where);
    return [s.text, s.field, s.offer];
  };
  // Someone already resetting is not told to reset.
  assert.deepEqual(at("form_password_pwned", { resetting: true }), ["This password has appeared in a data leak elsewhere. Choose a different one.", "password", null]);
  // A wrong code names where the right one is.
  assert.deepEqual(at("form_code_incorrect", { codeFrom: "email" }), ["That code is not right. Check the newest email and type it again.", "code", null]);
  assert.deepEqual(at("form_code_incorrect", { codeFrom: "text" }), ["That code is not right. Check the newest text and type it again.", "code", null]);
  assert.deepEqual(at("form_code_incorrect", { codeFrom: "app" }), ["That code is not right. Type the one your app shows now.", "code", null]);
  assert.deepEqual(at("form_code_incorrect", { codeFrom: "backup" }), ["That backup code is not right. Each one works once.", "code", null]);
});

test("flow: signed in already on this browser is not an error to read: the forms go on to the app", () => {
  for (const code of ["session_exists", "identifier_already_signed_in"]) {
    assert.equal(alreadySignedIn(code), true);
    assert.equal(sayError({ code }, "sign-in").text, "You are already signed in on this browser.");
  }
  for (const other of ["form_identifier_exists", "form_password_incorrect", ""]) assert.equal(alreadySignedIn(other), false);
});

test("flow: the service's own error objects are read as they really come", () => {
  // An answer of the service's API: the code and the sentences sit in its list of errors.
  const api = new ClerkAPIResponseError("Unprocessable Entity", { data: [{ code: "form_password_incorrect", message: "Password is incorrect", long_message: "Password is incorrect. Try again, or use another method.", meta: { param_name: "password" } }], status: 422 });
  assert.deepEqual([sayError(api, "sign-in").text, sayError(api, "sign-in").field, sayError(api, "sign-in").code], ["That password is not right. Try again, or reset it.", "password", "form_password_incorrect"]);
  // Too many tries: the wait is on the answer itself.
  const slow = new ClerkAPIResponseError("Too Many Requests", { data: [{ code: "too_many_requests", message: "Too many requests", long_message: "Too many requests. Please try again in a bit." }], status: 429, retryAfter: 30 });
  assert.equal(sayError(slow, "sign-in").text, "Too many tries. Wait 30 seconds and try again.");
  // An error made in the browser (no factor to use): its sentence carries the service's name, so it is never shown.
  const local = new ClerkRuntimeError("Reset password email code factor not found", { code: "factor_not_found" });
  assert.equal(sayError(local, "sign-in").text, "That way of signing in is not set up for this account. Try another one.");
  const odd = new ClerkRuntimeError("Something only its makers can read", { code: "something_internal" });
  assert.equal(sayError(odd, "sign-in").text, "That did not work. Try again in a moment.");
});

test("flow: the service's answer is read whatever shape it comes in, and its name or a code never reaches the page", () => {
  // An answer holding several errors: the first one's code.
  assert.equal(sayError({ code: "api_response_error", message: "outer", errors: [{ code: "form_password_incorrect", message: "inner" }] }, "sign-in").code, "form_password_incorrect");
  // A code about what was typed that RenoFlip has no words for: the service's own sentence, which is about the typing.
  assert.equal(sayError({ code: "form_password_size_in_bytes_exceeded", message: "short", longMessage: "Passwords must be 72 characters or less." }, "sign-up").text, "Passwords must be 72 characters or less.");
  assert.equal(sayError({ code: "form_username_invalid_length", message: "Username must be between 4 and 64 characters long." }, "sign-up").text, "Username must be between 4 and 64 characters long.");
  // Anything else it says is not for a person: never its internal sentences, its name, a wall of text, or nothing.
  for (const internal of ["Resource not found", "Internal Server Error", "Cannot finalize sign-in without a created session."]) assert.equal(sayError({ code: "something_new", message: internal }, "sign-in").text, "That did not work. Try again in a moment.");
  assert.equal(sayError({ code: "form_something_new", message: "Clerk: instance misconfigured (see dashboard)" }, "sign-in").text, "That did not work. Try again in a moment.");
  assert.equal(sayError({ code: "form_something_new", message: "x".repeat(300) }, "sign-in").text, "That did not work. Try again in a moment.");
  for (const junk of [null, undefined, "boom", 7, {}, new Error(""), new Error("Failed to reach the server")]) assert.equal(sayError(junk, "sign-up").text, "That did not work. Try again in a moment.");
  // The code is kept for the page's own attribute only.
  assert.equal(sayError({ code: "form_code_incorrect" }, "sign-in").code, "form_code_incorrect");
});

test("flow: an email address is shown with its middle put away", () => {
  assert.deepEqual([maskedEmail("new.person@example.com"), maskedEmail("jo@x.io"), maskedEmail("a@x.io"), maskedEmail(" you@example.com ")], ["ne•••@example.com", "j•••@x.io", "a•••@x.io", "yo•••@example.com"]);
  assert.equal(maskedEmail("not an email"), "not an email");
});
