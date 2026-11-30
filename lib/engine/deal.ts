import type { DealInputs, DealResult, SensitivityCell, Verdict } from "./types";
import { moneyCosts, solveOffer, targetFor, type MoneyLines } from "./money";

const ARV_SHOCKS = [0, -0.05, -0.1];
const REHAB_SHOCKS = [0, 0.1, 0.2];

interface Costs {
  rehab: number;
  holding: number;
  financing: number;
  closingBuy: number;
  closingSell: number;
  /** Every cost of the deal: what the resale must pay back. A partner's share is not a cost (`cut`). */
  total: number;
  /** A partner's share of the profit, taken after the costs (0 without one). */
  cut: number;
  profit: number;
  /** Every line, when the deal carries itemised terms (DealInputs.money). */
  lines?: MoneyLines;
}

/** Financing cost as a fraction of the financed amount over the hold. */
function financingFactor(d: DealInputs): number {
  return (d.financing.rate * d.holdingMonths) / 12 + d.financing.points;
}

/**
 * Every cost of the deal at a price, a resale and a renovation (the reserve already in it).
 *
 * Two ways of working it out, and a deal is always one or the other:
 *  - with itemised terms (`d.money`, lib/engine/money.ts): each line from the person's own numbers. `sizedOn`, when
 *    the sale or the work is being stressed, is the resale and renovation the loan was sized on;
 *  - without them: the six rough numbers every deal had before 2026-11-30, exactly as they were, so a deal saved
 *    with them works out the same for ever.
 */
export function costsAt(purchase: number, arv: number, rehab: number, d: DealInputs, sizedOn?: { resale: number; rehab: number }): Costs {
  if (d.money) {
    // The reserve is the flipper's own cash: the loan funds the renovation budget without it.
    const lines = moneyCosts(purchase, arv, rehab, d.holdingMonths, d.money, d.house, { reserve: d.hiddenRiskReserve, sizedOn });
    // The partner's share is not a cost: it comes off what the costs leave (profit = resale - total - cut).
    return { rehab, holding: lines.hold.total, financing: lines.lender.total, closingBuy: lines.buy.total, closingSell: lines.sell.total, total: lines.costs, cut: lines.partner.cut, profit: lines.profit, lines };
  }
  const f = financingFactor(d);
  const holding = d.monthlyHolding * d.holdingMonths;
  const financing = f * d.financing.ltc * (purchase + rehab);
  const closingBuy = d.closingBuyPct * purchase;
  const closingSell = d.closingSellPct * arv;
  const total = purchase + rehab + holding + financing + closingBuy + closingSell;
  return { rehab, holding, financing, closingBuy, closingSell, total, cut: 0, profit: arv - total };
}

/** The profit the deal must clear: its dollars, or with itemised terms the greater of them and the share of the resale. */
export function dealTarget(arv: number, d: DealInputs): number {
  return d.money ? targetFor(d.targetProfit, d.money, arv) : d.targetProfit;
}

/**
 * Max allowable offer. With the six rough numbers it is solved in closed form: financing and buy-side closing both
 * scale with purchase price, so the equation is circular; rearranging profit = target for P gives:
 *
 *   P = [ARV(1 - cs) - rehab(1 + f*ltc) - holding - target] / (1 + cb + f*ltc)
 *
 * With itemised terms there is no such formula (money.ts solveOffer): it is found by halving.
 */
export function maxAllowableOffer(arv: number, rehab: number, d: DealInputs): number {
  if (d.money) return solveOffer(arv, rehab, d.holdingMonths, d.money, d.house ?? {}, dealTarget(arv, d), d.hiddenRiskReserve);
  const f = financingFactor(d);
  const holding = d.monthlyHolding * d.holdingMonths;
  const numerator =
    arv * (1 - d.closingSellPct) - rehab * (1 + f * d.financing.ltc) - holding - d.targetProfit;
  const denominator = 1 + d.closingBuyPct + f * d.financing.ltc;
  return numerator / denominator;
}

/**
 * The most to offer as it is shown and typed: in whole dollars, rounded down, so that paying what is shown makes the
 * target. Rounded to the nearest dollar it could be up to 50 cents too much, and the price typed from it would fall a
 * few cents short of the target (a TIGHT below). Every screen and every sentence that names the offer names this one,
 * so a deal never shows two offers a dollar apart. (Below zero there is no offer: the screens say "None".)
 */
export const wholeOffer = (maxOffer: number): number => Math.floor(maxOffer);

/**
 * `opts.price`: what the price is called in the deciding sentence. "Asking" (the default) when it is the listing's
 * asking price; Deal Studio passes "Your price" once the person has changed it (lib/engine/studio.ts), so the sentence
 * never calls their own price the asking price.
 */
