import { DEFAULT_DEAL_TERMS, DEFAULT_MARKET_CONFIG, evaluate, ownNumbersBase, ownResaleReport, validOwnResale, withGate } from "@/lib/engine";
import type { DealTerms, PropertyFacts } from "@/lib/engine";
import { RESEARCHED_LIST, priceHouse, rehabLaborFor, rehabPerSqftFor, sharedOutside, type PriceList } from "@/lib/engine/prices";
import { DEMO_WARNING, NO_SALES_NOTE, isDemoProvider, type Providers } from "@/lib/data";
import { admit, type Admission, type UsageLimits, type UsageStore } from "@/lib/usage/limits";
import { json } from "./analyze";
import { InputError, mergeDeal, readAsOf, readDeal, readSales, readSubject, readText } from "./inputs";
import { rehabFromCondition } from "@/lib/engine/rehab";
import { crewOf, dealTermsFor, type PersonNumbers } from "@/lib/numbers/terms";

/**
 * POST /api/v1/evaluate: the numbers without photos. Session, database and
 * data providers come in as `deps`; app/api/v1/evaluate/route.ts supplies the
 * real ones.
 *
 * Body:
 *   { address: string }                       resolve via parcel provider, or
 *   { subject: PropertyFacts, sales?: Sale[] } bring your own facts and comps
 *   deal?: Partial<DealInputs>                 override any assumption; askingPrice is required
 *   asOf?: string                              valuation date, YYYY-MM-DD (default today)
 *   resale?: number                            the resale value you expect after the work (see below)
 *
 * Where real sold prices are connected (2026-11-30), nothing is run on the demo's made-up house and sales any more: a
 * caller who does not bring both `subject` and `sales` sends the `resale` value they expect and `deal.rehab`, and gets
 * the deal math on their own numbers (lib/engine/own-resale.ts), marked as that: `provider` "none", never a bare GO (where the numbers work the verdict is WORKS). A
 * deployment with no data provider keeps running on the demo, marked DEMO.
 *
 * The home's kind, for its renovation (2026-11-30):
 *   propertyType?: string                      "Condo", "Townhouse", "Single Family"…: a condo's outside, and a
 *   hoaMonthly?: number                        townhouse's that pays an association, is left out of the renovation
 *                                              (prices.ts sharedOutside), as in the analysis and the deal finder
 *
 * This is the same call a brokerage or lender would make from their side.
 * Per-organization API keys are added in phase 4. It costs nothing to run, so
 * it has a rate limit and no monthly allowance (lib/usage).
 */
export interface EvaluateDeps {
  userId: () => Promise<string | null>;
  usage: UsageStore;
  limits: () => UsageLimits;
  now: () => Date;
  providers: () => Providers;
  /** The person's own numbers ("My numbers"). Absent: the six rough numbers every deal had before. */
  numbers?: (userId: string) => Promise<PersonNumbers>;
  /** Real sold prices are connected on this deployment (lib/data/house-data.ts rentcastFromEnv). Absent: they are not. */
  realData?: () => boolean;
  /** The renovation price list in force (lib/pricing/store.ts). Absent: the researched values that ship in code. */
  prices?: () => Promise<PriceList>;
}

/** A monthly association fee, from $0 to $100,000, or none. */
function readFee(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100_000) throw new InputError("The association fee must be a monthly amount from $0 to $100,000.");
  return value;
}

