import Image from "next/image";
import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { picturesSetUp } from "@/lib/pictures/enabled";
import { KEEP_UNSAVED_DAYS } from "@/lib/pictures/cleanup";
import type { PictureLimits } from "@/lib/usage/pictures";
import { planSettings } from "@/lib/plans/store";
import { analysesWords, firstWords, money, pictureLimitsOf, type PlanSettings } from "@/lib/plans/settings";
import { billingMode } from "@/lib/billing/me";
import { buying } from "@/lib/billing/rules";
import { PlanCards } from "@/components/billing/plan-cards";
import { withReturn } from "@/lib/auth/return-to";
import { siteWords } from "@/lib/site";
import { lookupWords } from "@/lib/data/lookup-words";
import { Logo } from "@/components/ui/logo";
import { Icon, type IconName } from "@/components/ui/icon";
import { VerdictBadge } from "@/components/ui/verdict";
import kitchenConcept from "@/public/brand/concept-kitchen.jpg";
import { StepArt, ZipMapArt } from "@/components/landing/art";
import { BeforeAfter } from "@/components/landing/before-after";
import { HeroBand } from "@/components/landing/hero-band";
import { HeroHouse } from "@/components/landing/hero-house";
import { SampleDealPanel, SampleDealProvider, StrategyChooser } from "@/components/landing/sample-deal";
import { StartBox } from "@/components/landing/start-box";
import { Reveal } from "@/components/landing/reveal";
import { COSTS_IN_GENERAL } from "@/lib/pricing/words";
import { ContactLine, LegalLinks } from "@/components/legal/legal-page";
import { legalContact } from "@/lib/legal";

/*
 * The landing page. Since 2026-12-01 it wears the owner's design concept (flip-studio-concept): a dark first screen
 * (the bar, the headline with its peach second line, the ways in as a dark panel, the sample house half before and half
 * after with what it leaves), then the light page with the numbers first (the sample deal) and the pictures after (which
 * work pays, the kitchen before/after), its headings larger with a quieter second line, a dark closing band. The figures
 * rise into place when first seen (components/landing/roll.tsx) and the sections below the first screen rise in as they
 * are reached (components/landing/reveal.tsx); neither changes a word, and both are still under prefers-reduced-motion.
 *
 * Before that, the light edition of the owner's design (2026-11-27). Since 2026-11-29 it says in its first
 * screen what RenoFlip is: it finds houses for sale worth a look in the zip codes you give it, or checks one house you
 * bring, and tells you what to offer, what to renovate, what you put in and what you would make. Then: how it works,
 * the two ways in, a sample result to play with, the renovation pictured, which work pays, the pricing, the answers.
 * Since 2026-11-30 the first screen has a picture: a made-up house with spots to open and a before-and-after to drag
 * (components/landing/hero-house.tsx), beside the words from a laptop up; on a narrower screen a band of the same
 * picture stands over the form (components/landing/hero-band.tsx) and the picture itself follows it. And
 * the steps and the two ways in each have a drawing (components/landing/art.tsx).
 *
 * Every claim on it is true of what RenoFlip does today on this deployment, or is marked: the sample deal as SAMPLE
 * DATA (worked out by RenoFlip's own engine), the concept pictures as AI-made illustrations, the paid plans as coming
 * soon. With real sold prices connected (lib/data/house-data.ts) it says so, says what has not been tested yet, and
 * offers the deal finder (which needs them); without, it says the numbers are a demo. It says AI pictures exist only
 * where they are set up. The free first analyses' number, and the paid offers' prices and what they give, are the
 * settings the server enforces (lib/plans; the pricing of 2026-12-01: the first listing analysis free, once per
 * account; a single listing analysis; the monthly plan): the paid offers say "coming soon" unless a live Stripe key is
 * connected AND the owner's Selling switch is on (lib/billing/rules.ts buying), and only then is there a way to buy.
 */

