import type { Verdict } from "@/lib/engine/types";
import { verdictShort, verdictWord } from "@/lib/engine/verdict-words";

const STYLE: Record<Verdict, string> = {
  GO: "bg-go text-white",
  TIGHT: "bg-tight text-white",
  PASS: "bg-pass text-white",
  // Not one of the three colours: it is none of the three yet.
  "CHECK FIRST": "bg-ink-700 text-white",
  // The numbers work, on weak comparable sales: amber, like TIGHT (lib/engine/gate.ts).
  "CHECK THE COMPS": "bg-tight text-white",
  // The numbers work by the person's own resale value: green, and never the word GO.
  WORKS: "bg-go text-white",
};

const SIZE = {
  lg: { verdict: "px-4 py-2 text-2xl", mark: "px-2.5 text-xs" },
  md: { verdict: "px-3 py-1 text-sm", mark: "px-2 text-[10px]" },
  sm: { verdict: "px-2 py-0.5 text-xs", mark: "px-1.5 text-[9px]" },
};

const MARK = {
  demo: { word: "Demo", title: "Made-up sales data, not a real valuation", tone: "text-amber-300" },
};
/** What a verdict worked out from real sold prices says when pointed at (the word UNTESTED left the badge 2026-11-30). */
const REAL_TITLE = "Worked from real sold prices near the house: an estimate. Its confidence says how solid the comparable sales are";

/**
 * The verdict. With `demo`, that word is part of the badge itself: a verdict
 * worked out from made-up sales must never be readable as a real one, however
 * it is cropped, copied or screenshotted. A verdict from real sold prices
 * (`untested`) carries no word of its own since 2026-11-30: it is the numbers'
 * own where the comparable sales are solid, CHECK THE COMPS where they are
 * weak (lib/engine/gate.ts), and the figures beside it carry "est.".
 *
 * The word shown is not always the verdict's own name (lib/engine/verdict-words.ts): PASS, the deal math's "no profit
 * at this price", is shown as NO GO, since "PASS" on a deal that loses money read as its opposite (2026-12-02). The
 * attributes (data-verdict, data-verdict-badge) keep the verdict's own name.
 */
export function VerdictBadge({ verdict, size = "md", demo = false, untested = false }: { verdict: Verdict; size?: "sm" | "md" | "lg"; demo?: boolean; untested?: boolean }) {
  const sz = SIZE[size];
  const mark = demo ? MARK.demo : null;
  // A saved deal's verdict is a string from the database: one this version does not know is shown in the neutral colour.
  const colour = STYLE[verdict] ?? STYLE["CHECK FIRST"];
  if (!mark) return <span {...(untested ? { "data-real-verdict": "", title: REAL_TITLE } : {})} data-verdict-badge={verdict} className={`inline-block whitespace-nowrap rounded-lg font-bold tracking-wide ${sz.verdict} ${colour}`}>{verdictWord(verdict)}</span>;
  return (
    <span data-demo-verdict="" title={mark.title} className="inline-flex items-stretch overflow-hidden whitespace-nowrap rounded-lg font-bold tracking-wide">
      <span className={`flex items-center bg-[#0b1116] uppercase tracking-wider ${mark.tone} ${sz.mark}`}>{mark.word}</span>
      <span className={`${sz.verdict} ${colour}`}>{verdictShort(verdict)}</span>
    </span>
  );
}

/** What each verdict means, in a few words, beside it on the result's card. */
export const VERDICT_MEANS: Record<Verdict, string> = {
  GO: "Worth a closer look",
  TIGHT: "A thin margin",
  PASS: "Not at this price",
  "CHECK FIRST": "Check before you offer",
  "CHECK THE COMPS": "The comparable sales are weak",
  WORKS: "No sold prices checked it",
};

/** The design's fit chips: soft green, amber and red, and a quiet blue-grey for CHECK FIRST (none of the three yet). */
const CHIP: Record<Verdict, string> = {
  GO: "bg-[#d8e9c3] text-[#22361a]",
  TIGHT: "bg-[#f8ddb9] text-[#5c3c07]",
  PASS: "bg-[#f5cbc5] text-[#6b1d16]",
  "CHECK FIRST": "bg-[#e7ecef] text-[#26394a]",
  "CHECK THE COMPS": "bg-[#f8ddb9] text-[#5c3c07]",
  WORKS: "bg-[#d8e9c3] text-[#22361a]",
};

/**
 * The verdict on the result's purchase decision card: the verdict and what it means, with DEMO as part of the same
 * pill, never apart from it (as with VerdictBadge).
 */
export function VerdictPill({ verdict, demo = false, untested = false }: { verdict: Verdict; demo?: boolean; untested?: boolean }) {
  const mark = demo ? MARK.demo : null;
  const colour = CHIP[verdict] ?? CHIP["CHECK FIRST"];
  const means = VERDICT_MEANS[verdict] ?? "";
  return (
    <span
      {...(demo ? { "data-demo-verdict": "" } : untested ? { "data-real-verdict": "" } : {})}
      data-verdict={verdict}
      title={mark?.title ?? (untested ? REAL_TITLE : undefined)}
      className="inline-flex max-w-full items-stretch overflow-hidden rounded-md text-[13px] font-bold"
    >
      {mark && <span className={`flex items-center bg-[#0b1116] px-2 text-[10px] uppercase tracking-wider ${mark.tone}`}>{mark.word}</span>}
      <span className={`flex items-center gap-1.5 px-2.5 py-1.5 uppercase tracking-wide ${colour}`}>
        {verdict === "GO" ? "✓ " : ""}
        {verdictWord(verdict)}
        {means && <span className="font-semibold normal-case tracking-normal opacity-80">· {means}</span>}
      </span>
    </span>
  );
}
