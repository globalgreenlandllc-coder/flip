import { TONE_SHORT, toneOf, toneWords, type DealTone, type Standing } from "@/lib/engine/deal-line";
import { Icon, type IconName } from "@/components/ui/icon";

/**
 * What a money number's colour means, everywhere in the workspace (2026-11-29): green = the profit makes the target
 * and holds on the downside, amber = a profit short of either, red = no profit or a loss (lib/engine/deal-line.ts
 * dealStanding). The colours are app/globals.css's
 * good / thin / bad; `tint` is the same meaning on a dark cell. Orange is never a money number's colour: it is for
 * buttons, links and accents.
 */
export const TONE: Record<DealTone, { text: string; soft: string; line: string; edge: string; tint: string; bar: string; icon: IconName }> = {
  good: { text: "text-good", soft: "bg-good-soft", line: "border-good-line", edge: "border-good", tint: "text-good-tint", bar: "bg-good", icon: "trend-up" },
  thin: { text: "text-thin", soft: "bg-thin-soft", line: "border-thin-line", edge: "border-thin", tint: "text-thin-tint", bar: "bg-thin", icon: "alert" },
  bad: { text: "text-bad", soft: "bg-bad-soft", line: "border-bad-line", edge: "border-bad", tint: "text-bad-tint", bar: "bg-bad", icon: "trend-down" },
};

/** The colour of a profit where no target is in view (a table of what-ifs, one line of a plan): red for a loss, else ink. */
export const lossText = (n: number, otherwise = "text-ink-950") => (Math.round(n) < 0 ? "text-bad" : otherwise);

/**
 * The colour said in words, with its icon: "Makes your target", "Under your target", "Loses money". The colour is
 * never the only thing that says it. `onDark`: on a dark cell.
 */
export function ToneChip({ tone, words, title, standing, onDark = false, className = "" }: { tone: DealTone; words: string; title?: string; standing?: Standing; onDark?: boolean; className?: string }) {
  const t = TONE[tone];
  return (
    <span data-tone={tone} data-standing={standing} title={title} className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-left text-[11px] font-bold leading-tight ${onDark ? `bg-white/10 ${t.tint}` : `border ${t.line} ${t.soft} ${t.text}`} ${className}`}>
      <Icon name={t.icon} className="h-3.5 w-3.5" strokeWidth={2} />
      {words}
    </span>
  );
}

/**
 * Where a deal stands, in a word or two with its icon ("On target", "Thin downside", "Under target", "No profit",
 * "Loss"), for the places with no room for the sentence: a card, a tile, a table's row. The full words are its title.
 */
export function StandingChip({ standing, onDark = false, className = "" }: { standing: Standing; onDark?: boolean; className?: string }) {
  return <ToneChip tone={toneOf(standing)} words={TONE_SHORT[standing]} title={toneWords(standing, false)} standing={standing} onDark={onDark} className={`whitespace-nowrap ${className}`} />;
}
