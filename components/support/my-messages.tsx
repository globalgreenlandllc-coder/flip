"use client";

/**
 * "Your messages" on Contact us (2026-12-03): each message the person sent, what state it is in, and our answer under
 * it once there is one. An answer they have not seen yet is marked New; opening this page is seeing it, so the page
 * says so to the server once (POST /api/v1/support/seen) and the dot on the account menu goes. The mark itself stays
 * for this visit: it would be no use if it vanished as the page drew.
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/icon";
import { shortDay } from "@/components/ui/format";
import type { MyTicket } from "@/lib/api/support";
import { KIND_INFO } from "@/lib/support/ticket";

/** In the site's own time zone, so the server and the browser write the same day. */
const day = (iso: string) => shortDay(new Date(iso));

export function MyMessages({ tickets }: { tickets: MyTicket[] }) {
  const router = useRouter();
  // The answers that were new when the page opened.
  const [fresh] = useState(() => new Set(tickets.filter((t) => t.unseen).map((t) => t.id)));
  const anyUnseen = tickets.some((t) => t.unseen);

  useEffect(() => {
    if (!anyUnseen) return;
    let gone = false;
    fetch("/api/v1/support/seen", { method: "POST" })
      .then((res) => {
        // The frame's dot is the server's to draw: ask for the frame again.
        if (res.ok && !gone) router.refresh();
      })
      .catch(() => {
        // Nothing lost: the answers stay marked as new until a visit that reaches the server.
      });
    return () => {
      gone = true;
    };
  }, [anyUnseen, router]);

  if (tickets.length === 0) return null;
  return (
    <section aria-labelledby="my-messages" className="flex flex-col gap-3.5" data-my-messages>
      <h2 id="my-messages" className="text-[19px] font-bold tracking-[-0.03em] text-ink-950">
        Your messages
      </h2>
      <ul className="flex flex-col gap-3">
        {tickets.map((t) => (
          <li key={t.id} className="card p-5" data-my-ticket={t.number}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-500">
              <span className="tabular font-bold text-ink-900">{t.number}</span>
              {t.kind && <span>{KIND_INFO[t.kind].label}</span>}
              <span>{day(t.createdAt)}</span>
              <span className={`ml-auto rounded-full px-2.5 py-1 text-[11px] font-bold ${t.answer ? "bg-good-soft text-good" : "bg-[#eceee9] text-ink-700"}`} data-my-ticket-status>
                {t.status}
              </span>
            </div>
            <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-900">{t.message}</p>
            {t.answer && (
              <div className="mt-4 rounded-xl border border-good-line bg-good-soft/50 p-4" data-my-ticket-answer>
                <p className="flex flex-wrap items-center gap-2 text-xs font-bold text-good">
                  <Icon name="chat" className="h-4 w-4" />
                  RenoFlip answered{t.answeredAt ? ` · ${day(t.answeredAt)}` : ""}
                  {fresh.has(t.id) && (
                    <span className="rounded-full bg-orange px-2 py-0.5 text-[11px] font-bold text-ink-950" data-my-ticket-new>
                      New
                    </span>
                  )}
                </p>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-900">{t.answer}</p>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