const faq = (realSales: boolean, pictures: PictureLimits | null, plans: PlanSettings, onSale: boolean) => [
  {
    q: "What does RenoFlip do?",
    a: `It helps you decide whether a house is worth buying to renovate and sell again. ${realSales ? "Find deals looks through the homes of one kind for sale in up to five ZIP codes, in your price range, and gives each one a first look. " : ""}A full analysis reads a house's photos room by room, prices the work, compares the house with homes sold around it, and works out the most you can offer, the cash you need and what is left after every cost. Then Deal Studio lets you change the price, the plan and the timeline, and every number follows.`,
  },
  { q: "Is this an appraisal?", a: "No. It is a decision tool built the way a good appraiser and a good flipper think: comparable sales with visible adjustments, a ceiling for the neighborhood, and deal math with every assumption on the page. Verify before you close. The sample deal on this page is made up: its house, values and costs are illustrations." },
  {
    q: "What counts as a full analysis?",
    a: `A run that gives a result.${realSales ? " A house from Find deals with no photos counts too when it is worked from the repair choice you pick." : ""} ${plans.free.first > 0 ? `${firstWords(plans.free.first)}, once per account; after that each full analysis is a single analysis you buy or one of the monthly plan's.` : "Each full analysis is a single analysis you buy or one of the monthly plan's."} A run that ends without a result (${realSales ? "no photos and no repair choice" : "no photos"}, no price, a listing site that would not give its page, a failure on our side) uses nothing: trying it again is not a second charge. Neither do Quick numbers${realSales ? ", Find deals searches" : ""}, reopening a saved report, or anything you change in Deal Studio afterwards.`,
  },
  { q: "What happens when I change the sample's price?", a: "The buying costs, the loan interest and the profit are worked out again together, by the same engine a result runs on, and the profit turns green, amber or red by a result's own rule: green when it makes the target and still leaves a profit if the house sells for 10% less and the work costs 20% more, amber when it is a profit short of either, red when nothing is left. The most you can offer stays where it is: it comes from the resale value, the work and the target, not from the price, and the line on the slider shows where your price sits against it. Choosing more or less renovation changes the sample's work, its resale value and its hold together." },
  realSales
    ? { q: "Where do the comps come from?", a: "From county public records of sold homes, read through a data service. Each sale used is shown with its address, its date and its price, so you can check it. When no sold prices can be found for a house (no address, no record of it, or the month's lookups are used up), nothing is made up in their place: the result says why, shows the photo reading and what the renovation costs, and asks you for the resale value you expect, to finish the math on your own number. The photo reading is always real." }
    : { q: "Where do the comps come from?", a: "Here they are demo data: the sales behind the resale numbers are made up, and every number built on them is marked DEMO. Real recorded-sale data is being connected next, one area at a time. The photo reading is real today." },
  realSales
    ? { q: "How accurate is the resale value?", a: "Not measured yet. The sold prices are real, but the method that turns them into a resale value after the work (often called ARV, the after-repair value) has not been measured against completed flips yet, and its adjustment rates are placeholders. So each result shows how solid its own comparable sales are: the resale value carries High, Medium or Low confidence, with the reason and a range, and every figure that rests on it is marked “est.”. Where the comparable sales are solid (High or Medium), the verdict is the numbers' own, and can be GO. Where they are weak (Low: fewer than 5 sold homes to compare, their prices 18% or more apart, or a search that had to go past a mile or a year to find them), the offer and the profit are worked from no more than the low end of the range, and where the numbers still work the verdict says CHECK THE COMPS, not GO. Public records do not say what condition a home sold in, so the confidence is Medium at most today. When the model has been tested against completed flips (it sees only what was known on purchase day, and its resale value is compared with the actual resale), that measured accuracy will be shown beside every resale value." }
    : { q: "How accurate is the resale value?", a: "Not measured yet, because this site runs on demo sales. When the model has been tested against completed flips (it sees only what was known on purchase day, and its resale value after the work, often called ARV, the after-repair value, is compared with the actual resale), that measured accuracy will be shown beside every resale value." },
  realSales
    ? { q: "What is the block's ceiling?", a: "Public records do not say which homes were renovated. So we take the sold homes of similar size found around the house, in its zip code, over the last year and find the price per square foot the dearest tenth of them cleared. When the resale value lands close to that, the report tells you not to put a $60k kitchen in a house that will not pay for it. And when the homes sold right around the house went for more, it says the ceiling is not known instead of guessing. For a real house the ceiling is a guide: it sets the finish level the plan advises and takes no line out of it." }
    : { q: "What is the block's ceiling?", a: "We take every renovated sale in the neighborhood over the last year and find the price per square foot the top decile clears. If the comp math says $700k but the block has never cleared $640k, the report says $640k, and tells you not to put a $60k kitchen in a house that will not pay for it." },
  ...(realSales
    ? [
        {
          q: "How does Find deals decide a home is hot?",
          a: "It compares each home for sale with homes of its kind sold within a mile in the last year, in the ZIP codes you search, takes off the repair you chose and every cost of the deal, and calls a home hot when at least the profit you asked for is left at the asking price, on solid sales: five or more homes like it, sold nearby at prices close together. Where they are fewer, or far apart, the home is marked Check the comps instead and worked from the low end of what they sold for, as a full analysis would be; checking it looks again the way a full analysis does, wider where there are few sales. That profit is coloured by a result's own rule: green only if it would still be a profit with the value 10% lower and the repair 20% higher, amber if not. It is a first look, not a verdict: no photos are read, the repair is your guess, and public records run about three months behind. A hot home is a home to look at. Check it with a full analysis before you offer.",
        },
      ]
    : []),
  { q: "What if the listing site blocks the link?", a: "Some portals block automated reads some of the time. When that happens the page says so and you drop the photos in directly, or use the browser button on the listing's own page, which hands over the photos your browser already has. Everything else works the same." },
  onSale
    ? {
        q: "What does it cost?",
        a: `${plans.free.first > 0 ? `${firstWords(plans.free.first)}, once per account, with no card asked for. After that, ` : ""}a single listing analysis is ${money(plans.report.priceCents)}${plans.report.analyses === 1 ? "" : ` for ${analysesWords(plans.report.analyses)}`}, or the monthly plan is ${money(plans.plan.priceCents)} for ${analysesWords(plans.plan.analyses)} in each billing cycle (no rollover; when they are used, a single analysis or the next cycle). Payments are taken by Stripe, and the plan can be cancelled any time. What is sold is more of the same analysis: its resale estimate has not been measured against completed flips yet.`,
      }
    : {
        q: "What does it cost?",
        a: `${plans.free.first > 0 ? `${firstWords(plans.free.first)}, once per account, and no card is asked for. ` : ""}After that RenoFlip will sell a single listing analysis for ${money(plans.report.priceCents)} and a monthly plan, ${money(plans.plan.priceCents)} for ${analysesWords(plans.plan.analyses)} in each billing cycle. Buying is not open yet: nothing under Pricing can be bought today.`,
      },
  pictures
    ? {
        q: "What else is coming?",
        a: onSale
          ? "Planned: browsing a ZIP code's homes for sale as a paid search, white-label reports for agents, an API for platforms, a published accuracy number for your metro, and virtual staging as a paid add-on (today staged pictures come within a monthly allowance)."
          : "Planned: browsing a ZIP code's homes for sale as a paid search, white-label reports for agents, an API for platforms, a published accuracy number for your metro, and virtual staging as a paid add-on (today it is free within a monthly allowance; nothing is for sale now).",
      }
    : { q: "What else is coming?", a: "Planned: white-label reports for agents, an API for platforms, and a published accuracy number for your metro." },
  ...(pictures
    ? [
        {
          q: "How do the AI pictures work?",
          a: `In Deal Studio you can have RenoFlip draw a room refreshed (a cosmetic refresh), remodeled (a full remodel), as your plan has it, or staged for listing photos, from a photo of it: the listing's own photo the analysis read, or one of your own. A picture is drawn only when you ask for it; “Picture the whole house” draws one for each room that needs work, after telling you how many of your month's pictures it uses, and stops if you leave the page. The photo is sent to OpenAI to draw the picture. By default OpenAI does not train its models on what is sent through its API, and it may keep it for up to 30 days to check for abuse. Every picture is an AI concept: it shows a possible look, not the house's condition, hidden problems or what it will sell for, and it says so on the picture itself. A staged picture says “virtually staged”, as many listing rules require. Today each person can make ${pictures.monthlyPictures} renovation picture${pictures.monthlyPictures === 1 ? "" : "s"} and ${pictures.monthlyStaging} staged one${pictures.monthlyStaging === 1 ? "" : "s"} a month, free.`,
        },
      ]
    : []),
  pictures
    ? { q: "Who can see my deals?", a: `You, and RenoFlip's owner, who runs the site and can see saved deals, the AI pictures and the photos they were made from, yours or the listing's, to support you and check the service. Nobody else. Photos are read to analyze the house, and a room's photo is sent to OpenAI when you ask for a picture of it; they are not used for anything else. When you make an AI picture of a room, that one photo and the picture are kept with your deal and deleted with it; pictures on a result you don't save are deleted once they are over ${KEEP_UNSAVED_DAYS} days old, the next time you make a picture. RenoFlip keeps no other photo: your other uploads are not kept, and a saved deal keeps only the addresses of the listing's photos, which RenoFlip fetches from the listing's site when you open a room. AI pictures are for your own evaluation of the house.` }
    : { q: "Who can see my deals?", a: "You, and RenoFlip's owner, who runs the site and can see saved deals to support you and check the service. Nobody else. Photos are analyzed and not used for anything else. RenoFlip keeps no listing photos: a saved deal keeps only their addresses, and a room view fetches the photo from the listing's site when you open it." },
  {
    q: "What does RenoFlip record about visits?",
    a: "When you are signed in, RenoFlip keeps your account with each page you open: the page, the time, the city your internet address is in, the kind of device, the browser or app, and the site or ad that sent you. When you are not signed in, it keeps the same without an account, under a code that changes every day; it never keeps your internet address and sets no cookie. Visits are deleted after about 13 months.",
  },
  // RenoFlip's general address (the owner, 2026-11-30: "use this email to contact us as well"; lib/legal.ts legalContact).
  { q: "How do I reach you?", a: `Write to ${legalContact()}. It is the one address for everything: a question about a result, a problem with the site, a charge or a refund, or what RenoFlip keeps about you.` },
];

