/**
 * The price on a home's tag on the Find deals map (components/finder/deal-map.tsx), short as on a real-estate site:
 * "$845K", "$1.28M", "$2M". Pure.
 */
export function priceTag(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return "$0";
  // 999,500 and up reads as a million, not "$1000K".
  if (price >= 999_500) return `$${Number((price / 1_000_000).toFixed(2))}M`;
  if (price >= 1_000) return `$${Math.round(price / 1_000)}K`;
  return `$${Math.round(price)}`;
}
