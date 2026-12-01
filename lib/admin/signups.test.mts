import { test } from "node:test";
import assert from "node:assert/strict";
import { dirOf, funnel, signupRows, sortOf, sortRows, stepShare, type Person, type Use } from "./signups.ts";
import type { TrafficRow } from "./traffic.ts";
import type { SignupSourceFact } from "../visits/signup-source.ts";

const T = new Date("2026-12-01T18:00:00Z");
const at = (min: number) => new Date(T.getTime() + min * 60_000);

function visit(visitor: string, min: number, path: string, more: Partial<TrafficRow> = {}): TrafficRow {
  return { createdAt: at(min), visitor, own: false, path, referrer: null, country: null, region: null, city: null, lat: null, lng: null, signedIn: false, userId: null, device: null, browser: null, utmSource: null, utmMedium: null, utmCampaign: null, utmContent: null, clickFrom: null, adClick: false, ...more };
}

function fact(platform: string, label: string, campaign: string | null, ad: boolean): SignupSourceFact {
  return { how: "visit", platform, label, ad, utmSource: platform, utmMedium: ad ? "cpc" : null, utmCampaign: campaign, utmContent: null, clickFrom: null, adClick: false, referrer: null, landingPath: "/", firstSeenAt: T };
}

const person = (id: string, min: number, name: string | null = null): Person => ({ id, name, email: `${id}@people.test`, createdAt: at(min), lastSignInAt: null });
const activity = (u: Partial<Use>): Use => ({ analyses: 0, firstAnalysisAt: null, deals: 0, plan: "free", credits: 0, paying: false, lastSeenAt: null, ...u });

const ADS = { utmSource: "facebook", utmMedium: "paid_social", utmCampaign: "Decks Nov" };

function sample() {
  const visits = [
    // Three ad visits: two reach the sign-up form, one signs up.
    visit("a", 0, "/", ADS),
    visit("a", 1, "/sign-up"),
    visit("a", 3, "/app", { signedIn: true, userId: "u1" }),
    visit("b", 0, "/", ADS),
    visit("b", 1, "/sign-up"),
    visit("c", 5, "/", ADS),
    // One direct visit.
    visit("d", 7, "/pricing"),
    // A member coming back signed in: not a new visitor.
    visit("e", 9, "/app", { signedIn: true, userId: "old" }),
  ];
  const sources = new Map([
    ["u1", { fact: fact("facebook", "Facebook", "Decks Nov", true), kept: true }],
    ["u2", { fact: fact("google", "Google", null, false), kept: true }],
  ]);
  const people = signupRows(
    [person("u1", 2, "Ann"), person("u2", 30, "Bo"), person("u3", 50)],
    sources,
    new Map([
      ["u1", activity({ analyses: 2, firstAnalysisAt: at(10), deals: 1, paying: true, plan: "monthly", lastSeenAt: at(40) })],
      ["u2", activity({ analyses: 1, firstAnalysisAt: at(35) })],
    ]),
  );
  return { visits, people };
}

test("the funnel: visits that began signed out, then the accounts by where they came from", () => {
  const { visits, people } = sample();
  const f = funnel(visits, people);
  assert.deepEqual(
    { v: f.total.visitors, r: f.total.reachedSignUp, s: f.total.signedUp, a: f.total.firstAnalysis, d: f.total.savedDeal, p: f.total.paying },
    { v: 4, r: 2, s: 3, a: 2, d: 1, p: 1 },
  );
  const fb = f.bySource.find((r) => r.key === "facebook")!;
  assert.deepEqual([fb.visitors, fb.reachedSignUp, fb.signedUp, fb.firstAnalysis, fb.savedDeal, fb.paying, fb.ad], [3, 2, 1, 1, 1, 1, true]);
  assert.equal(f.bySource.find((r) => r.key === "direct")?.visitors, 1);
  // An account whose visit was not counted is "Not known", not Direct.
  assert.deepEqual(f.bySource.find((r) => r.key === "not-known") && [f.bySource.find((r) => r.key === "not-known")!.signedUp, f.bySource.find((r) => r.key === "not-known")!.label], [1, "Not known"]);
  // By campaign: the ad's campaign apart from the same source's other links.
  const decks = f.byCampaign.find((r) => r.campaign === "Decks Nov")!;
  assert.deepEqual([decks.label, decks.visitors, decks.signedUp], ["Facebook", 3, 1]);
  assert.equal(f.byCampaign.find((r) => r.key === "google|")?.campaign, null);
  // The share of the step before, and "—" where there was none.
  assert.equal(stepShare(fb, "reachedSignUp"), "67%");
  assert.equal(stepShare(fb, "visitors"), null);
  // None across the line from visits to accounts; "—" where the step before is 0.
  assert.equal(stepShare(fb, "signedUp"), null);
  assert.equal(stepShare(f.bySource.find((r) => r.key === "not-known")!, "firstAnalysis"), "0%");
  assert.equal(stepShare(f.bySource.find((r) => r.key === "direct")!, "firstAnalysis"), "—");
});

test("the sign-ups table: where each came from, what they did, sortable both ways", () => {
  const { people } = sample();
  assert.deepEqual(
    people.map((p) => [p.id, p.cameFrom, p.sourceState]),
    [
      ["u1", "Facebook · “Decks Nov” · ad", "known"],
      ["u2", "Google", "known"],
      ["u3", null, "not-yet"],
    ],
  );
  assert.deepEqual(sortRows(people, "signedUp", "desc").map((p) => p.id), ["u3", "u2", "u1"]);
  assert.deepEqual(sortRows(people, "analyses", "desc").map((p) => p.id), ["u1", "u2", "u3"]);
  // An empty cell goes last whichever way.
  assert.deepEqual(sortRows(people, "firstAnalysis", "asc").map((p) => p.id), ["u1", "u2", "u3"]);
  assert.deepEqual(sortRows(people, "firstAnalysis", "desc").map((p) => p.id), ["u2", "u1", "u3"]);
  assert.deepEqual(sortRows(people, "source", "asc").map((p) => p.id), ["u1", "u2", "u3"]);
  assert.deepEqual(sortRows(people, "plan", "desc").map((p) => p.id)[0], "u1");
  assert.equal(people[0].lastSeen?.getTime(), at(40).getTime());
  // Anything else asked for is the newest sign-ups first.
  assert.deepEqual([sortOf("drop table"), sortOf(undefined), dirOf("x"), dirOf("asc")], ["signedUp", "signedUp", "desc", "asc"]);
});

test("an account made before keeping began: its source is worked out now and said as a guess", () => {
  const [p] = signupRows([person("u9", 0)], new Map([["u9", { fact: fact("bing", "Bing", null, false), kept: false }]]), new Map());
  assert.deepEqual([p.cameFrom, p.sourceState], ["Probably from Bing", "probable"]);
  const [q] = signupRows([person("u8", 0)], new Map([["u8", { fact: { ...fact("x", "x", null, false), how: "unknown" as const, label: null }, kept: false }]]), new Map());
  assert.deepEqual([q.cameFrom, q.sourceState], [null, "unknown"]);
});
