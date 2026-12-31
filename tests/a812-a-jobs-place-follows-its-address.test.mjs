// a812: a job's place on the map goes with its address, and a geocoder that
// is down is not "no such place".
//
// 1. The office kept site_lat / site_lon when an address was corrected: the
//    old house stayed as the map's pin, the property the satellite tool opens
//    to trace, and the point clock-ins are measured from. The phone fixed its
//    half on 30 Dec (data/SitePlace.kt). Runs the real wizSaveEdited and the
//    real placeFollowsAddress / placeAgainLater out of dashboard.html.
// 2. quote-map answered 404 "could not place that address" when a geocoder
//    had not answered at all. The office writes a 404 as 0/0, which nothing
//    asks about again. Runs the real function on a fake network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world } from "./_edge-fn-world.mjs";
import { sameAddress, addressMoved, placeOfAddress, PLACE_RETRY_MS } from "../website/js/lib/job-place.mjs";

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

// ---------------------------------------------------------------------------
// the rule itself
// ---------------------------------------------------------------------------

test("capitals, spaces and commas do not move a house; another street does", () => {
  assert.equal(sameAddress("12 Oak St, Tampa FL 33601", "12 oak st  tampa, fl 33601 "), true);
  assert.equal(sameAddress("12 Oak St, Tampa FL 33601", "12 Oak Ave, Tampa FL 33601"), false);
  assert.equal(sameAddress("12 Oak St", "21 Oak St"), false);
  assert.equal(sameAddress("Calle Peña 4", "calle peña, 4"), true);
  assert.equal(sameAddress("", null), true);
  // The phone's rule, by its own text: the same split on what is no letter or digit.
  const kt = readFileSync("app/src/main/java/com/fenceestimator/app/data/SitePlace.kt", "utf8");
  assert.match(kt, /address\.lowercase\(\)\.split\(Regex\("\[\^\\\\p\{L\}\\\\p\{N\}\]\+"\)\)\.filter \{ it\.isNotEmpty\(\) \}\.joinToString\(" "\)/);
  assert.match(readFileSync("website/js/lib/job-place.mjs", "utf8"), /toLowerCase\(\)\.split\(\/\[\^\\p\{L\}\\p\{N\}\]\+\/u\)\.filter\(Boolean\)\.join\(' '\)/);
});

test("only a job that was looked up, given another address, loses its place", () => {
  const placed = { address: "12 Oak St, Tampa FL", site_lat: OLD.lat, site_lon: OLD.lon };
  assert.equal(addressMoved(placed, { address: "12 Oak Ave, Tampa FL" }), true);
  assert.equal(addressMoved(placed, { address: "12 OAK ST, tampa fl" }), false);
  assert.equal(addressMoved(placed, { notes: "gate code 4411" }), false);
  assert.equal(addressMoved({ ...placed, site_lat: 0, site_lon: 0 }, { address: "12 Oak Ave, Tampa FL" }), true,
    "a job marked not found is looked for again once its address is put right");
  assert.equal(addressMoved({ ...placed, site_lat: null, site_lon: null }, { address: "12 Oak Ave, Tampa FL" }), false,
    "never looked up: the map's own pass asks, and a failed lookup here must not turn null into 0/0");
});

test("an answer places it or says nowhere; no answer says 'failed' and nothing about the address", async () => {
  const asked = [];
  const ask = (r) => async (a) => { asked.push(a); if (r instanceof Error) throw r; return r; };
  assert.deepEqual(await placeOfAddress(" 12 Oak Ave, Tampa FL ", ask(reply(200, NEW))), { ...NEW, found: true, failed: false });
  assert.equal(asked[0], "12 Oak Ave, Tampa FL");
  for (const status of [404, 400]) {
    assert.deepEqual(await placeOfAddress("12 Oak Ave, Tampa FL", ask(reply(status, { error: "x" }))), { lat: 0, lon: 0, found: false, failed: false });
  }
  for (const r of [reply(502, { error: "x" }), reply(429, { error: "x" }), reply(500, {}), new Error("Failed to fetch"),
    { ok: false, status: 502, json: async () => { throw new Error("not JSON"); } }]) {
    assert.deepEqual(await placeOfAddress("12 Oak Ave, Tampa FL", ask(r)), { lat: 0, lon: 0, found: false, failed: true });
  }
  const before = asked.length;
  assert.deepEqual(await placeOfAddress("Oak 12", ask(reply(200, NEW))), { lat: 0, lon: 0, found: false, failed: false });
  assert.equal(asked.length, before, "too short for quote-map: not asked");
});

