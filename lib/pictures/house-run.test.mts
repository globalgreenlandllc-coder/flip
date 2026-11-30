import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import jpeg from "jpeg-js";
import { HOUSE_RUN_AT_ONCE, createHouseRun, houseList, runSummary, type HouseRoom, type HouseRunState, type JobResult, type RunRoom } from "./house-run.ts";
import { createPictureHandler, type PictureDeps } from "../api/pictures.ts";
import { folderStorage } from "./storage.ts";
import type { DrawResult } from "./openai.ts";
import { DEFAULT_PICTURE_LIMITS, MemoryPictureStore, type PictureAllowance } from "../usage/pictures.ts";

const room = (n: number, over: Partial<HouseRoom> = {}): HouseRoom => ({ id: `room-${n}`, label: `Room ${n}`, level: "Cosmetic", hasPhoto: true, drawn: false, ...over });
const rooms = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `room-${i + 1}`, label: `Room ${i + 1}` }));
const tick = (ms = 1) => new Promise((r) => setTimeout(r, ms));

/** A draw that takes a moment, counts what is asked of it and how many are in the air at once. */
function slowDraw(answer: (id: string) => JobResult = () => ({ ok: true })) {
  const asked: string[] = [];
  let inAir = 0;
  let most = 0;
  const draw = async (r: { id: string }) => {
    asked.push(r.id);
    inAir++;
    most = Math.max(most, inAir);
    await tick(3);
    inAir--;
    return answer(r.id);
  };
  return { draw, asked, most: () => most };
}

async function whenDone(state: () => HouseRunState) {
  for (let i = 0; i < 2000 && state().running; i++) await tick(1);
  assert.equal(state().running, false, "the run ends");
}

test("house list: what a run would draw and what it would not, with why, before anything is spent", () => {
  const list = houseList(
    [room(1), room(2, { level: null }), room(3, { drawn: true }), room(4, { hasPhoto: false }), room(5), room(6)],
    2,
  );
  assert.deepEqual(list.draw.map((r) => r.id), ["room-1", "room-5"]);
  assert.deepEqual(list.skip.map((s) => `${s.room.id}:${s.why}`), ["room-2:no-work", "room-3:drawn", "room-4:no-photo", "room-6:month"]);
  assert.equal(list.uses, 2);
  assert.equal(list.left, 2);
  // The month's count not known: every room that can be drawn is listed (the server turns away what does not fit).
  assert.equal(houseList([room(1), room(2), room(3)], null).uses, 3);
  // Nothing left this month: nothing is listed to draw.
  assert.equal(houseList([room(1), room(2)], 0).uses, 0);
});

test("house list: a room being drawn now, a photo the service refused, and two rooms that are one picture are not asked for (again)", () => {
  const list = houseList(
    [
      room(1, { drawing: true }),
      room(2, { blocked: "refused" }),
      room(3, { blocked: "photo" }),
      room(4, { picture: "upload:0|renovate|flooring:replace,paint:refresh" }),
      room(5, { picture: "upload:0|renovate|flooring:replace,paint:refresh" }),
      room(6, { picture: "upload:1|renovate|flooring:replace,paint:refresh" }),
      room(7, { blocked: "refused", drawn: true }),
    ],
    10,
  );
  assert.deepEqual(list.draw.map((r) => r.id), ["room-4", "room-6"], "one picture for the two rooms on one photo; another photo is another picture");
  assert.deepEqual(list.skip.map((s) => `${s.room.id}:${s.why}${s.as ? `:${s.as}` : ""}`), ["room-1:drawing", "room-2:refused", "room-3:photo", "room-5:same:Room 4", "room-7:drawn"]);
  assert.equal(list.uses, 2);
  // A twin of a room the month has no picture left for is left out for the month, like it.
  const tight = houseList([room(1), room(2, { picture: "p" }), room(3, { picture: "p" })], 1);
  assert.deepEqual(tight.skip.map((s) => `${s.room.id}:${s.why}`), ["room-2:month", "room-3:month"]);
});

test("house list: a room whose last answer was lost is looked for, not drawn, and uses none of the month", () => {
  const list = houseList([room(1), room(2, { lost: true }), room(3, { lost: true, drawn: true }), room(4, { lost: true, drawing: true }), room(5)], 1);
  assert.deepEqual(list.look.map((r) => r.id), ["room-2"], "drawn since, or being drawn now: nothing to look for");
  assert.deepEqual(list.draw.map((r) => r.id), ["room-1"]);
  assert.equal(list.uses, 1, "looking costs nothing");
  assert.deepEqual(list.skip.map((s) => `${s.room.id}:${s.why}`), ["room-3:drawn", "room-4:drawing", "room-5:month"]);
  assert.deepEqual(houseList([room(1, { lost: true })], 0).look.map((r) => r.id), ["room-1"], "with none left, a lost picture is still looked for");
});