export function createEvaluateHandler(deps: EvaluateDeps) {
  return async function POST(req: Request): Promise<Response> {
    const userId = await deps.userId();
    if (!userId) return json({ error: "Sign in to use the API." }, 401);

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return json({ error: "Body must be JSON." }, 400);
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return json({ error: "Body must be a JSON object." }, 400);
    const body = raw as Record<string, unknown>;

    let input;
    try {
      input = {
        address: readText(body.address, "The address", 500),
        subject: body.subject === undefined || body.subject === null ? null : readSubject(body.subject),
        sales: body.sales === undefined || body.sales === null ? null : readSales(body.sales),
        deal: readDeal(body.deal),
        asOf: readAsOf(body.asOf),
        resale: body.resale === undefined || body.resale === null ? null : body.resale,
        propertyType: readText(body.propertyType, "The home type", 40),
        hoaMonthly: readFee(body.hoaMonthly),
      };
    } catch (err) {
      if (err instanceof InputError) return json({ error: err.message }, 400);
      throw err;
    }
    const askingPrice = input.deal.askingPrice;
    if (askingPrice === undefined) return json({ error: "Enter the asking price." }, 400);

    const startedAt = deps.now();
    // These numbers cost nothing to run. If the count cannot be taken, they are run anyway:
    // a database hiccup is no reason to refuse arithmetic.
    let gate: Admission | null = null;
    try {
      gate = await admit(deps.usage, deps.limits(), { userId, kind: "quick", at: startedAt });
    } catch (err) {
      console.error("[evaluate] usage check failed; running without it", err);
    }
    if (gate && !gate.ok) return json({ error: gate.message, limit: gate.reason }, 429, { "retry-after": String(gate.retryAfterSeconds) });
    const runId = gate?.ok ? gate.runId : null;

    let ok = false;
    try {
      const providers = deps.providers();
      const asOf = input.asOf ?? startedAt.toISOString().slice(0, 10);

      // Real sold prices are connected: no made-up house, no made-up sales. The person's own numbers, or the caller's
      // own subject and sales (below); nothing else.
      if (deps.realData?.() && !(input.subject && input.sales)) {
        if (!validOwnResale(input.resale)) return json({ error: "Enter the resale value you expect after the work." }, 400);
        if (input.deal.rehab === undefined) return json({ error: "Enter what the renovation will cost." }, 400);
        // The person's own lender, closing and holding numbers ("My numbers") where the route has them; else the six
        // rough numbers, as before. The renovation is the one they typed.
        const person = deps.numbers ? await deps.numbers(userId) : null;
        const merged = mergeDeal(DEFAULT_DEAL_TERMS, input.deal);
        const rough: DealTerms = { rehab: input.deal.rehab, hiddenRiskReserve: merged.hiddenRiskReserve, holdingMonths: merged.holdingMonths, monthlyHolding: merged.monthlyHolding, financing: merged.financing, closingBuyPct: merged.closingBuyPct, closingSellPct: merged.closingSellPct, targetProfit: merged.targetProfit };
        const terms: DealTerms = person ? { ...dealTermsFor(person, { rehab: input.deal.rehab, rehabTyped: true, sqft: null, house: { places: [input.address], asOf }, overrides: input.deal }), rehab: input.deal.rehab } : rough;
        const base = ownNumbersBase({ asOf, askingPrice, terms });
        ok = true;
        return json({ provider: "none", demo: false, noSales: true, warning: NO_SALES_NOTE.quick, base, resale: input.resale, report: ownResaleReport(base, input.resale) });
      }

      let subject: PropertyFacts | null = input.subject;
      if (!subject && input.address) subject = await providers.parcels.lookup(input.address);
      if (!subject) return json({ error: "Provide `subject` facts or an `address` the parcel provider can resolve." }, 400);

      const sales = input.sales ?? (await providers.sales.salesNear(subject, 2.5, 18, asOf));
      // A renovation nobody typed is the price list's repair for a house in this condition (prices.ts REPAIR_RECIPES). A
      // condo's outside, and a townhouse's that pays an association, is the association's: left out, as in the analysis.
      const list = deps.prices ? await deps.prices() : RESEARCHED_LIST;
      const shared = sharedOutside({ types: [input.propertyType], hoaMonthly: input.hoaMonthly, address: input.address });
      const config = { ...DEFAULT_MARKET_CONFIG, rehabPerSqft: rehabPerSqftFor(list, subject, { shared }), rehabLabor: rehabLaborFor(list, subject, { shared }) };
      // The person's own numbers when the route has them. A renovation they typed is theirs as typed; one priced from
      // the house's condition is at typical prices, or at their crew's (on the labor share of the list's jobs).
      const person = deps.numbers ? await deps.numbers(userId) : null;
      const typed = input.deal.rehab;
      const typical = rehabFromCondition(subject.condition, subject.sqft, config).likely;
      const crew = person && typed === undefined ? crewOf(person, input.deal) : 0;
      const terms = person ? dealTermsFor(person, { rehab: typed ?? typical, rehabTyped: typed !== undefined, sqft: subject.sqft, house: { places: [input.address, subject.submarket], asOf }, overrides: input.deal }) : mergeDeal(DEFAULT_DEAL_TERMS, input.deal);
      // The caller's own facts and sales are theirs to vouch for; ours are a demo until a real provider is connected.
      const ours = !input.subject || !input.sales;
      const demo = ours && isDemoProvider(providers.name);
      // Anything but the demo is held to the rule a result on real sold prices is (lib/engine/gate.ts): weak comparable
      // sales are worked from the low end of the range, and where the numbers still say GO the verdict is CHECK THE COMPS.
      // With no renovation typed, the engine prices it from the condition and takes the crew off (evaluate.ts).
      const worked = evaluate({ subject, sales, asOf, config, deal: { ...terms, askingPrice, ...(typed !== undefined ? { rehab: typed } : crew !== 0 ? { crew } : {}) }, careful: !demo });
      const report = demo ? worked : withGate(worked);
      // Which list the renovation was priced from, kept with the result (a saved Quick deal says it too).
      if (typed === undefined) report.rehabPrices = { ...priceHouse(list, subject, /^\d{5}$/.test(subject.submarket) ? subject.submarket : null).list, ...(shared ? { shared: true as const } : {}) };
      ok = true;
      return json({ provider: ours ? providers.name : "caller", demo, warning: demo ? DEMO_WARNING.quick : undefined, report });
    } catch (err) {
      console.error("[evaluate] failed", err);
      return json({ error: "The numbers could not be run on our side. Try again in a minute." }, 500);
    } finally {
      if (runId) await deps.usage.finish(runId, { status: ok ? "ok" : "free", ms: deps.now().getTime() - startedAt.getTime() }).catch((err) => console.error("[evaluate] could not record the run", err));
    }
  };
}
