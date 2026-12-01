import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanPhotoSources, listingPhotoPath, markListingLinks, type PhotoSource } from "./listing-photo.ts";
import { photoUrlSigned, signPhotoUrl, verifiedPhotoSources, withSignatures } from "./listing-photo-sign.ts";
import { COVER_PHOTOS_PER_HOUR, createListingPhotoHandler, LISTING_PHOTOS_PER_HOUR, type ListingPhotoDeps } from "../api/listing-photo.ts";

const KEY = "a".repeat(64);
const URL1 = "https://photos.zillowstatic.com/fp/abc-uncropped_scaled_within_1536_1152.jpg";

test("listing photos: a signature is this person's for this address, and nobody else's or any other address'", () => {
  const sig = signPhotoUrl(KEY, "user_ann", URL1);
  assert.match(sig, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(photoUrlSigned(KEY, "user_ann", URL1, sig), true);
  // Another person, another address, another key: refused.
  assert.equal(photoUrlSigned(KEY, "user_bob", URL1, sig), false);
  assert.equal(photoUrlSigned(KEY, "user_ann", `${URL1}?x=1`, sig), false);
  assert.equal(photoUrlSigned(KEY, "user_ann", "http://169.254.169.254/latest/meta-data", sig), false);
  assert.equal(photoUrlSigned("b".repeat(64), "user_ann", URL1, sig), false);
  // A changed character, a shorter or longer one, or none: refused.
  const flipped = `${sig.slice(0, 31)}${sig[31] === "A" ? "B" : "A"}`;
  assert.equal(photoUrlSigned(KEY, "user_ann", URL1, flipped), false);
  assert.equal(photoUrlSigned(KEY, "user_ann", URL1, sig.slice(0, 31)), false);
  assert.equal(photoUrlSigned(KEY, "user_ann", URL1, `${sig}A`), false);
  assert.equal(photoUrlSigned(KEY, "user_ann", URL1, ""), false);
  assert.equal(photoUrlSigned(KEY, "", URL1, sig), false);
  // The account and the address cannot be shifted into one another: "ann" + "x…" is not "annx" + "…".
  assert.notEqual(signPhotoUrl(KEY, "ann", "xhttps://a.example/p.jpg"), signPhotoUrl(KEY, "annx", "https://a.example/p.jpg"));
  // An address longer than a photo address can be is refused before anything is worked out.
  const long = `https://a.example/${"p".repeat(2_000)}`;
  assert.equal(photoUrlSigned(KEY, "user_ann", long, signPhotoUrl(KEY, "user_ann", long)), false);
});

test("listing photos: uploads are never signed; known addresses are, each for the person", () => {
  const sources: PhotoSource[] = [{ from: "upload", n: 0 }, { from: "listing", url: URL1 }, { from: "link", url: "" }];
  const signed = withSignatures(KEY, "user_ann", sources);
  assert.deepEqual(signed[0], { from: "upload", n: 0 });
  assert.deepEqual(signed[1], { from: "listing", url: URL1, sig: signPhotoUrl(KEY, "user_ann", URL1) });
  assert.deepEqual(signed[2], { from: "link", url: "" });
  assert.equal(listingPhotoPath(URL1, "s".repeat(32)), `/api/v1/pictures/listing-photo?u=${encodeURIComponent(URL1)}&s=${"s".repeat(32)}`);
});

test("listing photos: a deal keeps the addresses in their places, never a signature or anything that is not an address", () => {
  assert.equal(cleanPhotoSources(undefined), undefined);
  assert.equal(cleanPhotoSources("nope"), undefined);
  const kept = cleanPhotoSources([
    { from: "upload", n: 2, extra: "x" },
    { from: "listing", url: URL1, sig: "z".repeat(32) },
    { from: "link", url: "javascript:alert(1)" },
    { from: "listing", url: "file:///etc/passwd" },
    null,
    { from: "upload", n: 99 },
    { from: "link", url: `https://a.example/${"p".repeat(2_000)}` },
  ]);
  assert.deepEqual(kept, [
    { from: "upload", n: 2 },
    { from: "listing", url: URL1 },
    { from: "link", url: "" },
    { from: "listing", url: "" },
    { from: "upload", n: -1 },
    { from: "upload", n: -1 },
    { from: "link", url: "" },
  ]);
  assert.equal(cleanPhotoSources(Array.from({ length: 40 }, () => ({ from: "upload", n: 0 })))?.length, 16);
});

test("listing photos: a deal keeps an address only when it was signed for this person; a forged or someone else's is dropped, in its place", () => {
  const evil = "https://evil.example/anything.jpg";
  const sent = [
    { from: "upload", n: 0 },
    { from: "listing", url: URL1, sig: signPhotoUrl(KEY, "user_ann", URL1) },
    // Forged: an address the person's analyses never read, with a made-up signature or another address' signature.
    { from: "listing", url: evil, sig: "x".repeat(32) },
    { from: "link", url: evil, sig: signPhotoUrl(KEY, "user_ann", URL1) },
    // Someone else's: signed for bob.
    { from: "listing", url: "https://photos.example.com/bob.jpg", sig: signPhotoUrl(KEY, "user_bob", "https://photos.example.com/bob.jpg") },
    // No signature at all.
    { from: "link", url: "https://photos.example.com/nosig.jpg" },
  ];
  assert.deepEqual(verifiedPhotoSources([KEY], "user_ann", sent), [
    { from: "upload", n: 0 },
    { from: "listing", url: URL1 },
    { from: "listing", url: "" },
    { from: "link", url: "" },
    { from: "listing", url: "" },
    { from: "link", url: "" },
  ]);
  // A key made again since: an address signed under either key the server gives is kept; with no key, none is.
  const newer = "c".repeat(64);
  const signedNew = [{ from: "listing", url: URL1, sig: signPhotoUrl(newer, "user_ann", URL1) }];
  assert.deepEqual(verifiedPhotoSources([KEY], "user_ann", signedNew), [{ from: "listing", url: "" }]);
  assert.deepEqual(verifiedPhotoSources([KEY, newer], "user_ann", signedNew), [{ from: "listing", url: URL1 }]);
  assert.deepEqual(verifiedPhotoSources([], "user_ann", sent.slice(1, 2)), [{ from: "listing", url: "" }]);
  assert.equal(verifiedPhotoSources([KEY], "user_ann", undefined), undefined);
  // Never more than an analysis reads.
  assert.equal(verifiedPhotoSources([KEY], "user_ann", Array.from({ length: 40 }, () => sent[1]))?.length, 16);
});

test("listing photos: the photo links the listing reading put in the form are called the listing's", () => {
  const sources: PhotoSource[] = [{ from: "link", url: "https://a.example/1.jpg" }, { from: "link", url: "https://mine.example/2.jpg" }, { from: "upload", n: 0 }];
  assert.deepEqual(markListingLinks(sources, ["https://a.example/1.jpg"]), [{ from: "listing", url: "https://a.example/1.jpg" }, { from: "link", url: "https://mine.example/2.jpg" }, { from: "upload", n: 0 }]);
  assert.equal(markListingLinks(undefined, []), undefined);
});

/** The listing-photo address wired to stand-ins, and what it asked of them. */
function rig(over: Partial<ListingPhotoDeps> & { user?: string | null; counted?: number } = {}) {
  const seen = { fetched: [] as string[], counted: 0 };
  const deps: ListingPhotoDeps = {
    userId: async () => (over.user === undefined ? "user_ann" : over.user),
    now: () => new Date("2026-11-29T10:20:00.000Z"),
    key: over.key ?? (async () => KEY),
    count: over.count ?? (async () => ++seen.counted + (over.counted ?? 0)),
    fetchPhoto:
      over.fetchPhoto ??
      (async (url) => {
        seen.fetched.push(url);
        return { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), mediaType: "image/jpeg" };
      }),
    sweep: over.sweep,
    later: over.later,
  };
  const get = createListingPhotoHandler(deps);
  const ask = async (url: string, sig: string, k?: string) => {
    const res = await get(new Request(`http://flip.test/api/v1/pictures/listing-photo?${new URLSearchParams(k === undefined ? { u: url, s: sig } : { u: url, s: sig, k })}`));
    const type = res.headers.get("content-type") ?? "";
    return { status: res.status, headers: res.headers, body: type.startsWith("application/json") ? ((await res.json()) as { error: string }) : new Uint8Array(await res.arrayBuffer()) };
  };
  return { seen, ask };
}

