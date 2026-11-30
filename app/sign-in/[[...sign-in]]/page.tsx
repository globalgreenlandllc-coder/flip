import { headers } from "next/headers";
import { AuthShell } from "@/components/app/auth-shell";
import { arrival, arrivalWords } from "@/lib/auth/arrival";
import { returnTo, withReturn } from "@/lib/auth/return-to";
import { rentcastFromEnv } from "@/lib/data/house-data";

export const metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, h] = await Promise.all([searchParams, headers()]);
  // Where the visitor was going (a pasted link, say): "Create an account" keeps it, so a new visitor gets there too,
  // and the page says what opens after signing in. Both read the validated place only (lib/auth/return-to.ts).
  const to = returnTo(Array.isArray(params.redirect_url) ? params.redirect_url[0] : params.redirect_url, h.get("host"));
  return (
    <AuthShell
      page="sign-in"
      title="Welcome back"
      subtitle="Sign in to your workspace and your deals."
      arrival={arrivalWords(arrival(to), "sign-in", rentcastFromEnv() !== null)}
      steps={null}
      swap={{ text: "New to RenoFlip?", href: withReturn("/sign-up", to), label: "Create an account" }}
    />
  );
}
