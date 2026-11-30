import type { MoneyLines } from "@/lib/engine/money";

const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const longDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};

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

/** A group of lines and the total they add up to. */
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
 * The costs of a deal beyond the price and the renovation (lib/engine/money.ts MoneyLines), in four groups: what the
 * lender charges, buying, holding and selling. Every group's lines add up to its total, and the four totals with the
 * price and the renovation to the deal's total project cost. Nothing is worked out here: every figure is the engine's.
 */
export function MoneyCostLines({ lines }: { lines: MoneyLines }) {
  const { loan, lender, buy, sell, hold } = lines;
  const tax = sell.excise;
  const taxWords = { mine: "your own number", record: "a twelfth of the year's tax on the county record", listing: "a twelfth of the year's tax the listing states", typical: "a typical share of the price, as the record gives none" }[hold.taxFrom];
  const month = (n: number) => `${usd(n)} a month × ${hold.months}`;
  const closing = tax.closing ? longDay(tax.closing) : null;
  return (
    <div data-money-lines data-money-costs>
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
        <Line k="Property tax" v={usd(hold.tax * hold.months)} data="hold-tax" sub={`${month(hold.tax)}, from ${taxWords}.`} />
        <Line k="Insurance" v={usd(hold.insurance * hold.months)} data="hold-insurance" sub={month(hold.insurance)} />
        <Line k="Utilities" v={usd(hold.utilities * hold.months)} data="hold-utilities" sub={month(hold.utilities)} />
        {hold.hoa > 0 && <Line k="HOA dues" v={usd(hold.hoa * hold.months)} data="hold-hoa" sub={`${month(hold.hoa)}${hold.hoaFrom === "listing" ? ", as the listing states them" : ""}`} />}
      </Group>
      <Group title="When you sell" total={sell.total} data="sell">
        <Line k="Agents' commission" v={usd(sell.commission)} data="commission" />
        {tax.washington ? (
          <>
            <Line
              k="Washington excise tax, state"
              v={usd(tax.state)}
              data="excise-state"
              sub={`Worked out from the sale price by the Department of Revenue's graduated table: ${tax.table}${closing ? `, for a sale closing in ${closing}` : ""}.`}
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
    </div>
  );
}

/** A partner's share of what the costs leave, as its own line after them. Nothing when there is no partner. */
export function PartnerLine({ lines }: { lines: MoneyLines }) {
  const { partner } = lines;
  if (!(partner.share > 0)) return null;
  return (
    <div data-money-lines-group="partner">
      <Line
        k={`Your partner's ${Math.round(partner.share * 100)}% of what is left`}
        v={partner.cut > 0 ? `-${usd(partner.cut)}` : usd(0)}
        data="partner-cut"
        sub={partner.before > 0 ? `Of ${usd(partner.before)} left after every cost.` : "Nothing is left after the costs, and a loss is not shared."}
      />
    </div>
  );
}

/**
 * How the deal is paid for, apart from what it costs: the loan and which of its limits decided it, the down payment,
 * the reserve (never lent), and the cash the deal needs before the sale. Its own block, so no list of costs holds it.
 */
export function MoneyPaidFor({ lines }: { lines: MoneyLines }) {
  const { loan } = lines;
  const partnerMoney = lines.pay === "partner";
  return (
    <div data-money-lines data-money-paid>
      <div className="pb-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">How it is paid for</div>
      {loan.amount > 0 ? (
        <>
          <Line
            k="Loan"
            v={usd(loan.amount)}
            data="loan"
            sub={
              loan.binding === "resale"
                ? `Held by the limit against the resale value (${usd(loan.byResale)}); by the shares of the price and the work it would be ${usd(loan.byCost)}.`
                : `Decided by the shares of the price and the work (${usd(loan.byCost)}); the limit against the resale value is ${usd(loan.byResale)}.`
            }
          />
          <Line k="Your down payment on the house" v={usd(loan.downPayment)} data="down" />
        </>
      ) : (
        <Line k={partnerMoney ? "Paid with your partner's cash" : "Paid in cash"} v={usd(loan.downPayment)} data="down" sub="No loan: no interest, no points." />
      )}
      {loan.reserve > 0 && <Line k="The renovation reserve" v={usd(loan.reserve)} data="reserve" sub="Your own cash: a lender funds the renovation budget, never the reserve for what photos cannot show." />}
      <Line
        k={partnerMoney ? "Cash the deal needs (your partner's)" : "Cash you need"}
        v={usd(lines.cashNeeded)}
        strong
        data="cash"
        sub={`Every cost paid before the sale, less the loan${partnerMoney ? ": your partner's money, and the return on cash is on theirs" : ""}.`}
      />
    </div>
  );
}

/** All of it, for a place with room for one list (My numbers' example): the costs, the partner's share, how it is paid for. */
export function MoneyLinesTable({ lines }: { lines: MoneyLines }) {
  return (
    <div className="space-y-2">
      <MoneyCostLines lines={lines} />
      <PartnerLine lines={lines} />
      <div className="border-t border-ink-200 pt-2">
        <MoneyPaidFor lines={lines} />
      </div>
    </div>
  );
}