test("house run: the pictures only looked for go first, are never drawn, use none of the month, and one not found does not stop the run", async () => {
  const asked: RunRoom[] = [];
  const run = createHouseRun({
    draw: async (r) => {
      asked.push(r);
      await tick(2);
      if (r.id === "lost-1") return { ok: true };
      if (r.id === "lost-2") return { ok: false, message: "It was not there: the earlier try was not drawn.", goOn: true };
      return { ok: true };
    },
  });
  assert.equal(run.start([{ id: "room-1", label: "Room 1" }, { id: "lost-1", label: "Lost 1", look: true }, { id: "room-2", label: "Room 2" }, { id: "lost-2", label: "Lost 2", look: true }], 1), true);
  await whenDone(run.state);
  assert.deepEqual(asked.map((r) => `${r.id}${r.look ? ":look" : ""}`), ["lost-1:look", "lost-2:look", "room-1"], "looked for first; then one drawn, the month's one");
  const s = run.state();
  assert.deepEqual(s.jobs.map((j) => `${j.id}:${j.state}`), ["lost-1:done", "lost-2:failed", "room-1:done", "room-2:not-started"]);
  assert.equal(s.stopped, null, "a picture looked for and not there is not a failure of the run");
  assert.deepEqual(runSummary(s), { drawn: 1, of: 2, found: 1, looked: 2, notDrawn: s.jobs.filter((j) => j.id === "lost-2" || j.id === "room-2") });
  // With none of the month left, the run still looks.
  const looking: string[] = [];
  const only = createHouseRun({ draw: async (r) => { looking.push(r.id); return { ok: true }; } });
  assert.equal(only.start([{ id: "lost", label: "Lost", look: true }, { id: "room", label: "Room" }], 0), true);
  await whenDone(only.state);
  assert.deepEqual(looking, ["lost"]);
});

test("house run: nothing is drawn until every picture only looked for is done, even with a slot free beside a slow look", async () => {
  const events: string[] = [];
  const run = createHouseRun({
    draw: async (r) => {
      events.push(`start ${r.id}`);
      // The lost picture is still on its way: its look waits for it, a long while.
      await tick(r.look ? 25 : 2);
      events.push(`end ${r.id}`);
      return { ok: true };
    },
  });
  assert.equal(run.start([{ id: "lost", label: "Lost", look: true }, { id: "room-1", label: "Room 1" }, { id: "room-2", label: "Room 2" }], 10), true);
  await tick(5);
  assert.deepEqual(events, ["start lost"], "the second slot stays free while the look runs: a draw in the air would be counted as being drawn, or finish unseen");
  await whenDone(run.state);
  assert.deepEqual(events.slice(0, 2), ["start lost", "end lost"]);
  assert.deepEqual(events.slice(2).filter((e) => e.startsWith("start")), ["start room-1", "start room-2"], "then the draws, two at a time");
  assert.ok(run.state().jobs.every((j) => j.state === "done"));
});

test("house run: one after another, never more than two at a time, in the list's order", async () => {
  const d = slowDraw();
  const seen: HouseRunState[] = [];
  const run = createHouseRun({ draw: d.draw, onChange: (s) => seen.push(s) });
  assert.equal(run.start(rooms(7), 10), true);
  await whenDone(run.state);
  assert.deepEqual(d.asked, rooms(7).map((r) => r.id));
  assert.ok(d.most() <= HOUSE_RUN_AT_ONCE && d.most() === 2, `at most two at a time (${d.most()})`);
  assert.ok(seen.every((s) => s.jobs.filter((j) => j.state === "drawing").length <= 2), "the screen never sees more than two being drawn");
  assert.ok(run.state().jobs.every((j) => j.state === "done"));
  assert.equal(run.state().stopped, null);
  assert.deepEqual(runSummary(run.state()), { drawn: 7, of: 7, found: 0, looked: 0, notDrawn: [] });
  // Asking for more at once than two is held to two.
  const wide = slowDraw();
  const greedy = createHouseRun({ draw: wide.draw, atOnce: 9 });
  greedy.start(rooms(6), null);
  await whenDone(greedy.state);
  assert.equal(wide.most(), 2);
});

