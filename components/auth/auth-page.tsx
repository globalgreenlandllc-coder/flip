import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { Icon } from "@/components/ui/icon";
import { ESTIMATES_LINE, LEGAL_PAGES } from "@/lib/auth/copy";

/**
 * The sign-in and sign-up pages (2026-12-03, the owner: the page as it was "looks no good"; his choice: "one clean
 * card, centered"). RenoFlip's logo, then one white card on the landing page's dark green with the form in it
 * (components/auth/sign-in-form.tsx, sign-up-form.tsx: RenoFlip's own, nothing of Clerk's drawn), and under the card
 * the one link to the other page. No sample numbers, no second column: the page does one thing.
 *
 * `arrival`: what opens after signing in, when the visitor came from one of the landing page's forms
 * (lib/auth/arrival.ts), said at the top of the card. `steps`: the sign-up page's three steps, under the card.
 * `agree`: the sign-up page's line about the Terms and the Privacy Policy, at the foot of the card.
 */
export function AuthPage({
  page,
  arrival,
  swap,
  steps = null,
  agree = false,
  children,
}: {
  page: "sign-in" | "sign-up";
  arrival: string | null;
  /** The link to the other sign page; null on a step where it has no place (back from Google). */
  swap: { text: string; href: string; label: string } | null;
  steps?: string[] | null;
  agree?: boolean;
  children: React.ReactNode;
}) {
  const legal = LEGAL_PAGES;
  return (
    <div className="on-night flex flex-1 flex-col items-center bg-[#111611] bg-[radial-gradient(60%_45%_at_50%_0%,#22332a_0%,rgb(17_22_17_/_0)_72%)] px-4 pb-8 pt-8 text-white sm:px-6 sm:pt-12" data-auth-page={page}>
      <Logo tone="light" size="lg" />

      <main className="mt-8 w-full max-w-[440px] sm:mt-10">
        <div className="on-day rounded-[20px] bg-white p-6 text-[#141820] shadow-[0_30px_80px_rgb(0_0_0_/_0.45)] ring-1 ring-white/10 sm:p-9" data-auth-card>
          {arrival && (
            <p className="mb-6 flex gap-2.5 rounded-[10px] border border-[#f3cdbf] bg-[#fff3ee] px-3.5 py-3 text-sm leading-relaxed text-[#5b2a17]" data-auth-arrival>
              <Icon name="arrow" className="mt-0.5 h-4 w-4 shrink-0 text-[#b9411d]" strokeWidth={2} />
              <span>{arrival}</span>
            </p>
          )}
          {children}
          {agree && legal && (
            <p className="mt-6 border-t border-[#eceff0] pt-5 text-xs leading-relaxed text-[#69717c]" data-auth-legal>
              By creating an account you agree to RenoFlip&apos;s{" "}
              <Link href={legal.terms} className="font-semibold text-[#3d4452] underline underline-offset-2" data-auth-legal-link="terms">
                Terms of Service
              </Link>{" "}
              and{" "}
              <Link href={legal.privacy} className="font-semibold text-[#3d4452] underline underline-offset-2" data-auth-legal-link="privacy">
                Privacy Policy
              </Link>
              .
            </p>
          )}
        </div>

        {swap && (
          <p className="mt-6 text-center text-[15px] text-[#c9d2c7]" data-auth-swap-line>
            {swap.text}{" "}
            <Link href={swap.href} className="font-bold text-[#ffb08e] underline-offset-2 hover:underline" data-auth-swap>
              {swap.label}
            </Link>
          </p>
        )}

        {steps && (
          <ol className="mt-8 grid grid-cols-3 gap-3 text-center text-[13px] leading-snug text-[#c9d2c7]" aria-label="What happens next" data-auth-steps>
            {steps.map((s, i) => (
              <li key={s}>
                <span className="mx-auto mb-2 flex h-7 w-7 items-center justify-center rounded-full border border-white/25 text-[12px] font-bold text-white">{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        )}
      </main>

      <footer className="mt-auto w-full max-w-[440px] pt-10 text-center text-xs leading-relaxed text-[#9aa39a]" data-auth-foot>
        <p>{ESTIMATES_LINE}</p>
        <p className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
          <Link href="/" className="inline-flex items-center gap-1 hover:text-white" data-auth-home>
            <Icon name="chevron-left" className="h-3 w-3" strokeWidth={2} />
            RenoFlip&apos;s home page
          </Link>
          {legal && (
            <>
              <span aria-hidden>·</span>
              <Link href={legal.terms} className="hover:text-white" data-auth-legal-link="terms-foot">
                Terms
              </Link>
              <span aria-hidden>·</span>
              <Link href={legal.privacy} className="hover:text-white" data-auth-legal-link="privacy-foot">
                Privacy
              </Link>
              <span aria-hidden>·</span>
              <Link href={legal.refunds} className="hover:text-white" data-auth-legal-link="refunds-foot">
                Refunds
              </Link>
            </>
          )}
        </p>
      </footer>
    </div>
  );
}
