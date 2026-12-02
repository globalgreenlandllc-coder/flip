import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { picturesSetUp } from "@/lib/pictures/enabled";
import { KEEP_UNSAVED_DAYS } from "@/lib/pictures/cleanup";
import type { PictureLimits } from "@/lib/usage/pictures";
import { planSettings } from "@/lib/plans/store";
import { analysesWords, firstWords, money, pictureLimitsOf, type PlanSettings } from "@/lib/plans/settings";
import { freeListingWords, planOffer } from "@/lib/plans/offer";
import { billingMode, myUsage } from "@/lib/billing/me";
import { nextRunUses } from "@/lib/usage/limits";
import { buying } from "@/lib/billing/rules";
import { withReturn } from "@/lib/auth/return-to";
import { siteWords } from "@/lib/site";
import { lookupWords } from "@/lib/data/lookup-words";
import { Logo } from "@/components/ui/logo";
import { Icon } from "@/components/ui/icon";
import { Explorer } from "@/components/landing/explorer";
import { PlanCards } from "@/components/pricing/plan-cards";
import { BeforeAfter } from "@/components/landing/before-after";
import { HeroArt } from "@/components/landing/hero-art";
import { SampleDealProvider } from "@/components/landing/sample-deal";
import { StartBox } from "@/components/landing/start-box";
import { Reveal } from "@/components/landing/reveal";
import { ContactLine, LegalLinks } from "@/components/legal/legal-page";
import { PublicLinks } from "@/components/public/public-links";
import { JsonLd } from "@/components/seo/json-ld";
import { HOME_TITLE, homeDescription, pageMetadata } from "@/lib/seo/site";
import { appNode, graph, organizationNode, websiteNode } from "@/lib/seo/json-ld";
import { legalContact, legalName } from "@/lib/legal";

/*
 * The landing page: the owner's design concept (flip-studio-concept, ?view=landing), section by section, in its order,
 * with its headings, sizes and length ("adapt this design to current", 2026-12-01, evening):
 *   the bar (three links and "Open workspace");
 *   the first screen ("See the potential. Know the numbers.", one orange button, "View sample analysis", the free
 *     allowance and "Have a property in mind?"; beside them, since 2026-12-01 (night), a house at dusk that is part of
 *     the screen, not a card: components/landing/hero-art.tsx, the owner: "lets not box it perimeter");
 *   "Built for your role" (#nx-audience), three cards;
 *   "From a possibility to a plan" (#nx-how), a strip of three steps;
 *   "The numbers, in perspective" (#nx-sample), the financial explorer;
 *   "See the work. Understand the cost." (#nx-renovation): the design's whole house half before and half after with
 *     the sample's renovation, resale and profit (it stood on the first screen until 2026-12-01, night), then a kitchen
 *     and an exterior before-and-after;
 *   "Straightforward pricing" (#nx-pricing, components/pricing/plan-cards.tsx);
 *   "A few clear answers" (#faq), the design's five questions;
 *   the closing band and a one-row footer.
 * The old anchors (#roles, #how, #numbers, #see, #pricing) stand inside the new sections, so old links still land.
 *
 * Every claim on it is true of what RenoFlip does on this deployment, or is marked: the sample's figures are SAMPLE
 * DATA worked out by RenoFlip's own engine; the pictures are AI concepts and say so on their face; the paid plans say
 * "opens soon" unless a live Stripe key is connected AND the owner's Selling switch is on (lib/billing/rules.ts buying).
 * What used to stand under the first screen's form (what is real and what is estimated, what happens where no sold
 * prices are found) is the second answer; what the pictures send to OpenAI is the first; who can see your deals and
 * the price of what comes after the free analysis are the fifth. The policies and the contact address are in the footer.
 * The figures rise into place when first seen (components/landing/roll.tsx) and the sections rise in as they are reached
 * (components/landing/reveal.tsx); neither changes a word, and both are still under prefers-reduced-motion.
 *
 * For search (2026-12-02, lib/seo): the page names its own canonical address, says what RenoFlip is as structured data
 * (the organisation, the site, the application, and its prices only while they can be paid), and its footer links the
 * public pages written for search (/pricing, /sample-property-analysis). The design's sections and words are unchanged.
 */

