import type { MoneyLines, TransferLine } from "@/lib/engine/money";
import { STATE_TABLES, StateName, stateName } from "@/lib/engine/states";
import { shownMoney, type ShownMoney } from "@/lib/engine/shown";
import { EstMark } from "@/components/ui/demo";

const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const longDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};

/**
 * "est." beside a figure taken from a secondary source (a summary table, not the state's own page), with the source as
 * its title. Not the sold-prices mark: that one says the figure rests on the resale estimate.
 */
function SourceEst({ source }: { source: string }) {
  return (
    <span title={source ? `From a secondary source: ${source}` : "From a secondary source"} className="ml-1.5 inline-block rounded bg-ink-100 px-1 py-0.5 align-middle text-[10px] font-semibold lowercase leading-none tracking-normal text-ink-700" data-source-est>
      <span aria-hidden>est.</span>
      <span className="sr-only">an estimate from a secondary source</span>
    </span>
  );
}

function Line({ k, v, sub, strong, data, est = false, sourceEst }: { k: string; v: string; sub?: string; strong?: boolean; data?: string; /** Rests on the resale estimate from real sold prices. */ est?: boolean; /** Taken from a secondary source (its name). */ sourceEst?: string }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 py-1.5 text-sm ${strong ? "font-bold text-ink-950" : "text-ink-700"}`} data-money-line={data}>
      <span className="min-w-0">
        {k}
        {est && <EstMark className="ml-1.5" />}
        {sourceEst !== undefined && <SourceEst source={sourceEst} />}
        {sub && <span className="block text-[11px] font-normal leading-snug text-ink-500">{sub}</span>}
      </span>
      <span className="tabular shrink-0" data-money-line-value>{v}</span>
    </div>
  );
}

/** A group of lines and the total they add up to. */
function Group({ title, total, children, data, est = false }: { title: string; total: number; children: React.ReactNode; data: string; /** Rests on the resale estimate from real sold prices. */ est?: boolean }) {
  return (
    <div className="border-t border-ink-200 py-2 first:border-t-0" data-money-lines-group={data}>
      <div className="flex items-baseline justify-between gap-4 pb-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">
        <span>
          {title}
          {est && <EstMark className="ml-1.5 normal-case" />}
        </span>
        <span className="tabular" data-money-group-total>{usd(total)}</span>
      </div>
      {children}
    </div>
  );
}

/** The name of a state's tax on a line: "New York mansion tax", "Ohio conveyance fee". */
const taxLabel = (t: Pick<TransferLine, "code" | "name">) => (t.code ? `${StateName(t.code)} ${t.name || "transfer tax"}` : "Transfer tax");

/**
 * Where a rate of the person's own can be entered, said so that it can be followed: for one deal, in its own
 * assumptions (the fields are there for any house outside Washington, whatever My numbers says); in My numbers'
 * example, the fields on that page; on the public flip calculator (components/public/flip-calculator.tsx, 2026-12-02),
 * the fold above its table, which has the two rates under "My own rates".
 */
export type OwnRateWhere = "deal" | "numbers" | "calculator";
/** The public calculator's fold that holds the visitor's own tax rates: its name here is its name there. */
export const CALCULATOR_RATES_FOLD = "The loan, the commission, the reserve and the taxes";
const ownRateWords = (where: OwnRateWhere, side: "sale" | "purchase") =>
  where === "calculator"
    ? `to count your own rate ${side === "sale" ? "on the sale" : "on the purchase"}, open "${CALCULATOR_RATES_FOLD}" above and choose "My own rates"`
    : where === "numbers"
      ? `enter your own rate under "${side === "sale" ? "When I sell" : "When I buy"}" on this page`
      : `enter your own rate under "Edit all assumptions" (${side === "sale" ? "When you sell" : "When you buy"})`;

/** "At least…": a price past the end of a state's table is taxed at the table's last rate, the least it can be. */
const atLeastWords = (t: TransferLine, where: OwnRateWhere, side: "sale" | "purchase") => `At least: higher rates ${t.past || "above this price"} are not in RenoFlip's table; ${ownRateWords(where, side)}.`;

/**
 * What a state's tax on the sale says under its line: whose rate it is, the custom, the note, the source. A deal saved
 * before 2026-12-01 has no kind: its tax was the person's own rate, or none.
 */
function sellTaxWords(t: TransferLine, amount: number, where: OwnRateWhere): string {
  const kind = t.kind ?? (amount > 0 ? "mine" : "none");
  if (kind === "mine") return "Your own rate, not a state's table.";
  if (kind === "none") {
    // No table was used for this deal. RenoFlip may have the state's since (a deal worked out before, or before the person chose their state).
    if (t.code && STATE_TABLES.transfer[t.code]) return `Not counted for this deal: work it again with your current numbers, or ${ownRateWords(where, "sale")}.`;
    return t.code ? `RenoFlip has no table for ${stateName(t.code)} yet: ${ownRateWords(where, "sale")}.` : `None counted: the house's state is not known. To count one, ${ownRateWords(where, "sale")}.`;
  }
  const state = stateName(t.code);
  const custom =
    t.custom === "none"
      ? `${StateName(t.code)} has no state tax on a sale.`
      : t.custom === "buyer"
        ? `In ${state} the buyer customarily pays it: nothing for you as the seller.`
        : t.custom === "split"
          ? `Customarily split between buyer and seller: your half.`
          : t.custom === "both"
            ? `${t.note.replace(/\.$/, "")}: this is the seller's.`
            : t.custom === "varies"
              ? "Custom varies in this state; counted in full."
              : "The seller customarily pays it.";
  return [kind === "over" ? atLeastWords(t, where, "sale") : "", custom, t.custom !== "none" && t.source ? `Source: ${t.source}.` : "", t.custom === "both" ? "" : t.note].filter(Boolean).join(" ");
}

/** The same for the tax on the purchase, shown only where it is not nothing. */
function buyTaxWords(t: TransferLine, where: OwnRateWhere): string {
  if (t.kind === "mine") return "Your own rate for the purchase, not a state's table.";
  const custom =
    t.custom === "both"
      ? `${t.note.replace(/\.$/, "")}: this is the buyer's.`
      : t.share < 1
        ? "Customarily split between buyer and seller: your half, as the buyer."
        : `In ${stateName(t.code)} the buyer customarily pays it, on the purchase price.`;
  return [t.kind === "over" ? atLeastWords(t, where, "purchase") : "", custom, t.source ? `Source: ${t.source}.` : "", t.custom === "both" ? "" : t.note].filter(Boolean).join(" ");
}

/**
 * The costs of a deal beyond the price and the renovation (lib/engine/money.ts MoneyLines), in four groups: what the
 * lender charges, buying, holding and selling. Every group's lines add up to its total as shown, and the four totals
 * with the price and the renovation to the deal's total project cost (lib/engine/shown.ts: whole dollars that add up;
 * `shown` is the deal table's, else each group is rounded to its own total). Nothing is worked out here.
 */
export function MoneyCostLines({
  lines,
  shown,
  est = false,
  ownRate = "deal",
}: {
  lines: MoneyLines;
  shown?: ShownMoney;
  /** Real sold prices: the groups that rest on the resale estimate carry "est." (selling; the lender's where the loan is capped against the resale). */
  est?: boolean;
  /** Where a rate of the person's own is entered from here: this deal's assumptions, or My numbers' own page (its example). */
  ownRate?: OwnRateWhere;
}) {
  const { loan, buy, sell, hold } = lines;
  const s = shown ?? shownMoney(lines);
  const month = (n: number) => `${usd(n)} a month × ${hold.months}`;
  const tax = sell.excise;
  // A deal saved before 2026-12-01 keeps lines without the state's parts: read as they were then.
  const kind = tax.kind ?? (tax.washington ? "wa" : tax.state > 0 ? "mine" : "none");
  const code = tax.code ?? null;
  const pctWords = (r: number) => `${(Math.round(r * 10_000) / 100).toLocaleString("en-US")}%`;
  const taxWords = {
    mine: "your own number",
    record: "a twelfth of the year's tax on the county record",
    listing: "a twelfth of the year's tax the listing states",
    share: `your own share of the price (${pctWords(hold.taxShare ?? 0)} a year), as the record gives none`,
    state: `${code ? `${stateName(code)}'s` : "the state's"} effective rate (${pctWords(hold.taxShare ?? 0)} of the price a year${hold.taxShareSource ? `, ${hold.taxShareSource}` : ""}), as the record gives none`,
    typical: "a typical share of the price, as the record gives none",
  }[hold.taxFrom];
  const insuranceWords =
    hold.insuranceFrom === "state" && code
      ? `${month(hold.insurance)}: RenoFlip's typical $150 scaled to ${stateName(code)}'s homeowners premiums against Washington's (${hold.insuranceSource}). A vacant-home policy typically costs 50%–60% more (Compare.com, Aug 2026).`
      : month(hold.insurance);
  const buyTax = buy.transfer;
  const ownerTitle = buy.ownerTitle ?? 0;
  // The typical 0.4% (Fannie Mae research), or the person's own title rate: said as what it is.
  const titleRate = buy.ownerTitleRate ?? 0.004;
  const titleTypical = Math.abs(titleRate - 0.004) < 1e-9;
  const titleRateWords = titleTypical ? "About 0.4% of the price (Fannie Mae research, 2024): ask your title company." : `Your own title rate, ${pctWords(titleRate)} of the price.`;
  const titlePayer = sell.titlePayer ?? "seller";

  const closing = tax.closing ? longDay(tax.closing) : null;
  return (
    <div data-money-lines data-money-costs>
      {loan.amount > 0 && (
        <Group title="What the lender charges" total={s.lender.total} data="lender" est={est && loan.binding === "resale"}>
          <Line k={`Interest for ${hold.months} month${hold.months === 1 ? "" : "s"}`} v={usd(s.lender.interest)} data="interest" />
          <Line k="Points" v={usd(s.lender.points)} data="points" />
          {lines.lender.flatFees > 0 && <Line k="Documents, processing, valuation" v={usd(s.lender.flatFees)} data="lender-fees" />}
          {lines.lender.drawFees > 0 && <Line k="Draw fees" v={usd(s.lender.drawFees)} data="draws" />}
        </Group>
      )}
      <Group title="When you buy" total={s.buy.total} data="buy">
        <Line k="Escrow / closing fee, your half" v={usd(s.buy.escrow)} data="buy-escrow" sub={buy.escrowTypical ? "Typical for the price" : undefined} />
        <Line k="Title and recording" v={usd(s.buy.title)} data="buy-title" />
        {ownerTitle > 0 && (
          <Line
            k="Owner's title policy"
            v={usd(s.buy.ownerTitle)}
            data="buy-owner-title"
            sourceEst={titleTypical ? "" : undefined}
            sub={`${titlePayer === "split" ? `Half of it: in ${code ? stateName(code) : "this state"} the buyer and the seller customarily split it.` : `In ${code ? stateName(code) : "this state"} the buyer customarily pays it.`} ${titleRateWords}`}
          />
        )}
        {buyTax && buyTax.amount > 0 && (
          <Line k={buyTax.kind === "mine" ? "Transfer tax on the purchase" : taxLabel(buyTax)} v={usd(s.buy.transfer)} data="buy-transfer-tax" sub={buyTaxWords(buyTax, ownRate)} sourceEst={buyTax.kind !== "mine" && buyTax.verified === "secondary" ? buyTax.source : undefined} />
        )}
        {buy.other > 0 && <Line k="Inspection and other" v={usd(s.buy.other)} data="buy-other" />}
      </Group>
      <Group title={`While you hold, ${hold.months} month${hold.months === 1 ? "" : "s"}`} total={s.hold.total} data="hold">
        <Line k="Property tax" v={usd(s.hold.tax)} data="hold-tax" sub={`${month(hold.tax)}, from ${taxWords}.`} sourceEst={hold.taxFrom === "state" ? hold.taxShareSource : undefined} />
        <Line k="Insurance" v={usd(s.hold.insurance)} data="hold-insurance" sub={insuranceWords} sourceEst={hold.insuranceFrom === "state" ? hold.insuranceSource : undefined} />
        <Line k="Utilities" v={usd(s.hold.utilities)} data="hold-utilities" sub={month(hold.utilities)} />
        {/* The person's own dues for this deal are said beside what the listing states, a typed zero too (RF-02). */}
        {(hold.hoa > 0 || typeof hold.hoaListed === "number") && (
          <Line k="HOA dues" v={usd(s.hold.hoa)} data="hold-hoa" sub={`${month(hold.hoa)}${hold.hoaFrom === "listing" ? ", as the listing states them" : typeof hold.hoaListed === "number" ? `, your own figure for this deal (the listing states ${usd(hold.hoaListed)} a month)` : ""}`} />
        )}
      </Group>
      <Group title="When you sell" total={s.sell.total} data="sell" est={est}>
        <Line k="Agents' commission" v={usd(s.sell.commission)} data="commission" />
        {kind === "wa" ? (
          <>
            <Line
              k="Washington excise tax, state"
              v={usd(s.sell.state)}
              data="excise-state"
              sub={`Worked out from the sale price by the Department of Revenue's graduated table: ${tax.table}${closing ? `, for a sale closing in ${closing}` : ""}.`}
            />
            {tax.local > 0 && <Line k="Excise tax, local" v={usd(s.sell.local)} data="excise-local" />}
          </>
        ) : (
          <Line
            k={kind === "table" || kind === "over" ? taxLabel(tax) : "Transfer tax"}
            v={usd(s.sell.state)}
            data="transfer-tax"
            sub={sellTaxWords(tax, tax.state, ownRate)}
            sourceEst={(kind === "table" || kind === "over") && tax.verified === "secondary" && tax.state > 0 ? tax.source : undefined}
          />
        )}
        <Line k="Escrow / closing fee, your half" v={usd(s.sell.escrow)} data="sell-escrow" sub={sell.escrowTypical ? "Typical for the sale price" : undefined} />
        {titlePayer !== "buyer" && (
          <Line
            k="Owner's title policy"
            v={usd(s.sell.title)}
            data="sell-title"
            sub={titlePayer === "split" ? `Half of it: in ${code ? stateName(code) : "this state"} the buyer and the seller customarily split it.` : sell.titleVaries && code ? `Who pays it varies in ${stateName(code)}: counted as the seller's, as in Washington.` : undefined}
          />
        )}
        {sell.staging > 0 && <Line k="Staging and cleaning" v={usd(s.sell.staging)} data="staging" />}
        {sell.concessions > 0 && <Line k="Credits to the buyer" v={usd(s.sell.concessions)} data="concessions" />}
      </Group>
    </div>
  );
}

/**
 * A partner's share of what the costs leave, as its own line after them. Nothing when there is no partner. `shown`:
 * the deal table's share and what the costs leave as it shows them (resale - total - share = profit, in dollars).
 */
export function PartnerLine({ lines, shown, est = false }: { lines: MoneyLines; shown?: { cut: number; before: number }; /** Real sold prices: the share rests on the resale estimate ("est."). */ est?: boolean }) {
  const { partner } = lines;
  if (!(partner.share > 0)) return null;
  const cut = shown ? shown.cut : Math.round(partner.cut);
  const before = shown ? shown.before : Math.round(partner.before);
  return (
    <div data-money-lines-group="partner">
      <Line
        k={`Your partner's ${Math.round(partner.share * 100)}% of what is left`}
        v={cut > 0 ? `-${usd(cut)}` : usd(0)}
        data="partner-cut"
        est={est}
        sub={partner.before > 0 ? `Of ${usd(before)} left after every cost.` : "Nothing is left after the costs, and a loss is not shared."}
      />
    </div>
  );
}

/**
 * How the deal is paid for, apart from what it costs: the loan and which of its limits decided it, the down payment,
 * the reserve (never lent), and the cash the deal needs before the sale. Its own block, so no list of costs holds it.
 * `est`: real sold prices. Where the loan is held by its limit against the resale value, the loan, the down payment and
 * the cash rest on the resale estimate, and carry "est." (no other line here does).
 */
export function MoneyPaidFor({ lines, est = false }: { lines: MoneyLines; /** Real sold prices: see above. */ est?: boolean }) {
  const { loan } = lines;
  const partnerMoney = lines.pay === "partner";
  const byResale = est && loan.binding === "resale";
  return (
    <div data-money-lines data-money-paid>
      <div className="pb-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">How it is paid for</div>
      {loan.amount > 0 ? (
        <>
          <Line
            k="Loan"
            v={usd(loan.amount)}
            data="loan"
            est={byResale}
            sub={
              loan.binding === "resale"
                ? `Held by the limit against the resale value (${usd(loan.byResale)}); by the shares of the price and the work it would be ${usd(loan.byCost)}.`
                : `Decided by the shares of the price and the work (${usd(loan.byCost)}); the limit against the resale value is ${usd(loan.byResale)}.`
            }
          />
          <Line k="Your down payment on the house" v={usd(loan.downPayment)} data="down" est={byResale} />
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
        est={byResale}
        sub={`Every cost paid before the sale, less the loan${partnerMoney ? ": your partner's money, and the return on cash is on theirs" : ""}.`}
      />
    </div>
  );
}

/** All of it, for a place with room for one list (My numbers' example): the costs, the partner's share, how it is paid for. */
export function MoneyLinesTable({ lines }: { lines: MoneyLines }) {
  return (
    <div className="space-y-2">
      <MoneyCostLines lines={lines} ownRate="numbers" />
      <PartnerLine lines={lines} />
      <div className="border-t border-ink-200 pt-2">
        <MoneyPaidFor lines={lines} />
      </div>
    </div>
  );
}
