"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import type { PlanOffer } from "@/lib/plans/offer";

/*
 * The pricing in the owner's design concept (2026-12-01: "Straightforward pricing. Start free. Choose what you need
 * next."): the first listing analysis free, then three cards, a single analysis, a ZIP-code search and the monthly plan,
 * one line under them, then "How allowances, searches and estimates work", folded. Made to stand on its own, on the
 * landing page and on a Plans & pricing page in the workspace alike: everything it says comes in `offer`, built on the
 * server from the settings it enforces (lib/plans/offer.ts planOffer). Nothing here is typed.
 *
 * What it may offer is `offer.onSale` (a live Stripe key AND the owner's Selling switch, lib/billing/rules.ts): off,
 * nothing can be bought: each card says "Opens soon" and has no way to buy, and the line under them says so. The ZIP-code
 * search is PLANNED either way (nothing sells it yet): its card says so, and never has a way to buy. A card's
 * "View … details" button opens the fold at its part; it is never a checkout.
 *
 * `sample`: a second button on the free card, to a sample to try first (the landing's explorer), where there is one.
 */
export function PlanCards({ offer, sample }: { offer: PlanOffer; sample?: { href: string; label: string } }) {
  const { free, cards, onSale } = offer;
  const [open, setOpen] = useState(false);
  const foldRef = useRef<HTMLDetailsElement>(null);
  /** Opens the fold at one part and brings it into view. */
  const show = (id: string) => {
    setOpen(true);
    requestAnimationFrame(() => {
      const el = document.getElementById(`pricing-${id}`);
      (el ?? foldRef.current)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    });
  };
  return (
    <div data-plan-offer>
      {/* The first listing analysis free. */}
      <div className="rounded-[16px] border border-[#ff8055]/80 bg-[#1a201b] p-6 sm:p-7" data-free-plan>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#ff9b6e]">For new accounts</p>
            <h3 className="mt-2 text-[24px] font-semibold tracking-[-0.03em] text-[#f3f3ed] sm:text-[26px]">{free ? free.heading : "Pay for what you analyze."}</h3>
            <p className="mt-2 text-sm font-semibold text-[#e5e7e0]" data-free-allowance>
              {free ? free.allowance : "No free analysis just now"}
            </p>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#c9cec6]">{free ? free.line : "Each full analysis is a single analysis you buy or one of the monthly plan's."}</p>
          </div>
          <div className="flex flex-col gap-2.5 sm:flex-row md:flex-col">
            <Link href={offer.start.href} className="btn-accent justify-center px-5" data-pricing-start>
              {offer.start.label}
            </Link>
            {sample && (
              <a href={sample.href} className="inline-flex min-h-11 items-center justify-center rounded-[9px] border border-[#3a443b] px-5 text-sm font-semibold text-[#f3f3ed] hover:border-[#aeb7aa]">
                {sample.label}
              </a>
            )}
          </div>
        </div>
      </div>

      {/* The three cards. */}
      <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-3" {...(onSale ? { "data-paid-plans": "" } : { "data-coming-plans": "" })}>
        {cards.map((c) => {
          const lead = c.key === "plan";
          const soon = c.planned || !onSale;
          return (
            <div
              key={c.key}
              className={`flex min-w-0 flex-col rounded-[16px] border bg-[#161c17] p-6 ${lead ? "border-[#ff8055] shadow-[inset_0_3px_0_#ff8055]" : "border-[#2c362d]"}`}
              data-plan-card={c.key}
              {...(c.planned ? { "data-planned": "" } : soon ? { "data-coming-plan": "" } : {})}
            >
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#aeb7aa]">{c.kicker}</p>
                {soon && (
                  <span className="rounded-[4px] border border-[#46524a] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#c9d2c7]" data-plan-soon>
                    {c.planned ? "Planned" : "Opens soon"}
                  </span>
                )}
              </div>
              <h4 className="mt-3 text-[20px] font-semibold tracking-[-0.02em] text-[#f3f3ed]">{c.name}</h4>
              <p className="mt-4 flex items-baseline gap-2">
                <span className="tabular text-[48px] font-semibold leading-none tracking-[-0.05em] text-[#f3f3ed]" data-plan-price>
                  {c.price}
                </span>
                <span className="text-sm text-[#aeb7aa]">{c.per}</span>
              </p>
              <p className="mt-4 text-[15px] leading-relaxed text-[#c9cec6]" data-plan-gives>
                {c.text}
              </p>
              <ul className="mt-5 space-y-2.5 border-t border-[#2c362d] pt-5 text-[15px] text-[#e5e7e0]">
                {c.ticks.map((t) => (
                  <li key={t} className="flex gap-2.5">
                    <Icon name="check" className="mt-1 h-4 w-4 shrink-0 text-[#ff8055]" strokeWidth={2.6} />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-auto pt-6">
                {onSale && !c.planned && c.buyHref && (
                  <Link href={c.buyHref} className={`${lead ? "btn-accent" : "btn-primary"} mb-2.5 w-full justify-center`} data-pricing-buy={c.key}>
                    {c.buyLabel}
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => show(c.key)}
                  aria-controls="pricing-how"
                  className={`flex min-h-11 w-full items-center justify-center rounded-[9px] text-sm font-semibold ${lead && !onSale ? "bg-[#ff8055] text-[#111416] hover:bg-[#ff9470]" : "border border-[#3a443b] bg-[#1d241e] text-[#f3f3ed] hover:border-[#aeb7aa]"}`}
                  data-pricing-details={c.key}
                >
                  {c.details}
                </button>
                <p className="mt-3 text-center text-xs leading-relaxed text-[#9aa49a]">{c.note}</p>
              </div>
            </div>
          );
        })}
      </div>

      <p className="mt-5 rounded-[12px] border border-[#2c362d] bg-[#1a201b] px-5 py-3.5 text-sm text-[#d6dad2]" {...(onSale ? { "data-pricing-honest": "" } : { "data-pricing-closed": "" })}>
        {offer.line}
      </p>

      {/* How allowances, searches and estimates work: folded, opened by a card's details button. */}
      <details
        ref={foldRef}
        id="pricing-how"
        className="group mx-auto mt-6 max-w-[920px] border-b border-[#2c362d]"
        open={open}
        onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
        data-pricing-fold
      >
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-3 text-[16px] font-semibold text-[#e5e7e0] [&::-webkit-details-marker]:hidden">
          How allowances, searches and estimates work
          <Icon name="plus" className="h-5 w-5 shrink-0 text-[#aeb7aa] transition-transform group-open:rotate-45 motion-reduce:transition-none" />
        </summary>
        <div className="space-y-6 pb-6">
          {offer.fold.map((part) => (
            <div key={part.id} id={`pricing-${part.id}`} className="scroll-mt-24" data-pricing-part={part.id}>
              <h4 className="text-sm font-bold uppercase tracking-[0.1em] text-[#ff9b6e]">{part.title}</h4>
              <ul className="mt-2.5 space-y-2 text-[15px] leading-relaxed text-[#c9cec6]">
                {part.lines.map((l) => (
                  <li key={l} className="flex gap-2.5">
                    <Icon name="check" className="mt-1.5 h-3.5 w-3.5 shrink-0 text-[#7d9a7f]" strokeWidth={2.6} />
                    <span>{l}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
