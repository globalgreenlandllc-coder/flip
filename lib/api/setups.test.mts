import { test } from "node:test";
import assert from "node:assert/strict";
import { createSetupsHandlers } from "./setups.ts";
import { setupsOf, type SetupsStore } from "../finder/setups-store.ts";

const ONE = { name: "Low budget", price: [150_000, 400_000], targetProfit: 50_000, repair: "light", propertyType: "Single Family" };
const DOC = { zips: ["98000"], active: 2, setups: [ONE, { ...ONE, name: "Middle" }, { ...ONE, name: "High", repair: "heavy" }] };

function rig(user: string | null = "ann", broken = false) {
  const rows = new Map<string, string>();
  const store: SetupsStore = {
    read: async (id) => {
      if (broken) throw new Error("the database is away");
      return rows.get(id) ?? null;
    },
    write: async (id, data) => {
      if (broken) throw new Error("the database is away");
      rows.set(id, data);
    },
  };
  const put = async (body: unknown) => {
    const res = await createSetupsHandlers({ userId: async () => user, store }).PUT(new Request("http://flip.test/api", { method: "PUT", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
  return { rows, store, put };
}

test("setups api: a signed-out caller gets 401 and nothing is kept", async () => {
  const r = rig(null);
  assert.deepEqual([(await r.put(DOC)).status, r.rows.size], [401, 0]);
});

test("setups api: the three setups are kept for the session's person and read back as they were sent", async () => {
  const r = rig("ann");
  assert.deepEqual(await r.put(DOC), { status: 200, body: { saved: true } });
  // Whose they are is the session's person: an id in the body is nothing.
  assert.deepEqual(await r.put({ ...DOC, userId: "bob" }), { status: 200, body: { saved: true } });
  assert.deepEqual([...r.rows.keys()], ["ann"]);
  const back = await setupsOf("ann", 60_000, r.store);
  assert.deepEqual([back.saved, back.setups.zips, back.setups.active, back.setups.setups.map((s) => s.name), back.setups.setups[2].repair], [true, ["98000"], 2, ["Low budget", "Middle", "High"], "heavy"]);
  // Another person has the starting ones, on their own target.
  const other = await setupsOf("bob", 75_000, r.store);
  assert.deepEqual([other.saved, other.setups.setups.map((s) => s.name), other.setups.setups[0].targetProfit], [false, ["Setup 1", "Setup 2", "Setup 3"], 75_000]);
});

test("setups api: what cannot be read is refused in words and keeps nothing; a database that is away says so, and reading falls back to the starting setups", async () => {
  const r = rig("ann");
  assert.deepEqual(await r.put("{nope"), { status: 400, body: { error: "Body must be JSON." } });
  assert.deepEqual(await r.put({ ...DOC, setups: [ONE] }), { status: 400, body: { error: "There are 3 setups." } });
  assert.deepEqual(await r.put({ ...DOC, setups: [ONE, { ...ONE, targetProfit: 1 }, ONE] }), { status: 400, body: { error: "Low budget: the profit you want must be at least $1,000." } });
  assert.deepEqual(await r.put({ ...DOC, pad: "x".repeat(5_000) }), { status: 400, body: { error: "The setups could not be read." } });
  assert.equal(r.rows.size, 0);
  const away = rig("ann", true);
  assert.deepEqual(await away.put(DOC), { status: 500, body: { error: "Your setups could not be saved on our side. Try again in a minute." } });
  const fallback = await setupsOf("ann", 60_000, away.store);
  assert.deepEqual([fallback.saved, fallback.setups.setups.length], [false, 3]);
  assert.deepEqual((await setupsOf(null, 60_000, away.store)).saved, false);
});
