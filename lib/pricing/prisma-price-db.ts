import { db } from "@/lib/db";
import { createPriceReader, type PriceDb, type PriceValues, type StoredChange } from "./store";

const parse = (json: string): PriceValues => {
  try {
    const v = JSON.parse(json) as Partial<PriceValues>;
    return { price: Number(v.price), low: Number(v.low), high: Number(v.high), labor: Number(v.labor) };
  } catch {
    return { price: NaN, low: NaN, high: NaN, labor: NaN };
  }
};

/** The price list's tables (prisma/schema.prisma RenovationPrice, RenovationPriceChange). */
export const prismaPriceDb: PriceDb = {
  rows: () => db.renovationPrice.findMany({ select: { rowId: true, price: true, low: true, high: true, labor: true } }),
  newestChange: () => db.renovationPriceChange.findFirst({ orderBy: { id: "desc" }, select: { id: true, createdAt: true } }),
  historyCount: () => db.renovationPriceChange.count(),
  async changesUpTo(version) {
    const rows = await db.renovationPriceChange.findMany({ where: { id: { lte: version } }, orderBy: { id: "asc" } });
    return rows.map((r): StoredChange => ({ id: r.id, createdAt: r.createdAt, rowId: r.rowId, kind: r.kind === "reset" ? "reset" : "edit", userId: r.userId, userName: r.userName, before: parse(r.before), after: parse(r.after) }));
  },
  async history(limit) {
    const rows = await db.renovationPriceChange.findMany({ orderBy: { id: "desc" }, take: limit });
    return rows.map((r): StoredChange => ({ id: r.id, createdAt: r.createdAt, rowId: r.rowId, kind: r.kind === "reset" ? "reset" : "edit", userId: r.userId, userName: r.userName, before: parse(r.before), after: parse(r.after) }));
  },
  change: (c) =>
    db.$transaction(async (tx) => {
      const was = await tx.renovationPrice.findUnique({ where: { rowId: c.rowId } });
      const before: PriceValues = was ? { price: was.price, low: was.low, high: was.high, labor: was.labor } : c.researched;
      if (c.kind === "reset") await tx.renovationPrice.deleteMany({ where: { rowId: c.rowId } });
      else await tx.renovationPrice.upsert({ where: { rowId: c.rowId }, create: { rowId: c.rowId, ...c.after, updatedBy: c.userId }, update: { ...c.after, updatedBy: c.userId, updatedAt: new Date() } });
      const made = await tx.renovationPriceChange.create({ data: { rowId: c.rowId, kind: c.kind, userId: c.userId, userName: c.userName, before: JSON.stringify(before), after: JSON.stringify(c.after) }, select: { id: true } });
      return made.id;
    }),
};

/**
 * The list every analysis on this copy of the server is priced from. One reader for the whole process, held on
 * globalThis like the database client (lib/db.ts): the admin's change is saved by a server action and analyses run in
 * route handlers, which the build bundles apart, and a reader per bundle would not hear the other forget.
 */
const held = globalThis as unknown as { renoflipPrices?: ReturnType<typeof createPriceReader> };
export const prices = (held.renoflipPrices ??= createPriceReader(prismaPriceDb));