/** The home page's own head: the approved title and description, and its canonical address (lib/seo/site.ts). */
export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("/", { title: HOME_TITLE, description: homeDescription((await planSettings()).free.first) });
}

const faq = (realSales: boolean, pictures: PictureLimits | null, plans: PlanSettings, onSale: boolean) => [
  {
    q: "How does AI help?",
    a: pictures
      ? `AI reads a listing's photos room by room into a renovation plan priced line by line. In Deal Studio it can also draw a room refreshed, remodeled, as your plan has it, or staged, from a photo of it: the listing's own photo the analysis read, or one of your own (${pictures.monthlyPictures} renovation picture${pictures.monthlyPictures === 1 ? "" : "s"} and ${pictures.monthlyStaging} staged one${pictures.monthlyStaging === 1 ? "" : "s"} a month, free). That photo is sent to OpenAI to draw the picture; by default OpenAI does not train its models on what is sent through its API, and it may keep it for up to 30 days to check for abuse. Every picture is an AI concept and says so; a staged one says “virtually staged”, as many listing rules require. The offer, the costs and the profit are not AI: RenoFlip's own engine works them out from assumptions you can change.`
      : "AI reads a listing's photos room by room into a renovation plan priced line by line. The offer, the costs and the profit are not AI: RenoFlip's own engine works them out from assumptions you can change. RenoFlip does not draw renovations yet; a before-and-after of your own photos is coming.",
  },
  {
    q: "Are these real property numbers?",
    a: `Not on this page. The sample deal is made up: its house, values and costs are illustrations, worked out by RenoFlip's own engine. The houses in the pictures are separate AI illustrations, not priced by these numbers. ${
      realSales
        ? "A real house is different. The photo reading and the sold prices are real. The resale value built on them is an estimate, and each result says how solid its own comparable sales are: High, Medium or Low confidence, with a range. Where no sold prices can be found for a house, nothing is made up: when its living area is known, you get the photo reading and the renovation's cost, and enter the resale value you expect. Comparable sales come from county public records of sold homes, each shown with its address, its date and its price. Where the comparable sales are solid (High or Medium), the verdict is the numbers' own, and can be GO. Where they are weak (Low: fewer than 5 sold homes to compare, their prices 18% or more apart, or a search that had to go past a mile or a year to find them), the offer and the profit are worked from no more than the low end of the range, and where the numbers still work the verdict says CHECK THE COMPS, not GO. Public records do not say what condition a home sold in, so the confidence is Medium at most today. The resale value has not been measured against completed flips yet."
        : "A real house here is worked the same way, on demo sales: the photo reading is real; the sales behind the resale numbers are demo data, and every number built on them is marked DEMO. The resale value has not been measured against completed flips yet."
    } It is not an appraisal: verify before you close.`,
  },
  {
    q: "What does the downside test include?",
    a: `A resale value 10% lower and a renovation 20% higher, with the reserve, the financing and the selling costs worked out again. The extra-month case adds one more month to that combined downside. A result says GO when the money works even then, TIGHT when it is short of the target or fails that test, and NO GO when you would lose money.${realSales ? " Where the comparable sales are weak, CHECK THE COMPS stands where a GO would." : ""}`,
  },
  {
    q: "Can I change the renovation and financing?",
    a: "Yes. On a result, Deal Studio lets you change the price, the renovation line by line, the loan and the timeline, and every number follows; nothing you change there uses an analysis. My numbers keeps your own lender, closing and holding costs, and a contractor's crew discount on labor, for every deal. The explorer on this page is a separate sample.",
  },
  {
    q: "Does it work on my real deals?",
    a: `Yes. Paste a listing's link, use the browser button on its page, or drop in its photos with the asking price${realSales ? "; or let Find deals look through up to five ZIP codes for the homes worth a look" : ""}. A run that ends without a result uses nothing. ${
      onSale
        ? `${plans.free.first > 0 ? `${firstWords(plans.free.first)}, once per account, with no card asked for. ` : ""}After that, a single listing analysis is ${money(plans.report.priceCents)}${plans.report.analyses === 1 ? "" : ` for ${analysesWords(plans.report.analyses)}`}, or the monthly plan is ${money(plans.plan.priceCents)} for ${analysesWords(plans.plan.analyses)} in each billing cycle (no rollover). Payments are taken by Stripe, and the plan can be cancelled any time.`
        : `${plans.free.first > 0 ? `${firstWords(plans.free.first)}, once per account, and no card is asked for. ` : ""}After that RenoFlip will sell a single listing analysis for ${money(plans.report.priceCents)} and a monthly plan, ${money(plans.plan.priceCents)} for ${analysesWords(plans.plan.analyses)} in each billing cycle. Buying is not open yet: nothing under Pricing can be bought today.`
    } ${
      pictures
        ? `You, and RenoFlip's owner, who runs the site and can see saved deals, the AI pictures and the photos they were made from, yours or the listing's, to support you and check the service, see your deals; nobody else. Photos are read to analyze the house, and a room's photo is sent to OpenAI when you ask for a picture of it; they are not used for anything else. When you make an AI picture of a room, that one photo and the picture are kept with your deal and deleted with it; pictures on a result you don't save are deleted once they are over ${KEEP_UNSAVED_DAYS} days old, the next time you make a picture. RenoFlip keeps no other photo: your other uploads are not kept, and a saved deal keeps only the addresses of the listing's photos, which RenoFlip fetches from the listing's site when you open a room. AI pictures are for your own evaluation of the house. When you are signed in, RenoFlip keeps your account with each page you open: the page, the time, the city your internet address is in, the kind of device, the browser or app, and the site or ad that sent you. When you are not signed in, it keeps the same without an account, under a code that changes every day; it never keeps your internet address and sets no cookie. Visits are deleted after about 13 months.`
        : "You, and RenoFlip's owner, who runs the site and can see saved deals to support you and check the service, see your deals; nobody else. RenoFlip keeps no listing photos: a saved deal keeps only their addresses, and a room view fetches the photo from the listing's site when you open it. When you are signed in, RenoFlip keeps your account with each page you open: the page, the time, the city your internet address is in, the kind of device, the browser or app, and the site or ad that sent you. When you are not signed in, it keeps the same without an account, under a code that changes every day; it never keeps your internet address and sets no cookie. Visits are deleted after about 13 months."
    }`,
  },
];

