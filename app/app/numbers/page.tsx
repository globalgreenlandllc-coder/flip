import { auth } from "@clerk/nextjs/server";
import { NumbersSetup } from "@/components/numbers/setup";
import { numbersOf } from "@/lib/numbers/store";

export const metadata = { title: "My numbers" };
export const dynamic = "force-dynamic";

/**
 * "My numbers": how the person pays for a flip, what their lender charges, and what buying, holding and selling cost
 * them. Saved once, used by every analysis, Quick numbers and Find deals (lib/numbers). The first time it opens as a
 * short guided setup; `?setup=1` opens the guide again.
 */
export default async function MyNumbersPage({ searchParams }: { searchParams: Promise<{ setup?: string }> }) {
  const { userId } = await auth();
  const { setup } = await searchParams;
  const mine = await numbersOf(userId);
  return (
    <div>
      <div className="mb-7">
        <p className="eyebrow mb-2.5">How you work</p>
        <h1 className="page-title">My numbers.</h1>
        <p className="page-lede max-w-2xl">
          Tell RenoFlip once how you pay for a flip and what it costs you to buy, hold and sell. Every margin, every &ldquo;most to offer&rdquo; and every hot home in Find deals is then worked out with your numbers, line by line.
        </p>
      </div>
      <NumbersSetup initial={mine.money} saved={mine.saved} guided={!mine.saved || setup === "1"} />
    </div>
  );
}
