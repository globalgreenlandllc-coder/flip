import { test } from "node:test";
import assert from "node:assert/strict";
import { changePayload, columnsDiffer, type DealColumnsChange, type PayloadStore } from "./deal-payload.ts";

const tick = () => new Promise((r) => setTimeout(r, 0));

/** A deal's payload as one variable, read and swapped with a pause between, as a database is. */
function memory(start: string | null) {
  let text = start;
  let swaps = 0;
  const store: PayloadStore = {
    read: async () => {
      await tick();
      return text;
    },
    swap: async (was, next) => {
      await tick();
      swaps++;
      if (text !== was) return false;
      text = next;
      return true;
    },
  };
  return { store, text: () => text, swaps: () => swaps };
}

const addPicture = (id: string) => (was: string) => {
  const payload = JSON.parse(was) as { pictures?: string[]; scenario?: string };
  return { ok: true as const, next: JSON.stringify({ ...payload, pictures: [...(payload.pictures ?? []), id] }) };
};

test("payload: two pictures added at once are both kept (the old read-then-write lost one)", async () => {
  const deal = memory(JSON.stringify({ report: 1 }));
  const results = await Promise.all([changePayload(deal.store, addPicture("a")), changePayload(deal.store, addPicture("b"))]);
  assert.deepEqual(results.map((r) => r.result), ["changed", "changed"]);
  assert.deepEqual([...JSON.parse(deal.text()!).pictures].sort(), ["a", "b"]);
  assert.ok(deal.swaps() >= 3, "one of the two found the payload changed and made its change again");
});

test("payload: ten at once, and a scenario saved in the middle of them, lose nothing", async () => {
  const deal = memory(JSON.stringify({ report: 1 }));
  const setScenario = (was: string) => ({ ok: true as const, next: JSON.stringify({ ...JSON.parse(was), scenario: "mine" }) });
  const ids = Array.from({ length: 10 }, (_, i) => `p${i}`);
  const results = await Promise.all([...ids.slice(0, 5).map((id) => changePayload(deal.store, addPicture(id), 40)), changePayload(deal.store, setScenario, 40), ...ids.slice(5).map((id) => changePayload(deal.store, addPicture(id), 40))]);
  assert.ok(results.every((r) => r.result === "changed"));
  const end = JSON.parse(deal.text()!) as { pictures: string[]; scenario: string };
  assert.deepEqual([...end.pictures].sort(), [...ids].sort());
  assert.equal(end.scenario, "mine");
});

test("payload: a deal that is not there, a change that says no, and a payload that never holds still", async () => {
  assert.deepEqual(await changePayload(memory(null).store, addPicture("a")), { result: "missing" });
  const deal = memory("{}");
  assert.deepEqual(await changePayload(deal.store, () => ({ ok: false, why: "too large" })), { result: "refused", why: "too large" });
  assert.equal(deal.text(), "{}", "nothing was written");
  assert.equal(deal.swaps(), 0);
  // A change that changes nothing writes nothing.
  assert.deepEqual(await changePayload(deal.store, (was) => ({ ok: true, next: was })), { result: "changed" });
  assert.equal(deal.swaps(), 0);
  // Somebody else rewrites it between every read and write: it gives up, and never writes over them.
  let n = 0;
  const restless: PayloadStore = { read: async () => `{"n":${++n}}`, swap: async () => false };
  assert.deepEqual(await changePayload(restless, addPicture("a"), 5), { result: "busy" });
  assert.equal(n, 5);
});

test("payload: the same text with columns an older engine worked out is written, so the card comes up to date; with the columns as they are, nothing is written", async () => {
  // A deal row: its payload, and the card's columns written with it (as saveOwnResale writes them).
  const row = { payload: JSON.stringify({ noSales: {}, ownResale: 560_000 }), columns: { verdict: "WORKS", arv: 560_000, maxOffer: 296_000, profit: 48_000 } as DealColumnsChange };
  let held: DealColumnsChange | null = null;
  let worked: DealColumnsChange | null = null;
  let writes = 0;
  const store: PayloadStore = {
    read: async () => {
      await tick();
      held = { ...row.columns };
      return row.payload;
    },
    columnsStale: () => columnsDiffer(worked, held),
    swap: async (was, next) => {
      await tick();
      if (row.payload !== was) return false;
      writes++;
      row.payload = next;
      if (worked) row.columns = { ...worked };
      return true;
    },
  };
  // The person enters the same resale value again: the payload's text does not change, but today's engine works the
  // deal out to other columns than the older one did.
  const sameValue = (text: string) => {
    worked = { verdict: "WORKS", arv: 560_000, maxOffer: 301_500, profit: 52_250 };
    return { ok: true as const, next: text };
  };
  assert.equal((await changePayload(store, sameValue)).result, "changed");
  assert.equal(writes, 1, "the same payload with stale columns is written");
  assert.deepEqual(row.columns, { verdict: "WORKS", arv: 560_000, maxOffer: 301_500, profit: 52_250 }, "…and the card's columns are today's");
  assert.equal((await changePayload(store, sameValue)).result, "changed");
  assert.equal(writes, 1, "the same payload with the columns as they are: no write needed");
  // A store that writes no columns (a picture added, a scenario saved) never writes the same text.
  const plain = memory(JSON.stringify({ report: 1 }));
  assert.equal((await changePayload(plain.store, (text) => ({ ok: true, next: text }))).result, "changed");
  assert.equal(plain.swaps(), 0);
  assert.deepEqual([columnsDiffer(null, null), columnsDiffer({ verdict: "PASS", arv: 1, maxOffer: 1, profit: -1 }, null)], [false, true], "no columns to write: never stale; nothing held: stale");
});
