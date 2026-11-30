import type { Report } from "@/lib/engine/types";
import { confidenceSaid, type Level } from "@/lib/engine/confidence";
import { Icon, type IconName } from "@/components/ui/icon";
import { money } from "@/components/ui/format";

const LOOK: Record<Level, { icon: IconName; chip: string }> = {
  High: { icon: "shield", chip: "border-good-line bg-good-soft text-good" },
  Medium: { icon: "shield", chip: "border-ink-200 bg-ink-100 text-ink-900" },
  Low: { icon: "alert", chip: "border-thin-line bg-thin-soft text-thin" },
};

/**
 * How solid the resale value is for this house (2026-11-30, the owner's decision "Confidence per house": "No box. The
 * resale value gets a small mark, High, Medium or Low, with one short reason and a resale range."): the level in words
 * with an icon (never colour alone), the one reason from the comparable sales themselves, and the range. Where the
 * sales are weak and the deal is worked from the low end of the range (`careful`), it says so, and which end.
 *
 * This is all a result on real sold prices says of the estimate behind it: there is no box of reasons and no line
 * about an accuracy test (that is said for every result alike, in the FAQ). Nothing is shown where there are no
 * comparable sales (a result on the person's own resale value).
 */
export function ConfidenceMark({ arv, careful, resale, compact = false, className = "" }: { arv: Report["arv"]; careful?: Report["deal"]["careful"]; /** The resale the deal is worked on, where the mark stands beside one. */ resale?: number; compact?: boolean; className?: string }) {
  const said = confidenceSaid(arv);
  if (!said) return null;
  const look = LOOK[said.level];
  // The range is the comparable sales' own: the house fully renovated. Where the deal is worked on another figure
  // (what the planned work reaches, a scope's estimate, a resale the person typed), the range is called what it is.
  const other = !careful && typeof resale === "number" && !!said.range && Math.abs(resale - said.range.middle) > 0.5;
  return (
    <span className={`block space-y-1 ${className}`} data-confidence={said.level}>
      <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-bold leading-tight ${look.chip}`} data-confidence-label>
        <Icon name={look.icon} className="h-3.5 w-3.5" strokeWidth={2} />
        {said.label}
      </span>
      <span className={`block ${compact ? "text-[11px]" : "text-xs"} leading-snug text-ink-700`} data-confidence-reason>
        {said.reason[0].toUpperCase()}
        {said.reason.slice(1)}
      </span>
      {said.range && (
        <span className={`tabular block ${compact ? "text-[11px]" : "text-xs"} leading-snug text-ink-700`} data-confidence-range>
          {other ? "Fully renovated: " : "Range "}
          {money(said.range.low)} – {money(said.range.high)}
          {careful ? "" : said.range.low === said.range.high ? "" : `, middle ${money(said.range.middle)}`}
          {said.capped ? ", capped by the block's ceiling" : ""}
        </span>
      )}
      {careful && (
        <span className={`block ${compact ? "text-[11px]" : "text-xs"} font-semibold leading-snug text-thin`} data-confidence-careful>
          Worked from the low end of the range, {money(careful.low)}, not from {money(careful.middle)}
        </span>
      )}
    </span>
  );
}
