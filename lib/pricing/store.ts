/**
 * The renovation price list as this deployment holds it (2026-11-30): the researched values that ship in code
 * (lib/engine/prices.ts) with the owner's own values from the database on top, and the record of every change.
 *
 * Reading it is cheap and forgiving: one copy of the server keeps the list for a minute (so a change shows on new
 * analyses "from the next minute", as the admin page says), and when the database cannot be read an analysis still
 * runs — on the list read last, or else on the researched values — because a price list that cannot be read is no
 * reason to refuse an analysis. The result says which list it used (RenovationBasis.priceList).
 *
 * Writing is only ever done by an admin, through app/app/admin/prices/actions.ts, which checks who is asking.
 */
import { FACTOR_BOUNDS, RESEARCHED_LIST, editError, farFromResearched, priceList, researchedRow, type PriceEdit, type PriceList } from "@/lib/engine/prices";

/** The row that holds the region factor (in its `price`). */
export const FACTOR_ROW = "setting.region-factor";

export interface PriceValues {
  price: number;
  low: number;
  high: number;
  labor: number;
}

export interface StoredChange {
  id: number;
  createdAt: Date;
  rowId: string;
  kind: "edit" | "reset";
  userId: string;
  userName: string | null;
  before: PriceValues;
  after: PriceValues;
}

/** The database, as the price list needs it. */
export interface PriceDb {
  rows(): Promise<(PriceValues & { rowId: string })[]>;
  newestChange(): Promise<{ id: number; createdAt: Date } | null>;
  history(limit: number): Promise<StoredChange[]>;
  /** How many changes there are in all (the admin page shows the newest few of them). */
  historyCount(): Promise<number>;
  /** Every change up to and including number `version`, oldest first: the list as it stood then is them in order. */
  changesUpTo(version: number): Promise<StoredChange[]>;
  /**
   * One change and its record, together or not at all: the row is set to `after` (an edit) or removed (a reset).
   * `before` is worked out inside, from the row as it stands at that moment. Returns the change's number.
   */
  change(c: { rowId: string; kind: "edit" | "reset"; userId: string; userName: string | null; after: PriceValues; researched: PriceValues }): Promise<number>;
}

const valuesOf = (r: PriceValues): PriceValues => ({ price: r.price, low: r.low, high: r.high, labor: r.labor });
const factorValues = (f: number): PriceValues => ({ price: f, low: f, high: f, labor: 0 });

/** The list in force, from the database's rows and its newest change. */
export async function readPriceList(dbx: PriceDb): Promise<PriceList> {
  const [rows, newest] = await Promise.all([dbx.rows(), dbx.newestChange()]);
  const edits: PriceEdit[] = rows.filter((r) => r.rowId !== FACTOR_ROW).map((r) => ({ id: r.rowId, ...valuesOf(r) }));
  const factor = rows.find((r) => r.rowId === FACTOR_ROW)?.price;
  return priceList(edits, { factor, version: newest?.id ?? 0, ...(newest ? { updatedAt: newest.createdAt.toISOString() } : {}) });
}

/**
 * The list as it stood at a version (the number of the change that made it, as a plan keeps it in
 * RenovationBasis.priceList.version): the researched list for version 0, else every change up to it, in order. Null when
 * there is no such version. A saved deal's plan is priced again from it on the server (lib/pricing/plan-check.ts), never
 * from the prices a browser sent back with it (2026-11-30).
 */
export async function priceListAt(dbx: PriceDb, version: number): Promise<PriceList | null> {
  if (!Number.isInteger(version) || version < 0) return null;
  if (version === 0) return RESEARCHED_LIST;
  const changes = await dbx.changesUpTo(version);
  const last = changes[changes.length - 1];
  if (!last || last.id !== version) return null;
  const now = new Map<string, PriceValues | null>();
  for (const c of changes) now.set(c.rowId, c.kind === "reset" ? null : valuesOf(c.after));
  const edits: PriceEdit[] = [...now].filter(([id, v]) => v !== null && id !== FACTOR_ROW).map(([id, v]) => ({ id, ...v! }));
  const factor = now.get(FACTOR_ROW)?.price;
  return priceList(edits, { factor, version, updatedAt: last.createdAt.toISOString() });
}

/** How long one copy of the server keeps the list before reading it again. */
export const PRICES_FRESH_MS = 60_000;

/**
 * The list for an analysis: read at most once a minute; on a failed read, the list read last, else the researched
 * values. Never throws.
 *
 * A read that was already under way when the list changed must not put the old list back (the review of 2026-11-30): each
 * read belongs to a generation, forget() starts a new one, and a read finishing for an older generation is not kept.
 * Nor is a list ever kept over a newer one (by the list's own version).
 */
