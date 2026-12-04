"use client";

/**
 * "Or email us" on Contact us: RenoFlip's address as text and as a link that opens the person's mail app, with a
 * Copy button beside it, since a mail link can do nothing on a computer with no mail app (components/legal/legal-page.tsx
 * ContactLine says the same).
 */
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/icon";

export function EmailUs({ contact }: { contact: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 2_500);
    return () => window.clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(contact);
      setCopied(true);
    } catch {
      // A browser that will not copy: the address is on the page to select.
    }
  };

  return (
    <section aria-labelledby="email-us" className="card flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6" data-email-us>
      <div className="flex min-w-0 items-center gap-3.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#eceee9] text-ink-950">
          <Icon name="mail" className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 id="email-us" className="font-bold text-ink-900">
            Or email us
          </h2>
          <p className="mt-0.5 text-sm text-ink-500">
            <a href={`mailto:${contact}`} className="break-all font-semibold text-[#b9411d] underline underline-offset-2" data-email-us-link>
              {contact}
            </a>
          </p>
        </div>
      </div>
      <button type="button" className="btn-secondary" onClick={copy} data-email-us-copy>
        <Icon name={copied ? "check" : "mail"} className="h-4 w-4" />
        <span aria-live="polite">{copied ? "Copied" : "Copy address"}</span>
      </button>
    </section>
  );
}
