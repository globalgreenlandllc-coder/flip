import { auth } from "@clerk/nextjs/server";
import { Evaluator } from "@/components/evaluator";
import { evaluate } from "@/lib/engine";
import { prices } from "@/lib/pricing/prisma-price-db";
import { quickPricing } from "@/lib/pricing/quick";
import { rehabFromCondition } from "@/lib/engine/rehab";
import { demoProviders } from "@/lib/data";
import { numbersOf } from "@/lib/numbers/store";
import { crewOf, dealTermsFor } from "@/lib/numbers/terms";
import { MyNumbersProvider } from "@/components/numbers/use-my-numbers";
import { rentcastFromEnv } from "@/lib/data/house-data";

export const metadata = { title: "Quick numbers" };
export const dynamic = "force-dynamic";

const DEMO_ASKING_PRICE = 749_000;

/** Numbers without photos: server-renders a first report, then the client edits assumptions. */
export default async function QuickNumbersPage() {
  // The person's own lender, closing and holding numbers (My numbers), or the typical ones: the same the route uses.
  const { userId } = await auth();
  const person = await numbersOf(userId);
  // Where real sold prices are connected, Quick numbers runs on the person's own figures and nothing made up
  // (2026-11-30): the price, the renovation and the resale value they expect.
  if (rentcastFromEnv() !== null) {
    return (
      <div>
        <div className="mb-7">
          <p className="eyebrow mb-2.5">A quick sanity check</p>
          <h1 className="page-title">Run the numbers.</h1>
          <p className="page-lede max-w-2xl">No photos, no address: the deal math on your own numbers. Enter the price, what the renovation will cost and what you expect the house to sell for, and see what to offer and what you would make. Nothing is looked up, so nothing here is checked against sold homes.</p>
        </div>
        <MyNumbersProvider mine={{ money: person.money, saved: person.saved }}>
          <Evaluator initial={null} initialProvider="none" own target={person.money.target.dollars} mine={person.saved} />
        </MyNumbersProvider>
      </div>
    );
  }
  // No data provider on this deployment: Quick Numbers shows the deal math on the demo's made-up house, and says so.
  const providers = demoProviders();
  const asOf = new Date().toISOString().slice(0, 10);
  const subject = await providers.parcels.lookup("demo");
  let initial = null;
  if (subject) {
    const sales = await providers.sales.salesNear(subject, 2.5, 18, asOf);
    // The repair from the price list, as the route prices it ("Run" gives the same first numbers back).
    const { config, stamp } = quickPricing(await prices.current(), subject);
    const typical = rehabFromCondition(subject.condition, subject.sqft, config).likely;
    const crew = crewOf(person);
    const terms = dealTermsFor(person, { rehab: typical, sqft: subject.sqft, house: { places: [subject.submarket], asOf } });
    initial = evaluate({ subject, sales, asOf, config, deal: { ...terms, askingPrice: DEMO_ASKING_PRICE, ...(crew !== 0 ? { crew } : {}) } });
    initial.rehabPrices = stamp;
  }

  return (
    <div>
      <div className="mb-7">
        <p className="eyebrow mb-2.5">A quick sanity check</p>
        <h1 className="page-title">Run the numbers.</h1>
        <p className="page-lede max-w-2xl">No photos, no address: the deal math on the demo house, with the renovation priced from its condition. Change a number and run it again to see what moves the profit.</p>
      </div>
      <MyNumbersProvider mine={{ money: person.money, saved: person.saved }}>
        <Evaluator initial={initial} initialProvider={providers.name} target={person.money.target.dollars} mine={person.saved} />
      </MyNumbersProvider>
    </div>
  );
}