const NAV_LINKS = [
  ["#nx-how", "How it works"],
  ["#nx-sample", "Sample"],
  ["#nx-pricing", "Pricing"],
] as const;

/** The design's container: 1360 wide with 52 of air at each side on a laptop. */
const WRAP = "mx-auto w-full max-w-[1360px] px-4 sm:px-8 lg:px-[52px]";

/** The landing's top bar: the logo, three links, and one outlined "Open workspace". It stands over the first screen's picture, which reaches up under it where the picture stands beside the words (from 1,024 px). */
function Nav({ signedIn }: { signedIn: boolean }) {
  return (
    <header className={`on-night relative z-10 ${WRAP}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-[#2c342d] py-4 sm:h-[91px] sm:py-0">
        <span className="sm:hidden">
          <Logo size="sm" tone="light" />
        </span>
        <span className="hidden sm:inline-flex">
          <Logo tone="light" />
        </span>
        {/* Under 380 px the row is a little tighter, so the button stays inside the page's gutter (360 and 375 px
            phones); under 340 px the button may take a row of its own, so nothing runs off the screen. */}
        <div className="flex w-full items-center justify-between gap-x-2.5 gap-y-2 max-[339px]:flex-wrap min-[380px]:gap-x-4 sm:w-auto sm:gap-x-7">
          <nav aria-label="On this page" className="flex items-center gap-2.5 whitespace-nowrap text-[12px] text-[#c9cec6] min-[380px]:gap-4 sm:gap-7 sm:text-[13px]">
            {NAV_LINKS.map(([href, label]) => (
              <a key={href} href={href} className="py-2 transition-colors hover:text-white">
                {label}
              </a>
            ))}
          </nav>
          {/* One outlined button: the first screen's orange one is the one to press. Signed out, it is the way in. */}
          <Link href={signedIn ? "/app" : "/sign-in"} className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-[7px] border border-[#59625a] bg-white/[0.02] px-3 text-[12px] font-medium text-[#f3f3ed] transition-colors hover:border-white min-[380px]:px-3.5 sm:px-6 sm:text-[13px]" data-nav-workspace>
            Open workspace <span aria-hidden>↗</span>
          </Link>
        </div>
      </div>
    </header>
  );
}

/** A small capitalised line over a heading, on the dark page. */
function Eyebrow({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <p className={`text-[11px] font-semibold uppercase tracking-[0.16em] text-[#aeb7aa] sm:text-[12px] ${className}`}>{children}</p>;
}

/** A heading's second, quieter line (the design's two-tone headings): the same size, in the page's muted green. */
function Then({ children }: { children: React.ReactNode }) {
  return <span className="block text-[#93a690]">{children}</span>;
}

const H2 = "text-balance font-medium leading-[1.08] tracking-[-0.045em] text-[#f3f3ed]";

/** One question of "A few clear answers". */
function Answer({ q, a }: { q: string; a: string }) {
  return (
    <details className="group py-4">
      <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-semibold text-[#f3f3ed] hover:text-white [&::-webkit-details-marker]:hidden">
        {q}
        <Icon name="plus" className="h-5 w-5 shrink-0 text-[#aeb7aa] transition-transform group-open:rotate-45 motion-reduce:transition-none" />
      </summary>
      <p className="fold-body mt-2.5 max-w-[680px] text-[14px] leading-relaxed text-[#c9cec6]">{a}</p>
    </details>
  );
}

export default async function Landing() {
  const { userId } = await auth();
  const signedIn = Boolean(userId);
  // The number on the page is the number that is enforced.
  const plans = await planSettings();
  // On sale to everyone only with a live Stripe key connected and the owner's switch on; otherwise "coming soon".
  const onSale = buying({ mode: billingMode(), selling: plans.selling, admin: false }).public;
  // Are real sold prices connected? The page says what is true either way, and offers the deal finder only then.
  const rentcast = rentcastFromEnv();
  const realSales = rentcast !== null;
  // The sold-price lookups as the server enforces them (lib/data/lookup-words.ts), for the pricing's small print.
  const lookups = rentcast ? lookupWords(rentcast.budget, plans.plan.lookups) : null;
  // "See the potential. / Know the numbers." (lib/site.ts).
  const headline = siteWords(realSales).lines;
  // The page says AI pictures exist only where they are set up, with the allowance the server enforces.
  const pictures = picturesSetUp() ? pictureLimitsOf(plans) : null;
  /** A page of the workspace: a signed-out visitor creates an account first, and lands there after. */
  const into = (path: "/app/find" | "/app/analyze" | "/app/studio") => (signedIn ? path : withReturn("/sign-up", path));
  // The link field's button says what its press uses: "Analyze free" for someone new (when the first analyses are free)
  // or someone whose free analysis is still waiting (the server's own count, lib/usage/limits.ts nextRunUses), else
  // "Analyze" (never "Preview": the press starts a full analysis).
  const freeWaiting = userId ? await myUsage(userId).then((u) => nextRunUses(u) === "first").catch(() => false) : plans.free.first > 0;
  const startWord = freeWaiting ? "Analyze free" : "Analyze";

  // From a possibility to a plan: the design's three steps, word for word (each is what RenoFlip does here).
  const steps: { title: string; text: string }[] = [
    { title: "Start with a house", text: "Bring a listing or explore an area. Give the opportunity a closer look." },
    { title: "Understand the work", text: "Review the renovation scope, cost estimates and resale assumptions." },
    { title: "Test your decision", text: "Change the offer, compare the plans and see what happens to the margin." },
  ];

  // The pricing in the design's layout (lib/plans/offer.ts): every price and count from the settings in force.
  const offer = planOffer(plans, { signedIn, onSale, realSales, pictures, lookups, picturesTick: false });

  // Built for your role: the design's three cards, word for word.
  const roles: { id: string; icon: "chart" | "home" | "tool"; title: string; text: string }[] = [
    { id: "investors", icon: "chart", title: "Real estate investors", text: "Compare acquisition costs, renovation plans and estimated returns before making an offer." },
    { id: "agents", icon: "home", title: "Agents & brokers", text: "Help clients explore renovation potential and understand the assumptions behind an investment opportunity." },
    { id: "contractors", icon: "tool", title: "Contractors", text: "Build the renovation scope, adjust costs and see how each choice affects the overall project." },
  ];

  const answers = faq(realSales, pictures, plans, onSale);

  // What RenoFlip is, for search engines (lib/seo/json-ld.ts): prices only while anyone can pay them.
  const structured = graph([
    organizationNode({ contact: legalContact(), legalName: legalName() }),
    websiteNode(),
    appNode({ description: homeDescription(plans.free.first), offers: onSale ? { report: plans.report, plan: plans.plan } : null }),
  ]);

  return (
    <div className="on-night flex-1 bg-[#111611] text-[#f3f3ed]">
      <JsonLd data={structured} />
      <Reveal />
      <SampleDealProvider>
        <Nav signedIn={signedIn} />

        <main>
          {/* The first screen: what RenoFlip is and the ways in, and a house at dusk that is part of the screen (no card:
              it fades into the page, components/landing/hero-art.tsx). The words stand over it, on the page's own dark.
              The orange button is on the first screen without scrolling at every size (the picture and the words give
              way on a short screen: app/globals.css, "The landing's first-screen picture"). */}
          <div className="relative isolate bg-[radial-gradient(55%_60%_at_78%_38%,#1d2a1f_0%,rgb(17_22_17_/_0)_70%)]" data-hero-band>
            <HeroArt />
            <section className={`${WRAP} relative z-10 pb-14 sm:pb-16 lg:min-h-[660px] lg:pt-[72px]`} data-hero>
              <div className="min-w-0 lg:max-w-[540px]" data-hero-words>
                <p className="flex gap-2.5 text-[13px] font-semibold uppercase leading-relaxed tracking-[0.12em] text-[#c9d2c7] sm:text-[14px]" data-hero-kicker>
                  <span className="mt-[8px] inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#ff8055]" aria-hidden />
                  AI-powered property investment &amp; renovation intelligence
                </p>
                <h1 className="fade-up mt-5 text-[32px] font-medium leading-[1.07] tracking-[-0.05em] min-[340px]:text-[36px] min-[375px]:text-[40px] min-[400px]:text-[44px] sm:text-[64px]" data-hero-title>
                  <span className="block text-[#f3f3ed]">{headline[0]}</span>
                  <span className="block text-[#ffbe95]">{headline[1]}</span>
                </h1>
                <p className="mt-5 max-w-[480px] text-pretty text-[16px] leading-relaxed text-[#c9cec6]" data-hero-lede>
                  Compare purchase prices, plan the renovation, and understand estimated profit and downside, all in one workspace.
                </p>
                <p className="mt-3 max-w-[490px] text-[14px] font-medium text-[#e5e7e0]" data-hero-audience>
                  For real estate investors, agents &amp; brokers, and contractors.
                </p>
                <div className="mt-7 flex flex-wrap items-center gap-x-4 gap-y-3 sm:gap-x-6" data-hero-actions>
                  <Link href={into("/app/analyze")} className="btn-accent min-h-[50px] justify-center rounded-[7px] px-5 text-[12px] sm:px-6 sm:text-sm" data-hero-cta>
                    {signedIn ? "Analyze a house" : plans.free.first > 0 ? "Analyze one listing free" : "Create an account"}
                  </Link>
                  <a href="#nx-sample" className="inline-flex min-h-11 items-center border-b border-[#6b766b] text-[12px] font-medium text-[#f3f3ed] hover:border-white sm:text-sm" data-hero-sample-link>
                    View sample analysis
                  </a>
                </div>
                <p className="mt-3 flex items-center gap-2 text-[11px] text-[#aeb7aa]" data-hero-facts>
                  <span className="inline-block h-1 w-1 shrink-0 rounded-full bg-[#aeb7aa]" aria-hidden />
                  {plans.free.first > 0 ? `${freeListingWords(plans.free.first)} per new account · No card required` : "No card required to create an account"}
                </p>
                <StartBox signedIn={signedIn} free={plans.free.first > 0} button={startWord} findHref={realSales ? into("/app/find") : null} />
              </div>
            </section>
          </div>

          {/* Built for your role: one workspace, three readers. */}
          <section id="nx-audience" className={`${WRAP} scroll-mt-6 pb-16`} data-reveal>
            <div id="roles">
              <Eyebrow>Built for your role</Eyebrow>
              <h2 className={`${H2} mt-4 max-w-[660px] text-[34px] sm:text-[43px]`}>One workspace. Different perspectives.</h2>
              <ul className="mt-10 grid grid-cols-1 gap-4 md:mt-12 md:grid-cols-3 md:gap-[30px]" data-roles>
                {roles.map((r) => (
                  <li key={r.id} className="rounded-[14px] border border-[#2c362d] bg-[#161c17] px-7 pb-7 pt-6 transition-colors hover:border-[#3d4a3e]" data-role={r.id}>
                    <Icon name={r.icon} className="h-5 w-5 text-[#ff9b6e]" />
                    <h3 className="mt-4 text-[19px] font-semibold tracking-[-0.02em] text-[#f3f3ed]">{r.title}</h3>
                    <p className="mt-2.5 text-[15px] leading-relaxed text-[#c9cec6] sm:text-[16px]">{r.text}</p>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* From a possibility to a plan: a strip of three steps between two thin rules. */}
          <section id="nx-how" className={`${WRAP} scroll-mt-6`} data-reveal>
            <div id="how" className="grid grid-cols-1 gap-8 border-y border-[#2c342d] py-10 lg:grid-cols-[346px_1fr] lg:gap-[45px] lg:py-[42px]">
              <div>
                <Eyebrow className="text-[10px] sm:text-[10px]">A clearer way through</Eyebrow>
                <h2 className={`${H2} mt-3 max-w-[300px] text-[28px]`}>From a possibility to a plan.</h2>
              </div>
              <ol className="grid grid-cols-1 gap-6 sm:grid-cols-3 sm:gap-[29px]" data-how>
                {steps.map((st, i) => (
                  <li key={st.title} className="min-w-0">
                    <span className="tabular text-[11px] font-semibold text-[#ff9b6e]" aria-hidden>
                      0{i + 1}
                    </span>
                    <h3 className="mt-3 text-[15px] font-semibold text-[#f3f3ed]">
                      <span className="sr-only">Step {i + 1}: </span>
                      {st.title}
                    </h3>
                    <p className="mt-2 text-[13px] leading-relaxed text-[#aeb7aa]">{st.text}</p>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          {/* The numbers, in perspective: the design's financial explorer. */}
          <section id="nx-sample" className={`${WRAP} scroll-mt-6 pb-4 pt-16 sm:pt-[86px]`} data-reveal>
            <div id="numbers" className="scroll-mt-6">
              <div className="mb-10 grid grid-cols-1 gap-6 lg:grid-cols-[604px_1fr] lg:items-end">
                <div>
                  <Eyebrow className="text-[10px] sm:text-[11px]">The numbers, in perspective</Eyebrow>
                  <h2 className={`${H2} mt-4 text-[36px] sm:text-[47px]`}>
                    See the upside.
                    <Then>Make room for the downside.</Then>
                  </h2>
                </div>
                <p className="max-w-[320px] text-[14px] leading-relaxed text-[#aeb7aa] lg:justify-self-end">
                  Try the same sample deal in three scenarios. Every cost follows the assumptions.{" "}
                  <Link href="/sample-property-analysis" className="font-medium text-[#e5e7e0] underline underline-offset-2 hover:text-white" data-sample-page-link>
                    Read the full sample analysis
                  </Link>
                </p>
              </div>
              <Explorer studioHref={into("/app/studio")} />
            </div>
          </section>

          {/* See the work. Understand the cost.: the design's whole house (with the sample's three figures), kitchen and
              exterior, each half before and half after. */}
          <section id="nx-renovation" className={`${WRAP} scroll-mt-6 pb-4 pt-12 sm:pt-16`} data-reveal>
            <div id="see" className="scroll-mt-6 border-t border-[#2c342d] pt-12 sm:pt-[70px]">
              <div className="mb-8 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] lg:items-end">
                <div>
                  <Eyebrow>From potential to a plan</Eyebrow>
                  <h2 className={`${H2} mt-4 text-[36px] sm:text-[50px]`}>
                    See the work.
                    <span className="block">Understand the cost.</span>
                  </h2>
                </div>
                <p className="max-w-[340px] text-[16px] leading-relaxed text-[#aeb7aa]">Visualize the possibilities, then make the scope and budget yours.</p>
              </div>
              <BeforeAfter picturesOn={pictures !== null} planHref={into("/app/studio")} />
            </div>
          </section>

          {/* Straightforward pricing: the first analysis free, then three ways to go on. */}
          <section id="nx-pricing" className={`${WRAP} scroll-mt-6 pb-4 pt-12 sm:pt-16`} data-reveal>
            <div id="pricing" className="scroll-mt-6 border-t border-[#2c342d] pt-12 sm:pt-[70px]">
              <div className="mx-auto mb-10 max-w-[760px] text-center">
                <Eyebrow>Straightforward pricing</Eyebrow>
                <h2 className={`${H2} mt-4 text-[36px] sm:text-[50px]`}>
                  {plans.free.first > 0 ? (
                    <>
                      Start free.
                      <span className="block">Choose what you need next.</span>
                    </>
                  ) : (
                    <>
                      Pay for what you analyze.
                      <span className="block">Choose what you need.</span>
                    </>
                  )}
                </h2>
                <p className="mx-auto mt-4 max-w-[600px] leading-relaxed text-[#c9cec6]" data-pricing-lede>
                  {plans.free.first > 0 ? `Try ${plans.free.first === 1 ? "one listing analysis" : `${plans.free.first} listing analyses`} free. Then pay per analysis, search an area, or choose a monthly plan.` : "Pay per analysis, search an area, or choose a monthly plan."}
                </p>
              </div>
              <PlanCards offer={offer} sample={{ href: "#nx-sample", label: "Explore a sample" }} landing />
            </div>
          </section>

          {/* A few clear answers: the design's five questions. */}
          <section id="faq" className={`${WRAP} scroll-mt-6`}>
            <div className="grid grid-cols-1 gap-8 pb-16 pt-16 sm:pt-[76px] lg:grid-cols-[500px_1fr] lg:gap-20">
              <div>
                <Eyebrow className="text-[10px] sm:text-[11px]">A few clear answers</Eyebrow>
                <h2 className={`${H2} mt-4 text-[34px] sm:text-[41px]`}>
                  Before your
                  <Then>next move.</Then>
                </h2>
              </div>
              <div className="divide-y divide-[#2c342d] border-y border-[#2c342d]">
                {answers.map((f) => (
                  <Answer key={f.q} q={f.q} a={f.a} />
                ))}
              </div>
            </div>
          </section>

          {/* A more informed next step: the closing band */}
          <section className={`${WRAP} pb-12`} data-reveal>
            <div className="grid grid-cols-1 gap-7 rounded-[17px] border border-[#2f3d30] bg-[#1c2a17] bg-[radial-gradient(60%_90%_at_15%_0%,#22331f_0%,rgb(28_42_23_/_0)_70%)] px-6 py-9 sm:px-11 sm:py-11 lg:grid-cols-[1fr_220px] lg:items-center">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#aeb7aa]">A more informed next step</p>
                <p className="mt-4 text-[38px] font-medium leading-[1.05] tracking-[-0.05em] text-[#f3f3ed] sm:text-[48px]">
                  Know the deal.
                  <span className="block text-[#ffbe95]">Before it&apos;s your deal.</span>
                </p>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
                <a href="#nx-sample" className="btn-accent min-h-[50px] justify-center rounded-[7px] px-6" data-closing-start>
                  Explore sample analysis <span aria-hidden>↗</span>
                </a>
                <Link href={signedIn ? "/app" : "/sign-in"} className="inline-flex min-h-[46px] items-center justify-center rounded-[7px] border border-[#59625a] px-6 text-sm font-medium text-white hover:border-white">
                  Open workspace
                </Link>
              </div>
            </div>
          </section>
        </main>
      </SampleDealProvider>

      <footer className={WRAP}>
        <div className="flex flex-col gap-4 py-6 text-[11px] text-[#aeb7aa] md:flex-row md:items-center md:justify-between md:gap-8">
          <Logo size="sm" tone="light" />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span>Sample data and AI concepts</span>
            <PublicLinks className="[&_a:hover]:text-white" />
            <LegalLinks className="[&_a:hover]:text-white" />
            <ContactLine className="[&_a:hover]:text-white" />
          </div>
          {/* Kept on one line: with the six public pages linked, the row beside it wraps, and this must not. */}
          <a href="#nx-how" className="shrink-0 whitespace-nowrap font-medium text-[#e5e7e0] hover:text-white">
            How it works ↑
          </a>
        </div>
        <p className="pb-8 text-[11px] text-[#8f988f]">Estimates, not appraisals. © {new Date().getUTCFullYear()} RenoFlip.</p>
      </footer>
    </div>
  );
}
