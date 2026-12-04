import Link from "next/link";
import { WaitingSync } from "@/components/support/waiting";
import { ticketsWaiting } from "@/lib/support/server";

/**
 * Traffic comes first (2026-11-30, the owner asked for it and had not found it behind the statistics): the sidebar's
 * Admin opens it. The addresses are as before: /app/admin/traffic is the live Traffic view, /app/admin the statistics.
 */
const VIEWS = [
  { key: "traffic", label: "Traffic", href: "/app/admin/traffic" },
  { key: "statistics", label: "Statistics", href: "/app/admin" },
  // Beside the numbers it reads from (2026-12-01): who signed up, where from, and the funnel per ad campaign.
  { key: "signups", label: "Sign-ups", href: "/app/admin/signups" },
  // The short view (2026-12-04, the owner): every user, what they did, what they paid, and whether the money has come.
  { key: "money", label: "Users & money", href: "/app/admin/money" },
  { key: "prices", label: "Renovation prices", href: "/app/admin/prices" },
  { key: "payments", label: "Payments", href: "/app/admin/payments" },
  { key: "plans", label: "Plans & limits", href: "/app/admin/plans" },
  { key: "sources", label: "Listing sources", href: "/app/admin/sources" },
  // What people wrote from Contact us (2026-12-03): each message a ticket, with the count of those that wait.
  { key: "support", label: "Messages", href: "/app/admin/support" },
] as const;

/**
 * The admin's views, as the design's segmented control. All keep the rail's one Admin item lit. Messages carries the
 * number of tickets that wait for an answer, on every admin page (read once per request, lib/support/server.ts; when it
 * cannot be read the view has no number).
 */
export async function AdminSwitch({ on }: { on: (typeof VIEWS)[number]["key"] }) {
  const waiting = await ticketsWaiting();
  return (
    <nav aria-label="Admin views" className="flex w-fit max-w-full flex-wrap rounded-[10px] bg-[#e9ebe5] p-1 text-sm" data-admin-switch>
      {/* The sidebar's number is the frame's, drawn when the page was loaded: this brings it up to this one. */}
      {typeof waiting === "number" && <WaitingSync n={waiting} />}
      {VIEWS.map((v) => (
        <Link
          key={v.key}
          href={v.href}
          aria-current={v.key === on ? "page" : undefined}
          className={`rounded-[7px] px-3.5 py-2 ${v.key === on ? "bg-ink-950 font-bold text-white" : "font-medium text-ink-700 hover:text-ink-950"}`}
          data-admin-view={v.key}
        >
          {v.label}
          {v.key === "support" && !!waiting && " "}
          {v.key === "support" && !!waiting && (
            <span className="ml-1 inline-block min-w-[20px] rounded-full bg-orange px-1.5 text-center text-[11px] font-bold leading-5 text-ink-950" data-admin-view-waiting>
              {waiting > 99 ? "99+" : waiting}
              <span className="sr-only"> waiting</span>
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