test("listing photo address: the photo, for the person it was signed for, from its own site, never stored", async () => {
  const r = rig();
  const res = await r.ask(URL1, signPhotoUrl(KEY, "user_ann", URL1));
  assert.equal(res.status, 200);
  assert.deepEqual(r.seen.fetched, [URL1]);
  assert.equal(res.headers.get("content-type"), "image/jpeg");
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual([...(res.body as Uint8Array)], [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
});

test("listing photo address: signed out, someone else's signature, a changed address or a bad signature fetch nothing", async () => {
  const sig = signPhotoUrl(KEY, "user_ann", URL1);
  const out = rig({ user: null });
  assert.equal((await out.ask(URL1, sig)).status, 401);
  const bob = rig({ user: "user_bob" });
  const bobs = await bob.ask(URL1, sig);
  assert.equal(bobs.status, 403);
  const ann = rig();
  assert.equal((await ann.ask(`${URL1}#other`, sig)).status, 403);
  assert.equal((await ann.ask("https://evil.example/x.jpg", sig)).status, 403);
  assert.equal((await ann.ask(URL1, "x".repeat(32))).status, 403);
  assert.equal((await ann.ask(URL1, "")).status, 400);
  assert.equal((await ann.ask("", sig)).status, 400);
  // Nothing was fetched and nothing counted for any of them.
  assert.deepEqual([out.seen.fetched, bob.seen.fetched, ann.seen.fetched, bob.seen.counted, ann.seen.counted], [[], [], [], 0, 0]);
});

test("listing photo address: an address that is not on the public internet is refused even with a good signature", async () => {
  const r = rig();
  for (const url of ["http://127.0.0.1/p.jpg", "http://localhost/p.jpg", "http://169.254.169.254/latest", "https://a.example:8443/p.jpg"]) {
    assert.equal((await r.ask(url, signPhotoUrl(KEY, "user_ann", url))).status, 400, url);
  }
  assert.deepEqual(r.seen.fetched, []);
});

test("listing photo address: the hourly cap, a site that gives nothing, and a missing key are said plainly", async () => {
  const sig = signPhotoUrl(KEY, "user_ann", URL1);
  const capped = rig({ counted: LISTING_PHOTOS_PER_HOUR });
  const over = await capped.ask(URL1, sig);
  assert.equal(over.status, 429);
  assert.equal(over.headers.get("retry-after"), String(40 * 60));
  assert.deepEqual(capped.seen.fetched, []);
  const atCap = rig({ counted: LISTING_PHOTOS_PER_HOUR - 1 });
  assert.equal((await atCap.ask(URL1, sig)).status, 200);
  const gone = rig({ fetchPhoto: async () => null });
  const g = await gone.ask(URL1, sig);
  assert.equal(g.status, 502);
  assert.match((g.body as { error: string }).error, /did not give this photo just now/);
  const noKey = rig({ key: async () => { throw new Error("db down"); } });
  assert.equal((await noKey.ask(URL1, sig)).status, 503);
  // A count that cannot be made turns the photo away, and nothing is fetched.
  const noCount = rig({ count: async () => { throw new Error("db down"); } });
  const nc = await noCount.ask(URL1, sig);
  assert.equal(nc.status, 503);
  assert.deepEqual(noCount.seen.fetched, []);
});

test("listing photo address: requests arriving together are each counted; past the cap none is fetched", async () => {
  // A count that is made at once and read back, as the database's one statement makes it.
  let n = 0;
  const r = rig({ count: async () => { await new Promise((ok) => setTimeout(ok, Math.random() * 5)); return ++n; } });
  const sig = signPhotoUrl(KEY, "user_ann", URL1);
  const all = await Promise.all(Array.from({ length: LISTING_PHOTOS_PER_HOUR + 50 }, () => r.ask(URL1, sig)));
  assert.equal(all.filter((x) => x.status === 200).length, LISTING_PHOTOS_PER_HOUR);
  assert.equal(all.filter((x) => x.status === 429).length, 50);
  assert.equal(r.seen.fetched.length, LISTING_PHOTOS_PER_HOUR);
});

test("listing photo address: a key made again since is read once more, not turned away; the old counts are cleared after the hour's first photo", async () => {
  const newer = "d".repeat(64);
  const asked: boolean[] = [];
  const swept: Date[] = [];
  const tasks: (() => Promise<unknown>)[] = [];
  const r = rig({
    key: async (fresh?: boolean) => { asked.push(!!fresh); return fresh ? newer : KEY; },
    sweep: async (now) => { swept.push(now); },
    later: (task) => { tasks.push(task); },
  });
  assert.equal((await r.ask(URL1, signPhotoUrl(newer, "user_ann", URL1))).status, 200);
  assert.deepEqual(asked, [false, true]);
  // The first photo of the hour (count 1) leaves the sweep for after the answer; the second does not.
  assert.equal(tasks.length, 1);
  await tasks[0]();
  assert.equal(swept.length, 1);
  assert.equal((await r.ask(URL1, signPhotoUrl(KEY, "user_ann", URL1))).status, 200);
  assert.equal(tasks.length, 1);
  // A signature under neither key is still refused.
  assert.equal((await r.ask(URL1, signPhotoUrl("e".repeat(64), "user_ann", URL1))).status, 403);
});

test("a card's cover: its own signature (never a room's, nor a room's a cover's), its own count and cap, kept by the person's browser for a day", async () => {
  // The address a card is given says it is a cover; a room's is as it always was.
  const coverSig = signPhotoUrl(KEY, "user_ann", URL1, "cover");
  const roomSig = signPhotoUrl(KEY, "user_ann", URL1);
  assert.notEqual(coverSig, roomSig);
  assert.equal(listingPhotoPath(URL1, coverSig, "cover"), `/api/v1/pictures/listing-photo?u=${encodeURIComponent(URL1)}&s=${coverSig}&k=cover`);
  assert.equal(photoUrlSigned(KEY, "user_ann", URL1, coverSig, "cover"), true);
  assert.equal(photoUrlSigned(KEY, "user_ann", URL1, coverSig), false);
  assert.equal(photoUrlSigned(KEY, "user_ann", URL1, roomSig, "cover"), false);
  assert.equal(photoUrlSigned(KEY, "user_bob", URL1, coverSig, "cover"), false);
  const kinds: string[] = [];
  const r = rig({ count: async (_u, _n, kind) => (kinds.push(kind), kinds.length) });
  const cover = await r.ask(URL1, coverSig, "cover");
  assert.equal(cover.status, 200);
  assert.equal(cover.headers.get("cache-control"), "private, max-age=86400");
  // A room's photo is still not kept anywhere.
  const room = await r.ask(URL1, roomSig);
  assert.equal(room.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(kinds, ["cover", "room"]);
  // Each signature only for its own kind: a room's used as a cover (or the other way round) fetches nothing.
  assert.equal((await r.ask(URL1, roomSig, "cover")).status, 403);
  assert.equal((await r.ask(URL1, coverSig)).status, 403);
  assert.equal((await r.ask(URL1, coverSig, "room")).status, 403);
  assert.equal(r.seen.fetched.length, 2);
  // The covers' cap is their own and higher; past it a cover is turned away, said plainly, and nothing fetched.
  assert.ok(COVER_PHOTOS_PER_HOUR > LISTING_PHOTOS_PER_HOUR);
  const busy = rig({ counted: LISTING_PHOTOS_PER_HOUR + 10 });
  assert.equal((await busy.ask(URL1, coverSig, "cover")).status, 200);
  const full = rig({ counted: COVER_PHOTOS_PER_HOUR });
  const over = await full.ask(URL1, coverSig, "cover");
  assert.equal(over.status, 429);
  assert.equal(over.headers.get("cache-control"), "no-store");
  assert.deepEqual(full.seen.fetched, []);
});