test("house run: it never asks for more pictures than the month had left", async () => {
  for (const left of [0, 1, 3, 4]) {
    const d = slowDraw();
    const run = createHouseRun({ draw: d.draw });
    const started = run.start(rooms(6), left);
    assert.equal(started, left > 0);
    await whenDone(run.state);
    assert.equal(d.asked.length, Math.min(6, left), `${left} left: ${d.asked.length} asked for`);
    const s = run.state();
    assert.equal(s.jobs.filter((j) => j.state === "done").length, Math.min(6, left));
    assert.ok(s.jobs.slice(left).every((j) => j.state === "not-started" && /used up/.test(j.note ?? "")), "the rooms past the month's last picture say so");
  }
});

test("house run: a second click while one is running does nothing; two lists never run at once", async () => {
  const d = slowDraw();
  const run = createHouseRun({ draw: d.draw });
  assert.equal(run.start(rooms(5), 10), true);
  assert.equal(run.start(rooms(5), 10), false, "a second start is turned away");
  assert.equal(run.start([{ id: "other", label: "Other" }], 10), false, "…so is another list");
  await tick(4);
  assert.equal(run.start(rooms(5), 10), false, "…also part-way through");
  await whenDone(run.state);
  assert.deepEqual(d.asked, rooms(5).map((r) => r.id), "each room was asked for once");
  assert.equal(d.most(), 2);
  // An empty list starts nothing.
  assert.equal(run.start([], 10), false);
  // Once it has ended, a new run may start.
  assert.equal(run.start(rooms(1), 10), true);
  await whenDone(run.state);
  assert.equal(d.asked.length, 6);
});

test("house run: it stops cleanly at the first picture that is not drawn, and says what was and was not drawn", async () => {
  const d = slowDraw((id) => (id === "room-3" ? { ok: false, message: "The picture service is busy or down right now. Nothing was counted; try again in a few minutes." } : { ok: true }));
  const run = createHouseRun({ draw: d.draw });
  run.start(rooms(8), 10);
  await whenDone(run.state);
  const s = run.state();
  assert.equal(s.stopped, "failed");
  // Room 4 was already being drawn beside room 3 and finishes; nothing after it is started.
  assert.deepEqual(d.asked, ["room-1", "room-2", "room-3", "room-4"]);
  assert.deepEqual(s.jobs.map((j) => j.state), ["done", "done", "failed", "done", "not-started", "not-started", "not-started", "not-started"]);
  assert.match(s.jobs[2].note ?? "", /Nothing was counted/);
  const sum = runSummary(s);
  assert.equal(sum.drawn, 3);
  assert.equal(sum.of, 8);
  assert.deepEqual(sum.notDrawn.map((j) => j.id), ["room-3", "room-5", "room-6", "room-7", "room-8"]);
  // A draw that throws is a picture not drawn, not a run left hanging.
  const broken = createHouseRun({ draw: async () => { throw new Error("offline"); } });
  broken.start(rooms(3), 10);
  await whenDone(broken.state);
  assert.deepEqual(broken.state().jobs.map((j) => j.state), ["failed", "failed", "not-started"]);
});

test("house run: stopped by the person, the pictures being drawn finish and nothing new starts", async () => {
  const d = slowDraw();
  const run = createHouseRun({ draw: d.draw });
  run.start(rooms(6), 10);
  await tick(1);
  run.stop();
  await whenDone(run.state);
  assert.equal(run.state().stopped, "by-person");
  assert.equal(d.asked.length, 2);
  assert.deepEqual(run.state().jobs.map((j) => j.state), ["done", "done", "not-started", "not-started", "not-started", "not-started"]);
  run.stop(); // after the end: nothing to stop, nothing thrown
});

test("house run: the page left mid-run (stop from outside) — nothing more is asked, even after the two in the air land", async () => {
  const landed: string[] = [];
  let release: (() => void)[] = [];
  const asked: string[] = [];
  const run = createHouseRun({
    draw: (r) => {
      asked.push(r.id);
      return new Promise<JobResult>((resolve) => release.push(() => { landed.push(r.id); resolve({ ok: true }); }));
    },
  });
  run.start(rooms(6), 6);
  await tick(2);
  assert.deepEqual(asked, ["room-1", "room-2"]);
  // The room views are gone: their unmount calls stop(). The two requests already sent still come back later.
  run.stop();
  run.stop();
  const inAir = release;
  release = [];
  inAir[0]();
  await tick(5);
  assert.deepEqual(asked, ["room-1", "room-2"], "the first landing starts nothing");
  inAir[1]();
  await whenDone(run.state);
  await tick(10);
  assert.deepEqual(asked, ["room-1", "room-2"], "four rooms were never asked for");
  assert.deepEqual(landed, ["room-1", "room-2"]);
  assert.equal(run.state().stopped, "by-person");
  assert.deepEqual(run.state().jobs.slice(2).map((j) => j.state), ["not-started", "not-started", "not-started", "not-started"]);
});

