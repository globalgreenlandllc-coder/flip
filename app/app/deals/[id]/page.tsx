import { notFound } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { dealReport, type DealPayload } from "@/lib/deals";
import { isDemoProvider, isNoSalesProvider, isUntestedProvider } from "@/lib/data/demo";
import { ResultView } from "@/components/report/result-view";
import { OwnResult } from "@/components/report/own-result";
import { DeleteDealButton } from "@/components/app/delete-deal-button";
import { money } from "@/components/ui/format";
import { AREA_TIME_ZONE } from "@/lib/area";
import { readScenario } from "@/lib/api/scenario";
import { cleanPictureRefs } from "@/lib/api/pictures";
import { pictureMonth, picturesSetUp } from "@/lib/pictures/setup";
import { cleanPhotoSources, type PhotoSource } from "@/lib/pictures/listing-photo";
import { withSignatures } from "@/lib/pictures/listing-photo-sign";
import { listingPhotoKey } from "@/lib/pictures/listing-photo-store";
import { numbersOf } from "@/lib/numbers/store";
import { MyNumbersProvider } from "@/components/numbers/use-my-numbers";
import { isResultId } from "@/lib/pictures/result-id";
import { readStageFacts, stageOf, type Estimate } from "@/lib/deal-stages";
import { StageControl } from "@/components/deals/stage-control";
import { StageNote } from "@/components/deals/stage-note";
import type { Report } from "@/lib/engine/types";

/**
 * What a completed deal is compared with: the resale and the asking price it was worked out on, and the renovation with
 * its reserve (the report's own "put in" figure). Each one the deal does not have is null: a deal still waiting for its
 * resale value has none to compare a sale with, and an older deal may lack a figure.
 */
function estimateOf(report: Report, own: { resale: number | null } | null): Estimate {
  const d = report.deal;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return { resale: own && own.resale === null ? null : num(d?.arv), price: num(d?.purchasePrice), renovation: num(d?.rehabWithReserve) };
}

/** The sources signed for the deal's owner; unsigned (its listing photos not shown) when the key cannot be had. */
async function signedPhotoSources(userId: string, sources: PhotoSource[] | undefined): Promise<PhotoSource[] | undefined> {
  if (!sources || !sources.some((s) => s.from !== "upload")) return sources;
  try {
    return withSignatures(await listingPhotoKey(), userId, sources);
  } catch (err) {
    console.error("[deal] the listing photos were not signed", err instanceof Error ? err.name : err);
    return sources;
  }
}

export const dynamic = "force-dynamic";

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { userId } = await auth();
  const deal = userId ? await db.deal.findFirst({ where: { id, userId } }) : null;
  if (!deal) notFound();
  const payload = JSON.parse(deal.payload) as DealPayload;
  // The column, not the payload: the payload is whatever the browser sent when it saved.
  const demo = isDemoProvider(deal.provider);
  const untested = isUntestedProvider(deal.provider);
  const quick = !payload.assessment;
  // The rooms' AI pictures this deal keeps (shown without being made again), where there are rooms to show.
  const pictures = quick ? undefined : { enabled: picturesSetUp(), list: cleanPictureRefs(payload.pictures), allowance: userId ? await pictureMonth(userId) : null, resultId: isResultId(payload.resultId) ? payload.resultId : null };
  // Where its photos came from, with this person's signature on each listing photo so its rooms can show them.
  const photoSources = quick ? undefined : await signedPhotoSources(userId!, cleanPhotoSources(payload.photoSources));
  // The person's numbers now, so Deal Studio can offer them where the deal was worked out with others (no request).
  const person = await numbersOf(userId);
  const saved = deal.createdAt.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: AREA_TIME_ZONE });
  // The deal as it is worked. One with no sold prices behind it (the column says so) is worked from its saved base and
  // the resale value the person entered; any other from the report it was saved with.
  const worked = dealReport(isNoSalesProvider(deal.provider) ? payload : { ...payload, noSales: undefined });
  if (!worked) notFound();
  // Where the deal is (lib/deal-stages.ts): kept apart from the analysis, moved by the person; the control and what was
  // noted sit with the title. Nothing here changes the numbers below.
  const stage = stageOf(deal.stage);
  const facts = readStageFacts(deal.stageFacts);
  const actions = (
    <>
      <StageControl dealId={deal.id} stage={stage} facts={facts} version={deal.stageVersion} />
      <DeleteDealButton id={deal.id} />
    </>
  );
  const beneath = <StageNote dealId={deal.id} stage={stage} facts={facts} version={deal.stageVersion} estimate={estimateOf(worked.report, worked.own)} />;

  if (worked.own) {
    return (
      <OwnResult
        base={worked.own.base}
        resale={worked.own.resale}
        why={worked.own.why}
        quick={worked.own.quick}
        plan={payload.plan}
        assessment={payload.assessment}
        listing={payload.listing}
        sources={payload.subjectSources}
        conditionFrom={quick ? "record" : "photos"}
        title={deal.title}
        titleAs="h1"
        priceWhat={quick && deal.source === null ? "The price you entered" : undefined}
        targetSet={quick}
        subtitle={`${quick && deal.source === null ? "Your price" : "Asking"} ${money(deal.askingPrice)} · saved ${saved}${worked.own.quick ? " · your own numbers" : ""}`}
        back={{ href: "/app/deals", label: "Back to my deals" }}
        actions={actions}
        beneath={beneath}
        save={{ kind: "saved", dealId: deal.id }}
        scenario={readScenario(payload.scenario)}
        pictures={pictures}
        photoSources={photoSources}
      />
    );
  }

  return (
    <MyNumbersProvider mine={{ money: person.money, saved: person.saved }}>
    <ResultView
      report={worked.report}
      plan={payload.plan}
      assessment={payload.assessment}
      listing={payload.listing}
      zipMarket={payload.zipMarket ?? null}
      demo={demo}
      untested={untested}
      sources={payload.subjectSources}
      data={untested ? payload.data : undefined}
      conditionFrom={quick ? "record" : "photos"}
      title={deal.title}
      titleAs="h1"
      // Quick numbers has no listing: its price is the one typed.
      priceWhat={quick && deal.source === null ? "The price you entered" : undefined}
      // Quick numbers' target is the one the person typed; a full analysis uses the default.
      targetSet={quick}
      subtitle={`Asking ${money(deal.askingPrice)} · saved ${saved}${quick ? " · quick numbers, no photos" : ""}`}
      back={{ href: "/app/deals", label: "Back to my deals" }}
      actions={actions}
      beneath={beneath}
      // Deal Studio: the person's saved scenario, if one is kept, to open on; saving replaces it (one per deal).
      save={{ kind: "saved", dealId: deal.id }}
      scenario={readScenario(payload.scenario)}
      pictures={pictures}
      photoSources={photoSources}
    />
    </MyNumbersProvider>
  );
}
