"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Mark } from "@/components/ui/logo";
import { Icon } from "@/components/ui/icon";
import { AppNav, pageName, type StageCounts } from "./nav";

/** On a phone: the mark, the page you are on, and a menu that opens the rail's links over the page, on the rail's dark. */
export function MobileMenu({ counts, admin = false, waiting }: { counts?: StageCounts; admin?: boolean; waiting?: number }) {
  const pathname = usePathname();
  // Open on the page it was opened on: a new page closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (value: boolean | ((was: boolean) => boolean)) => setOpenOn((typeof value === "function" ? value(open) : value) ? pathname : null);
  // Escape closes it, as any menu does.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenOn(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <div className="flex min-w-0 items-center gap-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={open ? "mobile-nav" : undefined}
        aria-label={open ? "Close the menu" : "Open the menu"}
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors duration-150 motion-reduce:transition-none ${open ? "border-shell-900 bg-shell-900 text-white" : "border-desk-line bg-white text-ink-950"}`}
        data-mobile-menu
      >
        <Icon name={open ? "close" : "menu"} className="h-5 w-5" />
      </button>
      {/* The mark alone on a phone, so that the page's name keeps its room beside it. */}
      <Link href="/app" aria-label="RenoFlip workspace" className="shrink-0">
        <Mark className="h-7 w-7" />
      </Link>
      <span className="truncate border-l border-desk-line pl-3 text-sm font-semibold text-ink-700">{pageName(pathname)}</span>
      {open && (
        // The sidebar's green, over the page under the top bar (the bar itself is not blurred: see app/app/layout.tsx).
        // Its foot leaves the tab bar's height free (components/app/nav.tsx TabBar), so its last links are never under it.
        <div id="mobile-nav" className="on-night rf-menu-in fixed inset-x-0 top-16 bottom-0 z-40 overflow-y-auto bg-shell-950 px-4 pt-5 pb-[calc(5rem+env(safe-area-inset-bottom))]" data-mobile-nav>
          <AppNav counts={counts} admin={admin} waiting={waiting} onNavigate={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
