import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { Icon } from "@/components/ui/icon";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { picturesSetUp } from "@/lib/pictures/enabled";
import { siteWords } from "@/lib/site";
import { ESTIMATES_LINE, LEGAL_PAGES, authPoints, realResultLine } from "@/lib/auth/copy";
import { AuthPanel, type AuthPanelProps } from "./auth-panel";
import { AuthPreview } from "./auth-preview";

/**
 * Sign-in and sign-up: the front door. The form on a white page (components/app/auth-panel.tsx), and beside it, on
 * the landing's dark green (since round 2 of the design, 2026-12-01; the navy ink before), what a person gets: a sample result that reads the way a result reads (components/app/
 * auth-preview.tsx, the landing page's own sample, worked out by the engine and marked SAMPLE DATA) and the three
 * things RenoFlip does (lib/auth/copy.ts), each said only where this deployment does it.
 *
 * The one link to the other sign page ("New to RenoFlip? Create an account") is at the top of the form's side, not
 * under the form: there the form's height, which only Clerk knows, cannot move it. It carries the place the visitor
 * was going (lib/auth/return-to.ts).
 *
 * On a phone the form comes first, at the top of the screen, and the dark panel after it.
 */
export function AuthShell({ swap, ...panel }: Omit<AuthPanelProps, "legal"> & { swap: { text: string; href: string; label: string } }) {
  // The headline and the points say only what this deployment does (lib/site.ts): no deal finder without real sold
  // prices, no pictures where they are not set up.
  const deployment = { finder: rentcastFromEnv() !== null, pictures: picturesSetUp() };
  const [first, second] = siteWords(deployment.finder).lines;
  return (
    <div className="grid flex-1 grid-cols-1 bg-white text-[#141820] lg:grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)]" data-auth-shell>
      <main className="order-1 flex flex-col items-center px-5 pb-12 pt-5 sm:px-8 lg:order-2 lg:px-10 lg:pb-12 lg:pt-8">
        <div className="flex w-full max-w-[400px] items-center justify-between gap-3 lg:max-w-none lg:justify-end" data-auth-top>
          <div className="lg:hidden">
            <Logo size="sm" />
          </div>
          <p className="text-right text-sm text-[#596170]">
            <span className="hidden min-[420px]:inline">{swap.text} </span>
            <Link href={swap.href} className="font-bold text-[#b9411d] underline-offset-2 hover:underline" aria-label={`${swap.text} ${swap.label}`} data-auth-swap>
              {swap.label}
            </Link>
          </p>
        </div>
        <div className="flex w-full flex-1 flex-col items-center pt-8 lg:justify-center lg:pt-6">
          <AuthPanel {...panel} legal={LEGAL_PAGES} />
        </div>
      </main>

      <aside className="on-night order-2 flex flex-col gap-9 bg-[#111611] bg-[radial-gradient(70%_55%_at_30%_40%,#1d2a1f_0%,rgb(17_22_17_/_0)_70%)] px-5 py-10 text-white sm:px-8 lg:order-1 lg:justify-between lg:gap-7 lg:px-12 lg:py-8" aria-label="What RenoFlip does" data-auth-aside>
        <div className="hidden lg:block">
          <Logo tone="light" />
        </div>
        <div className="mx-auto w-full max-w-[400px] lg:mx-0 lg:max-w-[520px]">
          {/* The landing's own audience and colours (round 2 of the design, 2026-12-01): the page a visitor just left. */}
          <p className="flex gap-2.5 text-xs font-bold uppercase leading-relaxed tracking-[0.14em] text-[#c9d2c7]">
            <span className="mt-[7px] inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#ff8055]" aria-hidden />
            For real estate investors, agents &amp; brokers, and contractors
          </p>
          <p className="mt-4 text-[34px] font-bold leading-[1.05] tracking-[-0.055em] lg:text-[42px] xl:text-[46px]" data-auth-headline>
            {first}
            <br />
            <span className="text-[#ffbe95]">{second}</span>
          </p>
          <div className="mt-7">
            <AuthPreview real={realResultLine(deployment)} />
          </div>
          <ul className="mt-6 grid grid-cols-1 gap-3 text-sm" data-auth-points>
            {authPoints(deployment).map((p) => (
              <li key={p.title} className="flex gap-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#2a1f19] text-[#ff9b6e]">
                  <Icon name={p.icon} className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0">
                  <strong className="block font-bold text-white">{p.title}</strong>
                  <span className="mt-0.5 block leading-relaxed text-[#c9cec6]">{p.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="mx-auto w-full max-w-[400px] text-sm text-[#9aa39a] lg:mx-0 lg:max-w-none">{ESTIMATES_LINE}</p>
      </aside>
    </div>
  );
}
