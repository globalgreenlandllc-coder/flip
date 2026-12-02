"use client";

import Link from "next/link";
import { hasLoan, moneySummary, sameMoney, usualState, withPay, type HouseMoney, type MoneyTerms } from "@/lib/engine/money";
import { MONEY_GROUPS, fieldOf } from "@/lib/numbers/fields";
import { stateName } from "@/lib/engine/states";
import { InterestChoice, MoneyGroupFields, MoneyInput, PayChoice } from "./money-fields";
import { useMyNumbers } from "./use-my-numbers";

const group = (id: string) => MONEY_GROUPS.find((g) => g.id === id)!;
/** The person's own settings that are not one deal's to change here: the months by kind of work, the crew (it is in the renovation budget), and the two the editor shows on top. */
const NOT_HERE = ["months.cosmetic", "months.ready", "months.heavy", "months.sell", "crew", "target.dollars", "reserve"];
const usdMonth = (n: number) => `$${(n % 1 ? n.toFixed(2) : Math.round(n).toLocaleString("en-US"))} a month`;

/** In one line, whose numbers a deal is worked out with (lib/engine/studio.ts moneyWhose), and where to change them for good. */
export function NumbersLine({ money, whose, state }: { money: MoneyTerms; whose: "mine" | "typical" | "deal"; /** The state this deal's house is in (its lines'), null when not known: the line names that state's tax, not the person's usual one. */ state?: string | null }) {
  return (
    <p className="text-xs leading-relaxed text-ink-500" data-lab-numbers data-numbers-from={whose}>
      <span className="font-semibold text-ink-700">{whose === "deal" ? "Changed for this deal" : whose === "mine" ? "Worked out with your numbers" : "Worked out with typical numbers"}:</span> {moneySummary(money, state).join(" · ")}.{" "}
      <Link href="/app/numbers" className="font-semibold text-ink-700 underline underline-offset-2">
        {whose === "typical" ? "Set your own in My numbers" : "My numbers"}
      </Link>
    </p>
  );
}

/**
 * "Work it again with my current numbers": shown when the person's saved numbers are not the ones this deal was
 * worked out with (a deal analysed before they changed them, or with the six rough numbers every deal had before),
 * and are not on the screen already. A number the person changed here, for this one deal, does not bring it up. It
 * changes the screen only; the deal is saved again when the person saves it.
 * `showing`: the numbers on the screen. `dealt`: the numbers the deal itself was worked out with.
 */
export function TakeMine({ showing, dealt, onTake, rough }: { showing: MoneyTerms | undefined; dealt: MoneyTerms | undefined; onTake: (mine: MoneyTerms, from: "mine" | "typical") => void; rough: boolean }) {
  const mine = useMyNumbers();
  if (!mine) return null;
  if (showing && sameMoney(showing, mine.money)) return null;
  if (dealt && sameMoney(dealt, mine.money)) return null;
  // A deal worked out with typical numbers, by a person who has saved none: there is nothing of theirs to take.
  if (showing && !mine.saved) return null;
  return (
    <div className="rounded-[12px] border border-ink-200 bg-[#f4f7f3] px-4 py-3" data-take-mine>
      <p className="text-sm text-ink-700">
        {rough
          ? "This deal was worked out with RenoFlip's earlier rough numbers: one loan share, one buying percentage, one selling percentage."
          : "Your numbers in My numbers are not the ones this deal is showing."}{" "}
        Working it again changes this screen only; a saved deal changes when you save it.
      </p>
      <button type="button" className="btn-secondary mt-2 text-sm" onClick={() => onTake(mine.money, mine.saved ? "mine" : "typical")} data-take-mine-button>
        Work it again with {mine.saved ? "my current numbers" : "the typical numbers, line by line"}
      </button>
    </div>
  );
}

/**
 * The money of one deal, to change for this deal alone: the target and the reserve on top, then how it is paid for,
 * the lender, buying, selling and holding. Each field says whether it is as the deal was worked out ("from My
 * numbers" or "typical") or changed here. The person's standing numbers are changed in My numbers, not here.
 */
