/**
 * What the sign-in and sign-up pages say, as plain data (components/app/auth-shell.tsx shows it). Every line is true
 * of the deployment it is shown on, the way the landing page's are (lib/site.ts): the deal finder exists only where
 * real sold prices are connected, AI pictures only where they are set up, and the free analyses' number is the number
 * that is enforced (the plan settings in force, lib/plans).
 */
import { LEGAL } from "../legal";

export interface Deployment {
  /** Real sold prices are connected (lib/data/house-data.ts rentcastFromEnv), so the deal finder exists. */
  finder: boolean;
  /** AI pictures are set up (lib/pictures/enabled.ts picturesSetUp). */
  pictures: boolean;
}

export interface AuthPoint {
  icon: "map" | "link" | "calculator" | "sparkle" | "camera";
  title: string;
  text: string;
}

/** The three things RenoFlip does, a few words each. */
export function authPoints(d: Deployment): AuthPoint[] {
  return [
    d.finder
      ? { icon: "map", title: "Find it", text: "Homes for sale in your ZIP codes, or one house you bring." }
      : { icon: "link", title: "Check it", text: "One house you bring: a listing link, or your own photos." },
    { icon: "calculator", title: "Know the numbers", text: "What to offer, what to renovate, what you put in and what you would make." },
    d.pictures
      ? { icon: "sparkle", title: "See it after", text: "An AI concept picture of a room after the work, when you ask for one." }
      : { icon: "camera", title: "Room by room", text: "A renovation plan read from the photos, with a cost for each part." },
  ];
}

/**
 * The line under the sign-up heading (2026-12-01, the owner's pricing: the first listing analysis is free, once per
 * account): "Create your account to analyze one property listing. No credit card required." With none free (an admin
 * set it to 0) it promises no analysis.
 */
export function freePlanLine(first: number): string {
  if (!(first > 0)) return "Create your account. No credit card required.";
  return `Create your account to analyze ${first === 1 ? "one property listing" : `${first} property listings`}. No credit card required.`;
}

/** The three steps after signing up: create your account → bring a house → see the numbers. */
export function signUpSteps(d: Pick<Deployment, "finder">): [string, string, string] {
  return ["Create your account", d.finder ? "Paste a listing or pick ZIP codes" : "Paste a listing or add photos", "See the numbers"];
}

/**
 * The heading of each page's first step. They are given to Clerk as its own words for that step (authLocalization,
 * on the ClerkProvider in app/layout.tsx), so the form's own header says them, and the pages show the same words in
 * the same place while the form loads (components/app/auth-panel.tsx): one heading, never two, and never none.
 */
export const SIGN_IN_WORDS = { title: "Welcome back", subtitle: "Sign in to your workspace and your deals." } as const;
/**
 * The sign-up form's first step (2026-12-01, for people who come from an ad; the design's own words): what the account
 * is for, the listings analyzed free, with no card. With the owner's pricing (2026-12-01: the first full analysis free,
 * once per account) and its default of one: "Analyze your first listing free." / "Create your account to analyze one
 * property listing. No credit card required." The number is the one enforced (Admin → Plans & limits); with none free
 * it promises no analysis.
 */
export const signUpWords = (first: number) => ({
  title: first > 1 ? `Analyze your first ${first} listings free.` : first === 1 ? "Analyze your first listing free." : "Create your account",
  subtitle: freePlanLine(first),
});

/**
 * Clerk's words for the first step of its sign-in and sign-up forms, replaced by RenoFlip's. Only those four lines:
 * every other step, and what Clerk shows when sign-ups are restricted or on a waitlist, keeps Clerk's own words.
 */
export function authLocalization(first: number) {
  return { signIn: { start: { ...SIGN_IN_WORDS } }, signUp: { start: signUpWords(first) } };
}

/**
 * One line under the sample on the sign pages: what a result on a real house is. Kept short and in one place, because
 * how a real result is marked is being reworded (the landing page says the same at more length under its own sample,
 * components/landing/sample-deal.tsx): it says only what stays true either way.
 */
export function realResultLine(d: Pick<Deployment, "finder">): string {
  return d.finder ? "A result on a real house is an estimate, built on real sold prices near it where they can be found." : "A result on a real house is an estimate; on this site its resale numbers rest on demo sales.";
}

/** The line at the foot of the preview. */
export const ESTIMATES_LINE = "Estimates, not appraisals. Free to start, no card.";

/**
 * The policy pages the sign pages link to (lib/legal.ts, published 2026-11-30): on the sign-up page the line "By
 * creating an account you agree to RenoFlip's Terms of Service and Privacy Policy", on the sign-in page the three links.
 * Null would show nothing: a page that does not exist is not agreed to.
 */
export const LEGAL_PAGES: { terms: string; privacy: string; refunds: string } | null = LEGAL;
