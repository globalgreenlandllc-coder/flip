import Link from "next/link";
import { auth, currentUser } from "@clerk/nextjs/server";
import { Mark, Wordmark } from "@/components/ui/logo";
import { Icon } from "@/components/ui/icon";
import { AppNav, Crumb, TabBar, TopAnalyze, TopPlans } from "@/components/app/nav";
import { MobileMenu } from "@/components/app/mobile-menu";
import { AccountMenu } from "@/components/app/account-menu";
import { ContactLine, LegalLinks } from "@/components/legal/legal-page";
import { TroubleWatch } from "@/components/support/trouble-watch";
import { WaitingFrame } from "@/components/support/waiting";
import { answersWaiting, ticketsWaiting } from "@/lib/support/server";
import { stageCountsOf } from "@/lib/deal-stages-store";
import { adminEmails, isAdmin } from "@/lib/admin/access";
import { isAdminId } from "@/lib/admin/who";
import { myUsage } from "@/lib/billing/me";
import { allowanceWords } from "@/lib/usage/limits";
import { NOT_FOR_SEARCH } from "@/lib/seo/site";


/**
 * The workspace is not for search: it is a person's own (and behind sign-in, proxy.ts, which is what keeps it private;
 * this line and robots.txt only tell a crawler it has nothing to index here). A page under it that sets its title keeps
 * this, since it sets no `robots` of its own.
 */
export const metadata = { robots: NOT_FOR_SEARCH };

export default async function AppLayout({ children }: LayoutProps<"/app">) {
  const [user, { userId }] = await Promise.all([currentUser(), auth()]);
  // The saved deals by stage, for the rail's My deals (a database that cannot say leaves the numbers off).
  const counts = (await stageCountsOf(userId)) ?? undefined;
  const name = user?.firstName ?? user?.username ?? user?.primaryEmailAddress?.emailAddress ?? "Your workspace";
  // The account menu's own look (components/app/account-menu.tsx): the full name, the email, the picture signed in with.
  const fullName = [user?.firstName, user?.lastName].filter(Boolean).join(" ") || name;
  const email = user?.primaryEmailAddress?.emailAddress ?? null;
  const image = user?.hasImage ? user.imageUrl : null;
  // The Admin link shows only to an admin; the page itself checks again (app/app/admin/page.tsx).
  const admin = isAdmin(user, adminEmails());
  // The plan the header names comes from where the limits come from (lib/admin/who.ts isAdminId, which the analysis
  // and the pages showing "N of M" ask too): so it never says "Admin" beside the free plan's month, nor the reverse.
  const adminMonth = await isAdminId(userId);
  // The person's allowance, from the same place the limits come from (never throws: nothing is said when it cannot be read).
  const usage = userId && !adminMonth ? await myUsage(userId).catch(() => null) : null;
  const onPlan = usage?.plan === "plan";
  // Contact us (2026-12-03): answers this person has not seen yet (the dot on their account menu) and, for an admin,
  // the messages that wait for one (the count on Admin). Neither read ever throws; what cannot be read shows nothing.
  const [answers, waiting] = await Promise.all([answersWaiting(userId), admin ? ticketsWaiting() : null]);
  const unseen = answers ?? 0;
  const toAnswer = waiting ?? undefined;

  return (
    <div className="flex flex-1 bg-desk">
      {/* The design's forest-green sidebar (2026-12-01): the brand, the workspace's sections with their names, the
          account at the foot. On a medium screen it folds to its icons; a phone has the menu in the top bar instead.
          The sections scroll on a short window; the brand and the account (Sign out) always stay in sight. */}
      <aside className="on-night hidden w-[76px] shrink-0 border-r border-shell-line bg-shell-950 lg:block xl:w-[216px] print:hidden">
        <div className="sticky top-0 flex h-screen flex-col pb-5 pt-6">
          <Link href="/app" aria-label="RenoFlip workspace" className="mx-2.5 mb-8 flex shrink-0 items-center justify-center gap-2.5 px-1 xl:mx-3.5 xl:justify-start xl:px-2">
            <Mark className="h-9 w-9 shrink-0" />
            <span className="hidden xl:inline">
              <Wordmark size="sm" tone="light" />
            </span>
          </Link>
          <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-3 xl:px-3.5">
            <AppNav counts={counts} admin={admin} waiting={toAnswer} variant="rail" />
          </div>
          <div className="mx-2.5 shrink-0 border-t border-shell-line pt-4 xl:mx-3.5">
            <AccountMenu name={fullName} email={email} image={image} place="rail" answers={unseen} />
          </div>
        </div>
      </aside>

      {/* Under 1024 px the phone's tab bar sits at the foot (components/app/nav.tsx TabBar): the column leaves its height,
          and the safe area under it, free, so the page's last buttons and the footer are never under it. */}
      <div className="flex min-w-0 flex-1 flex-col pb-[calc(77px+env(safe-area-inset-bottom))] lg:pb-0 print:pb-0">
        {/* A solid header, no backdrop blur: a backdrop filter would make the header the frame of the phone menu's
            fixed panel, and the panel would open with no height (the review of 2026-11-27). */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-desk-line bg-white px-4 sm:px-6 lg:h-[72px] lg:px-10 print:hidden">
          <div className="min-w-0 lg:hidden">
            <MobileMenu counts={counts} admin={admin} waiting={toAnswer} />
          </div>
          <div className="hidden min-w-0 items-center gap-5 lg:flex">
            <Crumb />
          </div>
          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            {/* The design's order: Plans, the plan chip, Analyze a house. */}
            <TopPlans />
            <Link href="/app/billing" className="hidden items-center gap-1.5 rounded-full border border-desk-line bg-desk px-3 py-1.5 text-xs font-medium text-ink-700 transition-colors hover:border-ink-300 hover:text-ink-950 md:inline-flex" data-plan-chip>
              <Icon name="info" className="h-3.5 w-3.5" />
              {/* The people who run the site have a month of their own (lib/usage/limits.ts limitsFor); a subscriber is on the monthly plan (lib/billing/allowance.ts); everyone else has the free analysis, then single analyses. */}
              {adminMonth ? "Admin" : onPlan ? "Monthly plan" : usage ? allowanceWords(usage) : "Plan & billing"}
            </Link>
            <TopAnalyze />
            <div className="lg:hidden">
              <AccountMenu name={fullName} email={email} image={image} place="top" answers={unseen} />
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-7 sm:px-8 lg:px-11 lg:py-10">
          {/* An admin page that reads a newer number of tickets waiting than the sidebar shows has the frame drawn again. */}
          <WaitingFrame value={admin ? (waiting ?? null) : null}>{children}</WaitingFrame>
        </main>
        {/* The policy pages and where to write, small, at the foot of every workspace page (lib/legal.ts). */}
        <footer className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center gap-x-4 gap-y-1 px-4 pb-6 text-xs text-ink-500 sm:px-8 lg:px-11 print:hidden" data-app-legal>
          <LegalLinks />
          <ContactLine />
        </footer>
      </div>
      <TabBar />
      {/* Notes, in this tab only, what goes wrong, for a message from Contact us to carry (it draws nothing). */}
      <TroubleWatch />
    </div>
  );
}
