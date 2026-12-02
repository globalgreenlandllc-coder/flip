import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { AuthShell } from "@/components/app/auth-shell";
import { arrival, arrivalWords } from "@/lib/auth/arrival";
import { signUpSteps, signUpWords } from "@/lib/auth/copy";
import { afterSignIn, returnTo, withReturn } from "@/lib/auth/return-to";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { planSettings } from "@/lib/plans/store";
import { NOT_FOR_SEARCH } from "@/lib/seo/site";

// Open to anyone, but not for search: one form, and as many addresses as there are places to come back to.
export const metadata = { title: "Create account", robots: NOT_FOR_SEARCH };

export default async function SignUpPage({ params, searchParams }: { params: Promise<{ "sign-up"?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ userId }, path, query, h] = await Promise.all([auth(), params, searchParams, headers()]);
  // Where the visitor was going: "Sign in" keeps it too, and the page says what opens after signing up
  // (lib/auth/return-to.ts, lib/auth/arrival.ts).
  const to = returnTo(Array.isArray(query.redirect_url) ? query.redirect_url[0] : query.redirect_url, h.get("host"));
  // Someone already signed in has nothing to do here: on to where they were going, before any of the page is sent.
  // Only on the page's own address: a step under it ("/sign-up/verify-email-address") is Clerk's to finish.
  if (userId && !path["sign-up"]?.length) redirect(afterSignIn(to));
  const finder = rentcastFromEnv() !== null;
  // The number on the page is the number that is enforced: the plan settings in force (lib/plans), which the
  // ClerkProvider's words for this step read too (lib/auth/copy.ts authLocalization, in app/layout.tsx).
  const words = signUpWords((await planSettings()).free.first);
  return (
    <AuthShell
      page="sign-up"
      title={words.title}
      subtitle={words.subtitle}
      arrival={arrivalWords(arrival(to), "sign-up", finder)}
      steps={signUpSteps({ finder })}
      swap={{ text: "Already have an account?", href: withReturn("/sign-in", to), label: "Sign in" }}
    />
  );
}
