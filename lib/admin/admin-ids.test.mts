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
  // A minute on it is asked again, and an answer in time counts.
  clock.now += 61_000;
  const later = isAdminId("user_boss", ids);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(s.asked, 2);
  s.answer(new Set(["user_boss"]));
  assert.equal(await later, true);
});

test("a sign-in service that is only slow: nobody waits past the limit, and its late answer is kept for whoever asks next", async () => {
  const { s, read } = service();
  const clock = { now: 1_000_000 };
  const ids = rememberedAdminIds(read, { now: () => clock.now, timeoutMs: 40 });
  // The owner asks; the service takes longer than anyone waits. For now they are treated as anyone else.
  const first = await quiet(() => isAdminId("user_boss", ids));
  assert.deepEqual(first, { value: false, said: 1 });
  // Then the answer comes. It is kept, though nobody was waiting for it any more: the next request is an admin's,
  // at once, without asking again, and so is every request of the next ten minutes.
  s.answer(new Set(["user_boss"]));
  await new Promise((r) => setTimeout(r, 5));
  const began = performance.now();
  assert.equal(await isAdminId("user_boss", ids), true);
  assert.ok(performance.now() - began < 20);
  assert.equal(await isAdminId("user_ann", ids), false);
  clock.now += 9 * 60_000;
  assert.equal(await isAdminId("user_boss", ids), true);
  assert.equal(s.asked, 1);
  // A service as slow every time still leaves the owner an admin nearly all the time: only the request that finds
  // the answer over ten minutes old waits its three seconds and is treated as anyone's.
  clock.now += 2 * 60_000;
  const again = await quiet(() => isAdminId("user_boss", ids));
  assert.deepEqual([again.value, s.asked], [false, 2]);
  s.answer(new Set(["user_boss"]));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(await isAdminId("user_boss", ids), true);
  assert.equal(s.asked, 2);
});

test("a late failure changes nothing, and a late answer never replaces a newer one", async () => {
  const { s, read } = service();
  const clock = { now: 1_000_000 };
  const ids = rememberedAdminIds(read, { now: () => clock.now, timeoutMs: 40 });
  // Given up on, then it fails: still "could not be asked" for the minute, said once, not asked again.
  const first = await quiet(() => isAdminId("user_boss", ids));
  const failLate = s.fail;
  const { said } = await quiet(async () => {
    failLate(new Error("503, late"));
    await new Promise((r) => setTimeout(r, 5));
    return isAdminId("user_boss", ids);
  });
  assert.deepEqual([first.value, first.said, said, s.asked], [false, 1, 0, 1]);
  assert.equal(await isAdminId("user_boss", ids), false);

  // Two askings a minute apart: the first is given up on, the second answers (nobody is an admin any more). When
  // the first one's old answer finally comes, it does not put back what the newer one said.
  const two = service();
  const clock2 = { now: 1_000_000 };
  const ids2 = rememberedAdminIds(two.read, { now: () => clock2.now, timeoutMs: 40 });
  await quiet(() => isAdminId("user_boss", ids2));
  const answerFirst = two.s.answer;
  clock2.now += 61_000;
  const second = isAdminId("user_boss", ids2);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(two.s.asked, 2);
  two.s.answer(new Set());
  assert.equal(await second, false);
  answerFirst(new Set(["user_boss"]));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(await isAdminId("user_boss", ids2), false);
  assert.equal(two.s.asked, 2);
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

test("the last list read stays known through a minute of \"could not be asked\", for the lookups' pool only", async () => {
  const clock = { now: 0 };
  let fail = false;
  const ids = rememberedAdminIds(async () => {
    if (fail) throw new Error("down");
    return new Set(["user_boss"]);
  }, { now: () => clock.now });
  assert.equal(ids.lastKnown(), null, "nothing read yet");
  assert.deepEqual(await ids(), new Set(["user_boss"]));
  assert.deepEqual(ids.lastKnown(), new Set(["user_boss"]));
  // Eleven minutes on the service is down: the asking says "could not be asked", the last list stays known.
  clock.now = 11 * 60_000;
  fail = true;
  const error = console.error;
  console.error = () => {};
  try {
    assert.equal(await ids(), null);
  } finally {
    console.error = error;
  }
  assert.deepEqual(ids.lastKnown(), new Set(["user_boss"]));
});
