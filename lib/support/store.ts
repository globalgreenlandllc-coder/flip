/**
 * Where tickets are kept (SupportTicket), behind an interface so that the rules can be tried without a database
 * (MemorySupportStore, for the tests). A person's own tickets are always asked for by their own id; the admins' reads
 * and writes are used only behind the admin check (app/app/admin/support).
 */
import type { PrismaClient } from "@prisma/client";
import { needsYou } from "./ticket";

export interface TicketRow {
  id: number;
  createdAt: Date;
  updatedAt: Date;
  userId: string;
  kind: string;
  message: string;
  context: string;
  status: string;
  urgency: string;
  reading: string | null;
  answer: string | null;
  answeredAt: Date | null;
  answeredBy: string | null;
  answeredName: string | null;
  answerSeenAt: Date | null;
  note: string | null;
}

export type Which = "needs" | "done" | "all";

export interface SupportStore {
  /** The person's messages sent since then, oldest first: what the limits and the double-send check look at. */
  recentOf(userId: string, since: Date): Promise<Pick<TicketRow, "id" | "kind" | "message" | "createdAt">[]>;
  create(row: Pick<TicketRow, "userId" | "kind" | "message" | "context" | "urgency">, at: Date): Promise<TicketRow>;
  /** The person's own tickets, newest first. */
  listOf(userId: string, take: number): Promise<TicketRow[]>;
  /** Answers the person has not seen yet. */
  unseenAnswers(userId: string): Promise<number>;
  markAnswersSeen(userId: string, at: Date): Promise<number>;

  // The admins' side.
  get(id: number): Promise<TicketRow | null>;
  list(which: Which, take: number): Promise<TicketRow[]>;
  /** How many wait for an admin (new or in progress). */
  waiting(): Promise<number>;
  /** How many tickets each of these people has sent. */
  countsOf(userIds: string[]): Promise<Map<string, number>>;
  setStatus(id: number, status: string): Promise<TicketRow | null>;
  saveAnswer(id: number, a: { answer: string; by: string; name: string | null; at: Date; status: string }): Promise<TicketRow | null>;
  saveNote(id: number, note: string | null): Promise<TicketRow | null>;
  saveReading(id: number, r: { reading: string; urgency: string }): Promise<TicketRow | null>;
}

const whereOf = (which: Which) => (which === "needs" ? { status: { in: ["new", "open"] } } : which === "done" ? { status: "done" } : {});

export function prismaSupport(db: PrismaClient): SupportStore {
  /** An update of a row that may be gone: null, not an error. */
  const change = async (id: number, data: Record<string, unknown>): Promise<TicketRow | null> => {
    const done = await db.supportTicket.updateMany({ where: { id }, data });
    return done.count ? db.supportTicket.findUnique({ where: { id } }) : null;
  };
  return {
    recentOf: (userId, since) => db.supportTicket.findMany({ where: { userId, createdAt: { gte: since } }, select: { id: true, kind: true, message: true, createdAt: true }, orderBy: { createdAt: "asc" }, take: 200 }),
    create: (row, at) => db.supportTicket.create({ data: { ...row, createdAt: at } }),
    listOf: (userId, take) => db.supportTicket.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take }),
    unseenAnswers: (userId) => db.supportTicket.count({ where: { userId, answer: { not: null }, answerSeenAt: null } }),
    markAnswersSeen: async (userId, at) => (await db.supportTicket.updateMany({ where: { userId, answer: { not: null }, answerSeenAt: null }, data: { answerSeenAt: at } })).count,
    get: (id) => db.supportTicket.findUnique({ where: { id } }),
    // Of what waits, the longest waiting are the ones never to be cut off by `take`; of the rest, the newest.
    list: (which, take) => db.supportTicket.findMany({ where: whereOf(which), orderBy: { createdAt: which === "needs" ? "asc" : "desc" }, take }),
    waiting: () => db.supportTicket.count({ where: whereOf("needs") }),
    countsOf: async (userIds) => {
      if (!userIds.length) return new Map();
      const rows = await db.supportTicket.groupBy({ by: ["userId"], where: { userId: { in: userIds } }, _count: { _all: true } });
      return new Map(rows.map((r) => [r.userId, r._count._all]));
    },
    setStatus: (id, status) => change(id, { status }),
    // A new answer waits to be seen again, whatever the person saw of the one before. The same words saved again
    // (the ticket closed with the answer it already had) are not a new answer: only the state changes.
    saveAnswer: async (id, a) => {
      const same = await db.supportTicket.updateMany({ where: { id, answer: a.answer }, data: { status: a.status } });
      if (same.count) return db.supportTicket.findUnique({ where: { id } });
      return change(id, { answer: a.answer, answeredAt: a.at, answeredBy: a.by, answeredName: a.name, answerSeenAt: null, status: a.status });
    },
    saveNote: (id, note) => change(id, { note }),
    saveReading: (id, r) => change(id, { reading: r.reading, urgency: r.urgency }),
  };
}

