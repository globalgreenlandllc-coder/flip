import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { AuthShell } from "@/components/app/auth-shell";
import { AuthGate } from "@/components/auth/auth-gate";
import { AuthPage } from "@/components/auth/auth-page";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { SsoCallback } from "@/components/auth/sso-callback";
import { arrival, arrivalWords } from "@/lib/auth/arrival";
import { signUpSteps, signUpWords } from "@/lib/auth/copy";
import { afterSignIn, returnTo, withReturn } from "@/lib/auth/return-to";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { planSettings } from "@/lib/plans/store";
import { NOT_FOR_SEARCH } from "@/lib/seo/site";

// Open to anyone, but not for search: one form, and as many addresses as there are places to come back to.
export const metadata = { title: "Create account", robots: NOT_FOR_SEARCH };

/** The address's own query, as it came (a link of the sign-in service's making is passed on whole). */
function asQuery(query: Record<string, string | string[] | undefined>): string {
  const out = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) out.append(name, v);
  return out.toString();
}

/**
 * /sign-up                 RenoFlip's own sign-up form (2026-12-03: components/auth/sign-up-form.tsx)
 * /sign-up/sso-callback    back from Google, for what is left to finish (components/auth/sso-callback.tsx)
 * /sign-up/basic[/...]     the sign-in service's own form, kept as the way out for what RenoFlip's form does not ask
 *                          for; linked only from the form's own "not ours" states, never from a menu
 * anything else under it   an address of the service's form as it was before: to /sign-up
 * ?__clerk_ticket=…        a link the service itself made (an invitation): the service's own form takes it, so it
 *                          goes to /sign-up/basic with everything it came with
 */
export default async function SignUpPage({ params, searchParams }: { params: Promise<{ "sign-up"?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ userId }, path, query, h] = await Promise.all([auth(), params, searchParams, headers()]);
  // Where the visitor was going: "Sign in" keeps it too, and the page says what opens after signing up
  // (lib/auth/return-to.ts, lib/auth/arrival.ts).
  const to = returnTo(Array.isArray(query.redirect_url) ? query.redirect_url[0] : query.redirect_url, h.get("host"));
  const [step, ...rest] = path["sign-up"] ?? [];
  const finder = rentcastFromEnv() !== null;
  const arrives = arrivalWords(arrival(to), "sign-up", finder);

  if (step === "sso-callback") {
    return (
      <AuthPage page="sign-up" arrival={null} swap={null}>
        <AuthGate title="Signing you in…" subtitle="Finishing with Google." fields={0}>
          <SsoCallback to={afterSignIn(to)} page="sign-up" />
        </AuthGate>
      </AuthPage>
    );
  }

  // The number on the page is the number that is enforced: the plan settings in force (lib/plans).
  const words = signUpWords((await planSettings()).free.first);

  if (step === "basic") {
    if (userId && rest.length === 0) redirect(afterSignIn(to));
    return (
      <AuthShell
        page="sign-up"
        base="/sign-up/basic"
        title={words.title}
        subtitle={words.subtitle}
        arrival={arrives}
        steps={signUpSteps({ finder })}
        swap={{ text: "Already have an account?", href: withReturn("/sign-in", to), label: "Sign in" }}
      />
    );
  }

  // A link of the service's own making: its own form knows what to do with it.
  if (query.__clerk_ticket !== undefined) redirect(`/sign-up/basic?${asQuery(query)}`);
  if (step !== undefined) redirect(withReturn("/sign-up", to));
  // Someone already signed in has nothing to do here: on to where they were going, before any of the page is sent.
  if (userId) redirect(afterSignIn(to));
  return (
    <AuthPage page="sign-up" arrival={arrives} swap={{ text: "Already have an account?", href: withReturn("/sign-in", to), label: "Sign in" }} steps={signUpSteps({ finder })} agree>
      <AuthGate title={words.title} subtitle={words.subtitle}>
        <SignUpForm
          to={afterSignIn(to)}
          signInHref={withReturn("/sign-in", to)}
          basicHref={withReturn("/sign-up", to).replace(/^\/sign-up/, "/sign-up/basic")}
          continueHref={withReturn("/sign-up", to).replace(/^\/sign-up/, "/sign-up/basic/continue")}
          title={words.title}
          subtitle={words.subtitle}
        />
      </AuthGate>
    </AuthPage>
  );
}
