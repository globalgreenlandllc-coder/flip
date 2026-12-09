"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Icon, type IconName } from "@/components/ui/icon";
import { PIPELINE, STAGE_INFO, type Stage } from "@/lib/deal-stages";
import { STAGE_ICON } from "@/components/deals/stage-look";

/** The saved deals counted by stage (lib/deal-stages.ts stageCountsFrom): `all` is the pipeline's. */
export type StageCounts = Record<Stage, number> & { all: number };

interface Item {
  href: string;
  label: string;
  icon: IconName;
  /** Only this address, not the ones under it. */
  exact?: boolean;
  /** Also lit for these addresses. */
  also?: string[];
  /** Carries the saved deals' count. */
  count?: boolean;
}

/**
 * The workspace's links (the design concept of 2026-12-01, the owner's choice): the workspace in the order it is used
 * (home, bring a house in by its link or find some for sale, then work its numbers), the deals kept, then the account.
 * Deal Studio opens the deal saved last (app/app/studio/page.tsx), or the analysis when there is none: never a sample.
 */
export const WORKSPACE: Item[] = [
  // "Overview", the design's name for the workspace's first page (2026-12-01); its address stays /app.
  { href: "/app", label: "Overview", icon: "grid", exact: true },
  { href: "/app/analyze", label: "Analyze a house", icon: "plus" },
  { href: "/app/find", label: "Find deals", icon: "map" },
  { href: "/app/studio", label: "Deal Studio", icon: "sliders" },
  { href: "/app/quick", label: "Quick numbers", icon: "calculator" },
  // How the person pays for a flip and what it costs them to buy, hold and sell (lib/numbers).
  { href: "/app/numbers", label: "My numbers", icon: "tool" },
];
/** The deals kept (the design's My deals, 2026-12-01): all of them, then each stage of the pipeline with its count. */
export const DEALS: Item[] = [{ href: "/app/deals", label: "All deals", icon: "bookmark", count: true }, ...PIPELINE.map((s) => ({ href: `/app/deals?stage=${s}`, label: STAGE_INFO[s].label, icon: STAGE_ICON[s], count: true }))];
export const ACCOUNT: Item[] = [
  // The design's "Plans & pricing" (2026-12-01): what each way of analyzing costs. Plan & billing is the account's own:
  // what you are on, your card, your invoices.
  { href: "/app/plans", label: "Plans & pricing", icon: "tag" },
  { href: "/app/billing", label: "Plan & billing", icon: "layers" },
  // The browser button is no longer in the menu (2026-12-08, the owner: "no need browser button… remove it from the
  // sidebar"): a pasted link now gives its result without it. Its page stays at /app/extension for those who have it.
  // Write to us from inside the app; each message is a ticket (2026-12-03, app/app/contact/page.tsx).
  { href: "/app/contact", label: "Contact us", icon: "mail" },
];

/**
 * The phone's tab bar (the design's, under 1024 px): the five places a flip is worked in, always at hand. Everything
 * else (the tools, the account, Admin) stays in the menu. Studio opens the deal saved last (app/app/studio/page.tsx), so
 * a deal's own page lights Studio, and My deals is the list, whichever stage it shows (/app/deals?stage=…: the path
 * alone is read, so every stage's list lights it).
 */
const DEAL_PAGE = /^\/app\/deals\/[^/]+$/;
export const TABS: { href: string; label: string; icon: IconName; at: (pathname: string) => boolean }[] = [
  { href: "/app", label: "Overview", icon: "grid", at: (p) => p === "/app" },
  { href: "/app/analyze", label: "Analyze", icon: "plus", at: (p) => p === "/app/analyze" || p.startsWith("/app/analyze/") },
  { href: "/app/find", label: "Find deals", icon: "search", at: (p) => p === "/app/find" || p.startsWith("/app/find/") },
  { href: "/app/studio", label: "Studio", icon: "sliders", at: (p) => p === "/app/studio" || DEAL_PAGE.test(p) },
  { href: "/app/deals", label: "My deals", icon: "bookmark", at: (p) => p === "/app/deals" },
];
/**
 * Shown only to an admin (lib/admin/access.ts). It opens the live Traffic view (who is on the site, on a map,
 * refreshed every 15 seconds): the owner's ask of 2026-11-30, who had not found it behind the statistics. The
 * statistics (/app/admin) and the other admin views are its tabs, and keep this item lit.
 */
