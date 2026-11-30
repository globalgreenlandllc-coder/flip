import { Logo } from "@/components/ui/logo";
import { Icon } from "@/components/ui/icon";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { picturesSetUp } from "@/lib/pictures/enabled";
import { siteWords } from "@/lib/site";
import { ESTIMATES_LINE, LEGAL_PAGES, authPoints } from "@/lib/auth/copy";
import { AuthPanel, type AuthPanelProps } from "./auth-panel";
import { AuthPreview } from "./auth-preview";

/**
 * Sign-in and sign-up: the front door. The form on a white page (components/app/auth-panel.tsx), and beside it, on
 * the design's dark ink, what a person gets: a sample result that reads the way a result reads (components/app/
 * auth-preview.tsx, the landing page's own sample, worked out by the engine and marked SAMPLE DATA) and the three
 * things RenoFlip does (lib/auth/copy.ts), each said only where this deployment does it.
 *
 * On a phone the form comes first, at the top of the screen, and the dark panel after it.
 */
export function AuthShell(props: Omit<AuthPanelProps, "legal">) {
  // The headline and the points say only what this deployment does (lib/site.ts): no deal finder without real sold
  // prices, no pictures where they are not set up.
  const deployment = { finder: rentcastFromEnv() !== null, pictures: picturesSetUp() };
  const [first, second] = siteWords(deployment.finder).lines;
  return (
    <div className="grid flex-1 grid-cols-1 bg-white text-[#141820] lg:grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)]" data-auth-shell>
      <main className="order-1 flex flex-col items-center px-5 pb-12 pt-6 sm:px-8 lg:order-2 lg:justify-center lg:py-12">
        <div className="mb-6 w-full max-w-[400px] lg:hidden">
          <Logo />
        </div>
        <AuthPanel {...props} legal={LEGAL_PAGES} />
      </main>

      <aside className="on-night order-2 flex flex-col gap-9 bg-ink-950 px-5 py-10 text-white sm:px-8 lg:order-1 lg:justify-between lg:gap-7 lg:px-12 lg:py-8" aria-label="What RenoFlip does" data-auth-aside>
        <div className="hidden lg:block">
          <Logo tone="light" />
        </div>
        <div className="mx-auto w-full max-w-[400px] lg:mx-0 lg:max-w-[520px]">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#aab2c0]">For house flippers, contractors and small investors</p>
          <p className="mt-4 text-[34px] font-bold leading-[1.05] tracking-[-0.055em] lg:text-[42px] xl:text-[46px]" data-auth-headline>
            {first}
            <br />
            <span className="text-[#8f98a8]">{second}</span>
          </p>
          <div className="mt-7">
            <AuthPreview />
          </div>
          <ul className="mt-6 grid grid-cols-1 gap-3 text-sm" data-auth-points>
            {authPoints(deployment).map((p) => (
              <li key={p.title} className="flex gap-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-white/[0.08] text-orange">
                  <Icon name={p.icon} className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0">
                  <strong className="block font-bold text-white">{p.title}</strong>
                  <span className="mt-0.5 block leading-relaxed text-[#b7bfcc]">{p.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="mx-auto w-full max-w-[400px] text-sm text-[#8f98a8] lg:mx-0 lg:max-w-none">{ESTIMATES_LINE}</p>
      </aside>
    </div>
  );
}
