import type { Metadata } from "next";
import localFont from "next/font/local";
import { ClerkProvider } from "@clerk/nextjs";
import { VisitBeacon } from "@/components/visit-beacon";
import { authLocalization } from "@/lib/auth/copy";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { siteWords } from "@/lib/site";
import { planSettings } from "@/lib/plans/store";
import "./globals.css";

// Plus Jakarta Sans, kept with the app (SIL Open Font License, app/fonts/OFL.txt): nothing is fetched to build or show it.
const jakarta = localFont({
  variable: "--font-jakarta",
  display: "swap",
  src: [
    { path: "./fonts/plus-jakarta-sans-400.ttf", weight: "400", style: "normal" },
    { path: "./fonts/plus-jakarta-sans-500.ttf", weight: "500", style: "normal" },
    { path: "./fonts/plus-jakarta-sans-600.ttf", weight: "600", style: "normal" },
    { path: "./fonts/plus-jakarta-sans-700.ttf", weight: "700", style: "normal" },
    { path: "./fonts/plus-jakarta-sans-800.ttf", weight: "800", style: "normal" },
  ],
});

const siteUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : "http://localhost:3000";

/**
 * What a search result and a shared link say. As on the landing page, only what this deployment does: the deal finder
 * and the sold prices are named when real sold prices are connected (lib/data/house-data.ts), and not otherwise.
 */
export function generateMetadata(): Metadata {
  const realSales = rentcastFromEnv() !== null;
  const words = siteWords(realSales);
  const tells = "it reads the photos room by room and tells you what to offer, what to renovate, how much you put in and what you would make";
  return {
    metadataBase: new URL(siteUrl),
    title: { default: words.title, template: "%s · RenoFlip" },
    description: realSales
      ? `RenoFlip looks through the homes for sale in your ZIP codes, or checks one house you bring: ${tells}. Sold prices from public records where a house can be looked up, with an estimate not yet accuracy-tested. Free to start, no card.`
      : `RenoFlip checks a house you bring: ${tells}. The sales behind the resale numbers are demo data for now, and marked DEMO. Free to start, no card.`,
    openGraph: {
      siteName: "RenoFlip",
      type: "website",
      title: words.shortTitle,
      description: realSales
        ? "Find houses for sale worth a look, or check one: a renovation plan from the photos, the most you can offer, the cash you need and what is left. Sold prices from public records where a house can be looked up; the estimate is not yet accuracy-tested."
        : "Check a house: a renovation plan from the photos, the most you can offer, the cash you need and what is left. The sales behind the resale numbers are demo data for now.",
    },
    twitter: { card: "summary_large_image" },
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // The free first analyses as they are enforced: the plan settings in force (lib/plans), which never throw.
  const freeAnalyses = (await planSettings()).free.first;
  return (
    <html lang="en" className={`${jakarta.variable} h-full`}>
      <body className="flex min-h-full flex-col">
        <ClerkProvider
          // The first step of the sign-in and sign-up forms says RenoFlip's words, with the free analyses' number that is
          // enforced; every other step keeps Clerk's own (lib/auth/copy.ts).
          localization={authLocalization(freeAnalyses)}
          appearance={{
            variables: {
              // The sign-in button in the design's orange with ink letters, set by Clerk's own colour settings (a
              // class on its button can lose to Clerk's own styles).
              colorPrimary: "#ff6a3d",
              colorPrimaryForeground: "#111416",
              colorRing: "#b9411d",
              colorForeground: "#141c22",
              colorBackground: "#ffffff",
              colorNeutral: "#141c22",
              colorInput: "#ffffff",
              borderRadius: "0.6rem",
              fontFamily: "var(--font-jakarta), 'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif",
            },
            elements: {
              card: "shadow-none border border-ink-200 rounded-2xl",
              formButtonPrimary: "font-bold normal-case shadow-none",
              // Text links: #b9411d (5.5:1 on white), not the button's orange (2.85:1).
              footerActionLink: { color: "#b9411d", fontWeight: 600 },
              formFieldAction: { color: "#b9411d" },
              formResendCodeLink: { color: "#b9411d" },
              identityPreviewEditButton: { color: "#b9411d" },
              formButtonReset: { color: "#b9411d" },
              backLink: { color: "#b9411d" },
            },
          }}
        >
          {children}
          <VisitBeacon />
        </ClerkProvider>
      </body>
    </html>
  );
}
