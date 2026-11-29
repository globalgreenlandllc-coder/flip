import { test } from "node:test";
import assert from "node:assert/strict";
import { rememberedAdminIds } from "./admin-ids.ts";
import { isAdminId } from "./who.ts";

/** A sign-in service that answers when told to, and counts how often it was asked. */
function service() {
  const s: { asked: number; answer: (ids: Set<string>) => void; fail: (err: Error) => void } = { asked: 0, answer: () => {}, fail: () => {} };
  const read = () =>
    new Promise<Set<string>>((resolve, reject) => {
      s.asked++;
      s.answer = resolve;
      s.fail = reject;
    });
  return { s, read };
}
async function quiet<T>(run: () => Promise<T>): Promise<{ value: T; said: number }> {
  const error = console.error;
  let said = 0;
  console.error = () => void said++;
  try {
    return { value: await run(), said };
  } finally {
    console.error = error;
  }
}

test("twenty requests at the same moment are one asking of the sign-in service, and its answer is kept ten minutes", async () => {
  const { s, read } = service();
  const clock = { now: 1_000_000 };
  const ids = rememberedAdminIds(read, { now: () => clock.now });
  const all = Array.from({ length: 20 }, (_, i) => isAdminId(i % 2 ? "user_boss" : "user_ann", ids));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(s.asked, 1);
  s.answer(new Set(["user_boss"]));
  assert.deepEqual(await Promise.all(all), Array.from({ length: 20 }, (_, i) => i % 2 === 1));
  // Kept: nine minutes on nobody is asked, and the answer is the same.
  clock.now += 9 * 60_000;
  assert.equal(await isAdminId("user_boss", ids), true);
  assert.equal(s.asked, 1);
  // Past ten minutes it is asked again, once.
  clock.now += 2 * 60_000;
  const again = [isAdminId("user_boss", ids), isAdminId("user_boss", ids)];
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(s.asked, 2);
  s.answer(new Set());
  assert.deepEqual(await Promise.all(again), [false, false]);
});

test("a sign-in service that never answers holds nobody up: three seconds at most (here 40 ms), then nobody is an admin for a minute", async () => {
  const { s, read } = service();
  const clock = { now: 1_000_000 };
  const ids = rememberedAdminIds(read, { now: () => clock.now, timeoutMs: 40 });
  const began = performance.now();
  const { value, said } = await quiet(() => Promise.all(Array.from({ length: 20 }, () => isAdminId("user_boss", ids))));
  const took = performance.now() - began;
  assert.deepEqual(value, Array(20).fill(false));
  assert.ok(took >= 30 && took < 1_000, `took ${Math.round(took)} ms`);
  assert.equal(s.asked, 1, "one asking for the twenty");
  assert.equal(said, 1, "said once, with the kind of failure and nothing of what was asked");
  // For the next minute nobody waits at all, and the service is left alone.
  const next = performance.now();
  assert.equal(await isAdminId("user_boss", ids), false);
  assert.ok(performance.now() - next < 20);
  assert.equal(s.asked, 1);
  // What the service says after it was given up on is not used.
  s.answer(new Set(["user_boss"]));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(await isAdminId("user_boss", ids), false);
  // A minute on it is asked again, and an answer in time counts.
  clock.now += 61_000;
  const later = isAdminId("user_boss", ids);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(s.asked, 2);
  s.answer(new Set(["user_boss"]));
  assert.equal(await later, true);
});

test("a sign-in service that fails, or an asking that throws at once, is the same: nobody is an admin for a minute", async () => {
  const { s, read } = service();
  const clock = { now: 1_000_000 };
  const ids = rememberedAdminIds(read, { now: () => clock.now });
  const first = quiet(() => isAdminId("user_boss", ids));
  await new Promise((r) => setTimeout(r, 5));
  s.fail(new Error("503 from the sign-in service"));
  assert.deepEqual(await first, { value: false, said: 1 });
  assert.equal(await isAdminId("user_boss", ids), false);
  assert.equal(s.asked, 1);

  let threw = 0;
  const throws = rememberedAdminIds(() => {
    threw++;
    throw new Error("no sign-in service set up");
  });
  assert.deepEqual(await quiet(() => isAdminId("user_boss", throws)), { value: false, said: 1 });
  assert.equal(threw, 1);
});
