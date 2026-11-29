import { test } from "node:test";
import assert from "node:assert/strict";
import { isAdminId } from "./who.ts";
import { rentcastFor } from "../data/rentcast-for.ts";
import { DEFAULT_DATA_BUDGET } from "../data/budget.ts";

const admins = async () => new Set(["user_boss"]);

test("an account is an admin's only when the sign-in service says so", async () => {
  assert.equal(await isAdminId("user_boss", admins), true);
  assert.equal(await isAdminId("user_ann", admins), false);
  // Signed out, or no admins set on the project.
  assert.equal(await isAdminId(null, admins), false);
  assert.equal(await isAdminId(undefined, admins), false);
  assert.equal(await isAdminId("user_boss", async () => new Set()), false);
});

test("when the admins cannot be read, nobody is one: an admin is then treated as anyone else, never the other way round", async () => {
  // The sign-in service did not answer (lib/visits/keep.ts gives null), or the asking itself failed.
  assert.equal(await isAdminId("user_boss", async () => null), false);
  const said: unknown[][] = [];
  const error = console.error;
  console.error = (...a: unknown[]) => void said.push(a);
  try {
    assert.equal(
      await isAdminId("user_boss", async () => {
        throw new Error("sign-in service down");
      }),
      false,
    );
  } finally {
    console.error = error;
  }
  assert.equal(said.length, 1);
});

test("the sold-price lookups: everyone has a share, an admin is bounded by the whole budget only", async () => {
  const env = { RENTCAST_API_KEY: "a-key-for-the-test" };
  const isAdmin = async (userId: string | null) => userId === "user_boss";
  const ann = await rentcastFor("user_ann", isAdmin, env);
  assert.deepEqual(ann?.budget, DEFAULT_DATA_BUDGET);
  const boss = await rentcastFor("user_boss", isAdmin, env);
  assert.deepEqual(boss?.budget, { ...DEFAULT_DATA_BUDGET, perPerson: DEFAULT_DATA_BUDGET.requests });
  assert.equal(boss?.key, ann?.key);
  // A script (nobody) and a share set on the project.
  assert.deepEqual((await rentcastFor(null, isAdmin, env))?.budget, DEFAULT_DATA_BUDGET);
  assert.deepEqual((await rentcastFor("user_boss", isAdmin, { ...env, FLIP_RENTCAST_REQUESTS: "900", FLIP_RENTCAST_PER_PERSON: "50" }))?.budget, { requests: 900, perPerson: 900, windowDays: 31 });
  assert.deepEqual((await rentcastFor("user_ann", isAdmin, { ...env, FLIP_RENTCAST_REQUESTS: "900", FLIP_RENTCAST_PER_PERSON: "50" }))?.budget, { requests: 900, perPerson: 50, windowDays: 31 });
  // Not connected: nobody is asked who they are.
  let asked = 0;
  assert.equal(await rentcastFor("user_boss", async () => (asked++, true), {}), null);
  assert.equal(asked, 0);
});
