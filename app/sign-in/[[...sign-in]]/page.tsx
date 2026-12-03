import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { AuthShell } from "@/components/app/auth-shell";
import { AuthGate } from "@/components/auth/auth-gate";
import { AuthPage } from "@/components/auth/auth-page";
import { SignInForm } from "@/components/auth/sign-in-form";
import { SsoCallback } from "@/components/auth/sso-callback";
import { arrival, arrivalWords } from "@/lib/auth/arrival";
import { SIGN_IN_WORDS } from "@/lib/auth/copy";
import { afterSignIn, returnTo, withReturn } from "@/lib/auth/return-to";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { NOT_FOR_SEARCH } from "@/lib/seo/site";

/** The address's own query, as it came (a link of the sign-in service's making is passed on whole). */
function asQuery(query: Record<string, string | string[] | undefined>): string {
  const out = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) out.append(name, v);
  return out.toString();
}

// Open to anyone, but not for search: one form, and as many addresses as there are places to come back to.
export const metadata = { title: "Sign in", robots: NOT_FOR_SEARCH };

/**
 * /sign-in                 RenoFlip's own sign-in form (2026-12-03: components/auth/sign-in-form.tsx)
 * /sign-in/sso-callback    back from Google, for what is left to finish (components/auth/sso-callback.tsx)
 * /sign-in/basic[/...]     the sign-in service's own form, kept as the way out for what RenoFlip's form does not do;
 *                          linked only from the form's own "not ours" states, never from a menu
 * anything else under it   an address of the service's form as it was before (a bookmark, an old email): to /sign-in
 * ?__clerk_ticket=…        a link the service itself made (an invitation, "sign in as this user" from its dashboard):
 *                          the service's own form takes it, so it goes to /sign-in/basic with everything it came with
 */
export default async function SignInPage({ params, searchParams }: { params: Promise<{ "sign-in"?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ userId }, path, query, h] = await Promise.all([auth(), params, searchParams, headers()]);
  // Where the visitor was going (a pasted link, say): "Create an account" keeps it, so a new visitor gets there too,
  // and the page says what opens after signing in. Both read the validated place only (lib/auth/return-to.ts).
  const to = returnTo(Array.isArray(query.redirect_url) ? query.redirect_url[0] : query.redirect_url, h.get("host"));
  const [step, ...rest] = path["sign-in"] ?? [];
  const words = arrivalWords(arrival(to), "sign-in", rentcastFromEnv() !== null);

  if (step === "sso-callback") {
    return (
      <AuthPage page="sign-in" arrival={null} swap={null}>
        <AuthGate title="Signing you in…" subtitle="Finishing with Google." fields={0}>
          <SsoCallback to={afterSignIn(to)} page="sign-in" />
        </AuthGate>
      </AuthPage>
    );
  }

  if (step === "basic") {
    // Someone already signed in has nothing to do here. Only on the form's own first address: a step under it is the
    // service's to finish.
    if (userId && rest.length === 0) redirect(afterSignIn(to));
    return (
      <AuthShell
        page="sign-in"
        base="/sign-in/basic"
        title={SIGN_IN_WORDS.title}
        subtitle={SIGN_IN_WORDS.subtitle}
        arrival={words}
        steps={null}
        swap={{ text: "New to RenoFlip?", href: withReturn("/sign-up", to), label: "Create an account" }}
      />
    );
  }

  // A link of the service's own making: its own form knows what to do with it.
  if (query.__clerk_ticket !== undefined) redirect(`/sign-in/basic?${asQuery(query)}`);
  // An address under /sign-in that is no step of RenoFlip's form: the form itself.
  if (step !== undefined) redirect(withReturn("/sign-in", to));
  // Someone already signed in: on to where they were going, before any of the page is sent.
  if (userId) redirect(afterSignIn(to));
  return (
    <AuthPage page="sign-in" arrival={words} swap={{ text: "New to RenoFlip?", href: withReturn("/sign-up", to), label: "Create an account" }}>
      <AuthGate title={SIGN_IN_WORDS.title} subtitle={SIGN_IN_WORDS.subtitle}>
        <SignInForm to={afterSignIn(to)} signUpHref={withReturn("/sign-up", to)} basicHref={withReturn("/sign-in", to).replace(/^\/sign-in/, "/sign-in/basic")} fromGoogle={query.google === "back"} title={SIGN_IN_WORDS.title} subtitle={SIGN_IN_WORDS.subtitle} />
      </AuthGate>
    </AuthPage>
  );
}