export const ADMIN: Item[] = [{ href: "/app/admin/traffic", label: "Admin", icon: "chart", also: ["/app/admin"] }];

const isActive = (item: Item, pathname: string, stage?: string | null) => {
  // My deals' links (2026-12-01): All deals is lit on the list with no stage asked for (null) and on a deal; a stage's
  // link on its tab. Undefined: the address not read yet (the sidebar drawn ahead of it), so none of them is lit on the
  // list rather than the wrong one.
  if (item.href === "/app/deals") return (pathname === "/app/deals" && stage === null) || /^\/app\/deals\/[^/]+$/.test(pathname);
  if (item.href.startsWith("/app/deals?stage=")) return pathname === "/app/deals" && typeof stage === "string" && item.href.endsWith(`=${stage}`);
  return item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`) || (item.also ?? []).some((a) => pathname.startsWith(a));
};

/** A deals link's count: All deals the pipeline's, a stage its own. */
function countFor(item: Item, counts: StageCounts | undefined): number | undefined {
  if (!item.count || !counts) return undefined;
  if (item.href === "/app/deals") return counts.all;
  const stage = item.href.split("=")[1] as Stage;
  return counts[stage];
}

/** What the top bar calls the page you are on. */
export function pageName(pathname: string): string {
  if (/^\/app\/deals\/[^/]+$/.test(pathname)) return "Deal";
  if (pathname === "/app/deals") return "My deals";
  // All the admin's views keep the rail's Admin item lit; the top bar says which view it is.
  if (pathname === "/app/admin/traffic") return "Admin · Traffic";
  if (pathname === "/app/admin") return "Admin · Statistics";
  if (pathname === "/app/admin/signups") return "Admin · Sign-ups";
  if (pathname === "/app/admin/money") return "Admin · Users & money";
  if (pathname === "/app/admin/prices") return "Admin · Renovation prices";
  if (pathname === "/app/admin/payments") return "Admin · Payments";
  if (pathname === "/app/admin/plans") return "Admin · Plans & limits";
  if (pathname === "/app/admin/sources") return "Admin · Listing sources";
  if (pathname === "/app/admin/support") return "Admin · Messages";
  if (pathname.startsWith("/app/billing")) return "Plan & billing";
  if (pathname === "/app/plans") return "Plans & pricing";
  // Its page is still there, and no longer in the menu to be named from.
  if (pathname.startsWith("/app/extension")) return "Browser button";
  // As a page with no stage asked for: the deals pages are named above.
  const item = [...WORKSPACE, ...DEALS, ...ACCOUNT, ...ADMIN].find((i) => isActive(i, pathname, null));
  return item?.label ?? "Workspace";
}

type Variant = "rail" | "list";

function Count({ n, variant }: { n?: number; variant: Variant }) {
  // A stage with nothing in it says 0, as the design's does; a count that could not be read says nothing.
  if (typeof n !== "number" || n < 0) return null;
  // On the narrow rail (medium screens) the count sits on the icon's corner; with names, at the row's end.
  const at = variant === "rail" ? "absolute right-1 top-1 xl:static xl:ml-auto" : "ml-auto";
  return (
    <span className={`${at} min-w-[21px] rounded-[5px] bg-shell-chip px-1.5 text-center text-[11px] font-bold leading-5 text-[#e4efe6]`} data-deal-count>
      {n}
    </span>
  );
}

/**
 * Messages from Contact us that wait for an admin (2026-12-03), on the Admin link: orange, so it is seen from any
 * page. Nothing when none wait.
 */
