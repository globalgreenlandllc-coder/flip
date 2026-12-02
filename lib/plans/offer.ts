/**
 * What the pricing says (2026-12-01, the owner's design concept: "Straightforward pricing. Start free. Choose what you
 * need next."), as plain words for components/pricing/plan-cards.tsx: the first listing analysis free, then three
 * cards, a single analysis, a ZIP-code search and the monthly plan, and "How allowances, searches and estimates
 * work" folded under them. The landing page shows it, and a Plans & pricing page in the workspace can show the same
 * words unchanged.
 *
 * Every price and count is the setting the server enforces (lib/plans/settings.ts): nothing here is typed. What may be
 * bought is `onSale` (lib/billing/rules.ts buying: a live Stripe key AND the owner's Selling switch); off, the cards say
 * so and have no way to buy. The ZIP-code search is sold since 2026-12-02 (lib/billing/zip-pass.ts: one ZIP code open
 * for 7 days, the first one free once per account); its way to buy is Find deals itself, where the ZIP code is named.
 *
 * Pure: no database, no request. The caller reads the settings and says what this deployment has.
 */
import { withReturn } from "../auth/return-to";
import type { LookupWords } from "../data/lookup-words";
import type { PictureLimits } from "../usage/pictures";
import { analysesWords, firstWords, money, pricingWords, type PlanSettings } from "./settings";
import { ZIP_PASS_DAYS } from "../billing/zip-pass";

export interface PlanCard {
  key: "report" | "zip" | "plan";
  kicker: string;
  name: string;
  price: string;
  per: string;
  text: string;
  ticks: string[];
  /** The card's details button: it opens the fold at the card's part, never a checkout. */
  details: string;
  note: string;
  /**
   * The monthly plan only: what full use of it saves against buying the same analyses and ZIP codes one by one, said
   * with its condition ("when you use the full monthly allowance"). Absent where it saves nothing. Never a former
   * price, never a promise that every subscriber saves it.
   */
  saving?: string;
  /** Nothing sells it here, whatever is on sale: the ZIP-code search where no sold prices are connected (there is no search to sell). */
  planned?: boolean;
  /** The way to buy, shown only when on sale. */
  buyHref?: string;
  buyLabel?: string;
}

/** One part of "How allowances, searches and estimates work". */
export interface PlanFoldPart {
  id: "first" | "report" | "zip" | "plan" | "estimates";
  title: string;
  lines: string[];
}

export interface PlanOffer {
  /** The first free analyses (null: none free just now): the card's heading, its exact allowance words, its line. */
  free: { heading: string; allowance: string; line: string } | null;
  cards: PlanCard[];
  onSale: boolean;
  /** Under the cards: "Buying opens soon. …" when nothing can be bought, else what is bought, said honestly. */
  line: string;
  fold: PlanFoldPart[];
  /** The free card's button. */
  start: { href: string; label: string };
}

export interface OfferContext {
  signedIn: boolean;
  onSale: boolean;
  /** Real sold prices connected: the deal finder works, and results rest on real sales. */
  realSales: boolean;
  /** AI pictures set up here (null: not). */
  pictures: PictureLimits | null;
  /** The monthly plan's pictures as a tick on its card (default yes). The landing keeps the design's three ticks
   *  (2026-12-01); the allowance stays in the fold under the cards and on /app/plans. */
  picturesTick?: boolean;
  /** The sold-price lookups as enforced (lib/data/lookup-words.ts), where real sold prices are connected. */
  lookups: LookupWords | null;
}

/** "1 free listing analysis" / "3 free listing analyses". */
export function freeListingWords(n: number): string {
  return n === 1 ? "1 free listing analysis" : `${n} free listing analyses`;
}

