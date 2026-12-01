import Link from "next/link";

/**
 * Traffic comes first (2026-11-30, the owner asked for it and had not found it behind the statistics): the sidebar's
 * Admin opens it. The addresses are as before: /app/admin/traffic is the live Traffic view, /app/admin the statistics.
 */
const VIEWS = [
  { key: "traffic", label: "Traffic", href: "/app/admin/traffic" },
  { key: "statistics", label: "Statistics", href: "/app/admin" },
  // Beside the numbers it reads from (2026-12-01): who signed up, where from, and the funnel per ad campaign.
  { key: "signups", label: "Sign-ups", href: "/app/admin/signups" },
  { key: "prices", label: "Renovation prices", href: "/app/admin/prices" },
  { key: "payments", label: "Payments", href: "/app/admin/payments" },
  { key: "plans", label: "Plans & limits", href: "/app/admin/plans" },
  { key: "sources", label: "Listing sources", href: "/app/admin/sources" },
] as const;

/** The admin's views, as the design's segmented control. All keep the rail's one Admin item lit. */
export function AdminSwitch({ on }: { on: (typeof VIEWS)[number]["key"] }) {
  return (
    <nav aria-label="Admin views" className="flex w-fit max-w-full flex-wrap rounded-[10px] bg-[#e9ebe5] p-1 text-sm" data-admin-switch>
      {VIEWS.map((v) => (
        <Link
          key={v.key}
          href={v.href}
          aria-current={v.key === on ? "page" : undefined}
          className={`rounded-[7px] px-3.5 py-2 ${v.key === on ? "bg-ink-950 font-bold text-white" : "font-medium text-ink-700 hover:text-ink-950"}`}
          data-admin-view={v.key}
        >
          {v.label}
        </Link>
      ))}
    </nav>
  );
}
