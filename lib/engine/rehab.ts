import type { Condition, MarketConfig, RehabRange } from "./types";

/**
 * Condition-tier rehab estimate: what a repair costs when nobody has read the photos (Quick numbers, the deal finder's
 * first look). The likely figure is what feeds the deal unless the user overrides it. The dollars per sq ft it reads
 * are the price list's repair for the house in that condition where the caller puts them in the config
 * (prices.ts rehabPerSqftFor); with the bare default config they are the tiers used before the list.
 */
export function rehabFromCondition(condition: Condition, sqft: number, cfg: MarketConfig): RehabRange {
  const [lo, likely, hi] = cfg.rehabPerSqft[condition];
  return { low: lo * sqft, likely: likely * sqft, high: hi * sqft };
}
