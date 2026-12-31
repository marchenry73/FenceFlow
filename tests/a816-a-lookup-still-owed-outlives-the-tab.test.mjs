// a816: a place lookup that could not be made at a save is still owed after
// the tab is closed.
//
// a812 made a job's place follow its address: another address is looked up at
// the save, and when nobody can be asked (the geocoder busy or down, or slower
// than six seconds) the job goes to 0/0 and is tried three more times while
// the page stays open. 0/0 is the mark the office's map never asks about
// again. So "12 Oak St" put right to "12 Oak Street" during a busy minute,
// and the tab closed, took a correctly placed job off the map for good.
//
// Now the job's id is kept in the browser until somebody answers, and the
// map's pass asks again. Runs the real functions out of dashboard.html.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addressMoved, placeOfAddress, PLACE_RETRY_MS, placesOwed, owePlace, placeStillOwed } from "../website/js/lib/job-place.mjs";

const page = readFileSync("website/dashboard.html", "utf8");

/** `[async ]function name(...) { ... }`, whole. */
const grab = (name) => {
  let start = page.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  if (page.slice(start - 6, start) === "async ") start -= 6;
  let depth = 0;
  for (let j = page.indexOf("{", page.indexOf(")", start)); j < page.length; j++) {
    if (page[j] === "{") depth++;
    else if (page[j] === "}") { depth--; if (!depth) return page.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};

const OLD = { lat: 27.9, lon: -82.4 }, NEW = { lat: 28.1, lon: -82.7 };
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const DOWN = reply(502, { error: "not answering" });

function storage(start = {}) {
  const kept = { ...start };
  return {
    kept,
    getItem: (k) => (k in kept ? kept[k] : null),
    setItem: (k, v) => { kept[k] = String(v); },
    removeItem: (k) => { delete kept[k]; },
  };
}

/** One browser (its storage) and one database (its rows), which outlive a page;
 *  `open()` is a page load: fresh copies of the rows, fresh timers. */
function browser(rows, geocode) {
  const store = storage(), writes = [], asked = [];
  class Q {
    constructor() { this.filters = []; }
    select() { return this; }
    update(p) { this.patch = p; return this; }
    eq(k, v) { this.filters.push([k, v]); return this; }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      const hit = rows.filter((row) => this.filters.every(([k, v]) => String(row[k]) === String(v)));
      for (const row of hit) { writes.push({ id: row.id, ...this.patch }); Object.assign(row, this.patch); }
      return { data: hit.map((row) => ({ id: row.id })), error: null };
    }
  }
  const db = { from: () => new Q() };
  const state = { geocode };
  const fetchStub = async (url, init) => {
    asked.push(decodeURIComponent(String(url).split("address=")[1]));
    const r = typeof state.geocode === "function" ? state.geocode(asked.length, init) : state.geocode;
    if (r instanceof Error) throw r;
    return r;
  };
  const open = ({ abortSignal = { timeout: () => "limit" }, owedSrc = grab("placeOwedJobs") } = {}) => {
    const jobs = rows.map((r) => ({ ...r })), timers = [];
    const names = ["db", "jobs", "fetch", "SUPA_URL", "setTimeout", "AbortSignal", "console", "localStorage",
      "addressMoved", "placeOfAddress", "PLACE_RETRY_MS", "placesOwed", "owePlace", "placeStillOwed"];
    const fns = new Function(...names,
      [grab("placeFollowsAddress"), grab("placeStore"), grab("askPlace"), grab("placeAgainLater"), owedSrc].join("\n")
      + "\nreturn { placeFollowsAddress, placeOwedJobs };")(
      db, jobs, fetchStub, "https://x", (fn, ms) => timers.push({ fn, ms }), abortSignal, { warn() {} }, store,
      addressMoved, placeOfAddress, PLACE_RETRY_MS, placesOwed, owePlace, placeStillOwed);
    /** The job sheet's Save of another address, as saveJob does it. */
    const saveAddress = async (id, address) => {
      const job = jobs.find((j) => j.id === id), patch = { address };
      await fns.placeFollowsAddress(job, patch);
      await db.from("jobs").update(patch).eq("id", id);
      Object.assign(job, patch);
    };
    return { jobs, timers, saveAddress, placeOwedJobs: fns.placeOwedJobs };
  };
  return { store, rows, writes, asked, open, state };
}

const oak = () => [{ id: 7, address: "12 Oak St, Tampa FL 33601", site_lat: OLD.lat, site_lon: OLD.lon }];

// ---------------------------------------------------------------------------
// the account itself
// ---------------------------------------------------------------------------

test("the account holds job ids only, the newest 50, and survives storage that is broken", () => {
  const s = storage();
  owePlace(s, 7, true); owePlace(s, "9", true); owePlace(s, 7, true);
  assert.deepEqual(placesOwed(s), ["9", "7"], "once each");
  assert.equal(s.kept.ff_place_owed, '["9","7"]', "ids, never an address");
  owePlace(s, 9, false);
  assert.deepEqual(placesOwed(s), ["7"]);
  owePlace(s, 7, false);
  assert.equal("ff_place_owed" in s.kept, false, "nothing owed leaves nothing behind");
  for (let i = 0; i < 60; i++) owePlace(s, i, true);
  assert.equal(placesOwed(s).length, 50);
  assert.equal(placesOwed(s).at(-1), "59");

  assert.deepEqual(placesOwed(storage({ ff_place_owed: "{not json" })), []);
  assert.deepEqual(placesOwed(storage({ ff_place_owed: '{"7":true}' })), []);
  const blocked = { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("QuotaExceededError"); }, removeItem() {} };
  assert.deepEqual(placesOwed(blocked), []);
  assert.doesNotThrow(() => owePlace(blocked, 7, true));
  // A browser that refuses even the asking for its storage: the page hands on null.
  const placeStore = new Function("localStorage", grab("placeStore") + "\nreturn placeStore;");
  assert.equal(placeStore("the storage")(), "the storage");
  const refused = new Function(grab("placeStore").replace("return localStorage;", "throw new Error('SecurityError');") + "\nreturn placeStore;")();
  assert.equal(refused(), null);
  assert.deepEqual(placesOwed(null), []);
  assert.doesNotThrow(() => owePlace(null, 7, true));
});

