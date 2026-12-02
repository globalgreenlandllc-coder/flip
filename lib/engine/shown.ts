/**
 * The figures of a deal as the screen shows them: in whole dollars that add up. Rounded one by one, the lines of a
 * group could miss its total by a dollar or two, and the costs miss the total project cost; here each list is rounded
 * so that it adds up to the total it shows (largest remainder). Display only: the deal's figures stay exact. The price,
 * the renovation, the resale and the profit are shown as everywhere else; the figures shown only in the table take up
 * the rounding, within $2 of their exact value (nearly always within $1).
 */
import type { MoneyLines } from "./money";
import type { DealResult } from "./types";

/**
 * Whole dollars for each part, adding up to the total rounded. Each part is rounded down, and the dollars still
 * missing go to the parts with the largest remainders (a part that is already whole, like a price typed, last; one
 * that is nothing, never unless it must). When the total asks for less than the parts rounded down, the dollar comes
 * off the part with the smallest remainder, a part already whole last.
 */
export function roundToTotal(parts: number[], total: number): number[] {
  const clean = parts.map((p) => (Number.isFinite(p) ? p : 0));
  const out = clean.map((p) => Math.floor(p));
  if (out.length === 0) return out;
  const want = Math.round(Number.isFinite(total) ? total : clean.reduce((a, b) => a + b, 0));
  let missing = want - out.reduce((a, b) => a + b, 0);
  const rest = clean.map((p, i) => ({ i, r: p - Math.floor(p), kind: p - Math.floor(p) > 1e-9 ? 0 : p !== 0 ? 1 : 2 }));
  if (missing > 0) {
    const order = [...rest].sort((a, b) => a.kind - b.kind || b.r - a.r || a.i - b.i);
    for (let k = 0; missing > 0; k = (k + 1) % order.length, missing--) out[order[k].i] += 1;
  } else if (missing < 0) {
    const order = [...rest].sort((a, b) => a.kind - b.kind || a.r - b.r || a.i - b.i);
    for (let k = 0; missing < 0; k = (k + 1) % order.length, missing++) out[order[k].i] -= 1;
  }
  return out;
}

/** The lines of an itemised deal as shown, each group's lines adding up to its total shown. */
export interface ShownMoney {
  lender: { interest: number; points: number; flatFees: number; drawFees: number; total: number };
  buy: { escrow: number; title: number; ownerTitle: number; transfer: number; other: number; total: number };
  /** The months' totals (a month's figure times the months). */
  hold: { tax: number; insurance: number; utilities: number; hoa: number; total: number };
  sell: { commission: number; state: number; local: number; escrow: number; title: number; staging: number; concessions: number; total: number };
}

/** Each group's lines rounded to add up to the group's total: its own rounded, or the one given (the deal table's). */
export function shownMoney(lines: MoneyLines, totals?: { lender: number; buy: number; hold: number; sell: number }): ShownMoney {
  const { lender, buy, hold, sell } = lines;
  const m = hold.months;
  const lenderTotal = totals?.lender ?? Math.round(lender.total);
  const buyTotal = totals?.buy ?? Math.round(buy.total);
  const holdTotal = totals?.hold ?? Math.round(hold.total);
  const sellTotal = totals?.sell ?? Math.round(sell.total);
  const [interest, points, flatFees, drawFees] = roundToTotal([lender.interest, lender.points, lender.flatFees, lender.drawFees], lenderTotal);
  // The owner's title policy is a purchase cost only where the buyer customarily pays it (0 elsewhere, and on a deal saved before 2026-12-01).
  const [escrow, title, other, ownerTitle, transfer] = roundToTotal([buy.escrow, buy.title, buy.other, buy.ownerTitle ?? 0, buy.transfer?.amount ?? 0], buyTotal);
  const [tax, insurance, utilities, hoa] = roundToTotal([hold.tax * m, hold.insurance * m, hold.utilities * m, hold.hoa * m], holdTotal);
  const [commission, state, local, sellEscrow, sellTitle, staging, concessions] = roundToTotal(
    [sell.commission, sell.excise.state, sell.excise.local, sell.escrow, sell.title, sell.staging, sell.concessions],
    sellTotal,
  );
  return {
    lender: { interest, points, flatFees, drawFees, total: lenderTotal },
    buy: { escrow, title, ownerTitle, transfer, other, total: buyTotal },
    hold: { tax, insurance, utilities, hoa, total: holdTotal },
    sell: { commission, state, local, escrow: sellEscrow, title: sellTitle, staging, concessions, total: sellTotal },
  };
}

/**
 * The deal table as shown ("The full picture"): the price, the renovation and the costs adding up to the total
 * project cost, and resale - total - partner's share = profit. The price, the renovation, the resale and the profit
 * are shown as they are everywhere else (each rounded: the deal line, the Studio and the cards show the same
 * dollars); the cost groups, their lines, the total and a partner's share, shown only here, take up the rounding.
 * That puts all four roundings on the groups, so a group can be up to $2 from its exact figure (nearly always under
 * $1). With the six rough numbers there are no lines: holding, financing and the closing costs are the parts.
 */
export interface ShownDeal {
  purchase: number;
  rehab: number;
  /** Itemised: the four groups' lines. Null with the six rough numbers. */
  money: ShownMoney | null;
  /** The six rough numbers: their three rows. Null for an itemised deal. */
  rough: { holding: number; financing: number; closing: number } | null;
  total: number;
  resale: number;
  /** A partner's share as shown (0 without one), and what the costs leave before it. */
  cut: number;
  before: number;
  profit: number;
}

export function shownDeal(deal: Pick<DealResult, "purchasePrice" | "rehabWithReserve" | "holdingCost" | "financingCost" | "closingBuy" | "closingSell" | "totalCost" | "arv" | "profit" | "partnerCut" | "lines">): ShownDeal {
  const resale = Math.round(deal.arv);
  const profit = Math.round(deal.profit);
  const purchase = Math.round(deal.purchasePrice);
  const rehab = Math.round(deal.rehabWithReserve);
  // What the costs beyond the price and the renovation, and a partner's share, must show between them.
  const rest = resale - profit - purchase - rehab;
  const lines = deal.lines;
  if (lines) {
    const lenderPart = lines.loan.amount > 0 ? lines.lender.total : 0;
    const partner = lines.partner.share > 0;
    const parts = roundToTotal([lenderPart, lines.buy.total, lines.hold.total, lines.sell.total, ...(partner ? [lines.partner.cut] : [])], rest);
    const [lender, buy, hold, sell] = parts;
    const cut = partner ? parts[4] : 0;
    const total = purchase + rehab + lender + buy + hold + sell;
    return { purchase, rehab, money: shownMoney(lines, { lender, buy, hold, sell }), rough: null, total, resale, cut, before: resale - total, profit };
  }
  const [holding, financing, closing] = roundToTotal([deal.holdingCost, deal.financingCost, deal.closingBuy + deal.closingSell], rest);
  const total = purchase + rehab + holding + financing + closing;
  return { purchase, rehab, money: null, rough: { holding, financing, closing }, total, resale, cut: 0, before: resale - total, profit };
}
