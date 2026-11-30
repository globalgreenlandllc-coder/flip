/**
 * What the sign-in and sign-up pages say, as plain data (components/app/auth-shell.tsx shows it). Every line is true
 * of the deployment it is shown on, the way the landing page's are (lib/site.ts): the deal finder exists only where
 * real sold prices are connected, AI pictures only where they are set up, and the free plan's number is the number
 * that is enforced (lib/usage/limits.ts limitsFromEnv).
 */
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

/** "Free plan: 5 full analyses a month. No card needed." A month of none (analyses switched off) names no number. */
export function freePlanLine(monthlyAnalyses: number): string {
  if (!(monthlyAnalyses > 0)) return "Free to start. No card needed.";
  return `Free plan: ${monthlyAnalyses} full analys${monthlyAnalyses === 1 ? "is" : "es"} a month. No card needed.`;
}

/** The three steps after signing up: create your account → bring a house → see the numbers. */
export function signUpSteps(d: Pick<Deployment, "finder">): [string, string, string] {
  return ["Create your account", d.finder ? "Paste a listing or pick ZIP codes" : "Paste a listing or add photos", "See the numbers"];
}

/** The line at the foot of the preview. */
export const ESTIMATES_LINE = "Estimates, not appraisals. Free to start, no card.";

/**
 * Where the line "By creating an account you agree to the Terms and the Privacy policy" goes, on the sign-up page.
 * RenoFlip has no Terms or Privacy page yet (they come with going live), so nothing is shown and nothing is linked:
 * a page that does not exist is not agreed to. When both pages exist, give their paths here and the line appears.
 */
export const LEGAL_PAGES: { terms: string; privacy: string } | null = null;