export function evaluateDeal(arv: number, d: DealInputs, opts: { price?: string } = {}): DealResult {
  const Price = opts.price ?? "Asking";
  const rehab = d.rehab * (1 + d.hiddenRiskReserve);
  const target = dealTarget(arv, d);
  const base = costsAt(d.askingPrice, arv, rehab, d);
  const mao = maxAllowableOffer(arv, rehab, d);

  const sensitivity: SensitivityCell[] = [];
  // A sale for less, or work that runs over: the loan was sized on the resale and the renovation expected.
  const sizedOn = { resale: arv, rehab };
  for (const a of ARV_SHOCKS) {
    for (const r of REHAB_SHOCKS) {
      const c = costsAt(d.askingPrice, arv * (1 + a), rehab * (1 + r), d, sizedOn);
      sensitivity.push({ arvDeltaPct: a, rehabDeltaPct: r, profit: c.profit });
    }
  }
  const worstCaseProfit = Math.min(...sensitivity.map((s) => s.profit));

  // Cash the investor actually puts in: everything paid before the sale,
  // minus what the lender funds.
  const cashIn = base.lines ? base.lines.cashNeeded : base.total - base.closingSell - d.financing.ltc * (d.askingPrice + rehab);
  const roi = cashIn > 0 ? base.profit / cashIn : NaN;

  let verdict: Verdict;
  let decidingFactor: string;
  const gap = d.askingPrice - mao;
  // The sentences name the offer as the screens show it (wholeOffer), and the gap as the difference of the two
  // prices shown. The verdict itself is decided on the exact figures, as before.
  const offer = wholeOffer(mao);
  const over = Math.round(d.askingPrice) - offer;
  // No price works when even a price of nothing misses the target: said as how far $0 misses it by, never as a
  // negative offer.
  const shortAtZero = mao < 0 ? target - costsAt(0, arv, rehab, d).profit : null;
  const noPrice = shortAtZero !== null ? `no price works: even at $0 the deal is $${fmt(shortAtZero)} short of the $${fmt(target)} target` : null;
  if (base.profit >= target && worstCaseProfit > 0) {
    verdict = "GO";
    decidingFactor = `${Price} is $${fmt(offer - Math.round(d.askingPrice))} under your max offer and the deal survives resale -10% with rehab +20%.`;
  } else if (base.profit >= target) {
    verdict = "TIGHT";
    decidingFactor = `Hits target at base case but loses $${fmt(-worstCaseProfit)} if the resale drops 10% and rehab runs 20% over.`;
  } else if (base.profit > 0) {
    verdict = "TIGHT";
    decidingFactor = noPrice
      ? `Profitable but $${fmt(target - base.profit)} short of the $${fmt(target)} target, and ${noPrice}.`
      : `Profitable but $${fmt(target - base.profit)} short of the $${fmt(target)} target. Offer $${fmt(offer)} or walk.`;
  } else {
    verdict = "PASS";
    // No profit means the price is above the offer: by a dollar at least, as the dollars are shown.
    decidingFactor = noPrice
      ? `${noPrice[0].toUpperCase()}${noPrice.slice(1)}. Projected loss $${fmt(-base.profit)}.`
      : `${Price} is $${fmt(Math.max(1, over))} ABOVE your max offer of $${fmt(offer)}. Projected loss $${fmt(-base.profit)}.`;
  }

  return {
    verdict,
    decidingFactor,
    purchasePrice: d.askingPrice,
    arv,
    rehabWithReserve: rehab,
    holdingCost: base.holding,
    financingCost: base.financing,
    closingBuy: base.closingBuy,
    closingSell: base.closingSell,
    totalCost: base.total,
    ...(base.lines && base.cut > 0 ? { partnerCut: base.cut } : {}),
    profit: base.profit,
    roi,
    maxAllowableOffer: mao,
    ...(shortAtZero !== null ? { shortAtZero } : {}),
    // The profit the deal must clear (with itemised terms, the greater of the dollars and the share of the resale).
    targetProfit: target,
    askingVsMao: gap,
    sensitivity,
    worstCaseProfit,
    terms: {
      rehab: d.rehab,
      hiddenRiskReserve: d.hiddenRiskReserve,
      holdingMonths: d.holdingMonths,
      monthlyHolding: d.monthlyHolding,
      financing: { rate: d.financing.rate, ltc: d.financing.ltc, points: d.financing.points },
      closingBuyPct: d.closingBuyPct,
      closingSellPct: d.closingSellPct,
      // The dollars asked for; `targetProfit` above is what they come to with the share of the resale.
      targetProfit: d.targetProfit,
      ...(d.money ? { money: d.money, ...(d.house ? { house: d.house } : {}), ...(d.moneyFrom ? { moneyFrom: d.moneyFrom } : {}), ...(d.monthsRule ? { monthsRule: d.monthsRule } : {}) } : {}),
      ...(d.crew ? { crew: d.crew } : {}),
    },
    ...(base.lines ? { lines: base.lines } : {}),
  };
}

export function fmt(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}