export function StudioMoney({
  money,
  analysed,
  from,
  house,
  target,
  reserve,
  onMoney,
  onTarget,
  onReserve,
}: {
  money: MoneyTerms;
  analysed: MoneyTerms | undefined;
  from: "mine" | "typical" | null;
  house: HouseMoney | undefined;
  target: number;
  reserve: number;
  onMoney: (next: MoneyTerms) => void;
  onTarget: (n: number) => void;
  onReserve: (n: number) => void;
}) {
  const same = from === "mine" ? "from My numbers" : "typical";
  const marks = { base: analysed, same, changed: "changed here" };
  // The house's state: its own, else (a deal saved before 2026-12-01) Washington or not, else where the person flips.
  const code = house?.state ?? house?.stateCosts?.code ?? (house?.washington === true ? "WA" : house?.washington === false ? null : usualState(money));
  const washington = code === "WA";
  const theirs = !house?.state && house?.washington === undefined;
  const hasTable = !!(house?.stateCosts && house.stateCosts.code === code && house.stateCosts.transfer);
  // The HOA dues of this one deal (the audit of 2026-12-02, RF-02). Where the listing states dues, the field shows them
  // as what is used and typing a figure, zero included, uses it for this deal in their place; emptied, the listing's
  // again. Where the listing states none, the field is the person's own figure, as it always was.
  const listedHoa = typeof house?.hoaMonthly === "number" && house.hoaMonthly >= 0 ? house.hoaMonthly : null;
  const ownHoa = money.hold.hoaOwn === true;
  const analysedHoa = analysed?.hold.hoaOwn === true || listedHoa === null ? (analysed?.hold.hoa ?? null) : null;
  const setHoa = (n: number | null) => {
    const { hoaOwn: _own, ...hold } = money.hold;
    void _own;
    if (listedHoa === null) return n === null ? undefined : onMoney({ ...money, hold: { ...hold, hoa: n } });
    // Emptied: the listing's dues again, and the person's standing figure as the deal had it.
    if (n === null) return onMoney({ ...money, hold: { ...hold, hoa: analysed && analysed.hold.hoaOwn !== true ? analysed.hold.hoa : hold.hoa } });
    onMoney({ ...money, hold: { ...hold, hoa: n, hoaOwn: true } });
  };
  const hoaField = listedHoa === null ? fieldOf("hold.hoa") : { ...fieldOf("hold.hoa"), auto: `The listing states ${usdMonth(listedHoa)}: used unless you type your own` };
  const hoaValue = listedHoa !== null && !ownHoa ? null : money.hold.hoa;
  const hoaMark = listedHoa !== null && !ownHoa ? "from the listing" : analysed ? (analysedHoa !== null && Math.abs(analysedHoa - money.hold.hoa) < 1e-9 ? (listedHoa !== null ? "changed here" : same) : "changed here") : undefined;
  return (
    <div className="space-y-6" data-studio-money>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <MoneyInput id="studio-target" field={{ ...fieldOf("target.dollars"), label: "Target profit" }} value={target} onChange={(n) => n !== null && onTarget(n)} idPrefix="studio" compact />
        <MoneyInput field={fieldOf("target.share")} value={money.target.share} onChange={(n) => n !== null && onMoney({ ...money, target: { ...money.target, share: n } })} idPrefix="studio" compact mark={analysed ? (Math.abs(analysed.target.share - money.target.share) < 1e-9 ? same : "changed here") : undefined} />
        <MoneyInput id="studio-reserve" field={{ ...fieldOf("reserve"), label: "Reserve on the renovation" }} value={reserve} onChange={(n) => n !== null && onReserve(n)} idPrefix="studio" compact />
      </div>

      <div data-studio-money-part="pay">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.08em] text-ink-500">How this deal is paid for</p>
        <PayChoice name="studio-pay" value={money.pay} onChange={(pay) => onMoney(withPay(money, pay))} />
        <div className="mt-4">
          <MoneyGroupFields group={group("pay")} value={money} onChange={onMoney} idPrefix="studio" compact {...marks} />
        </div>
      </div>

      {hasLoan(money) && (
        <div data-studio-money-part="lender">
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.08em] text-ink-500">The lender</p>
          <MoneyGroupFields group={group("lender")} value={money} onChange={onMoney} idPrefix="studio" compact ids={{ "lender.rate": "studio-rate", "lender.points": "studio-points" }} {...marks} />
          <div className="mt-4">
            <InterestChoice name="studio-interest" value={money.lender.interestOn} onChange={(interestOn) => onMoney({ ...money, lender: { ...money.lender, interestOn } })} />
          </div>
        </div>
      )}

      <div data-studio-money-part="buy">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.08em] text-ink-500">When you buy</p>
        <MoneyGroupFields group={group("buy")} value={money} onChange={onMoney} idPrefix="studio" compact washington={washington} {...marks} />
      </div>

      <div data-studio-money-part="sell">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.08em] text-ink-500">When you sell</p>
        <p className="mb-3 text-[11px] leading-snug text-ink-500" data-studio-state>
          {washington
            ? `${theirs ? "You flip in Washington (My numbers)" : "This house is in Washington"}: the state excise tax is worked out from the sale price by the Department of Revenue's graduated table. Only the local rate is yours to set.`
            : code && hasTable
              ? `${theirs ? `You flip in ${stateName(code)} (My numbers)` : `This house is in ${stateName(code)}`}: RenoFlip works out the state's tax on the sale (and the buyer's part on the purchase, where there is one) by its table. Enter your own rate to use it instead.`
              : code
                ? `${theirs ? `You flip in ${stateName(code)} (My numbers)` : `This house is in ${stateName(code)}`}: RenoFlip has no table for its tax on this deal, so your own transfer tax rate is used.`
                : `${house?.washington === false ? "This house is outside Washington" : "You flip outside Washington (My numbers)"}: RenoFlip has no table for its state, so your own transfer tax rate is used.`}
        </p>
        <MoneyGroupFields group={group("sell")} value={money} onChange={onMoney} idPrefix="studio" compact washington={washington} {...marks} />
      </div>

      <div data-studio-money-part="hold">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.08em] text-ink-500">While you hold</p>
        <MoneyGroupFields group={group("hold")} value={money} onChange={onMoney} idPrefix="studio" compact skip={[...NOT_HERE, "hold.hoa"]} {...marks} />
        <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4" data-studio-hoa={listedHoa !== null ? (ownHoa ? "own" : "listing") : "mine"}>
          <MoneyInput field={hoaField} value={hoaValue} onChange={setHoa} idPrefix="studio" compact mark={hoaMark} placeholder={listedHoa !== null ? String(listedHoa) : undefined} />
          {listedHoa !== null && ownHoa && (
            <p className="col-span-2 self-end text-[11px] leading-snug text-ink-500 md:col-span-3" data-studio-hoa-own>
              Your {usdMonth(money.hold.hoa)} is used for this deal in place of the {usdMonth(listedHoa)} the listing states.{" "}
              <button type="button" className="font-semibold text-ink-700 underline underline-offset-2" onClick={() => setHoa(null)} data-studio-hoa-reset>
                Use the listing&apos;s
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