test("owed means at 0/0 with its id on the account; a place, or never looked up, is not", () => {
  assert.equal(placeStillOwed({ id: 7, site_lat: 0, site_lon: 0 }, ["7"]), true);
  assert.equal(placeStillOwed({ id: 7, site_lat: 0, site_lon: 0 }, ["8"]), false);
  assert.equal(placeStillOwed({ id: 7, site_lat: 28.1, site_lon: -82.7 }, ["7"]), false);
  assert.equal(placeStillOwed({ id: 7, site_lat: null, site_lon: null }, ["7"]), false);
});

// ---------------------------------------------------------------------------
// the office, run for real
// ---------------------------------------------------------------------------

test("a lookup that was down at the save is asked again on the next visit, and the job is back on the map", async () => {
  const b = browser(oak(), DOWN);
  const first = b.open();
  await first.saveAddress(7, "12 Oak Street, Tampa FL 33601");
  assert.deepEqual([b.rows[0].site_lat, b.rows[0].site_lon], [0, 0]);
  assert.deepEqual(placesOwed(b.store), ["7"]);
  // The tab is closed: first.timers never run.

  b.state.geocode = reply(200, NEW);
  const next = b.open();
  await next.placeOwedJobs();
  assert.deepEqual(b.asked.at(-1), "12 Oak Street, Tampa FL 33601");
  assert.deepEqual([b.rows[0].site_lat, b.rows[0].site_lon], [NEW.lat, NEW.lon]);
  assert.deepEqual([next.jobs[0].site_lat, next.jobs[0].site_lon], [NEW.lat, NEW.lon], "the page's own copy follows");
  assert.deepEqual(placesOwed(b.store), []);

  const asks = b.asked.length;
  await b.open().placeOwedJobs();
  assert.equal(b.asked.length, asks, "settled: not asked again");
});

