import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { AuthShell } from "@/components/app/auth-shell";
import { arrival, arrivalWords } from "@/lib/auth/arrival";
import { SIGN_IN_WORDS } from "@/lib/auth/copy";
import { afterSignIn, returnTo, withReturn } from "@/lib/auth/return-to";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { NOT_FOR_SEARCH } from "@/lib/seo/site";

// Open to anyone, but not for search: one form, and as many addresses as there are places to come back to.
export const metadata = { title: "Sign in", robots: NOT_FOR_SEARCH };

export default async function SignInPage({ params, searchParams }: { params: Promise<{ "sign-in"?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ userId }, path, query, h] = await Promise.all([auth(), params, searchParams, headers()]);
  // Where the visitor was going (a pasted link, say): "Create an account" keeps it, so a new visitor gets there too,
  // and the page says what opens after signing in. Both read the validated place only (lib/auth/return-to.ts).
  const to = returnTo(Array.isArray(query.redirect_url) ? query.redirect_url[0] : query.redirect_url, h.get("host"));
  // Someone already signed in has nothing to do here: on to where they were going, before any of the page is sent.
  // Only on the page's own address: a step under it ("/sign-in/sso-callback") is Clerk's to finish.
  if (userId && !path["sign-in"]?.length) redirect(afterSignIn(to));
  return (
    <AuthShell
      page="sign-in"
      title={SIGN_IN_WORDS.title}
      subtitle={SIGN_IN_WORDS.subtitle}
      arrival={arrivalWords(arrival(to), "sign-in", rentcastFromEnv() !== null)}
      steps={null}
      swap={{ text: "New to RenoFlip?", href: withReturn("/sign-up", to), label: "Create an account" }}
    />
  );
}
