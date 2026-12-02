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
 * search is sold since 2026-12-02 (its card's button goes to Find deals, where the ZIP code is named and paid for). A card's
 * "View … details" button opens the fold at its part; it is never a checkout.
 *
 * `sample`: a second button on the free card, to a sample to try first (the landing's explorer), where there is one.
 * `tone`: "dark" on the landing's night ground (the default); "light" on the workspace's desk, as the design's Plans &
 * pricing page has it (its own colours: a white card, a pale peach-bordered free card, the plan's orange).
 * `foldOpen`: the fold starts open, on the public /pricing page, where how the allowances work is what the page is for.
 */

/** Each part's classes, on the landing's dark ground and on the workspace's light desk. */
const TONES = {
  dark: {
    free: "rounded-[16px] border border-[#ff8055]/80 bg-[#1a201b] p-6 sm:p-7",
    freeKicker: "text-xs font-bold uppercase tracking-[0.14em] text-[#ff9b6e]",
    freeHeading: "mt-2 text-[24px] font-semibold tracking-[-0.03em] text-[#f3f3ed] sm:text-[26px]",
    freeAllowance: "mt-2 text-sm font-semibold text-[#e5e7e0]",
    freeLine: "mt-1 max-w-2xl text-sm leading-relaxed text-[#c9cec6]",
    sample: "inline-flex min-h-11 items-center justify-center rounded-[9px] border border-[#3a443b] px-5 text-sm font-semibold text-[#f3f3ed] hover:border-[#aeb7aa]",
    card: "bg-[#161c17]",
    cardLead: "border-[#ff8055] shadow-[inset_0_3px_0_#ff8055]",
    cardPlain: "border-[#2c362d]",
    kicker: "text-xs font-bold uppercase tracking-[0.12em] text-[#aeb7aa]",
    soon: "rounded-[4px] border border-[#46524a] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#c9d2c7]",
    name: "mt-3 text-[20px] font-semibold tracking-[-0.02em] text-[#f3f3ed]",
    price: "tabular text-[48px] font-semibold leading-none tracking-[-0.05em] text-[#f3f3ed]",
    per: "text-sm text-[#aeb7aa]",
    text: "mt-4 text-[15px] leading-relaxed text-[#c9cec6]",
    ticks: "mt-5 space-y-2.5 border-t border-[#2c362d] pt-5 text-[15px] text-[#e5e7e0]",
    tickIcon: "mt-1 h-4 w-4 shrink-0 text-[#ff8055]",
    detailsLead: "bg-[#ff8055] text-[#111416] hover:bg-[#ff9470]",
    detailsPlain: "border border-[#3a443b] bg-[#1d241e] text-[#f3f3ed] hover:border-[#aeb7aa]",
    note: "mt-3 text-center text-xs leading-relaxed text-[#9aa49a]",
    line: "mt-5 rounded-[12px] border border-[#2c362d] bg-[#1a201b] px-5 py-3.5 text-sm text-[#d6dad2]",
    fold: "group mx-auto mt-6 max-w-[920px] border-b border-[#2c362d]",
    foldSummary: "flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-3 text-[16px] font-semibold text-[#e5e7e0] [&::-webkit-details-marker]:hidden",
    foldPlus: "h-5 w-5 shrink-0 text-[#aeb7aa] transition-transform group-open:rotate-45 motion-reduce:transition-none",
    partTitle: "text-sm font-bold uppercase tracking-[0.1em] text-[#ff9b6e]",
    partLines: "mt-2.5 space-y-2 text-[15px] leading-relaxed text-[#c9cec6]",
    partIcon: "mt-1.5 h-3.5 w-3.5 shrink-0 text-[#7d9a7f]",
  },
  light: {
    free: "rounded-[16px] border border-[#f36d42]/80 bg-[#f6f2ec] p-6 sm:p-7",
    freeKicker: "text-xs font-bold uppercase tracking-[0.14em] text-[#a14820]",
    freeHeading: "mt-2 text-[24px] font-semibold tracking-[-0.03em] text-[#202421] sm:text-[26px]",
    freeAllowance: "mt-2 text-sm font-semibold text-[#202421]",
    freeLine: "mt-1 max-w-2xl text-sm leading-relaxed text-[#5b625d]",
    sample: "inline-flex min-h-11 items-center justify-center rounded-[9px] border border-[#dfe3dd] bg-white px-5 text-sm font-semibold text-[#202421] hover:border-[#9aa49c]",
    card: "bg-white",
    cardLead: "border-[#f36d42] shadow-[inset_0_3px_0_#f36d42]",
    cardPlain: "border-[#dfe3dd]",
    kicker: "text-xs font-bold uppercase tracking-[0.12em] text-[#56634c]",
    soon: "rounded-[4px] border border-[#dfe3dd] bg-[#f1f3ee] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#56634c]",
    name: "mt-3 text-[20px] font-semibold tracking-[-0.02em] text-[#202421]",
    price: "tabular text-[48px] font-semibold leading-none tracking-[-0.05em] text-[#202421]",
    per: "text-sm text-[#5b625d]",
    text: "mt-4 text-[15px] leading-relaxed text-[#5b625d]",
    ticks: "mt-5 space-y-2.5 border-t border-[#dfe3dd] pt-5 text-[15px] text-[#202421]",
    tickIcon: "mt-1 h-4 w-4 shrink-0 text-[#e0582c]",
    detailsLead: "bg-[#f36d42] text-[#181b18] hover:bg-[#ff8259]",
    detailsPlain: "border border-[#dfe3dd] bg-[#f1f3ee] text-[#202421] hover:border-[#9aa49c]",
    note: "mt-3 text-center text-xs leading-relaxed text-[#5b625d]",
    line: "mt-5 rounded-[12px] border border-[#dfe3dd] bg-[#f1f3ee] px-5 py-3.5 text-sm text-[#3d443f]",
    fold: "group mx-auto mt-6 max-w-[920px] border-b border-[#dfe3dd]",
    foldSummary: "flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-3 text-[16px] font-semibold text-[#202421] [&::-webkit-details-marker]:hidden",
    foldPlus: "h-5 w-5 shrink-0 text-[#5b625d] transition-transform group-open:rotate-45 motion-reduce:transition-none",
    partTitle: "text-sm font-bold uppercase tracking-[0.1em] text-[#a14820]",
    partLines: "mt-2.5 space-y-2 text-[15px] leading-relaxed text-[#3d443f]",
    partIcon: "mt-1.5 h-3.5 w-3.5 shrink-0 text-[#5f7d61]",
  },
} as const;

export function PlanCards({ offer, sample, tone = "dark", landing = false, foldOpen = false }: { offer: PlanOffer; sample?: { href: string; label: string }; tone?: keyof typeof TONES; landing?: boolean; foldOpen?: boolean }) {
  const { free, cards, onSale } = offer;
  const S = TONES[tone];
  const [open, setOpen] = useState(foldOpen);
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
    <div data-plan-offer data-plan-tone={tone}>
      {/* The first listing analysis free. */}
      <div className={S.free} data-free-plan>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
          <div className="min-w-0">
            <p className={S.freeKicker}>For new accounts</p>
            <h3 className={S.freeHeading}>{free ? free.heading : "Pay for what you analyze."}</h3>
            {/* On the landing, the design's banner: the heading, its one line, and the sample that is never counted
                (2026-12-01); the allowance said again under the heading is for the workspace's Plans page. */}
            {!landing && (
              <p className={S.freeAllowance} data-free-allowance>
                {free ? free.allowance : "No free analysis just now"}
              </p>
            )}
            <p className={S.freeLine}>{free ? free.line : "Each full analysis is a single analysis you buy or one of the monthly plan's."}</p>
            {landing && <p className="mt-2.5 text-sm font-semibold text-[#e5e7e0]" data-free-sample>Unlimited sample exploration.</p>}
          </div>
          <div className="flex flex-col gap-2.5 sm:flex-row md:flex-col">
            <Link href={offer.start.href} className="btn-accent justify-center px-5" data-pricing-start>
              {offer.start.label}
            </Link>
            {sample && (
              <a href={sample.href} className={S.sample}>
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
              className={`flex min-w-0 flex-col rounded-[16px] border ${S.card} p-6 ${lead ? S.cardLead : S.cardPlain}`}
              data-plan-card={c.key}
              {...(c.planned ? { "data-planned": "" } : soon ? { "data-coming-plan": "" } : {})}
            >
              <div className="flex items-center justify-between gap-3">
                <p className={S.kicker}>{c.kicker}</p>
                {soon && (
                  <span className={S.soon} data-plan-soon>
                    {c.planned ? "Planned" : "Opens soon"}
                  </span>
                )}
              </div>
              <h4 className={S.name}>{c.name}</h4>
              <p className="mt-4 flex items-baseline gap-2">
                <span className={S.price} data-plan-price>
                  {c.price}
                </span>
                <span className={S.per}>{c.per}</span>
              </p>
              <p className={S.text} data-plan-gives>
                {c.text}
              </p>
              <ul className={S.ticks}>
                {c.ticks.map((t) => (
                  <li key={t} className="flex gap-2.5">
                    <Icon name="check" className={S.tickIcon} strokeWidth={2.6} />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
              {/* The plan's saving, always with the condition it holds under (2026-12-02): never a former price. */}
              {c.saving && (
                <p className={`mt-4 text-[13px] leading-relaxed ${lead ? "font-semibold" : ""}`} data-plan-saving>
                  {c.saving}
                </p>
              )}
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
                  className={`flex min-h-11 w-full items-center justify-center rounded-[9px] text-sm font-semibold ${lead && !onSale ? S.detailsLead : S.detailsPlain}`}
                  data-pricing-details={c.key}
                >
                  {c.details}
                </button>
                <p className={S.note}>{c.note}</p>
              </div>
            </div>
          );
        })}
      </div>

      <p className={S.line} {...(onSale ? { "data-pricing-honest": "" } : { "data-pricing-closed": "" })}>
        {offer.line}
      </p>

      {/* How allowances, searches and estimates work: folded, opened by a card's details button. */}
      <details
        ref={foldRef}
        id="pricing-how"
        className={S.fold}
        open={open}
        onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
        data-pricing-fold
      >
        <summary className={S.foldSummary}>
          How allowances, searches and estimates work
          <Icon name="plus" className={S.foldPlus} />
        </summary>
        <div className="space-y-6 pb-6">
          {offer.fold.map((part) => (
            <div key={part.id} id={`pricing-${part.id}`} className="scroll-mt-24" data-pricing-part={part.id}>
              <h4 className={S.partTitle}>{part.title}</h4>
              <ul className={S.partLines}>
                {part.lines.map((l) => (
                  <li key={l} className="flex gap-2.5">
                    <Icon name="check" className={S.partIcon} strokeWidth={2.6} />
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