const NAV_LINKS = [
  ["#how", "How it works"],
  ["#deal", "Sample result"],
  ["#pricing", "Pricing"],
  ["#faq", "FAQ"],
] as const;


/** The landing's top bar, on the dark first screen (the redesign of 2026-12-01). */
function Nav({ signedIn }: { signedIn: boolean }) {
  return (
    <header className="on-night mx-auto max-w-[1280px] px-4 sm:px-7">
      <div className="flex h-[76px] items-center justify-between gap-3 border-b border-[#343b34] sm:h-[86px] sm:gap-6">
        {/* Wrapped: the logo's own inline-flex would win over a hidden put on it. */}
        <span className="sm:hidden">
          <Logo size="sm" tone="light" />
        </span>
        <span className="hidden sm:inline-flex">
          <Logo tone="light" />
        </span>
        <nav aria-label="On this page" className="hidden items-center gap-7 text-sm font-medium text-[#c9cec6] lg:flex">
          {NAV_LINKS.map(([href, label]) => (
            <a key={href} href={href} className="transition-colors hover:text-white">
              {label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2 sm:gap-3">
          {signedIn ? (
            <Link href="/app" className="btn-accent px-4 sm:px-5">
              <span className="sm:hidden">Workspace</span>
              <span className="hidden sm:inline">Open workspace</span>
            </Link>
          ) : (
            <>
              <Link href="/sign-in" className="hidden text-sm font-semibold text-[#e5e7e0] transition-colors hover:text-white sm:block">
                Sign in
              </Link>
              <Link href="/sign-up" className="btn-accent px-3.5 sm:px-5">
                Start free
              </Link>
            </>
          )}
          <details className="mnav relative lg:hidden">
            <summary className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-[9px] border border-[#454d44] bg-[#1a201b] text-[#f3f3ed]" aria-label="Menu">
              <Icon name="menu" className="mnav-open h-5 w-5" />
              <Icon name="close" className="mnav-close h-5 w-5" />
            </summary>
            <nav className="absolute right-0 top-13 z-30 w-60 rounded-[12px] border border-[#dfe3e8] bg-white p-2 text-[15px] text-[#141820] shadow-[0_24px_60px_-24px_rgb(20_24_32_/_0.35)]">
              {NAV_LINKS.map(([href, label]) => (
                <a key={href} href={href} className="block rounded-[8px] px-3 py-2.5 hover:bg-[#f1f3f6]">
                  {label}
                </a>
              ))}
              {!signedIn && (
                <Link href="/sign-in" className="block rounded-[8px] px-3 py-2.5 hover:bg-[#f1f3f6] sm:hidden">
                  Sign in
                </Link>
              )}
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}

/** The light edition's small capitalised line: grey, spaced out. */
function Eyebrow({ children, tone = "text-[#5d6574]", center = false }: { children: React.ReactNode; tone?: string; center?: boolean }) {
  return <p className={`text-xs font-bold uppercase tracking-[0.16em] ${tone} ${center ? "text-center" : ""}`}>{children}</p>;
}

function H2({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <h2 className={`text-balance text-[36px] font-semibold leading-[1.04] tracking-[-0.06em] text-[#141820] sm:text-[54px] ${className}`}>{children}</h2>;
}

/** A heading's second, quieter line (the concept's two-tone headings): the same size, in the page's muted green. */
function Then({ children }: { children: React.ReactNode }) {
  return <span className="block text-[#5f7356]">{children}</span>;
}

/** A section of the page: the same width, the same rule above, the same air. */
function Section({ id, children, className = "" }: { id?: string; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} className={`mx-auto mt-20 max-w-[1280px] scroll-mt-6 border-t border-[#dfe3e8] px-4 pt-16 sm:mt-24 sm:px-7 sm:pt-20 ${className}`} data-reveal>
      {children}
    </section>
  );
}

function Ticks({ items }: { items: string[] }) {
  return (
    <ul className="space-y-2.5 text-[15px] leading-relaxed text-[#2a303b]">
      {items.map((i) => (
        <li key={i} className="flex gap-2.5">
          <Icon name="check" className="mt-1 h-4 w-4 shrink-0 text-good" strokeWidth={2.4} />
          <span>{i}</span>
        </li>
      ))}
    </ul>
  );
}

export default async function Landing() {
  const { userId } = await auth();
  const signedIn = Boolean(userId);
  const primaryHref = signedIn ? "/app" : "/sign-up";
  const primaryLabel = signedIn ? "Open workspace" : "Start free";
  // The number on the page is the number that is enforced.
  const plans = await planSettings();
  // The free first analyses, once per account (2026-12-01): "Your first full analysis free".
  const freeFirst = firstWords(plans.free.first);
  // On sale to everyone only with a live Stripe key connected and the owner's switch on; otherwise "coming soon".
  const onSale = buying({ mode: billingMode(), selling: plans.selling, admin: false }).public;
  // Are real sold prices connected? The page says what is true either way, and offers the deal finder only then.
  const rentcast = rentcastFromEnv();
  const realSales = rentcast !== null;
  // The sold-price lookups as the server enforces them: the budget everyone shares, and one person's share of it where
  // that is smaller (lib/data/lookup-words.ts, on the budget in force): never more for one person than for everyone.
  const lookups = rentcast ? lookupWords(rentcast.budget) : null;
  // "Find the flip" only where the deal finder can search (lib/site.ts).
  const headline = siteWords(realSales).lines;
  // The page says AI pictures exist only where they are set up, with the allowance the server enforces.
  const pictures = picturesSetUp() ? pictureLimitsOf(plans) : null;
  /** A page of the workspace: a signed-out visitor creates an account first, and lands there after. */
  const into = (path: "/app/find" | "/app/analyze" | "/app/quick" | "/app/extension" | "/app/billing") => (signedIn ? path : withReturn("/sign-up", path));

  const steps: { icon: IconName; title: string; text: string }[] = [
    {
      icon: "search",
      title: "Find a house, or bring one",
      text: realSales
        ? "Search up to five ZIP codes for one kind of home in your price range: each home found for sale gets a first look, and the promising ones stand out on a map. Or paste a listing's link, use the browser button, or drop in its photos."
        : "Paste a listing's link, use the browser button on the listing's page, or drop in its photos with the asking price.",
    },
    { icon: "camera", title: "The photos are read, room by room", text: `Each room gets a condition score, what needs work and what is worth keeping. That becomes a renovation plan, priced line by line at ${COSTS_IN_GENERAL} (type your own), with a reserve for what photos cannot show.` },
    {
      icon: "calculator",
      title: "The research and the math",
      text: `${realSales ? "The house is compared with homes sold around it, from public records, every sale listed." : "The house is compared with sold homes: demo data on this site for now, and marked DEMO."} Then every cost of the deal is counted: buying, the work, the loan, holding and selling. You get the most you can offer, the cash you need and what is left for you.`,
    },
    pictures
      ? { icon: "sparkle", title: "Make the plan yours, and see a room after it", text: `Change the price, a room's work, your crew's prices or the timeline, and every number follows. Ask for a picture of a room and RenoFlip draws an AI concept of it after the work in your plan (${pictures.monthlyPictures} a month). Save it, export it, print it.` }
      : { icon: "sliders", title: "Make the plan yours", text: "Change the price, a room's work, your crew's prices or the timeline, and every number follows. Save it, export it, print it." },
  ];

  return (
    <div className="flex-1 bg-[#f4f4ef] text-[#141820]">
      <Reveal />
      <SampleDealProvider>
        {/* The first screen, dark (the redesign of 2026-12-01, from the owner's design concept): the bar, what RenoFlip
            is, the two ways in, and the sample house with what it leaves. */}
        <div className="bg-[#111611] text-[#f3f3ed]">
          <Nav signedIn={signedIn} />
        </div>

        <main>
          <div className="bg-[#111611] bg-[radial-gradient(55%_60%_at_78%_38%,#1d2a1f_0%,rgb(17_22_17_/_0)_70%)] text-[#f3f3ed]">
            <section className="mx-auto grid max-w-[1280px] grid-cols-1 items-center gap-x-8 gap-y-10 px-4 pb-16 pt-10 sm:px-7 sm:pb-20 sm:pt-14 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:pt-12 xl:gap-x-14 xl:pt-16" data-hero>
              <div className="mx-auto w-full min-w-0 max-w-[900px] text-center lg:max-w-none lg:text-left">
                <p className="text-center text-xs font-bold uppercase tracking-[0.16em] text-[#aeb7aa] lg:text-left">
                  <span className="mr-2.5 inline-block h-1.5 w-1.5 rounded-full bg-[#ff8055] align-middle" aria-hidden />
                  For house flippers, contractors and small investors
                </p>
                {/* Two lines at every width: the size follows the screen on a phone, so the longer line never wraps. */}
                <h1 className="fade-up mt-5 whitespace-nowrap text-[clamp(30px,9.4vw,46px)] font-bold leading-[1.02] tracking-[-0.065em] sm:text-[68px] lg:text-[clamp(42px,4.35vw,66px)]" data-hero-title>
                  <span className="block text-[#f3f3ed]">{headline[0]}</span>
                  <span className="block text-[#ffbe95]">{headline[1]}</span>
                </h1>
                <p className="mx-auto mt-6 max-w-[640px] text-pretty text-[17px] leading-relaxed text-[#c9cec6] sm:text-[18px] lg:mx-0 lg:text-[16px] xl:text-[18px]" data-hero-lede>
                  {realSales ? "RenoFlip looks through the homes for sale in your ZIP codes, or checks one house you bring. " : "RenoFlip checks a house you bring. "}
                  {realSales ? "It reads the photos room by room, compares the house with homes sold nearby, and tells you " : "It reads the photos room by room, prices the work, and tells you "}
                  <strong className="font-semibold text-white">what to offer, what to renovate, how much you put in and what you would make</strong>
                  {pictures ? `. When you ask, it draws a room as it could look after the work (an AI concept, ${pictures.monthlyPictures} a month).` : "."}
                </p>
                <HeroBand />
                <StartBox signedIn={signedIn} finder={realSales} free={plans.free.first > 0} dark />
                <ul className="mx-auto mt-6 flex max-w-[720px] flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm font-semibold text-[#e5e7e0] lg:justify-start" data-hero-facts>
                  {[plans.free.first > 0 ? freeFirst : "Pay per analysis", "No card to start", "About a minute per house"].map((t) => (
                    <li key={t} className="flex items-center gap-1.5">
                      <Icon name="check" className="h-4 w-4 text-good-tint" strokeWidth={2.4} />
                      {t}
                    </li>
                  ))}
                </ul>
                {/* The second way in: the sample result, to play with first (it is marked SAMPLE DATA where it stands). */}
                <p className="mt-4 text-sm lg:text-left">
                  <a href="#deal" className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-[#ffbe95] underline-offset-4 hover:underline" data-hero-sample-link>
                    Or try the numbers on a sample house first
                    <Icon name="arrow" className="h-4 w-4 rotate-90" />
                  </a>
                </p>
                <p className="mx-auto mt-3 max-w-[700px] text-xs leading-relaxed text-[#a6ada6]" data-hero-honest>
                  {realSales
                    ? "The photo reading and the sold prices are real. The resale value built on them is an estimate, and each result says how solid its own comparable sales are: High, Medium or Low confidence, with a range. Where no sold prices can be found for a house, nothing is made up: when its living area is known, you get the photo reading and the renovation's cost, and enter the resale value you expect."
                    : "The photo reading is real; the sales behind the resale numbers are demo data, and every number built on them is marked DEMO."}
                </p>
              </div>

              {/* The picture: a sample of what RenoFlip points out, on a made-up house, and what the sample leaves */}
              <HeroHouse />
            </section>
          </div>

          {/* What a result tells you: the sample, to play with (the numbers lead; the pictures come later). */}
          <section className="mx-auto max-w-[1280px] scroll-mt-6 px-4 pt-16 sm:px-7 sm:pt-20" data-reveal>
            <div className="mx-auto mb-8 max-w-[780px] text-center">
              <Eyebrow center>What you get back</Eyebrow>
              <H2 className="mt-3">
                The deal in one line.
                <Then>Before you commit.</Then>
              </H2>
              <p className="mx-auto mt-4 max-w-[640px] leading-relaxed text-[#596170]">A result puts the deal in one line: what the house is for sale at, the most to offer, what you put in, about what it sells for and about what you make. Try it on a sample house: move the price, change the renovation, and watch what is left.</p>
            </div>
            <SampleDealPanel cta={{ href: signedIn ? "/app/analyze" : primaryHref, label: "Check a real house" }} realSales={realSales} />
          </section>

          {/* How it works */}
          <Section id="how">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_1fr] lg:items-end">
              <div>
                <Eyebrow>How it works</Eyebrow>
                <H2 className="mt-4">
                From a listing to a decision.
                <Then>In four steps.</Then>
              </H2>
              </div>
              <p className="max-w-md leading-relaxed text-[#596170] lg:justify-self-end">RenoFlip does the desk work behind an offer in about a minute, and shows it so you can check it. It does not replace walking the house.</p>
            </div>
            <ol className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" data-how>
              {steps.map((s, i) => (
                <li key={s.title} className="relative flex flex-col rounded-[16px] border border-[#dfe3e8] bg-white p-6">
                  <StepArt step={i as 0 | 1 | 2 | 3} room={pictures !== null} className="mb-5 h-auto w-full" />
                  <div className="flex items-center justify-between">
                    <span className="flex h-11 w-11 items-center justify-center rounded-[11px] bg-[#141820] text-white">
                      <Icon name={s.icon} className="h-5 w-5" />
                    </span>
                    <span className="tabular text-[40px] font-bold leading-none tracking-[-0.06em] text-[#e3e6eb]" aria-hidden>
                      {i + 1}
                    </span>
                  </div>
                  <h3 className="mt-5 text-[19px] font-bold leading-snug tracking-[-0.02em]">
                    <span className="sr-only">Step {i + 1}: </span>
                    {s.title}
                  </h3>
                  <p className="mt-2.5 text-[15px] leading-relaxed text-[#596170]">{s.text}</p>
                </li>
              ))}
            </ol>
          </Section>

          {/* Two ways in */}
          <Section id="ways">
            <div className="mx-auto max-w-2xl text-center">
              <Eyebrow center>{realSales ? "Two ways in" : "Where to start"}</Eyebrow>
              <H2 className="mt-4">
              {realSales ? (
                <>
                  Start from an area.
                  <Then>Or from a house.</Then>
                </>
              ) : (
                "Start from a house."
              )}
            </H2>
            </div>
            <div className={`mt-10 grid grid-cols-1 gap-5 ${realSales ? "lg:grid-cols-2" : "mx-auto max-w-2xl"}`} data-ways>
              {realSales && (
                <article className="flex flex-col overflow-hidden rounded-[18px] border border-[#dfe3e8] bg-white p-7 sm:p-8" data-way="area">
                  <ZipMapArt className="-mx-7 -mt-7 mb-6 block h-[150px] w-[calc(100%+3.5rem)] max-w-none sm:-mx-8 sm:-mt-8 sm:mb-7 sm:h-[170px] sm:w-[calc(100%+4rem)]" />
                  <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 items-center justify-center rounded-[11px] bg-[#fff1ea] text-[#b9411d]">
                      <Icon name="map" className="h-5 w-5" />
                    </span>
                    <h3 className="text-[22px] font-bold tracking-[-0.03em]">Find deals by ZIP code</h3>
                  </div>
                  <p className="mt-4 leading-relaxed text-[#596170]">You don&apos;t have a house yet. RenoFlip looks through what is for sale where you buy and points at the ones worth your time.</p>
                  <div className="mt-5">
                    <Ticks
                      items={[
                        "Pick up to five ZIP codes, the kind of home, a price range, the profit you want and how much repair you expect.",
                        "Each home of that kind for sale in your range (up to 500 are read in a ZIP code) is compared with homes like it sold within a mile in the last year.",
                        "The hot ones stand out on a map. Look closer at the best five, or run a full analysis on one.",
                      ]}
                    />
                  </div>
                  <p className="mt-5 text-xs leading-relaxed text-[#626a77]">A first look, not a verdict: no photos are read until the full analysis, and the repair is your guess.</p>
                  <div className="mt-auto pt-6">
                    <Link href={into("/app/find")} className="btn-primary">
                      Find deals
                      <Icon name="arrow" className="h-4 w-4" />
                    </Link>
                  </div>
                </article>
              )}
              <article className="flex flex-col overflow-hidden rounded-[18px] border border-[#dfe3e8] bg-white p-7 sm:p-8" data-way="house">
                {/* The kitchen concept's "before" half (the file holds before | after): an illustration of a listing photo. */}
                <div className="relative -mx-7 -mt-7 mb-6 h-[150px] overflow-hidden bg-[#e9ecf0] sm:-mx-8 sm:-mt-8 sm:mb-7 sm:h-[170px]" data-way-picture>
                  <div className="absolute inset-y-0 left-0 w-[200%]">
                    <Image src={kitchenConcept} alt="Illustration of a dated kitchen, as a listing photo might show it" fill placeholder="blur" sizes="(min-width: 1280px) 1210px, (min-width: 1024px) calc(100vw - 76px), calc(200vw - 64px)" className="object-cover object-[0%_58%]" />
                  </div>
                  <span className="absolute left-3 top-3 rounded-[4px] bg-black/65 px-2 py-1 text-[11px] font-semibold leading-tight text-white">AI-generated illustration: not a real house</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-[11px] bg-[#fff1ea] text-[#b9411d]">
                    <Icon name="home" className="h-5 w-5" />
                  </span>
                  <h3 className="text-[22px] font-bold tracking-[-0.03em]">Check one house</h3>
                </div>
                <p className="mt-4 leading-relaxed text-[#596170]">You have a listing in mind. RenoFlip works out whether it is worth an offer, and how much.</p>
                <div className="mt-5">
                  <Ticks
                    items={[
                      "Paste the listing's link, use the browser button on its page, or drop in the photos with the asking price.",
                      "The photos are read room by room into a renovation plan you can change line by line.",
                      "The offer, the cash, the resale and the profit on one page you can save, export and print.",
                    ]}
                  />
                </div>
                <p className="mt-5 text-xs leading-relaxed text-[#626a77]">One full analysis for each house{plans.free.first > 0 ? `; ${freeFirst.charAt(0).toLowerCase()}${freeFirst.slice(1)}` : ""}.</p>
                <div className="mt-auto pt-6">
                  <Link href={into("/app/analyze")} className="btn-primary">
                    Check a house
                    <Icon name="arrow" className="h-4 w-4" />
                  </Link>
                </div>
              </article>
            </div>
          </Section>

          {/* Numbers you can check, and what each verdict means */}
          <Section>
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1fr_1.1fr] lg:gap-16">
              <div>
                <Eyebrow>Numbers you can check</Eyebrow>
                <H2 className="mt-4">It shows its work.</H2>
                <p className="mt-5 max-w-md leading-relaxed text-[#596170]">A number you cannot check is a guess. Everything behind a result is on the page, and what is not proven yet says so.</p>
              </div>
              <div className="space-y-5 text-[15px] leading-relaxed text-[#596170]">
                <p>
                  <strong className="text-[#141820]">Every assumption is yours to change.</strong> The most you can offer comes from the same purchase, renovation, loan and selling-cost math as the profit. Change the target, the loan or the costs and both follow.
                </p>
                <p>
                  <strong className="text-[#141820]">The unknowns stay visible.</strong> A good financial result does not check the house. {realSales ? "Nothing is made up: where no sold prices are found for a house, the result says so and asks for the resale value you expect. And where a house's comparable sales are weak, the result is worked from no more than the low end of the resale range, and says CHECK THE COMPS where it would have said GO." : "Made-up numbers stay marked DEMO."}
                </p>
                <p>
                  <strong className="text-[#141820]">The bad case is always run.</strong> Every report tries a lower resale price with more renovation (resale −10%, work +20%), which can turn an attractive margin into a loss, and shows what one more month costs.
                </p>
              </div>
            </div>
            {/* With real sold prices connected, CHECK THE COMPS stands where a GO would on weak comparable sales (lib/engine/gate.ts). */}
            <div className="mt-12 grid grid-cols-1 gap-2.5 text-sm sm:grid-cols-2 lg:grid-cols-4" data-verdict-key>
              {(
                [
                  ["GO", "the money works, even with the resale 10% lower and the work 20% higher"],
                  ["TIGHT", "short of the target, or fails that bad-case test"],
                  ["PASS", "you would lose money"],
                  ...(realSales ? ([["CHECK THE COMPS", "the numbers work, but the comparable sales are weak"]] as const) : []),
                ] as const
              ).map(([v, t]) => (
                <div key={v} className="flex items-center gap-2.5 rounded-[10px] border border-[#dfe3e8] bg-white px-3 py-2.5">
                  <VerdictBadge verdict={v} size="sm" />
                  <span className="text-[13px] leading-snug text-[#3d4452]">{t}</span>
                </div>
              ))}
            </div>
          </Section>

          {/* Which work pays: more renovation or more return, on the sample */}
          <Section id="approach">
            <StrategyChooser />
          </Section>

          {/* The renovation, pictured: the design's before-and-after, its AI-made pictures marked as such */}
          <Section id="see">
            <div className="mb-10 grid grid-cols-1 gap-6 lg:grid-cols-[1.3fr_1fr] lg:items-end">
              <div>
                <Eyebrow>See how it could look</Eyebrow>
                <H2 className="mt-4">The house, after the work.</H2>
              </div>
              <p className="max-w-md leading-relaxed text-[#596170] lg:justify-self-end">
                {pictures
                  ? `On a result you can ask RenoFlip to draw a room refreshed, remodeled or as your plan has it, a room at a time or the whole house in one go, from the listing's own photo or yours: AI concepts, labelled as such, ${pictures.monthlyPictures} a month. Here is an illustration of the idea in a kitchen, tied to a sample budget; the house at the top of the page is another.`
                  : "Explore a kitchen concept, tied to a sample budget. Like the house at the top of the page, it is an illustration of the idea."}
              </p>
            </div>
            <BeforeAfter picturesOn={pictures !== null} />
          </Section>


          {/* Pricing (2026-12-01): the first analysis free, then a single analysis or the monthly plan */}
          <Section id="pricing">
            <div className="mx-auto max-w-2xl text-center">
              <Eyebrow center>Pricing</Eyebrow>
              <H2 className="mt-4">
              {plans.free.first > 0 ? (
                <>
                  Your first analysis is free.
                  <Then>No card.</Then>
                </>
              ) : (
                "Pay for what you analyze."
              )}
            </H2>
              <p className="mt-4 leading-relaxed text-[#596170]" data-pricing-lede>
                {onSale
                  ? `${plans.free.first > 0 ? `${freeFirst}, once per account. ` : ""}After that, a single listing analysis when you need one, or the monthly plan when you analyze often.`
                  : `${plans.free.first > 0 ? `${freeFirst}, once per account. ` : ""}A single listing analysis and the monthly plan come next: buying is not open yet${realSales ? ", and the resale estimate has not been measured against completed flips" : ""}.`}
              </p>
            </div>
            <div className="mt-12 rounded-[18px] border-2 border-[#141820] bg-white p-7 sm:p-9" data-free-plan>
              <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_1.3fr] lg:items-center">
                <div>
                  <div className="flex flex-wrap items-baseline gap-3">
                    <h3 className="text-lg font-bold">Your first analysis</h3>
                    <span className="rounded-full bg-good-soft px-2.5 py-0.5 text-[11px] font-bold text-good">No card needed</span>
                  </div>
                  <div className="mt-4 text-[44px] font-semibold leading-none tracking-[-0.05em]">
                    $0 <span className="text-sm font-normal tracking-normal text-[#596170]">once</span>
                  </div>
                  <p className="mt-3 text-[15px] font-semibold text-[#2a303b]" data-free-allowance>
                    {plans.free.first > 0 ? `${freeFirst}, once per account` : "No free analysis just now"}
                  </p>
                  <p className="mt-1 text-sm text-[#596170]">No card. It counts only when it gives a result; your report stays in your workspace.</p>
                  <Link href={primaryHref} className="btn-accent mt-6">
                    {primaryLabel}
                  </Link>
                </div>
                <Ticks
                  items={[
                    "Photo reading of the listing's photos or yours, room by room",
                    realSales ? "Remodel plan, deal math and stress test, on real sold prices wherever a house can be looked up (an estimate, marked est.)" : "Remodel plan, deal math and stress test, on demo sales data for now",
                    realSales ? "Find deals by ZIP code and Quick numbers, which use up no analysis" : "Quick numbers, which use up no analysis",
                    "Reopening a saved report and changing it in Deal Studio: never a new analysis",
                    ...(lookups ? [`Sold-price lookups: ${lookups.budget}`, `${lookups.uses} ${lookups.runOut}`] : []),
                    ...(pictures ? [`AI concept pictures without a plan: ${pictures.monthlyPictures} of a room after the work and ${pictures.monthlyStaging} staged, each month`] : []),
                    "Deal Studio on every result: change the price, the plan and the timeline; save, export and print",
                  ]}
                />
              </div>
            </div>
            <div className="mt-10 flex flex-wrap items-baseline justify-between gap-3">
              <h3 className="text-lg font-semibold">{onSale ? "After your free analysis" : "After your free analysis: coming soon"}</h3>
              <p className="text-sm text-[#596170]">{onSale ? "Paid through Stripe. Cancel the monthly plan any time." : "Not on sale yet: nothing here can be bought, and no card is asked for."}</p>
            </div>
            <div className="mt-5" {...(onSale ? { "data-paid-plans": "" } : { "data-coming-plans": "" })}>
              <PlanCards
                settings={plans}
                pictures={pictures !== null}
                sale={onSale ? "open" : "soon"}
                report={
                  <Link href={into("/app/billing")} className="btn-primary" data-pricing-buy="report">
                    Buy a single analysis
                  </Link>
                }
                plan={
                  <Link href={into("/app/billing")} className="btn-accent" data-pricing-buy="plan">
                    Start the monthly plan
                  </Link>
                }
              />
            </div>
            {onSale && (
              <p className="mt-4 max-w-3xl text-sm leading-relaxed text-[#596170]" data-pricing-honest>
                What you buy is more of the same analysis your free one gives. Its resale estimate has not been measured against completed flips yet: check the comparable sales before you offer. RenoFlip has one daily limit for everyone together: on a very busy day analyses pause until the next day, paid ones included.
              </p>
            )}
          </Section>

          {/* FAQ */}
          <section id="faq" className="mx-auto mt-20 grid max-w-[1280px] scroll-mt-6 grid-cols-1 gap-10 border-t border-[#dfe3e8] px-4 pb-20 pt-16 sm:mt-24 sm:px-7 sm:pb-24 sm:pt-20 lg:grid-cols-[0.8fr_1.2fr]">
            <div>
              <Eyebrow>A few clear answers</Eyebrow>
              <H2 className="mt-4">
                Before you
                <br />
                start exploring.
              </H2>
            </div>
            <div className="divide-y divide-[#dfe3e8] border-y border-[#dfe3e8]">
              {faq(realSales, pictures, plans, onSale).map((f) => (
                <details key={f.q} className="group py-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[16px] font-semibold [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <Icon name="plus" className="h-5 w-5 shrink-0 text-[#7b8290] transition-transform group-open:rotate-45 motion-reduce:transition-none" />
                  </summary>
                  <p className="mt-3 leading-relaxed text-[#596170]">{f.a}</p>
                </details>
              ))}
            </div>
          </section>

          {/* Closing band */}
          <section className="bg-[#111611] bg-[radial-gradient(50%_80%_at_50%_0%,#1d2a1f_0%,rgb(17_22_17_/_0)_70%)] text-[#f3f3ed]" data-reveal>
            <div className="mx-auto max-w-[1280px] px-4 py-20 text-center sm:px-7 sm:py-28">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#aeb7aa]">Before your next offer</p>
              <p className="mt-5 text-[48px] font-bold leading-none tracking-[-0.065em] sm:text-[84px]">
                Know the deal<span className="text-[#ff8055]">.</span>
              </p>
              <p className="mx-auto mt-5 max-w-md leading-relaxed text-[#c9cec6]">{plans.free.first > 0 ? `${freeFirst}. No card.` : "No card to start."}</p>
              <div className="on-night mt-8 flex flex-wrap items-center justify-center gap-3">
                <Link href={primaryHref} className="btn-accent px-6 py-3.5 text-[15px]">
                  {signedIn ? "Open your workspace" : "Start free"}
                </Link>
                <a href="#deal" className="inline-flex min-h-11 items-center justify-center rounded-[9px] border border-[#454d44] px-5 text-sm font-semibold text-white hover:border-white">
                  Try the sample numbers
                </a>
              </div>
            </div>
          </section>
        </main>
      </SampleDealProvider>

      <footer className="mx-auto max-w-[1280px] px-4 sm:px-7">
        <div className="grid grid-cols-2 gap-x-8 gap-y-10 py-12 text-sm text-[#596170] md:grid-cols-[1.6fr_1fr_1fr_1fr]">
          <div className="col-span-2 md:col-span-1">
            <Logo size="sm" />
            <p className="mt-4 max-w-xs leading-relaxed">{realSales ? "Looks for houses worth a closer look, and works out the numbers before you offer." : "Works out the numbers on a house before you offer."}</p>
            <p className="mt-3 max-w-xs text-xs leading-relaxed text-[#626a77]">Reports are estimates, not appraisals. Verify before you close.</p>
          </div>
          <nav aria-label="This page">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#141820]">RenoFlip</p>
            <ul className="mt-4 space-y-2.5">
              {NAV_LINKS.map(([href, label]) => (
                <li key={href}>
                  <a href={href} className="hover:text-[#141820]">
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <nav aria-label="The workspace">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#141820]">Start</p>
            <ul className="mt-4 space-y-2.5">
              {realSales && (
                <li>
                  <Link href={into("/app/find")} className="hover:text-[#141820]">
                    Find deals by ZIP code
                  </Link>
                </li>
              )}
              <li>
                <Link href={into("/app/analyze")} className="hover:text-[#141820]">
                  Check one house
                </Link>
              </li>
              <li>
                <Link href={into("/app/quick")} className="hover:text-[#141820]">
                  Quick numbers
                </Link>
              </li>
              <li>
                <Link href={into("/app/extension")} className="hover:text-[#141820]">
                  Browser button
                </Link>
              </li>
            </ul>
          </nav>
          <nav aria-label="Your account">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#141820]">Account</p>
            <ul className="mt-4 space-y-2.5">
              {signedIn ? (
                <li>
                  <Link href="/app" className="hover:text-[#141820]">
                    Open workspace
                  </Link>
                </li>
              ) : (
                <>
                  <li>
                    <Link href="/sign-up" className="hover:text-[#141820]">
                      Create an account
                    </Link>
                  </li>
                  <li>
                    <Link href="/sign-in" className="hover:text-[#141820]">
                      Sign in
                    </Link>
                  </li>
                </>
              )}
            </ul>
          </nav>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#dfe3e8] py-6 text-xs text-[#626a77]">
          <span>© {new Date().getUTCFullYear()} RenoFlip</span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <LegalLinks />
            <ContactLine />
          </div>
          <span>Pictures marked as concepts are AI-made illustrations, not real houses. The sample deal is made up.</span>
        </div>
      </footer>
    </div>
  );
}
