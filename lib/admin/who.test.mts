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

test("the sold-price lookups: everyone has a share in the customers' pool; the admins test with a pool of their own (300)", async () => {
  const env = { RENTCAST_API_KEY: "a-key-for-the-test" };
  const admins = async () => new Set(["user_boss", "user_cto"]);
  const ann = await rentcastFor("user_ann", admins, env);
  // Everyone else: the 40 and the share of 30, in the customers' pool.
  assert.deepEqual(ann?.budget, { ...DEFAULT_DATA_BUDGET, pool: { name: "customers", admins: ["user_boss", "user_cto"] } });
  const boss = await rentcastFor("user_boss", admins, env);
  // An admin: the admins' 300, no share of their own, only the admins' lookups counted.
  assert.deepEqual(boss?.budget, { requests: 300, perPerson: 300, windowDays: 31, pool: { name: "admins", admins: ["user_boss", "user_cto"] } });
  assert.equal(boss?.key, ann?.key);
  // A script (nobody) is counted with everyone else; a pool set on the project.
  assert.deepEqual((await rentcastFor(null, admins, env))?.budget, { ...DEFAULT_DATA_BUDGET, pool: { name: "customers", admins: ["user_boss", "user_cto"] } });
  assert.equal((await rentcastFor("user_boss", admins, { ...env, FLIP_RENTCAST_ADMIN_REQUESTS: "1000" }))?.budget.requests, 1000);
  // The admins' pool set to 0: an admin's lookups go into the customers' pool, bounded by its whole budget only.
  const off = { ...env, FLIP_RENTCAST_ADMIN_REQUESTS: "0", FLIP_RENTCAST_REQUESTS: "900", FLIP_RENTCAST_PER_PERSON: "50" };
  assert.deepEqual((await rentcastFor("user_boss", admins, off))?.budget, { requests: 900, perPerson: 900, windowDays: 31, pool: { name: "customers", admins: ["user_boss", "user_cto"] } });
  assert.deepEqual((await rentcastFor("user_ann", admins, off))?.budget, { requests: 900, perPerson: 50, windowDays: 31, pool: { name: "customers", admins: ["user_boss", "user_cto"] } });
  // The admins cannot be read just now: the last list read decides the pool (an admin's testing stays in theirs) …
  assert.deepEqual((await rentcastFor("user_boss", async () => null, env, admins))?.budget, { requests: 300, perPerson: 300, windowDays: 31, pool: { name: "admins", admins: ["user_boss", "user_cto"] } });
  assert.deepEqual((await rentcastFor("user_ann", async () => { throw new Error("down"); }, env, admins))?.budget, { ...DEFAULT_DATA_BUDGET, pool: { name: "customers", admins: ["user_boss", "user_cto"] } });
  // … and with no list read yet, nobody is one: the person goes into the customers' pool.
  const none = async () => null;
  assert.deepEqual((await rentcastFor("user_boss", async () => null, env, none))?.budget, { ...DEFAULT_DATA_BUDGET, pool: { name: "customers", admins: [] } });
  assert.deepEqual((await rentcastFor("user_boss", async () => { throw new Error("down"); }, env, async () => { throw new Error("down"); }))?.budget, { ...DEFAULT_DATA_BUDGET, pool: { name: "customers", admins: [] } });
  // Not connected: nobody is asked who they are.
  let asked = 0;
  assert.equal(await rentcastFor("user_boss", async () => (asked++, new Set(["user_boss"])), {}), null);
  assert.equal(asked, 0);
});