function Waiting({ n, variant }: { n: number; variant: Variant }) {
  const at = variant === "rail" ? "absolute right-1 top-1 xl:static xl:ml-auto" : "ml-auto";
  return (
    <span className={`${at} min-w-[21px] rounded-full bg-orange px-1.5 text-center text-[11px] font-bold leading-5 text-ink-950`} data-admin-waiting>
      {n > 99 ? "99+" : n}
      <span className="sr-only"> {n === 1 ? "message waits" : "messages wait"} for an answer</span>
    </span>
  );
}

/**
 * One section's links. `rail`: the sidebar of a wide screen, a row with its icon and name (on a medium screen the
 * name folds away and the rail is the icons, each named on hover and to a screen reader). `list`: the phone menu.
 */
function NavList({ items, pathname, counts, stage, onNavigate, variant, waiting }: { items: Item[]; pathname: string; counts?: StageCounts; stage?: string | null; onNavigate?: () => void; variant: Variant; /** Messages waiting for an admin: on the Admin link. */ waiting?: number }) {
  const rail = variant === "rail";
  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) => {
        const active = isActive(item, pathname, stage);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              title={rail ? item.label : undefined}
              data-nav={item.label}
              className={`group relative flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-[13.5px] transition-colors duration-150 motion-reduce:transition-none ${rail ? "justify-center xl:justify-start" : ""} ${
                active
                  ? "bg-shell-700 font-bold text-white before:absolute before:inset-y-2.5 before:left-0 before:w-[3px] before:rounded-full before:bg-orange"
                  : "font-medium text-shell-text hover:bg-shell-800 hover:text-white"
              }`}
            >
              <Icon name={item.icon} className={`h-[19px] w-[19px] shrink-0 ${active ? "text-[#f7a17d]" : "text-shell-muted group-hover:text-white"}`} />
              <span className={rail ? "sr-only xl:not-sr-only xl:flex-1" : "flex-1"}>{item.label}</span>
              {item.count && <Count n={countFor(item, counts)} variant={variant} />}
              {typeof waiting === "number" && waiting > 0 && <Waiting n={waiting} variant={variant} />}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** The workspace's links: the workspace, the deals kept, the account, and for an admin the admin pages. */
/** My deals' links, lit by the stage the list is showing (the address's ?stage=). */
function DealsNav(props: { pathname: string; counts?: StageCounts; onNavigate?: () => void; variant: Variant }) {
  const stage = useSearchParams().get("stage");
  return <NavList items={DEALS} stage={stage} {...props} />;
}

export function AppNav({ counts, admin = false, waiting, onNavigate, variant = "list" }: { counts?: StageCounts; admin?: boolean; /** Messages waiting for an admin (shown to an admin only). */ waiting?: number; onNavigate?: () => void; variant?: Variant }) {
  const pathname = usePathname();
  const rail = variant === "rail";
  const heading = (text: string, first = false) => (
    <p className={`px-3 text-[10.5px] font-bold uppercase tracking-[0.13em] text-shell-muted ${first ? "mb-2.5" : "mb-2.5 mt-7"} ${rail ? "hidden xl:block" : ""}`}>{text}</p>
  );
  // On the narrow rail the sections are told apart by a line instead of their names.
  const rule = () => (rail ? <div className="mx-auto my-4 w-8 border-t border-shell-line xl:hidden" aria-hidden /> : null);
  return (
    <nav aria-label="Workspace" className="flex flex-col">
      {heading("Your workspace", true)}
      <NavList items={WORKSPACE} pathname={pathname} onNavigate={onNavigate} variant={variant} />
      {rule()}
      {heading("My deals")}
      {/* The stage asked for is read from the address in its own boundary; until it is, the links are drawn with none of them lit on the list. */}
      <Suspense fallback={<NavList items={DEALS} pathname={pathname} counts={counts} onNavigate={onNavigate} variant={variant} />}>
        <DealsNav pathname={pathname} counts={counts} onNavigate={onNavigate} variant={variant} />
      </Suspense>
      {rule()}
      {heading("Account")}
      <NavList items={ACCOUNT} pathname={pathname} onNavigate={onNavigate} variant={variant} />
      {admin && (
        <>
          {rule()}
          {heading("Owner")}
          <NavList items={ADMIN} pathname={pathname} onNavigate={onNavigate} variant={variant} waiting={waiting} />
        </>
      )}
    </nav>
  );
}

/** "Workspace / Overview": where you are, over every page. */
export function Crumb() {
  const pathname = usePathname();
  const name = pageName(pathname);
  const inDeal = /^\/app\/deals\/[^/]+$/.test(pathname);
  return (
    <nav aria-label="Where you are" className="flex min-w-0 items-center gap-2.5 text-sm">
      <Link href="/app" className="text-ink-500 hover:text-ink-950">Workspace</Link>
      {inDeal && (
        <>
          <span className="text-ink-300" aria-hidden>/</span>
          <Link href="/app/deals" className="text-ink-500 hover:text-ink-950">My deals</Link>
        </>
      )}
      <span className="text-ink-300" aria-hidden>/</span>
      <span className="truncate font-semibold text-ink-900" data-crumb>{name}</span>
    </nav>
  );
}

/**
 * "Analyze a house" in the top bar of every workspace page (the design's), but not on the analysis page itself,
 * where the form is the page. A plus on a phone, its words from a small screen up.
 */
export function TopAnalyze() {
  const pathname = usePathname();
  if (pathname === "/app/analyze") return null;
  // Under 1024 px the tab bar has Analyze at hand, so the top bar keeps its room for the page's name and Plans.
  return (
    <Link
      href="/app/analyze"
      aria-label="Analyze a house"
      className="hidden h-10 shrink-0 items-center gap-2 rounded-[7px] bg-shell-900 px-4 text-sm font-bold text-white transition-colors duration-150 hover:bg-shell-800 motion-reduce:transition-none lg:inline-flex"
      data-top-analyze
    >
      <Icon name="plus" className="h-4 w-4" />
      <span>Analyze a house</span>
    </Link>
  );
}

/** "Plans" in the top bar of every workspace page (the design's), to Plans & pricing. Lit there. */
export function TopPlans() {
  const pathname = usePathname();
  const here = pathname === "/app/plans";
  return (
    <Link
      href="/app/plans"
      aria-current={here ? "page" : undefined}
      className={`inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-[7px] border px-3 text-sm font-semibold text-[#294533] transition-colors duration-150 hover:border-[#79936c] hover:bg-[#e7efdf] motion-reduce:transition-none sm:px-[13px] ${
        here ? "border-[#79936c] bg-[#e7efdf]" : "border-[#bccbb8] bg-white"
      }`}
      data-top-plans
    >
      Plans
    </Link>
  );
}

/**
 * The phone's tab bar (the design's): fixed at the foot under 1024 px, over the safe area, on the sidebar's green.
 * 68 px high as in the design (55 + 2 × 6 + its 1 px line). The page leaves 77 px for it (app/app/layout.tsx), so it
 * never covers a page's own last buttons; a bar that sticks to the foot (My numbers' Save) stands above it.
 */
export function TabBar() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Workspace tabs"
      className="on-night fixed inset-x-0 bottom-0 z-40 border-t border-shell-line bg-shell-950 pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden"
      data-tab-bar
    >
      <ul className="mx-auto grid max-w-[640px] grid-cols-5 gap-[3px] px-2.5 py-1.5">
        {TABS.map((t) => {
          const active = t.at(pathname);
          return (
            <li key={t.href} className="min-w-0">
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                data-tab-bar-item={t.label}
                className={`relative flex h-[55px] flex-col items-center justify-center gap-[5px] rounded-[6px] px-0.5 text-[11px] leading-tight transition-colors duration-150 motion-reduce:transition-none ${
                  active
                    ? "bg-shell-700 font-bold text-white before:absolute before:inset-x-[17px] before:top-0 before:h-[2px] before:bg-orange"
                    : "font-semibold text-shell-text hover:bg-shell-800 hover:text-white"
                }`}
              >
                <Icon name={t.icon} className={`h-[19px] w-[19px] ${active ? "text-[#f7a17d]" : "text-shell-muted"}`} />
                <span className="truncate px-0.5">{t.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