test("CANARY: the map's own pass never asks about a job at 0/0, which is why the account is needed", async () => {
  const b = browser(oak(), DOWN);
  await b.open().saveAddress(7, "12 Oak Street, Tampa FL 33601");
  b.state.geocode = reply(200, NEW);
  const next = b.open();
  const pass = new Function("jobs", "db", "fetch", "SUPA_URL", grab("geocodeMissingJobs") + "\nreturn geocodeMissingJobs;")(
    next.jobs, { from: () => { throw new Error("must not write"); } }, async () => { throw new Error("must not ask"); }, "https://x");
  assert.deepEqual(await pass(), { placed: 0, unmatched: 0, failed: 0, tried: 0 });
  assert.deepEqual([b.rows[0].site_lat, b.rows[0].site_lon], [0, 0], "the fault: Oak Street stays off the map");
  // And without the account, the new pass has nothing to go by either.
  b.store.removeItem("ff_place_owed");
  await next.placeOwedJobs();
  assert.deepEqual([b.rows[0].site_lat, b.rows[0].site_lon], [0, 0]);
});

test("an answer at the save owes nothing; an answer to a later try in the same tab settles it", async () => {
  const found = browser(oak(), reply(200, NEW));
  await found.open().saveAddress(7, "12 Oak Ave, Tampa FL 33601");
  assert.deepEqual(placesOwed(found.store), []);

  const none = browser(oak(), reply(404, { error: "Could not place that address." }));
  await none.open().saveAddress(7, "12 Oka Avenue, Tampa FL 33601");
  assert.deepEqual(placesOwed(none.store), [], "no such place is an answer");

  const later = browser(oak(), (n) => (n < 2 ? DOWN : reply(200, NEW)));
  const tab = later.open();
  await tab.saveAddress(7, "12 Oak Ave, Tampa FL 33601");
  assert.deepEqual(placesOwed(later.store), ["7"]);
  await tab.timers[0].fn();
  assert.deepEqual([later.rows[0].site_lat, later.rows[0].site_lon], [NEW.lat, NEW.lon]);
  assert.deepEqual(placesOwed(later.store), []);

  const laterNone = browser(oak(), (n) => (n < 2 ? DOWN : reply(404, { error: "none" })));
  const tab2 = laterNone.open();
  await tab2.saveAddress(7, "12 Oka Avenue, Tampa FL 33601");
  await tab2.timers[0].fn();
  assert.deepEqual(placesOwed(laterNone.store), []);
});

test("still nobody to ask: it stays owed, and the pass stops asking at the first silence", async () => {
  const rows = [...oak(), { id: 8, address: "40 Pine Rd, Tampa FL 33601", site_lat: OLD.lat, site_lon: OLD.lon }];
  const b = browser(rows, new Error("Failed to fetch"));
  const tab = b.open();
  await tab.saveAddress(7, "12 Oak Street, Tampa FL 33601");
  await tab.saveAddress(8, "40 Pine Road, Tampa FL 33601");
  for (let i = 0; i < tab.timers.length; i++) await tab.timers[i].fn();   // every try in the tab fails
  assert.deepEqual(placesOwed(b.store), ["7", "8"]);

  const asks = b.asked.length;
  await b.open().placeOwedJobs();
  assert.equal(b.asked.length, asks + 1, "one silence is enough for this visit");
  assert.deepEqual(placesOwed(b.store), ["7", "8"]);

  // "No such place" settles one and goes on to the next.
  b.state.geocode = (n) => (n === asks + 2 ? reply(404, { error: "none" }) : reply(200, NEW));
  await b.open().placeOwedJobs();
  assert.deepEqual(placesOwed(b.store), []);
  assert.deepEqual([b.rows[0].site_lat, b.rows[1].site_lat], [0, NEW.lat]);
});

