import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";

export const metadata = { title: "Deal Studio" };
export const dynamic = "force-dynamic";

/**
 * "Deal Studio" in the sidebar (the design concept of 2026-12-01): Deal Studio is part of a deal (its offer, its plan,
 * its numbers to work), so the link opens the deal saved last; with none saved, the analysis, where a deal begins.
 * Never a sample house. A database that cannot be read sends to My deals, which says so itself.
 */
export default async function StudioPage() {
  const { userId } = await auth();
  if (!userId) redirect("/app/analyze");
  let last: { id: string } | null = null;
  try {
    last = await db.deal.findFirst({ where: { userId }, orderBy: { createdAt: "desc" }, select: { id: true } });
  } catch (err) {
    console.error("[studio] could not read the last deal", err);
    redirect("/app/deals");
  }
  redirect(last ? `/app/deals/${last.id}` : "/app/analyze");
}
