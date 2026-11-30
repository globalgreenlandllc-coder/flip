"use client";

import { wholeOffer } from "@/lib/engine/deal";
import { meetsTarget, offerGap, toneOf, toneWords } from "@/lib/engine/deal-line";
import { sampleAtStart } from "@/components/landing/sample-deal";
import { Icon } from "@/components/ui/icon";
import { TONE, ToneChip } from "@/components/ui/tone";

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const signed = (n: number) => `${Math.round(n) < 0 ? "−" : ""}${money(n)}`;

function Row({ hook, label, note, last = false, children }: { hook: string; label: string; note: string; last?: boolean; children: React.ReactNode }) {
  return (
    <div className={`relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-2.5 sm:px-5 ${last ? "" : "border-b border-white/10"}`} data-auth-sample-step={hook}>
      <dt className="min-w-0">
        <span className="block text-[11.5px] font-bold uppercase tracking-[0.09em] text-[#aab2c0]">{label}</span>
        <span className="mt-0.5 block text-xs leading-snug text-[#8f98a8]">{note}</span>
      </dt>
      <dd className="text-right">
        {children}
        {/* The arrow to the next step, on the line between the two. */}
        {!last && (
          <span className="absolute -bottom-[9px] left-1/2 z-10 flex h-[18px] w-[18px] -translate-x-1/2 items-center justify-center rounded-full border border-white/15 bg-[#17212b] text-[#aab2c0]" aria-hidden>
            <Icon name="arrow-down" className="h-2.5 w-2.5" strokeWidth={2.2} />
          </span>
        )}
      </dd>
    </div>
  );
}

const BIG = "tabular block text-[21px] font-semibold leading-tight tracking-[-0.04em]";

/**
 * What a result looks like, on the sign-in and sign-up pages' dark panel: the deal in one line (For sale at → Offer up
 * to → Put in → Sells for about → You make about), stacked, with the result's own chip and words.
 *
 * Nothing here is typed in. The figures are the landing page's sample where it starts (components/landing/
 * sample-deal.tsx sampleAtStart: the asking price, the market-ready level), worked out by the engine a result uses; the
 * offer is the whole-dollar offer a result shows (lib/engine/deal.ts wholeOffer); where the deal stands, its colour and
 * its words are lib/engine/deal-line.ts's. So this card cannot say a thing the landing page's sample does not, and it
 * is labelled SAMPLE DATA like it. `real`: the one line on what a result on a real house is (lib/auth/copy.ts
 * realResultLine).
 */
export function AuthPreview({ real }: { real: string }) {
  const { asking, target, months, deal, standing } = sampleAtStart();
  const tone = toneOf(standing);
  const t = TONE[tone];
  const gap = offerGap(asking, deal.maxAllowableOffer, meetsTarget({ profit: deal.profit, targetProfit: deal.targetProfit, purchasePrice: deal.purchasePrice, maxAllowableOffer: deal.maxAllowableOffer }));
  return (
    <section className="overflow-hidden rounded-[16px] border border-white/12 bg-white/[0.045]" aria-label="A sample result" data-auth-sample>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-white/10 px-4 py-3 text-sm sm:px-5">
        <span className="flex items-center gap-2.5 font-bold text-white">
          <span className="h-[7px] w-[7px] rounded-full bg-orange" aria-hidden />
          What a result tells you
        </span>
        <span className="rounded-[4px] border border-white/20 bg-white/10 px-2 py-0.5 text-[11px] font-bold tracking-[0.05em] text-[#d6dae2]" data-auth-sample-tag>
          SAMPLE DATA
        </span>
      </div>
      <dl>
        <Row hook="asking" label="For sale at" note="What the sample's listing asks">
          <strong className={`${BIG} text-white`}>{money(asking)}</strong>
        </Row>
        <Row hook="max" label="Offer up to" note={gap.kind === "none" ? `No price works for a ${money(target)} profit` : `For a ${money(target)} profit`}>
          <strong className={`${BIG} text-white`}>{gap.kind === "none" ? "None" : money(wholeOffer(deal.maxAllowableOffer))}</strong>
        </Row>
        <Row hook="putin" label="Put in" note="The renovation, with a reserve">
          <strong className={`${BIG} text-white`}>{money(deal.rehabWithReserve)}</strong>
        </Row>
        <Row hook="resale" label="Sells for about" note={`After the work · ${months}-month hold`}>
          <strong className={`${BIG} text-white`}>{money(deal.arv)}</strong>
        </Row>
        <Row hook="profit" label="You make about" note="At the asking price, before tax" last>
          <strong className={`${BIG} ${t.tint}`} data-tone={tone} data-standing={standing}>
            {signed(deal.profit)}
          </strong>
          {/* The result's own chip and words: the colour is never the only thing that says it. */}
          <span className="mt-1 block" data-auth-sample-word>
            <ToneChip tone={tone} standing={standing} words={toneWords(standing, false)} onDark />
          </span>
        </Row>
      </dl>
      <p className="border-t border-white/10 px-4 py-2.5 text-[11.5px] leading-relaxed text-[#8f98a8] sm:px-5">
        Sample inputs, worked out by RenoFlip&apos;s own engine: no real listing or market data. <span data-auth-sample-real>{real}</span>
      </p>
    </section>
  );
}