export function planOffer(plans: PlanSettings, o: OfferContext): PlanOffer {
  const into = (path: "/app/analyze" | "/app/billing") => (o.signedIn ? path : withReturn("/sign-up", path));
  const words = pricingWords(plans, o.pictures !== null, o.realSales);
  const n = plans.free.first;
  const zipPrice = money(plans.zip.priceCents);
  const reportPrice = money(plans.report.priceCents);
  const planPrice = money(plans.plan.priceCents);
  // What the plan's analyses and ZIP codes cost bought one by one, against the plan (the owner's comparison of
  // 2026-12-02: it leaves out Check homes and pictures, which have no price of their own, and the free first analysis).
  const apart = Math.round((plans.plan.analyses * plans.report.priceCents) / plans.report.analyses) + plans.plan.zips * plans.zip.priceCents;
  const saved = apart - plans.plan.priceCents;
  const zipWords = (n: number) => `${n} ZIP ${n === 1 ? "search" : "searches"}`;
  const cards: PlanCard[] = [
    {
      key: "report",
      kicker: "Pay as you go",
      name: "Single analysis",
      price: reportPrice,
      per: plans.report.analyses === 1 ? "/ listing analysis" : `/ ${analysesWords(plans.report.analyses)}`,
      text: "Take a closer look at an individual property.",
      ticks: [plans.report.analyses === 1 ? "One complete listing analysis" : `${analysesWords(plans.report.analyses)}, bought together`, "No monthly subscription", "Purchase only when you need another analysis"],
      details: "View analysis details",
      note: "A separate purchase for each additional analysis.",
      buyHref: into("/app/billing"),
      buyLabel: "Buy a single analysis",
    },
    {
      key: "zip",
      kicker: "Find opportunities",
      name: "ZIP-code search",
      price: zipPrice,
      per: "/ ZIP code",
      text: "Explore an area using your property and deal criteria.",
      ticks: [
        `One ZIP code open for ${ZIP_PASS_DAYS} days: search it as often as you like`,
        "Three setups of your own: compare three budgets side by side",
        ...(plans.zip.checks > 0 ? [`Check homes: a closer look at up to ${plans.zip.checks} of its homes`] : []),
        "Your first ZIP code is free, once per account",
        "Individual listing analyses are separate",
        ...(plans.plan.zips > 0 ? [`The monthly plan includes ${plans.plan.zips} each billing month`] : ["Not included in the monthly plan"]),
      ],
      details: "View search details",
      // Bought where the ZIP code is named: the search itself asks for it. With no sold prices connected there is no
      // search to sell: the card says so and has no way to buy.
      ...(o.realSales
        ? { note: o.onSale ? `Paid for the ZIP code you search, in Find deals. A ZIP code paid for again while it is open runs ${ZIP_PASS_DAYS} days longer.` : "Until buying opens, Find deals is free with an account.", buyHref: o.signedIn ? "/app/find" : withReturn("/sign-up", "/app/find"), buyLabel: "Search a ZIP code" }
        : { note: "Opens once real sold prices are connected here.", planned: true }),
    },
    {
      key: "plan",
      kicker: "For regular analysis",
      name: "Monthly plan",
      price: planPrice,
      per: "/month",
      text: "Keep a monthly allowance for comparing more properties.",
      ticks: [
        `${plans.plan.analyses} complete property ${plans.plan.analyses === 1 ? "analysis" : "analyses"}`,
        ...(plans.plan.zips > 0 && o.realSales
          ? [`${plans.plan.zips} ZIP-code ${plans.plan.zips === 1 ? "search" : "searches"}`, ...(plans.zip.checks > 0 ? [`One Check homes batch per included ZIP search, up to ${plans.zip.checks} ${plans.zip.checks === 1 ? "home" : "homes"} each`] : [])]
          : plans.plan.zips > 0
            ? [`${plans.plan.zips} ZIP-code ${plans.plan.zips === 1 ? "search" : "searches"}, once real sold prices are connected here`]
            : [`ZIP codes are separate at ${zipPrice} each`]),
        ...(o.pictures && o.picturesTick !== false ? [`Up to ${plans.plan.pictures} renovation images`] : []),
        "Unused subscription allowances do not roll over",
      ],
      details: "View plan details",
      note:
        plans.plan.zips > 0 && o.realSales
          ? `${zipWords(plans.plan.zips)} included per billing month. Additional searches are ${zipPrice} each. After ${plans.plan.analyses} analyses: a ${reportPrice} analysis, or wait for renewal.`
          : `After ${plans.plan.analyses}: choose a ${reportPrice} analysis or wait for renewal.`,
      ...(saved > 0 && plans.plan.zips > 0 && o.realSales
        ? { saving: `Save ${money(saved)} compared with buying ${plans.plan.analyses} analyses and ${zipWords(plans.plan.zips)} separately, when you use the full monthly allowance.` }
        : {}),
      buyHref: into("/app/billing"),
      buyLabel: "Start the monthly plan",
    },
  ];
  const fold: PlanFoldPart[] = [
    {
      id: "first",
      title: n > 0 ? "Your first analysis" : "What a full analysis gives",
      lines: [
        ...(n > 0 ? [`${firstWords(n)}, once per account. No card. It counts only when it gives a result; your report stays in your workspace.`] : []),
        "Photo reading of the listing's photos or yours, room by room",
        o.realSales ? "Remodel plan, deal math and stress test, on real sold prices wherever a house can be looked up (an estimate, marked est.)" : "Remodel plan, deal math and stress test, on demo sales data for now",
        o.realSales ? "Find deals by ZIP code (your first ZIP code free) and Quick numbers, which use up no analysis" : "Quick numbers, which use up no analysis",
        "Reopening a saved report and changing it in Deal Studio: never a new analysis",
        ...(o.lookups ? [`Sold-price lookups: ${o.lookups.budget}`, `${o.lookups.uses} ${o.lookups.runOut}`] : []),
        ...(o.pictures ? [`AI concept pictures without a plan: ${o.pictures.monthlyPictures} of a room after the work and ${o.pictures.monthlyStaging} staged, each month`] : []),
        "Deal Studio on every result: change the price, the plan and the timeline; save, export and print",
      ],
    },
    { id: "report", title: "Single analysis", lines: [`${reportPrice}: ${words.report.gives}`] },
    {
      id: "zip",
      title: "ZIP-code search",
      lines: o.realSales
        ? [
            `${zipPrice} opens one ZIP code in Find deals for ${ZIP_PASS_DAYS} days: its homes for sale, worked out against your criteria, searched as often as you like with any price range, target or repair level.`,
            "One ZIP code, three setups: keep three sets of numbers of your own (say a low, a middle and a high budget) and compare what each finds, side by side. Changing a setup or comparing never charges an open ZIP code again.",
            `Your first ZIP code is free, once per account, for the same ${ZIP_PASS_DAYS} days. A ZIP code paid for again while it is open runs ${ZIP_PASS_DAYS} days longer.`,
            ...(plans.zip.checks > 0 ? [`Check homes: each open ZIP code lets you look closer at up to ${plans.zip.checks} of its homes (their own records and the homes sold right around them). A home whose closer look fails can be tried again; a full analysis of a home is separate.`] : []),
            plans.plan.zips > 0
              ? `Paid in Find deals, for the ZIP codes you search. It uses up no analysis. The monthly plan includes ${plans.plan.zips} ZIP codes in each billing month; more are ${zipPrice} each.`
              : "Paid in Find deals, for the ZIP codes you search. It uses up no analysis, and the monthly plan does not include it.",
            ...(o.onSale ? [] : ["Until buying opens, Find deals searches are free with an account."]),
          ]
        : [`${zipPrice} opens one ZIP code for ${ZIP_PASS_DAYS} days of searches, once sold prices are connected here. The first one is free, once per account.`],
    },
    { id: "plan", title: "Monthly plan", lines: [`${planPrice} a month: ${words.plan.gives}`] },
    {
      id: "estimates",
      title: "How the estimates work",
      lines: [
        "Every assumption is yours to change. The most you can offer comes from the same purchase, renovation, loan and selling-cost math as the profit: change the target, the loan or the costs and both follow.",
        o.realSales
          ? "Nothing is made up: where no sold prices are found for a house, the result says so and asks for the resale value you expect. Where its comparable sales are weak, it is worked from no more than the low end of the resale range, and says CHECK THE COMPS where it would have said GO."
          : "Made-up numbers stay marked DEMO.",
        "The bad case is always run: every report tries a lower resale price with more renovation (resale −10%, work +20%), and shows what one more month costs.",
        "What is sold is more of the same analysis: its resale estimate has not been measured against completed flips yet. RenoFlip has one daily limit for everyone together: on a very busy day analyses pause until the next day, paid ones included.",
      ],
    },
  ];
  return {
    free:
      n > 0
        ? {
            heading: n === 1 ? "Your first listing analysis is free." : `Your first ${n} listing analyses are free.`,
            allowance: `${firstWords(n)}, once per account`,
            line: `${freeListingWords(n)} per new account. No credit card required. This is a one-time allowance, not a monthly free plan.`,
          }
        : null,
    cards,
    onSale: o.onSale,
    line: o.onSale
      ? "Paid through Stripe; cancel the monthly plan any time. What you buy is more of the same analysis your free one gives. Its resale estimate has not been measured against completed flips yet: check the comparable sales before you offer."
      : n > 0
        ? `Buying opens soon. Today ${n === 1 ? "your first listing analysis is" : `your first ${n} listing analyses are`} free.`
        : "Buying opens soon.",
    fold,
    start: o.signedIn ? { href: "/app/analyze", label: "Analyze a listing" } : { href: into("/app/analyze"), label: n > 0 ? "Analyze one listing free" : "Create an account" },
  };
}
