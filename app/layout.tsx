import type { Metadata } from "next";
import localFont from "next/font/local";
import { ClerkProvider } from "@clerk/nextjs";
import { VisitBeacon } from "@/components/visit-beacon";
import { MetaPixel } from "@/components/meta-pixel";
import { authLocalization } from "@/lib/auth/copy";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { siteWords } from "@/lib/site";
import { planSettings } from "@/lib/plans/store";
import { HOME_TITLE, SITE_NAME, homeDescription, metadataOrigin, siteRobots } from "@/lib/seo/site";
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

/**
 * What a search result and a shared link say when a page says nothing of its own (lib/seo/site.ts): the owner's approved
 * title and description (the SEO brief of 2026-12-01), the free part with the number that is enforced. The title
 * promises no search, so it is true with or without the deal finder. Every public page sets its own head
 * (pageMetadata), so this one reaches the sign pages and the workspace: their shared link keeps the short title, which
 * says "find" only where real sold prices are connected (lib/site.ts).
 *
 * No canonical address here: each public page names its own (a layout's would be inherited by every page under it).
 * Indexable in Production only (siteRobots); the workspace and the sign pages say "noindex" themselves.
 */
export async function generateMetadata(): Promise<Metadata> {
  const realSales = rentcastFromEnv() !== null;
  const words = siteWords(realSales);
  const description = homeDescription((await planSettings()).free.first);
  return {
    metadataBase: new URL(metadataOrigin()),
    title: { default: HOME_TITLE, template: "%s · RenoFlip" },
    description,
    robots: siteRobots(),
    openGraph: { siteName: SITE_NAME, type: "website", title: words.shortTitle, description },
    twitter: { card: "summary_large_image" },
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // The free first analyses as they are enforced: the plan settings in force (lib/plans), which never throw.
  const freeAnalyses = (await planSettings()).free.first;
  return (
    <html lang="en" className={`${jakarta.variable} h-full`}>
      <head>
        {/* Meta Business domain verification for renoflip.app (the owner, 2026-12-06). A literal tag, not metadata:
            Meta needs it in the server-rendered <head>, and Next can stream metadata after it. */}
        <meta name="facebook-domain-verification" content="xfd2lhffz4wxkfwop0sfqlanp4fh7u" />
      </head>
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
          <MetaPixel />
        </ClerkProvider>
      </body>
    </html>
  );
}
