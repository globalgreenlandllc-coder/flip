/**
 * What the server accepts as a person's numbers: every field a number inside its bounds (lib/numbers/fields.ts), the
 * way of paying one of four, and nothing else. A value out of range is answered in plain words that name the field,
 * never quietly moved (the screen holds its fields to the same bounds, so this is the second check, not the first).
 */
import { z } from "zod";
import { PAY_KINDS, clampMoney, type MoneyTerms } from "@/lib/engine/money";
import { isStateCode } from "@/lib/engine/states";
import { MONEY_FIELDS, moneyWords, type MoneyField } from "./fields";

function numberFor(field: MoneyField) {
  const isNumber = { error: `${field.label} must be a number.` };
  return z
    .number(isNumber)
    .finite(isNumber)
    .min(field.min, { error: `${field.label} cannot be below ${moneyWords(field, field.min)}.` })
    .max(field.max, { error: `${field.label} cannot be above ${moneyWords(field, field.max)}.` });
}

const at = (path: string) => {
  const field = MONEY_FIELDS.find((x) => x.path === path)!;
  const n = numberFor(field);
  return field.unit === "count" || field.unit === "months" ? n.int({ error: `${field.label} must be a whole number.` }) : n;
};
const orTypical = (path: string) => at(path).nullable();

export const moneySchema = z.strictObject({
  v: z.literal(1),
  pay: z.enum(PAY_KINDS as [MoneyTerms["pay"], ...MoneyTerms["pay"][]], { error: "Choose how you pay for a flip." }),
  lender: z.strictObject({
    purchaseShare: at("lender.purchaseShare"),
    rehabShare: at("lender.rehabShare"),
    resaleCap: at("lender.resaleCap"),
    rate: at("lender.rate"),
    points: at("lender.points"),
    flatFees: at("lender.flatFees"),
    drawFee: at("lender.drawFee"),
    draws: at("lender.draws"),
    interestOn: z.enum(["whole", "drawn"], { error: "Choose how your lender charges interest." }),
  }),
  partnerShare: at("partnerShare"),
  // The buyer's transfer tax rate (2026-12-01): a page opened before it may send none.
  buy: z.strictObject({ escrow: orTypical("buy.escrow"), title: at("buy.title"), other: at("buy.other"), transferTax: orTypical("buy.transferTax").optional() }),
  sell: z.strictObject({
    commission: at("sell.commission"),
    washington: z.boolean({ error: "Say whether you flip in Washington." }),
    // Where the person flips (2026-12-01): a state's two letters, null for "a state RenoFlip was not told"; a page opened before it sends none.
    state: z
      .string()
      .refine((c) => isStateCode(c), { error: "Choose the state you flip in." })
      .nullable()
      .optional(),
    localExcise: at("sell.localExcise"),
    transferTax: orTypical("sell.transferTax"),
    escrow: orTypical("sell.escrow"),
    titlePct: at("sell.titlePct"),
    titleDiscount: at("sell.titleDiscount"),
    staging: at("sell.staging"),
    concessions: at("sell.concessions"),
  }),
  hold: z.strictObject({ tax: orTypical("hold.tax"), taxShare: orTypical("hold.taxShare"), insurance: orTypical("hold.insurance"), utilities: at("hold.utilities"), hoa: at("hold.hoa"), hoaOwn: z.boolean().optional() }),
  months: z.strictObject({ cosmetic: at("months.cosmetic"), ready: at("months.ready"), heavy: at("months.heavy"), sell: at("months.sell") }),
  target: z.strictObject({ dollars: at("target.dollars"), share: at("target.share") }),
  crew: at("crew"),
  reserve: at("reserve"),
});

export type ReadMoney = { ok: true; money: MoneyTerms } | { ok: false; error: string };

/** A person's numbers as sent, checked. The first problem is said in words. */
export function readMoney(value: unknown): ReadMoney {
  const parsed = moneySchema.safeParse(value);
  if (parsed.success) {
    // Every number is in range already; read the way a stored document is read, so one sent by a page opened before
    // 2026-12-01 (no state) means what it meant then.
    const m = clampMoney(parsed.data);
    // The months on the market are part of each hold, so they cannot be all of the shortest one.
    if (m.months.sell >= Math.min(m.months.cosmetic, m.months.ready, m.months.heavy)) return { ok: false, error: "The months on the market must be fewer than the months of each kind of work." };
    return { ok: true, money: m };
  }
  const issue = parsed.error.issues[0];
  const message = issue && /^[A-Z…]/.test(issue.message) && !issue.message.startsWith("Invalid") && !issue.message.startsWith("Unrecognized") ? issue.message : "Those numbers could not be read. Check the fields and try again.";
  return { ok: false, error: message };
}
