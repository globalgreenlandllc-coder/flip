/**
 * How each deal stage looks (lib/deal-stages.ts): its icon and its colours. Plain values, not a client module, so the
 * server's pages (Home's tiles) read them as they are.
 */
import type { IconName } from "@/components/ui/icon";
import type { Stage } from "@/lib/deal-stages";

export const STAGE_ICON: Record<Stage, IconName> = {
  saved: "bookmark",
  "offer-planned": "file",
  "offer-made": "arrow",
  renovating: "tool",
  completed: "check",
  passed: "close",
};

/** A stage's colours on a chip: the pipeline moves from quiet to green; passed is set aside, grey. */
export const STAGE_TONE: Record<Stage, string> = {
  saved: "border-ink-200 bg-white text-ink-900",
  "offer-planned": "border-[#f4d3c2] bg-[#fff4ee] text-[#9a3d1a]",
  "offer-made": "border-[#f4d3c2] bg-[#fff4ee] text-[#9a3d1a]",
  renovating: "border-[#cfe0d4] bg-[#eef5f0] text-shell-900",
  completed: "border-[#bfe0c9] bg-[#e9f6ee] text-good",
  passed: "border-ink-200 bg-[#f3f4f1] text-ink-500",
};
