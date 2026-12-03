/**
 * A person's three setups in Find deals (2026-12-02, the owner: "he can adjust settings and budgets" on a ZIP code
 * without paying for it again). A setup is one way of looking at the same homes: its own price range, the profit
 * wanted, the repair expected and the kind of home, under a name the person gives it. The ZIP codes are shared by the
 * three, and so are the homes read for them: a search reads every home for sale of a kind whatever its price
 * (lib/data/deal-finder.ts), so a second and a third setup of the same kind cost no lookup and no ZIP code.
 *
 * Kept on the person's account (lib/finder/setups-store.ts), so they are there tomorrow and on a phone. Nothing here
 * is a search: a setup is only what the form is filled in with.
 */
import type { RepairLevel } from "@/lib/engine/screen";
import type { DealSearch, HomeType } from "@/lib/data/deal-finder";

export const SETUPS = 3;
export const SETUP_NAME_MAX = 24;
/** The most ZIP codes kept: the deal finder's own limit (lib/data/deal-finder.ts MAX_ZIPS). */
const ZIPS_KEPT = 5;
const REPAIRS: RepairLevel[] = ["light", "medium", "heavy"];
const KINDS: HomeType[] = ["Single Family", "Townhouse", "Condo"];

export interface FinderSetup {
  name: string;
  /** The asking prices looked at, from and to. */
  price: [number, number];
  targetProfit: number;
  repair: RepairLevel;
  propertyType: HomeType;
}

export interface FinderSetups {
  /** The ZIP codes last typed, the same for the three setups. */
  zips: string[];
  /** The setup last shown: 0, 1 or 2. */
  active: number;
  /** The three were last shown side by side (Compare): what a reload brings back (the audit of 2026-12-02, RF-05). */
  comparing?: boolean;
  setups: FinderSetup[];
}

export const setupName = (slot: number) => `Setup ${slot + 1}`;

/** The three setups a person starts with: each the form as it always began, on their own target (My numbers). */
export function defaultSetups(target: number): FinderSetups {
  const targetProfit = Number.isFinite(target) && target >= 1_000 ? Math.round(target) : 60_000;
  return { zips: [], active: 0, setups: Array.from({ length: SETUPS }, (_, slot) => ({ name: setupName(slot), price: [150_000, 600_000] as [number, number], targetProfit, repair: "medium" as RepairLevel, propertyType: "Single Family" as HomeType })) };
}

const whole = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? Math.round(v) : null);

/** A name as it is kept: one line, trimmed, at most SETUP_NAME_MAX characters; the slot's own where none is given. */
export function cleanName(raw: unknown, slot: number): string {
  const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, SETUP_NAME_MAX).trim() : "";
  return name || setupName(slot);
}

function oneSetup(one: unknown, slot: number): { ok: true; setup: FinderSetup } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error });
  if (!one || typeof one !== "object" || Array.isArray(one)) return bad(`${setupName(slot)} could not be read.`);
  const s = one as Record<string, unknown>;
  const name = cleanName(s.name, slot);
  const price = Array.isArray(s.price) ? s.price : [];
  const min = whole(price[0], 0, 20_000_000);
  const max = whole(price[1], 10_000, 20_000_000);
  if (min === null || max === null) return bad(`${name}: type the prices as numbers.`);
  if (min > max) return bad(`${name}: the lowest price is above the highest.`);
  const targetProfit = whole(s.targetProfit, 1_000, 5_000_000);
  if (targetProfit === null) return bad(`${name}: the profit you want must be at least $1,000.`);
  if (!REPAIRS.includes(s.repair as RepairLevel)) return bad(`${name}: the repair is light, medium or heavy.`);
  if (!KINDS.includes(s.propertyType as HomeType)) return bad(`${name}: the kind of home is one of: ${KINDS.join(", ")}.`);
  return { ok: true, setup: { name, price: [min, max], targetProfit, repair: s.repair as RepairLevel, propertyType: s.propertyType as HomeType } };
}