export function createPriceReader(dbx: PriceDb, now: () => number = Date.now, freshMs = PRICES_FRESH_MS) {
  let kept: { at: number; list: PriceList } | null = null;
  let asking: Promise<PriceList> | null = null;
  let generation = 0;
  return {
    async current(): Promise<PriceList> {
      if (kept && now() - kept.at < freshMs) return kept.list;
      if (asking) return asking;
      const mine = generation;
      const read: Promise<PriceList> = readPriceList(dbx)
        .then((list) => {
          const newer = kept && kept.list.version > list.version;
          if (mine === generation && !newer) kept = { at: now(), list };
          return newer ? kept!.list : list;
        })
        .catch((err) => {
          console.error("[prices] could not read the price list", err instanceof Error ? err.name : err);
          return kept?.list ?? RESEARCHED_LIST;
        })
        .finally(() => {
          if (asking === read) asking = null;
        });
      asking = read;
      return read;
    },
    /**
     * After a change on this copy of the server: the next analysis reads the list again, and a read already under way is
     * not kept. Other copies of the server take the change up when their minute is over.
     */
    forget() {
      kept = null;
      asking = null;
      generation++;
    },
  };
}

export type ChangeResult = { ok: true; version: number } | { ok: false; error: string };

/**
 * Set the owner's own values for a row. A price more than five times the researched one, or under a fifth of it, is
 * taken only with `meanIt` (the admin's "I mean it"): a slip of a zero is the likeliest reason for one.
 */
export async function saveEdit(dbx: PriceDb, who: { userId: string; userName: string | null }, rowId: string, values: PriceValues, opts: { meanIt?: boolean } = {}): Promise<ChangeResult> {
  const row = researchedRow(rowId);
  if (!row) return { ok: false, error: "That job is not in the price list." };
  const after = valuesOf(values);
  const why = editError(row, after);
  if (why) return { ok: false, error: why };
  const far = farFromResearched(row, after.price);
  if (far && !opts.meanIt) return { ok: false, error: far };
  const version = await dbx.change({ rowId, kind: "edit", ...who, after, researched: valuesOf(row) });
  return { ok: true, version };
}

/** Back to the researched value for a row. */
export async function resetRow(dbx: PriceDb, who: { userId: string; userName: string | null }, rowId: string): Promise<ChangeResult> {
  const row = researchedRow(rowId);
  if (!row) return { ok: false, error: "That job is not in the price list." };
  const version = await dbx.change({ rowId, kind: "reset", ...who, after: valuesOf(row), researched: valuesOf(row) });
  return { ok: true, version };
}

/** Set the factor every price is multiplied by (1 = the list as it stands). */
export async function saveFactor(dbx: PriceDb, who: { userId: string; userName: string | null }, factor: number): Promise<ChangeResult> {
  if (typeof factor !== "number" || !Number.isFinite(factor) || factor < FACTOR_BOUNDS.min || factor > FACTOR_BOUNDS.max) return { ok: false, error: `The factor must be between ${FACTOR_BOUNDS.min} and ${FACTOR_BOUNDS.max}.` };
  const version = await dbx.change({ rowId: FACTOR_ROW, kind: factor === 1 ? "reset" : "edit", ...who, after: factorValues(factor), researched: factorValues(1) });
  return { ok: true, version };
}

/** A price database held in memory: for tests, and nothing else. */
export function memoryPriceDb(): PriceDb & { failing: boolean } {
  const rows = new Map<string, PriceValues>();
  const changes: StoredChange[] = [];
  const self = {
    failing: false,
    async rows() {
      if (self.failing) throw new Error("down");
      return [...rows].map(([rowId, v]) => ({ rowId, ...v }));
    },
    async newestChange() {
      if (self.failing) throw new Error("down");
      const c = changes[changes.length - 1];
      return c ? { id: c.id, createdAt: c.createdAt } : null;
    },
    async history(limit: number) {
      return [...changes].reverse().slice(0, limit);
    },
    async historyCount() {
      return changes.length;
    },
    async changesUpTo(version: number) {
      return changes.filter((c) => c.id <= version);
    },
    async change(c: Parameters<PriceDb["change"]>[0]) {
      const before = rows.get(c.rowId) ?? c.researched;
      if (c.kind === "reset") rows.delete(c.rowId);
      else rows.set(c.rowId, c.after);
      const id = changes.length + 1;
      changes.push({ id, createdAt: new Date(Date.UTC(2026, 10, 30, 12, 0, id)), rowId: c.rowId, kind: c.kind, userId: c.userId, userName: c.userName, before, after: c.after });
      return id;
    },
  };
  return self;
}
