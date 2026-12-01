import Link from "next/link";
import { UserButton } from "@clerk/nextjs";
import { auth, currentUser } from "@clerk/nextjs/server";
import { Mark, Wordmark } from "@/components/ui/logo";
import { Icon } from "@/components/ui/icon";
import { AppNav, Crumb, TabBar, TopAnalyze, TopPlans } from "@/components/app/nav";
import { MobileMenu } from "@/components/app/mobile-menu";
import { ContactLine, LegalLinks } from "@/components/legal/legal-page";
import { stageCountsOf } from "@/lib/deal-stages-store";
import { adminEmails, isAdmin } from "@/lib/admin/access";
import { isAdminId } from "@/lib/admin/who";
import { myUsage } from "@/lib/billing/me";
import { allowanceWords } from "@/lib/usage/limits";


export default async function AppLayout({ children }: LayoutProps<"/app">) {
  const [user, { userId }] = await Promise.all([currentUser(), auth()]);
  // The saved deals by stage, for the rail's My deals (a database that cannot say leaves the numbers off).
  const counts = (await stageCountsOf(userId)) ?? undefined;
  const name = user?.firstName ?? user?.username ?? user?.primaryEmailAddress?.emailAddress ?? "Your workspace";
  // The Admin link shows only to an admin; the page itself checks again (app/app/admin/page.tsx).
  const admin = isAdmin(user, adminEmails());
  // The plan the header names comes from where the limits come from (lib/admin/who.ts isAdminId, which the analysis
  // and the pages showing "N of M" ask too): so it never says "Admin" beside the free plan's month, nor the reverse.
  const adminMonth = await isAdminId(userId);
  // The person's allowance, from the same place the limits come from (never throws: nothing is said when it cannot be read).
  const usage = userId && !adminMonth ? await myUsage(userId).catch(() => null) : null;
  const onPlan = usage?.plan === "plan";

  return (
    <div className="flex flex-1 bg-desk">
      {/* The design's forest-green sidebar (2026-12-01): the brand, the workspace's sections with their names, the
          account at the foot. On a medium screen it folds to its icons; a phone has the menu in the top bar instead. */}
      <aside className="on-night hidden w-[76px] shrink-0 border-r border-shell-line bg-shell-950 lg:block xl:w-[216px] print:hidden">
        <div className="sticky top-0 flex h-screen flex-col overflow-y-auto px-2.5 pb-5 pt-6 xl:px-3.5">
          <Link href="/app" aria-label="RenoFlip workspace" className="mb-8 flex items-center justify-center gap-2.5 px-1 xl:justify-start xl:px-2">
            <Mark className="h-9 w-9 shrink-0" />
            <span className="hidden xl:inline">
              <Wordmark size="sm" tone="light" />
            </span>
          </Link>
          <AppNav counts={counts} admin={admin} variant="rail" />
          <div className="mt-auto flex items-center justify-center gap-3 border-t border-shell-line px-1 pt-5 xl:justify-start xl:px-2" title={name}>
            <UserButton />
            <span className="hidden min-w-0 truncate text-[13px] font-semibold text-shell-text xl:block">{name}</span>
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
            <MobileMenu counts={counts} admin={admin} />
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
              <UserButton />
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-7 sm:px-8 lg:px-11 lg:py-10">
          {children}
        </main>
        {/* The policy pages and where to write, small, at the foot of every workspace page (lib/legal.ts). */}
        <footer className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center gap-x-4 gap-y-1 px-4 pb-6 text-xs text-ink-500 sm:px-8 lg:px-11 print:hidden" data-app-legal>
          <LegalLinks />
          <ContactLine />
        </footer>
      </div>
      <TabBar />
    </div>
  );
}