// The run against the real picture handler and its counting (a list in place of the table, a stand-in service): the
// month's allowance holds whatever the screen believed was left.
const photo = Buffer.from(jpeg.encode({ data: new Uint8Array(320 * 240 * 4).fill(110), width: 320, height: 240 }, 90).data).toString("base64");
const drawnJpeg = new Uint8Array(jpeg.encode({ data: new Uint8Array(512 * 384 * 4).fill(160), width: 512, height: 384 }, 90).data);

function server() {
  const usage = new MemoryPictureStore();
  let serviceCalls = 0;
  const deps: PictureDeps = {
    userId: async () => "user_a",
    now: () => new Date("2026-11-30T18:00:00Z"),
    storage: () => folderStorage(mkdtempSync(path.join(tmpdir(), "house-run-"))),
    settings: () => ({ key: "k", baseUrl: "http://stand.invalid/v1", model: "gpt-image-2.6-flare" }),
    usage,
    limits: () => DEFAULT_PICTURE_LIMITS,
    draw: async (): Promise<DrawResult> => {
      serviceCalls++;
      await tick(2);
      return { ok: true, jpeg: drawnJpeg, inputTokens: 1, outputTokens: 1, ms: 2 };
    },
    pausedUntil: async () => null,
    pause: async () => {},
    attachToDeal: async () => true,
    cleanup: async () => {},
    later: () => {},
  };
  const handler = createPictureHandler(deps);
  const draw = async (r: { label: string }): Promise<JobResult> => {
    const res = await handler(new Request("http://x/api/v1/pictures", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ roomKind: "kitchen", roomLabel: r.label, mode: "renovate", lines: [{ key: "kitchen", work: "refresh" }], photo }) }));
    const body = (await res.json()) as { error?: string; allowance?: PictureAllowance };
    return res.ok ? { ok: true } : { ok: false, message: body.error ?? "not drawn" };
  };
  const paid = () => usage.runs.filter((r) => r.kind === "picture" && r.outcome.status === "ok").length;
  return { draw, paid, calls: () => serviceCalls };
}

test("house run on the real counting: twelve rooms and ten pictures left draw exactly ten", async () => {
  const s = server();
  const run = createHouseRun({ draw: s.draw });
  run.start(rooms(12), DEFAULT_PICTURE_LIMITS.monthlyPictures);
  await whenDone(run.state);
  assert.equal(s.paid(), 10);
  assert.equal(s.calls(), 10, "the picture service was asked ten times, not twelve");
  assert.deepEqual(run.state().jobs.slice(10).map((j) => j.state), ["not-started", "not-started"]);
});

test("house run on the real counting: the month's count not known, the server turns the run away at the allowance and the run stops", async () => {
  const s = server();
  const run = createHouseRun({ draw: s.draw });
  run.start(rooms(14), null);
  await whenDone(run.state);
  assert.ok(s.paid() <= DEFAULT_PICTURE_LIMITS.monthlyPictures, `never more than the month's ten (${s.paid()})`);
  assert.equal(s.calls(), s.paid(), "nothing was asked of the picture service for a picture turned away");
  assert.equal(run.state().stopped, "failed");
  const failed = run.state().jobs.filter((j) => j.state === "failed");
  assert.ok(failed.length >= 1 && failed.every((j) => /used all 10 renovation pictures for this month/.test(j.note ?? "")), "the room it stopped at says the month is used up");
  assert.ok(run.state().jobs.filter((j) => j.state === "not-started").length >= 2, "the rooms after it were not started");
  // Two runs side by side (two tabs, say) still cannot take the month past ten.
  const two = server();
  const a = createHouseRun({ draw: two.draw });
  const b = createHouseRun({ draw: two.draw });
  a.start(rooms(8), 10);
  b.start(rooms(8), 10);
  await whenDone(a.state);
  await whenDone(b.state);
  assert.ok(two.paid() <= 10, `two runs at once: ${two.paid()} paid`);
  assert.equal(two.calls(), two.paid());
});
