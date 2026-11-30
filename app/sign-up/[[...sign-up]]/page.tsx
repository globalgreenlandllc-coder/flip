import { headers } from "next/headers";
import { AuthShell } from "@/components/app/auth-shell";
import { arrival, arrivalWords } from "@/lib/auth/arrival";
import { freePlanLine, signUpSteps } from "@/lib/auth/copy";
import { returnTo, withReturn } from "@/lib/auth/return-to";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { limitsFromEnv } from "@/lib/usage/limits";

export const metadata = { title: "Create account" };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, h] = await Promise.all([searchParams, headers()]);
  // Where the visitor was going: "Sign in" keeps it too, and the page says what opens after signing up
  // (lib/auth/return-to.ts, lib/auth/arrival.ts).
  const to = returnTo(Array.isArray(params.redirect_url) ? params.redirect_url[0] : params.redirect_url, h.get("host"));
  const finder = rentcastFromEnv() !== null;
  // The number on the page is the number that is enforced.
  const { monthlyAnalyses } = limitsFromEnv();
  return (
    <AuthShell
      page="sign-up"
      title="Create your account"
      subtitle={freePlanLine(monthlyAnalyses)}
      arrival={arrivalWords(arrival(to), "sign-up", finder)}
      steps={signUpSteps({ finder })}
      swap={{ text: "Already have an account?", href: withReturn("/sign-in", to), label: "Sign in" }}
    />
  );
}