/** The same, in memory: for the tests. */
export class MemorySupportStore implements SupportStore {
  rows: TicketRow[] = [];
  private next = 1;
  /** Set to make every call fail, as a database that is down does. */
  down = false;
  private check() {
    if (this.down) throw new Error("the database is down (test)");
  }
  private edit(id: number, data: Partial<TicketRow>): TicketRow | null {
    this.check();
    const row = this.rows.find((r) => r.id === id);
    if (!row) return null;
    Object.assign(row, data, { updatedAt: new Date() });
    return { ...row };
  }
  async recentOf(userId: string, since: Date) {
    this.check();
    return this.rows.filter((r) => r.userId === userId && r.createdAt >= since).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((r) => ({ id: r.id, kind: r.kind, message: r.message, createdAt: r.createdAt }));
  }
  async create(row: Pick<TicketRow, "userId" | "kind" | "message" | "context" | "urgency">, at: Date) {
    this.check();
    const made: TicketRow = { id: this.next++, createdAt: at, updatedAt: at, status: "new", reading: null, answer: null, answeredAt: null, answeredBy: null, answeredName: null, answerSeenAt: null, note: null, ...row };
    this.rows.push(made);
    return { ...made };
  }
  async listOf(userId: string, take: number) {
    this.check();
    return this.rows.filter((r) => r.userId === userId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, take).map((r) => ({ ...r }));
  }
  async unseenAnswers(userId: string) {
    this.check();
    return this.rows.filter((r) => r.userId === userId && r.answer !== null && r.answerSeenAt === null).length;
  }
  async markAnswersSeen(userId: string, at: Date) {
    this.check();
    const mine = this.rows.filter((r) => r.userId === userId && r.answer !== null && r.answerSeenAt === null);
    for (const r of mine) r.answerSeenAt = at;
    return mine.length;
  }
  async get(id: number) {
    this.check();
    const row = this.rows.find((r) => r.id === id);
    return row ? { ...row } : null;
  }
  async list(which: Which, take: number) {
    this.check();
    return this.rows.filter((r) => (which === "all" ? true : which === "needs" ? needsYou(r.status) : r.status === "done")).sort((a, b) => (which === "needs" ? a.createdAt.getTime() - b.createdAt.getTime() : b.createdAt.getTime() - a.createdAt.getTime())).slice(0, take).map((r) => ({ ...r }));
  }
  async waiting() {
    this.check();
    return this.rows.filter((r) => needsYou(r.status)).length;
  }
  async countsOf(userIds: string[]) {
    this.check();
    const out = new Map<string, number>();
    for (const r of this.rows) if (userIds.includes(r.userId)) out.set(r.userId, (out.get(r.userId) ?? 0) + 1);
    return out;
  }
  async setStatus(id: number, status: string) {
    return this.edit(id, { status });
  }
  async saveAnswer(id: number, a: { answer: string; by: string; name: string | null; at: Date; status: string }) {
    if (this.rows.find((r) => r.id === id)?.answer === a.answer) return this.edit(id, { status: a.status });
    return this.edit(id, { answer: a.answer, answeredAt: a.at, answeredBy: a.by, answeredName: a.name, answerSeenAt: null, status: a.status });
  }
  async saveNote(id: number, note: string | null) {
    return this.edit(id, { note });
  }
  async saveReading(id: number, r: { reading: string; urgency: string }) {
    return this.edit(id, { reading: r.reading, urgency: r.urgency });
  }
}