// ---------------------------------------------------------------------------
// the office, run for real
// ---------------------------------------------------------------------------

/** The New client wizard's save of its first step, on a job already made. */
function office({ job, typed, geocode, saveSrc = grab("wizSaveEdited") }) {
  const row = { id: 7, customer_name: "Pat", address: "12 Oak St, Tampa FL 33601", notes: "", site_lat: OLD.lat, site_lon: OLD.lon, ...job };
  const writes = [], asked = [], timers = [];
  class Q {
    constructor() { this.filters = []; }
    select() { return this; }
    update(p) { this.patch = p; return this; }
    eq(k, v) { this.filters.push([k, v]); return this; }
    maybeSingle() { this.one = true; return this.run(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      const hit = this.filters.every(([k, v]) => String(row[k]) === String(v));
      if (hit && this.patch) { writes.push({ ...this.patch }); Object.assign(row, this.patch); }
      return { data: this.one ? (hit ? { ...row } : null) : (hit ? [{ ...row }] : []), error: null };
    }
  }
  const db = { from: () => new Q() };
  const jobs = [{ ...row }];
  const wiz = { job: jobs[0], shown: null };
  const box = (v) => ({ value: v, filledWith: row.address, type: "text" });
  const els = { wz_address: box(typed) };
  const fetchStub = async (url) => {
    asked.push(decodeURIComponent(String(url).split("address=")[1]));
    const r = typeof geocode === "function" ? geocode(asked.length) : geocode;
    if (r instanceof Error) throw r;
    return r;
  };
  const names = ["wiz", "$", "db", "jobs", "fetch", "SUPA_URL", "setTimeout", "AbortSignal", "console", "tr", "ask", "msg", "num", "loadAll",
    "wizRefreshJob", "addressMoved", "placeOfAddress", "PLACE_RETRY_MS", "owePlace", "localStorage"];
  const fns = new Function(...names,
    [saveSrc, grab("wizPatchJob"), grab("placeFollowsAddress"), grab("placeStore"), grab("askPlace"), grab("placeAgainLater")].join("\n")
    + "\nreturn { wizSaveEdited };")(
    wiz, (id) => els[id], db, jobs, fetchStub, "https://x", (fn, ms) => timers.push({ fn, ms }), { timeout: () => undefined },
    { warn() {} }, (k) => k, async () => true, () => {}, Number, async () => {}, () => {},
    addressMoved, placeOfAddress, PLACE_RETRY_MS,
    // a816's account of the lookups still owed; its own tests are there.
    () => {}, {});
  const save = () => fns.wizSaveEdited({ address: els.wz_address.value.trim() }, { address: "wz_address" }, 0);
  return { save, row, writes, asked, timers, jobs };
}

test("a corrected address is looked up and goes in with its place, in one write", async () => {
  const o = office({ typed: "12 Oak Ave, Tampa FL 33601", geocode: reply(200, NEW) });
  assert.equal(await o.save(), true);
  assert.deepEqual(o.asked, ["12 Oak Ave, Tampa FL 33601"]);
  assert.deepEqual(o.writes, [{ address: "12 Oak Ave, Tampa FL 33601", site_lat: NEW.lat, site_lon: NEW.lon }]);
  assert.equal(o.timers.length, 0);
});

test("CANARY: without the rule the same save leaves the old house on the job", async () => {
  const real = grab("wizSaveEdited");
  const old = real.replace(/\n[^\n]*await placeFollowsAddress\(started\.job, send\);/, "");
  assert.notEqual(old, real);
  const o = office({ typed: "12 Oak Ave, Tampa FL 33601", geocode: reply(200, NEW), saveSrc: old });
  assert.equal(await o.save(), true);
  assert.deepEqual(o.writes, [{ address: "12 Oak Ave, Tampa FL 33601" }]);
  assert.deepEqual([o.row.site_lat, o.row.site_lon], [OLD.lat, OLD.lon], "the fault: Oak Ave, placed at Oak St");
});

test("an address nobody can place takes the old house away (0/0), and is not asked again", async () => {
  const o = office({ typed: "12 Oka Avenue, Tampa FL 33601", geocode: reply(404, { error: "Could not place that address." }) });
  assert.equal(await o.save(), true);
  assert.deepEqual(o.writes, [{ address: "12 Oka Avenue, Tampa FL 33601", site_lat: 0, site_lon: 0 }]);
  assert.equal(o.timers.length, 0);
});

test("the same address typed another way asks nobody and keeps its place", async () => {
  const o = office({ typed: "12 OAK ST,  Tampa, FL 33601", geocode: new Error("must not be asked") });
  assert.equal(await o.save(), true);
  assert.deepEqual(o.asked, []);
  assert.deepEqual(o.writes, [{ address: "12 OAK ST,  Tampa, FL 33601" }]);
});

test("a job never looked up is left for the map's own pass", async () => {
  const o = office({ job: { site_lat: null, site_lon: null }, typed: "12 Oak Ave, Tampa FL 33601", geocode: new Error("must not be asked") });
  assert.equal(await o.save(), true);
  assert.deepEqual(o.asked, []);
  assert.deepEqual(o.writes, [{ address: "12 Oak Ave, Tampa FL 33601" }]);
});

test("a lookup that is down: the old house still goes, and it is asked again later", async () => {
  const o = office({ typed: "12 Oak Ave, Tampa FL 33601", geocode: (n) => (n < 3 ? reply(502, { error: "not answering" }) : reply(200, NEW)) });
  assert.equal(await o.save(), true);
  assert.deepEqual(o.writes, [{ address: "12 Oak Ave, Tampa FL 33601", site_lat: 0, site_lon: 0 }]);
  assert.deepEqual(o.timers.map((t) => t.ms), [PLACE_RETRY_MS[0]]);
  await o.timers[0].fn();                       // still down
  assert.equal(o.writes.length, 1);
  assert.deepEqual(o.timers.map((t) => t.ms), PLACE_RETRY_MS.slice(0, 2));
  await o.timers[1].fn();                       // answers now
  assert.deepEqual(o.writes[1], { site_lat: NEW.lat, site_lon: NEW.lon });
  assert.deepEqual([o.jobs[0].site_lat, o.jobs[0].site_lon], [NEW.lat, NEW.lon], "the page's own copy follows");
  assert.equal(o.timers.length, 2, "placed: nothing more is asked");
});

test("it gives up after the listed tries, and a late answer never lands on another address or over a place", async () => {
  const down = office({ typed: "12 Oak Ave, Tampa FL 33601", geocode: new Error("Failed to fetch") });
  await down.save();
  for (let i = 0; i < down.timers.length; i++) await down.timers[i].fn();
  assert.equal(down.timers.length, PLACE_RETRY_MS.length);
  assert.equal(down.writes.length, 1);

  const moved = office({ typed: "12 Oak Ave, Tampa FL 33601", geocode: (n) => (n < 2 ? new Error("down") : reply(200, NEW)) });
  await moved.save();
  moved.row.address = "40 Pine Rd, Tampa FL 33601";         // corrected again meanwhile
  await moved.timers[0].fn();
  assert.equal(moved.writes.length, 1, "Oak Ave's place must not go onto Pine Rd");

  const placed = office({ typed: "12 Oak Ave, Tampa FL 33601", geocode: (n) => (n < 2 ? new Error("down") : reply(200, NEW)) });
  await placed.save();
  Object.assign(placed.row, { site_lat: 28.2, site_lon: -82.8 });   // a phone placed it meanwhile
  await placed.timers[0].fn();
  assert.equal(placed.writes.length, 1);
});

test("the job sheet's Save asks too: after the clash question, before its write", () => {
  const body = grab("saveJob");
  const clash = body.indexOf("await changedMeanwhile()");
  const call = body.indexOf("await placeFollowsAddress(savedJob, patch)");
  const write = body.indexOf("db.from('jobs').update(patch).eq('id',savedId)");
  assert.ok(clash > 0 && call > clash && write > call);
  // The clash question reads each patched column's own box; the place has none.
  assert.equal(body.slice(0, clash).includes("site_lat"), false);
  assert.match(page, /import \{ addressMoved, placeOfAddress, PLACE_RETRY_MS \} from '\.\/js\/lib\/job-place\.mjs';/);
});

test("both Verify address buttons say 'could not check' for a lookup that is busy or down", () => {
  assert.equal(page.split("r.status===429||r.status>=500 ? ").length - 1, 2);
  assert.match(page, /tr\(r\.status===429\|\|r\.status>=500 \? 'addrCheckFailed' : 'addrNotPlaced'\)/);
});

// ---------------------------------------------------------------------------
// quote-map: "no such place" needs both geocoders' answers
// ---------------------------------------------------------------------------

const CENSUS_NONE = { result: { addressMatches: [] } };
const CENSUS_HIT = { result: { addressMatches: [{ coordinates: { x: -82.7, y: 28.1 }, matchedAddress: "12 OAK AVE, TAMPA, FL, 33601" }] } };
const ESRI_NONE = { candidates: [] };
const ESRI_HIT = { candidates: [{ location: { x: -82.7, y: 28.1 }, score: 97, address: "12 Oak Ave, Tampa, Florida, 33601" }] };
const answer = (body, status = 200) => () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const gone = () => { throw new TypeError("error sending request"); };

async function geocode(census, esri) {
  const calls = [];
  const w = world("quote-map", { fetchImpl: async (url) => {
    const who = String(url).includes("census.gov") ? "census" : "esri";
    calls.push(who);
    return (who === "census" ? census : esri)();
  } });
  const res = await w.call({}, "action=geocode&address=" + encodeURIComponent("12 Oak Ave, Tampa FL 33601"));
  return { status: res.status, body: await res.json(), calls };
}

test("quote-map: a place from either geocoder is a 200", async () => {
  const a = await geocode(answer(CENSUS_HIT), gone);
  assert.deepEqual([a.status, a.body.lat, a.body.lon, a.calls], [200, 28.1, -82.7, ["census"]]);
  const b = await geocode(answer(CENSUS_NONE), answer(ESRI_HIT));
  assert.deepEqual([b.status, b.body.lat], [200, 28.1]);
  const c = await geocode(gone, answer(ESRI_HIT));
  assert.deepEqual([c.status, c.body.lat, c.calls], [200, 28.1, ["census", "esri"]], "Census unreachable no longer ends the lookup before Esri is asked");
});

test("quote-map: both asked, both say none: 404, a fact about the address", async () => {
  const r = await geocode(answer(CENSUS_NONE), answer(ESRI_NONE));
  assert.equal(r.status, 404);
  assert.match(r.body.error, /city and ZIP/);
  const weak = await geocode(answer(CENSUS_NONE), answer({ candidates: [{ location: { x: 1, y: 1 }, score: 40 }] }));
  assert.equal(weak.status, 404);
  const refused = await geocode(answer({ errors: ["Address cannot be parsed"], status: "400" }, 400), answer(ESRI_NONE));
  assert.equal(refused.status, 404, "a 4xx with a body is the geocoder refusing this address");
});

test("quote-map: a geocoder that did not answer is a 502, never 'no such place'", async () => {
  for (const [name, census, esri] of [
    ["Census unreachable", gone, answer(ESRI_NONE)],
    ["Census 503", answer("<html>Service Unavailable</html>", 503), answer(ESRI_NONE)],
    ["Census busy", answer({ error: "slow down" }, 429), answer(ESRI_NONE)],
    ["Census sends a page", answer("<html>maintenance</html>"), answer(ESRI_NONE)],
    ["Esri unreachable", answer(CENSUS_NONE), gone],
    ["Esri 500", answer(CENSUS_NONE), answer({}, 500)],
    ["Esri's error inside a 200", answer(CENSUS_NONE), answer({ error: { code: 500, message: "Unable to complete operation." } })],
    ["both down", gone, gone],
  ]) {
    const r = await geocode(census, esri);
    assert.equal(r.status, 502, name);
    assert.match(r.body.error, /not answering/, name);
  }
});

test("the office's map and the phone both read a 502 as 'ask again', not as an address", () => {
  // The office: only a 200, 404 or 400 may write the 0/0 mark.
  assert.match(grab("geocodeMissingJobs"), /else if\(r\.ok \|\| r\.status===404 \|\| r\.status===400\)\{/);
  // The phone: 400 and 404 are "not found"; anything else is "try again".
  const kt = readFileSync("app/src/main/java/com/fenceestimator/app/cloud/Satellite.kt", "utf8");
  assert.match(kt, /400, 404 -> R\.string\.sat_place_not_found\s+429 -> R\.string\.sat_place_busy\s+else -> R\.string\.sat_place_try_again/);
});