/** One setup as it would be kept, or null when it could not be kept as it stands (a number half typed, the lowest price above the highest). */
export function readSetup(one: unknown, slot: number): FinderSetup | null {
  const read = oneSetup(one, slot);
  return read.ok ? read.setup : null;
}

/**
 * The setups as they were sent or kept, checked field by field: the same limits a search has (lib/api/deals.ts
 * readSearch), so a setup that was saved can always be searched. The first problem, in words.
 */
export function readSetups(raw: unknown): { ok: true; setups: FinderSetups } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error });
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return bad("The setups could not be read.");
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.setups) || r.setups.length !== SETUPS) return bad(`There are ${SETUPS} setups.`);
  const setups: FinderSetup[] = [];
  for (const [slot, one] of r.setups.entries()) {
    const read = oneSetup(one, slot);
    if (!read.ok) return read;
    setups.push(read.setup);
  }
  const zips = Array.isArray(r.zips) ? [...new Set(r.zips.filter((z): z is string => typeof z === "string" && /^\d{5}$/.test(z)))].slice(0, ZIPS_KEPT) : [];
  const active = whole(r.active, 0, SETUPS - 1) ?? 0;
  return { ok: true, setups: { zips, active, ...(r.comparing === true ? { comparing: true } : {}), setups } };
}

/** What was kept for a person, or the setups everyone starts with: a document that cannot be read is not an error. */
export function setupsFromStored(text: string | null, target: number): { setups: FinderSetups; saved: boolean } {
  if (text) {
    try {
      const read = readSetups(JSON.parse(text));
      if (read.ok) return { setups: read.setups, saved: true };
    } catch {
      // Not JSON: the starting setups.
    }
  }
  return { setups: defaultSetups(target), saved: false };
}

/** A setup as a search of these ZIP codes. */
export const searchOf = (zips: string[], s: FinderSetup): DealSearch => ({ zips, price: s.price, targetProfit: s.targetProfit, repair: s.repair, propertyType: s.propertyType });

/** Are these the same ZIP codes, whatever their order and however often one is repeated? Compared as sets. */
export function sameZips(a: readonly string[], b: readonly string[]): boolean {
  const [x, y] = [new Set(a), new Set(b)];
  return x.size === y.size && [...x].every((z) => y.has(z));
}

/** Are these the same search? What a list of homes was worked out for, against what the form says now. */
export function sameSearch(a: DealSearch, b: DealSearch): boolean {
  return sameZips(a.zips, b.zips) && a.price[0] === b.price[0] && a.price[1] === b.price[1] && a.targetProfit === b.targetProfit && a.repair === b.repair && a.propertyType === b.propertyType;
}

/**
 * A list of homes against the ZIP codes' field as it stands (2026-12-03: a list worked out for one ZIP code stayed on
 * the screen under another one typed since, and read as that one's result). A list is the result of its own ZIP codes
 * only, and is hidden as soon as the field holds a complete ZIP code that is not one of its own:
 *
 *   same        the field holds the list's ZIP codes, a complete set: the list is theirs;
 *   other       the field holds a complete set of ZIP codes that is not the list's (one more, one fewer, another):
 *               the list's homes are not shown under them;
 *   unfinished  the field is not a set to search as it stands (a code half typed, a word, more than a search takes),
 *               but it already holds a complete ZIP code the list does not have: the list's homes are not shown, and
 *               there is nothing to search yet;
 *   typing      nothing foreign in the field yet (empty, a code half typed, a word, the list's own codes beside an
 *               unfinished one): the list stays as it is.
 *
 * `typed`: the field as lib/finder/zips.ts typedZips reads it. More codes than a search takes always hold a foreign
 * one (a list is of that many at most), whichever were kept in `typed.zips`.
 */
export function listAgainstTyped(listZips: readonly string[], typed: { zips: readonly string[]; bad: readonly string[]; more: number }): "same" | "other" | "unfinished" | "typing" {
  const complete = typed.zips.length > 0 && typed.bad.length === 0 && typed.more === 0;
  if (complete) return sameZips(listZips, typed.zips) ? "same" : "other";
  return typed.more > 0 || typed.zips.some((z) => !listZips.includes(z)) ? "unfinished" : "typing";
}
