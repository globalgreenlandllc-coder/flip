import type { MoneyLines } from "@/lib/engine/money";

const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const longDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

function Line({ k, v, sub, strong, data }: { k: string; v: string; sub?: string; strong?: boolean; data?: string }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 py-1.5 text-sm ${strong ? "font-bold text-ink-950" : "text-ink-700"}`} data-money-line={data}>
      <span className="min-w-0">
        {k}
        {sub && <span className="block text-[11px] font-normal leading-snug text-ink-500">{sub}</span>}
      </span>
      <span className="tabular shrink-0" data-money-line-value>{v}</span>
    </div>
  );
}

function Group({ title, total, children, data }: { title: string; total: number; children: React.ReactNode; data: string }) {
  return (
    <div className="border-t border-ink-200 py-2 first:border-t-0" data-money-lines-group={data}>
      <div className="flex items-baseline justify-between gap-4 pb-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">
        <span>{title}</span>
        <span className="tabular" data-money-group-total>{usd(total)}</span>
      </div>
      {children}
    </div>
  );
}

/**
 * Every line of a deal's money (lib/engine/money.ts MoneyLines): the loan and which of its limits decided it, what
 * the lender charges, and each buying, holding and selling cost, as the deal was worked out. Nothing is worked out
 * here: every figure is the engine's own.
 */
export function MoneyLinesTable({ lines, compact = false }: { lines: MoneyLines; compact?: boolean }) {
  const { loan, lender, buy, sell, hold, partner } = lines;
  const tax = sell.excise;
  const taxWords = { mine: "your own number", record: "a twelfth of the year's tax on the county record", listing: "a twelfth of the year's tax the listing states", typical: "a typical share of the price, as the record gives none" }[hold.taxFrom];
  return (
    <div className={compact ? "text-sm" : ""} data-money-lines>
      {loan.amount > 0 ? (
        <Group title="The loan" total={loan.amount} data="loan">
          <Line
            k="Loan"
            v={usd(loan.amount)}
            data="loan"
            sub={
              loan.binding === "resale"
                ? `Held by the limit against the resale value (${usd(loan.byResale)}); by cost alone it would be ${usd(loan.byCost)}.`
                : `Decided by the shares of the price and the work (${usd(loan.byCost)}); the limit against the resale value is ${usd(loan.byResale)}.`
            }
          />
          <Line k="Your down payment on the house" v={usd(loan.downPayment)} data="down" />
        </Group>
      ) : (
        <Group title="No loan" total={0} data="loan">
          <Line k="Paid in cash" v={usd(loan.downPayment)} data="down" sub="The whole price is your own or your partner's money: no interest, no points." />
        </Group>
      )}
      {loan.amount > 0 && (
        <Group title="What the lender charges" total={lender.total} data="lender">
          <Line k={`Interest for ${hold.months} month${hold.months === 1 ? "" : "s"}`} v={usd(lender.interest)} data="interest" />
          <Line k="Points" v={usd(lender.points)} data="points" />
          {lender.flatFees > 0 && <Line k="Documents, processing, valuation" v={usd(lender.flatFees)} data="lender-fees" />}
          {lender.drawFees > 0 && <Line k="Draw fees" v={usd(lender.drawFees)} data="draws" />}
        </Group>
      )}
      <Group title="When you buy" total={buy.total} data="buy">
        <Line k="Escrow / closing fee, your half" v={usd(buy.escrow)} data="buy-escrow" sub={buy.escrowTypical ? "Typical for the price" : undefined} />
        <Line k="Title and recording" v={usd(buy.title)} data="buy-title" />
        {buy.other > 0 && <Line k="Inspection and other" v={usd(buy.other)} data="buy-other" />}
      </Group>
      <Group title={`While you hold, ${hold.months} month${hold.months === 1 ? "" : "s"}`} total={hold.total} data="hold">
        <Line k="Property tax" v={`${usd(hold.tax)} a month`} data="hold-tax" sub={`From ${taxWords}.`} />
        <Line k="Insurance" v={`${usd(hold.insurance)} a month`} data="hold-insurance" />
        <Line k="Utilities" v={`${usd(hold.utilities)} a month`} data="hold-utilities" />
        {hold.hoa > 0 && <Line k="HOA dues" v={`${usd(hold.hoa)} a month`} data="hold-hoa" sub={hold.hoaFrom === "listing" ? "As the listing states them." : undefined} />}
      </Group>
      <Group title="When you sell" total={sell.total} data="sell">
        <Line k="Agents' commission" v={usd(sell.commission)} data="commission" />
        {tax.washington ? (
          <>
            <Line
              k="Washington excise tax, state"
              v={usd(tax.state)}
              data="excise-state"
              sub={`Worked out from the sale price by the Department of Revenue's graduated table: ${tax.table}${tax.closing ? `, for a sale closing in ${longDay(tax.closing)}` : ""}.`}
            />
            {tax.local > 0 && <Line k="Excise tax, local" v={usd(tax.local)} data="excise-local" />}
          </>
        ) : (
          <Line k="Transfer tax" v={usd(tax.state)} data="transfer-tax" sub={tax.state > 0 ? "Your own rate (My numbers)." : "None set: enter your state's or county's rate in My numbers."} />
        )}
        <Line k="Escrow / closing fee, your half" v={usd(sell.escrow)} data="sell-escrow" sub={sell.escrowTypical ? "Typical for the sale price" : undefined} />
        <Line k="Owner's title policy" v={usd(sell.title)} data="sell-title" />
        {sell.staging > 0 && <Line k="Staging and cleaning" v={usd(sell.staging)} data="staging" />}
        {sell.concessions > 0 && <Line k="Credits to the buyer" v={usd(sell.concessions)} data="concessions" />}
      </Group>
      {partner.share > 0 && (
        <Group title="Your partner" total={partner.cut} data="partner">
          <Line k={`${Math.round(partner.share * 100)}% of the profit of ${usd(Math.max(0, partner.before))}`} v={usd(partner.cut)} data="partner-cut" sub={partner.before <= 0 ? "A loss is not shared." : undefined} />
        </Group>
      )}
      <div className="border-t border-ink-200 pt-2">
        <Line k="Cash you need" v={usd(lines.cashNeeded)} strong data="cash" sub="Every cost paid before the sale, less the loan." />
      </div>
    </div>
  );
}
