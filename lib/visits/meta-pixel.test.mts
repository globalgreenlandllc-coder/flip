import { test } from "node:test";
import assert from "node:assert/strict";
import { JUST_MADE_MS, justMade } from "./meta-pixel";

test("a sign-up is an account made in the last few minutes, not an old one signing in", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  assert.equal(justMade(new Date(now - 30_000), now), true);
  assert.equal(justMade(new Date(now - JUST_MADE_MS), now), true);
  assert.equal(justMade(new Date(now - JUST_MADE_MS - 1), now), false);
  assert.equal(justMade(new Date(now - 86_400_000), now), false);
  assert.equal(justMade(new Date(now + 60_000), now), true, "a clock a minute fast");
  assert.equal(justMade(null, now), false);
  assert.equal(justMade(undefined, now), false);
});