test("placed by a phone meanwhile: settled unasked. Not on this page: kept. Another address by now: not written", async () => {
  const b = browser(oak(), DOWN);
  await b.open().saveAddress(7, "12 Oak Street, Tampa FL 33601");
  Object.assign(b.rows[0], { site_lat: 28.2, site_lon: -82.8 });
  b.state.geocode = new Error("must not be asked");
  const asks = b.asked.length;
  await b.open().placeOwedJobs();
  assert.equal(b.asked.length, asks);
  assert.deepEqual(placesOwed(b.store), []);
  assert.equal(b.rows[0].site_lat, 28.2);

  const other = browser(oak(), new Error("must not be asked"));
  owePlace(other.store, 999, true);
  await other.open().placeOwedJobs();
  assert.deepEqual(placesOwed(other.store), ["999"], "another login's job is not this page's to drop");

  // The page holds Oak Street; a phone has made it Pine Rd since the page loaded.
  const moved = browser(oak(), DOWN);
  await moved.open().saveAddress(7, "12 Oak Street, Tampa FL 33601");
  moved.state.geocode = reply(200, NEW);
  const stale = moved.open();
  moved.rows[0].address = "40 Pine Rd, Tampa FL 33601";
  const before = moved.writes.length;
  await stale.placeOwedJobs();
  assert.equal(moved.writes.length, before, "Oak Street's place must not go onto Pine Rd");
  assert.deepEqual(placesOwed(moved.store), ["7"], "asked again on a page that knows the new address");
});

test("a retry answered for an address the job no longer has does not settle the newer one's account", async () => {
  const b = browser(oak(), (n) => (n < 3 ? DOWN : reply(404, { error: "none" })));
  const tab = b.open();
  await tab.saveAddress(7, "12 Oka Avenue, Tampa FL 33601");      // down
  await tab.saveAddress(7, "40 Pine Rd, Tampa FL 33601");         // down again
  await tab.timers[0].fn();                                       // Oka Avenue: no such place
  assert.deepEqual(placesOwed(b.store), ["7"], "Pine Rd is still owed");
});

// ---------------------------------------------------------------------------
// two small holes in the lookup itself
// ---------------------------------------------------------------------------

test("an answer whose body cannot be read is no answer, whatever its status", async () => {
  const cut = (status) => ({ ok: status < 300, status, json: async () => { throw new Error("aborted"); } });
  for (const status of [200, 404, 400]) {
    assert.deepEqual(await placeOfAddress("12 Oak Ave, Tampa FL", async () => cut(status)),
      { lat: 0, lon: 0, found: false, failed: true }, String(status));
  }
  assert.deepEqual(await placeOfAddress("12 Oak Ave, Tampa FL", async () => reply(200, {})),
    { lat: 0, lon: 0, found: false, failed: false }, "a readable answer with no place is still an answer");
});

test("a browser without AbortSignal.timeout still asks, with no limit", async () => {
  const seen = [];
  const b = browser(oak(), (_n, init) => { seen.push(init); return reply(200, NEW); });
  await b.open({ abortSignal: {} }).saveAddress(7, "12 Oak Ave, Tampa FL 33601");
  assert.deepEqual(seen, [{}]);
  assert.deepEqual([b.rows[0].site_lat, b.rows[0].site_lon], [NEW.lat, NEW.lon]);
  const c = browser(oak(), (_n, init) => { seen.push(init); return reply(200, NEW); });
  await c.open().saveAddress(7, "12 Oak Ave, Tampa FL 33601");
  assert.deepEqual(seen[1], { signal: "limit" });
});

// ---------------------------------------------------------------------------
// the page's wiring
// ---------------------------------------------------------------------------

test("opening the map runs the owed pass after its own, inside the one shared pass", () => {
  const body = grab("renderJobsMap");
  assert.match(body, /mapGeoInFlight=geocodeMissingJobs\(\)\.then\(async geo=>\{[\s\S]*?await placeOwedJobs\(\)\.catch\([\s\S]*?return geo;\s*\}\)\.finally\(/);
  assert.match(page, /import \{ placesOwed, owePlace, placeStillOwed \} from '\.\/js\/lib\/job-place\.mjs';/);
});
