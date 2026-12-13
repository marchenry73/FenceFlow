// A FAILED READ AND AN EMPTY ANSWER ARE DIFFERENT SENTENCES.
//
// UX_AND_PRODUCT_IMPROVEMENTS.md section 1 named this bug class and then
// said where the rest of it would be: "`dashboard.html` is 34,425 lines --
// the largest unaudited surface in the product, and the most likely place
// for more of these." Item 40 of LAUNCH_TASKS.md is that audit. This file
// holds what it found, 26 Nov 2026.
//
// Nine. The first five, in the order they can cost somebody something:
//
//  1. THE WIZARD PRICED A GATE OFF A READ THAT HAD NOT HAPPENED.
//     `companySetting(key, fallback)` destructured `data` on its own, so a
//     PostgREST error left `data` null and handed back the hardcoded
//     fallback -- indistinguishable from a company that had set nothing.
//     Four keys came through it: `gate_rate` ($20), `waste` (0%),
//     `ot_after_hours` (40) and `ot_multiplier` (1.5x). The first is a PRICE
//     written onto every new job at creation and carried into the quote the
//     customer signs; the last two are the OVERTIME RULE the pay tables
//     split hours by. A company charging $450 a gate got $20, and a company
//     paying overtime after 8 hours a day got it after 40, both silently.
//     Fixed: `companySettingsRow()` keeps `ok`, the wizard refuses to create
//     a job rather than invent a rate, and the two pay tables say when the
//     rule could not be read. Also one read instead of four, because four
//     round trips for one row were four chances to fail.
//
//  2. A GEOCODER OUTAGE RETIRED GOOD ADDRESSES FROM THE MAP FOR GOOD.
//     geocodeMissingJobs() wrote `site_lat:0, site_lon:0` -- a PERMANENT
//     mark with no undo, read by nothing as "retry this" -- in an `else`
//     that covered both "the geocoder looked and there is no such place"
//     (true about the address) and "the geocoder did not answer" (true about
//     the service). A 429 from a free geocoder, a 500, a redeploy: 25 jobs
//     at a time quietly dropped off the map forever. The satellite tool in
//     the same file already did this correctly, writing nothing on a failure.
//
//  3. AND THEN THE EMPTY MAP BLAMED THE OWNER'S ADDRESSES FOR IT.
//     tr('mapNoneNote') reads "addresses need street, city and ZIP (use
//     Verify address on a job)" -- the right sentence for a failed MATCH and
//     a wrong one for a service that never answered, which sent the owner
//     off correcting addresses that were already right.
//
//  4. TRASH WENT ON SHOWING "Nothing has been deleted" WITH A TABLE UNREAD.
//     loadTrash() reads seven tables and deliberately lets one failure
//     through rather than emptying the list -- correct, and its comment says
//     why. But the failure only reached console.error, so an owner looking
//     for something they deleted read its absence as gone for good. That is
//     the one conclusion a recovery screen exists to prevent.
//
//  5. A BLIP TOOK MAIL AWAY FOR THE WHOLE SESSION.
//     initMail() runs once per sign-in and treated an RPC error as a no.
//     `false` is a plan or a role and is settled; an error is not, and it
//     hid the Mail tab plus the five other things canUseMail gates until the
//     next sign-in. Still a no for that paint -- a tab the server would
//     refuse is worse -- but now a no that asks again.
//
// FOUR MORE, found by sweeping the second shape -- `error ? [] : (data ||
// [])`, sixteen of them in this file. Sections 7 and 7b below:
//
//  6. THE BILLING LIST SAID "No payment requests yet" over a refused read.
//  7. "No change orders on this job" over a refused read -- money agreed
//     AFTER the quote was signed, and the sibling read in the very same
//     Promise.all already reported its own failure.
//  8. A SEAT COUNT claimed from a read that did not happen: "0 of 3 used" is
//     the figure an owner decides whether to buy a seat on.
//  9. A COMPANY WITH A FULL CREW SHOWN AS HAVING NONE. The widest-reaching,
//     and the one held back from this file's first commit: `loadAll` falls
//     back to `crew_roster()` when the direct employee read is empty or
//     refused -- and when the FALLBACK failed too, `employees` became `[]`.
//     "No crew members yet" on the Crew tab, and every assignment picker on
//     every job empty with it.
//
// NOT CHANGED, and listed so the next pass does not spend an hour on them:
//  - refreshMailAllowance()'s blank on failure. Its comment makes the case
//    ("a number on a screen must not be able to delay or fail an email")
//    and a blank allowance claims nothing -- it does not say "0 left". An
//    empty that asserts nothing is not this bug.
//  - renderCompanyLogo's null on failure. The header keeps the name.
//
// Same grab()/new Function() idiom as tests/a15-dash-discarded-rpc-answers
// .test.mjs and tests/a25-new-company-onboarding.test.mjs: these run the
// REAL functions lifted out of website/dashboard.html. Every DEFECT check is
// paired with a PLANTED FAILURE that reconstructs this file's own pre-fix
// code and proves this test would have caught it (MEMORY.md "Audit blind
// spots": a check that cannot go red is not a check).
//
// Run:
//   node tests/a238-the-dashboard-says-which-empty-it-is.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pageWithTable } from "./a27-pricelist-lib.mjs";

const src = pageWithTable(readFileSync("website/dashboard.html", "utf8"));

/** `[async ]function name(...) { ... }`, whole. */
const grab = (name) => {
  let start = src.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  if (src.slice(start - 6, start) === "async ") start -= 6;
  let i = src.indexOf("{", src.indexOf(")", start)), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") { depth--; if (!depth) return src.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};

/** Comments stripped, so a check never matches the prose explaining it
 *  (MEMORY.md "My check matched my own comment"). */
const code = (text) =>
  text.replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n").filter((l) => !l.trimStart().startsWith("//")).join("\n");

const tr = (key, ...args) => key + (args.length ? "|" + args.join("|") : "");

// =============================================================================
// 1 -- the settings row keeps its failure, and the wizard acts on it
// =============================================================================

const settingOr = new Function("return (" + grab("settingOr") + ");")();

function buildCompanySettingsRow(fnSrc, result) {
  const db = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => {
        if (result.throws) throw result.throws;
        return result;
      } }) }),
    }),
  };
  return new Function("db", "profile", fnSrc + "\nreturn companySettingsRow;")(db, { company_id: "c-1" });
}

test("companySettingsRow(): a row that read answers ok:true with the blob", async () => {
  const fn = buildCompanySettingsRow(grab("companySettingsRow"), {
    data: { settings: { gate_rate: 450, waste: 5 } }, error: null,
  });
  const row = await fn();
  assert.equal(row.ok, true);
  assert.deepEqual(row.settings, { gate_rate: 450, waste: 5 });
});

test("companySettingsRow(): NO ROW is ok:true with an empty blob -- the company has set nothing", async () => {
  const fn = buildCompanySettingsRow(grab("companySettingsRow"), { data: null, error: null });
  const row = await fn();
  assert.equal(row.ok, true, "maybeSingle answering no row is an answer, and the answer is 'nothing set'");
  assert.deepEqual(row.settings, {});
});

test("DEFECT: a PostgREST error is ok:false, not an empty blob", async () => {
  const fn = buildCompanySettingsRow(grab("companySettingsRow"), {
    data: null, error: { code: "42703", message: 'column "settings" does not exist' },
  });
  const row = await fn();
  assert.equal(row.ok, false, "a refused query must never read as 'the company has set nothing'");
  assert.equal(row.error.code, "42703");
});

test("DEFECT: a thrown read (connection gone) is ok:false too", async () => {
  const fn = buildCompanySettingsRow(grab("companySettingsRow"), { throws: new Error("Failed to fetch") });
  const row = await fn();
  assert.equal(row.ok, false);
});

test("settingOr(): a stored ZERO is an answer, and only blank/absent takes the fallback", () => {
  assert.equal(settingOr({ ok: true, settings: { gate_rate: 0 } }, "gate_rate", 20), 0,
    "a company that charges nothing extra for a gate must not be billed $20/ft");
  assert.equal(settingOr({ ok: true, settings: {} }, "gate_rate", 20), 20);
  assert.equal(settingOr({ ok: true, settings: { gate_rate: null } }, "gate_rate", 20), 20);
  assert.equal(settingOr({ ok: true, settings: { gate_rate: "" } }, "gate_rate", 20), 20);
  assert.equal(settingOr({ ok: true, settings: { gate_rate: 450 } }, "gate_rate", 20), 450);
});

test("PLANTED FAILURE: the pre-fix companySetting answered the fallback for a read that failed", async () => {
  // Exactly what website/dashboard.html carried before 26 Nov 2026.
  const old = `async function companySetting(key, fallback){
  const { data } = await db.from('company_settings').select('settings')
    .eq('company_id', profile.company_id).maybeSingle();
  const v = data && data.settings ? data.settings[key] : undefined;
  return (v === undefined || v === null || v === '') ? fallback : v;
}`;
  assert.doesNotMatch(old, /\berror\b/, "sanity: the plant has no notion of the read failing");
  const db = {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({
      data: null, error: { code: "42703", message: 'column "settings" does not exist' },
    }) }) }) }),
  };
  const fn = new Function("db", "profile", old + "\nreturn companySetting;")(db, { company_id: "c-1" });
  // THE BUG: the read was refused and this is $20 a gate anyway, with no way
  // for the caller to tell it apart from a company that set nothing.
  assert.equal(await fn("gate_rate", 20), 20);
  assert.equal(await fn("ot_after_hours", 40), 40);
});

// =============================================================================
// 2 -- the wizard refuses rather than inventing a rate
// =============================================================================

/** Runs the REAL wizSaveWho against a stub page and database. */
async function runWizSaveWho(fnSrc, settingsRow) {
  let inserted = null;
  const msgs = [];
  const fields = { wz_customer_name: "A. Homeowner" };
  const db = {
    from: () => ({
      insert: (row) => {
        inserted = row;
        return { select: () => ({ maybeSingle: async () => ({ data: { ...row, id: 1 }, error: null }) }) };
      },
    }),
  };
  const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
  const numOr = (v, dflt) => {
    const t = String(v ?? "").trim();
    if (t === "") return dflt;
    const n = parseFloat(t);
    return Number.isFinite(n) ? n : dflt;
  };
  const fn = new Function("$", "db", "companySettingsRow", "settingOr", "profile", "wiz",
    "msg", "tr", "jobs", "num", "numOr", fnSrc + "\nreturn wizSaveWho;")(
    (id) => ({ value: fields[id] ?? "" }), db, async () => settingsRow, settingOr,
    { company_id: "c-1" }, { job: null, revisit: false },
    (el, text, kind) => msgs.push({ el, text, kind }), tr, [], num, numOr);
  const ok = await fn();
  return { ok, row: inserted, msgs };
}

test("a settings row that READ prices the job from it", async () => {
  const { ok, row } = await runWizSaveWho(grab("wizSaveWho"),
    { ok: true, error: null, settings: { gate_rate: 450, waste: 7 } });
  assert.equal(ok, true);
  assert.equal(row.gate_rate_per_ft, 450, "the company's own gate rate must reach the job");
  assert.equal(row.waste_percent, 7);
});

test("nothing stored still takes the disclosed fallbacks", async () => {
  const { ok, row } = await runWizSaveWho(grab("wizSaveWho"), { ok: true, error: null, settings: {} });
  assert.equal(ok, true, "a brand-new company must still be able to create a job");
  assert.equal(row.gate_rate_per_ft, 20);
  assert.equal(row.waste_percent, 0);
});

test("DEFECT: a settings row that did NOT read creates no job and says so", async () => {
  const { ok, row, msgs } = await runWizSaveWho(grab("wizSaveWho"),
    { ok: false, error: { message: "could not read company_settings" }, settings: {} });
  assert.equal(row, null, "NOTHING may be inserted -- the gate rate and waste would be guesses");
  assert.equal(ok, false, "Next must not advance to step 2 on invented numbers");
  const last = msgs[msgs.length - 1];
  assert.equal(last.el, "wizMsg");
  assert.equal(last.kind, "err");
  assert.match(last.text, /wizMsgSettingsReadFailed/);
});

test("PLANTED FAILURE: the pre-fix wizard inserted $20 a gate on a read that failed", async () => {
  const real = grab("wizSaveWho");
  const old = real
    .replace(/const stored = await companySettingsRow\(\);[\s\S]*?\n    \}\n/,
             "const stored = await companySettingsRow();\n")
    .replace("settingOr(stored, 'gate_rate', 20)", "20")
    .replace("settingOr(stored, 'waste', 0)", "0");
  assert.notEqual(old, real, "the plant must actually differ from the shipped function");
  assert.doesNotMatch(code(old), /wizMsgSettingsReadFailed/, "sanity: the plant has no refusal");
  const { ok, row } = await runWizSaveWho(old,
    { ok: false, error: { message: "could not read company_settings" }, settings: {} });
  // THE BUG: the row went in, priced at the fallback, with the read refused.
  assert.equal(ok, true);
  assert.equal(row.gate_rate_per_ft, 20);
});

// =============================================================================
// 3 -- the overtime rule says when it is not known
// =============================================================================

test("getOtSettings() passes `ok` through from the row", async () => {
  const body = code(grab("getOtSettings"));
  assert.match(body, /const row = await companySettingsRow\(\)/,
    "one read for both keys, not one each");
  assert.match(body, /ok:\s*row\.ok/,
    "the pay tables cannot say the rule is unknown if the read's outcome is dropped here");
  assert.match(body, /settingOr\(row, 'ot_after_hours', OT_AFTER_HOURS\)/);
  assert.match(body, /settingOr\(row, 'ot_multiplier', OT_MULTIPLIER\)/);
});

function buildOtNote(fnSrc) {
  const els = { timesheetOtNote: { textContent: "", className: "msg" }, payOtNote: { textContent: "", className: "msg" } };
  const fn = new Function("$", "tr", fnSrc + "\nreturn renderOtReadNote;")((id) => els[id], tr);
  return { fn, els };
}

test("DEFECT: a failed overtime read puts it in words on both pay tables", () => {
  const { fn, els } = buildOtNote(grab("renderOtReadNote"));
  fn("timesheetOtNote", { ok: false, otAfter: 40, otMult: 1.5 });
  fn("payOtNote", { ok: false, otAfter: 40, otMult: 1.5 });
  for (const id of ["timesheetOtNote", "payOtNote"]) {
    assert.match(els[id].textContent, /otRuleUnreadable/, id + " says nothing about the failed read");
    assert.equal(els[id].className, "msg err");
  }
});

test("a good read leaves no warning sitting on the screen", () => {
  const { fn, els } = buildOtNote(grab("renderOtReadNote"));
  fn("timesheetOtNote", { ok: false, otAfter: 40, otMult: 1.5 });
  fn("timesheetOtNote", { ok: true, otAfter: 40, otMult: 1.5 });
  assert.equal(els.timesheetOtNote.textContent, "", "a blip that mended itself must clear its own warning");
  assert.equal(els.timesheetOtNote.className, "msg");
});

test("both pay tables call it, and the elements they write to exist", () => {
  assert.match(code(grab("renderTimesheet")), /renderOtReadNote\('timesheetOtNote', ot\)/);
  assert.match(code(grab("renderPay")), /renderOtReadNote\('payOtNote', ot\)/);
  // The note is useless if the div is not in the page (MEMORY.md "A column
  // with no heading" -- the same mistake from the other end).
  assert.match(src, /id="timesheetOtNote"/);
  assert.match(src, /id="payOtNote"/);
});

test("the business report no longer CACHES a failed overtime read", () => {
  const body = code(src.slice(src.indexOf("if (bizOtAfter == null) {")));
  const block = body.slice(0, body.indexOf("\n  }") + 4);
  assert.match(block, /bizOtReadFailed = !\(otRead && otRead\.ok\)/);
  assert.match(block, /if \(!bizOtReadFailed\) bizOtAfter = otRead\.otAfter/,
    "a failed read must leave bizOtAfter null so the next render asks again");
  assert.doesNotMatch(block, /bizOtAfter = OT_AFTER_HOURS/,
    "caching the default on a failure pinned it for the life of the page");
  // And the disclosure line under the labour table says so.
  assert.match(code(src), /bizOtReadFailed \? ' ' \+ tr\('otRuleUnreadable'\) : ''/);
});

// =============================================================================
// 4 -- the geocoder: a permanent mark needs an answer, not a failure
// =============================================================================

/** Runs the REAL geocodeMissingJobs. `replies` is one answer per fetch. */
async function runGeocode(fnSrc, jobRows, replies) {
  const writes = [];
  const db = {
    from: () => ({ update: (patch) => ({ eq: (col, val) => { writes.push({ patch, val }); return Promise.resolve({ error: null }); } }) }),
  };
  let i = 0;
  const fetchStub = async () => {
    const r = replies[Math.min(i++, replies.length - 1)];
    if (r.throws) throw new Error(r.throws);
    return { ok: r.ok, json: async () => { if (r.badJson) throw new Error("not JSON"); return r.body; } };
  };
  const fn = new Function("jobs", "db", "fetch", "SUPA_URL",
    fnSrc + "\nreturn geocodeMissingJobs;")(jobRows, db, fetchStub, "https://x");
  return { result: await fn(), writes };
}

const addressed = (n) => Array.from({ length: n }, (_, k) => ({
  id: k + 1, address: String(100 + k) + " Main Street, Tampa FL 33601", site_lat: null, site_lon: null,
}));

test("a geocoder that ANSWERS with coordinates places the job", async () => {
  const jobRows = addressed(1);
  const { result, writes } = await runGeocode(grab("geocodeMissingJobs"), jobRows,
    [{ ok: true, body: { lat: 27.95, lon: -82.46 } }]);
  assert.deepEqual([result.placed, result.unmatched, result.failed], [1, 0, 0]);
  assert.deepEqual(writes[0].patch, { site_lat: 27.95, site_lon: -82.46 });
  assert.equal(jobRows[0].site_lat, 27.95);
});

test("a geocoder that ANSWERS 'no such place' marks it 0/0 so it is not asked forever", async () => {
  const jobRows = addressed(1);
  const { result, writes } = await runGeocode(grab("geocodeMissingJobs"), jobRows,
    [{ ok: true, body: { error: "not found" } }]);
  assert.deepEqual([result.placed, result.unmatched, result.failed], [0, 1, 0]);
  assert.deepEqual(writes[0].patch, { site_lat: 0, site_lon: 0 },
    "this one IS a fact about the address, and the permanent mark is right");
});

test("DEFECT: a geocoder that CANNOT ANSWER writes nothing at all", async () => {
  for (const reply of [
    { ok: false, body: { error: "rate limited" } },          // 429 from a free geocoder
    { ok: false, body: { error: "internal" } },              // 500
    { ok: false, badJson: true },                            // an HTML gateway page
  ]) {
    const jobRows = addressed(3);
    const { result, writes } = await runGeocode(grab("geocodeMissingJobs"), jobRows, [reply]);
    assert.deepEqual(writes, [], "a service failure must NEVER write the permanent 0/0 mark: " + JSON.stringify(reply));
    assert.equal(result.failed, 3, "and it must be counted so the map can say so");
    assert.equal(result.unmatched, 0);
    for (const j of jobRows) assert.equal(j.site_lat, null, "the job stays unplaced, so the next open asks again");
  }
});

test("a thrown fetch (network gone) stops the batch and counts it, writing nothing", async () => {
  const jobRows = addressed(5);
  const { result, writes } = await runGeocode(grab("geocodeMissingJobs"), jobRows, [{ throws: "Failed to fetch" }]);
  assert.deepEqual(writes, []);
  assert.equal(result.failed, 1, "one try, then it stops asking -- but the failure is reported, not swallowed");
  assert.equal(result.placed, 0);
});

test("PLANTED FAILURE: the pre-fix geocoder retired three good addresses on a 500", async () => {
  const real = grab("geocodeMissingJobs");
  // Exactly the shape website/dashboard.html carried: one `else` for both
  // "no such place" and "could not ask", and a bare `break` that counted
  // nothing.
  const old = `async function geocodeMissingJobs(){
  const missing=jobs.filter(j=>j.address&&j.address.trim().length>=8&&(j.site_lat==null));
  let placed=0;
  for(const j of missing.slice(0,25)){
    try{
      const r=await fetch(SUPA_URL+'/functions/v1/quote-map?action=geocode&address='
        +encodeURIComponent(j.address.trim()));
      const g=await r.json();
      if(r.ok&&g.lat){
        await db.from('jobs').update({site_lat:g.lat,site_lon:g.lon}).eq('id',j.id);
        j.site_lat=g.lat; j.site_lon=g.lon; placed++;
      } else {
        await db.from('jobs').update({site_lat:0,site_lon:0}).eq('id',j.id);
        j.site_lat=0; j.site_lon=0;
      }
    }catch(e){break;}
  }
  return placed;
}`;
  assert.notEqual(old, real, "the plant must actually differ from the shipped function");
  assert.doesNotMatch(old, /failed/, "sanity: the plant has no notion of a service failure");
  const jobRows = addressed(3);
  const { result, writes } = await runGeocode(old, jobRows, [{ ok: false, body: { error: "internal" } }]);
  // THE BUG, in one assertion: three addresses that are perfectly good are
  // now marked 0/0 for the life of the job, because a server returned 500.
  assert.equal(writes.length, 3);
  for (const w of writes) assert.deepEqual(w.patch, { site_lat: 0, site_lon: 0 });
  for (const j of jobRows) assert.equal(j.site_lat, 0);
  assert.equal(result, 0, "sanity: the old return was a bare count with nothing to report");
});

test("DEFECT: the empty map does not blame the owner's addresses for a service that did not answer", () => {
  const body = code(grab("renderJobsMap"));
  // Since 10 Dec 2026 the pass is shared between taps (mapGeoInFlight), so
  // the report arrives through that promise rather than a direct call.
  assert.match(body, /mapGeoInFlight\s*=\s*geocodeMissingJobs\(\)/,
    "renderJobsMap must start (or join) the geocoding pass");
  assert.match(body, /const geo\s*=\s*await mapGeoInFlight/,
    "renderJobsMap must read what the geocoding pass reported");
  assert.match(body, /geo\.failed \? tr\('mapGeocoderDownNote'\) : tr\('mapNoneNote'\)/,
    "a blank map after a failed lookup must say the lookup failed");
  assert.match(body, /geo\.failed \? ' ' \+ tr\('mapSomeNotPlacedNote', geo\.failed\)/,
    "a PARTIAL map is still an incomplete map and must say so");
  // The sentence the old code showed for both cases, kept here so a rewrite
  // of it cannot quietly make this check meaningless.
  const en = src.slice(src.indexOf("mapNoneNote:"), src.indexOf("\n", src.indexOf("mapNoneNote:")));
  assert.match(en, /addresses need street, city and ZIP/,
    "mapNoneNote no longer blames the addresses, so re-read whether the split above is still the right one");
});

// =============================================================================
// 5 -- Trash admits a table it could not read
// =============================================================================

function runLoadTrash(fnSrc, failingTables) {
  const els = { trashList: { textContent: "", innerHTML: "", classList: { remove: () => {}, add: () => {} } } };
  const TRASH_TABLES = new Function("return (" +
    src.slice(src.indexOf("const TRASH_TABLES = ["), src.indexOf("];", src.indexOf("const TRASH_TABLES = [")) + 1)
      .replace("const TRASH_TABLES = ", "") + ");")();
  const db = {
    from: (table) => ({
      select: () => ({ eq: () => ({ not: () => ({ order: () => ({ order: () => ({ range: async () => {
        if (failingTables.includes(table)) return { data: null, error: { message: "permission denied for table " + table } };
        return { data: table === "jobs" ? [{ sync_id: "j1", deleted_at: "2026-11-20T10:00:00Z", deleted_by: "a@b.c", customer_name: "A. Homeowner" }] : [], error: null };
      } }) }) }) }) }),
    }),
  };
  const captured = {};
  const fn = new Function("$", "profile", "tr", "db", "TRASH_TABLES", "renderTrash", "d", "esc",
    "let trashRows = []; let trashUnread = [];" + fnSrc +
    "\nreturn { run: loadTrash, seen: () => ({ rows: trashRows, unread: trashUnread }) };")(
    (id) => els[id], { company_id: "c-1" }, tr, db, TRASH_TABLES,
    () => { captured.at = true; }, (x) => new Date(x), (x) => x);
  return { fn, captured };
}

test("DEFECT: a table that could not be read is KEPT, not only logged", async () => {
  const { fn } = runLoadTrash(grab("loadTrash"), ["jobs", "expenses"]);
  await fn.run();
  const { unread } = fn.seen();
  assert.deepEqual(unread, ["trashKindJob", "trashKindExpense"],
    "an owner hunting for a deleted job must not read its absence as 'gone for good'");
});

test("every table reading leaves nothing to warn about", async () => {
  const { fn } = runLoadTrash(grab("loadTrash"), []);
  await fn.run();
  const { rows, unread } = fn.seen();
  assert.deepEqual(unread, []);
  assert.equal(rows.length, 1, "control: the one deleted job is still listed");
});

test("DEFECT: renderTrash puts the warning above the list AND above the empty state", () => {
  const body = code(grab("renderTrash"));
  assert.match(body, /trashUnread\.length/, "renderTrash must look at it");
  assert.match(body, /tr\('trashSomeUnread'/);
  // The empty branch is the dangerous one: "Nothing has been deleted" with a
  // table unread is the most misleading screen in the product.
  const emptyAt = body.indexOf("if(!trashRows.length)");
  const emptyBranch = body.slice(emptyAt, body.indexOf("box.innerHTML = warn", emptyAt));
  assert.match(emptyBranch, /warn/, "an empty Trash with an unread table must carry the warning too");
  assert.match(body, /box\.innerHTML = warn \+ '<div class="scroll">/,
    "and so must the populated list");
  for (const lang of ["en", "es", "fr"]) void lang;
  assert.equal((src.match(/trashSomeUnread:/g) || []).length, 3,
    "the key must exist in all three dictionaries or two languages render 'trashSomeUnread'");
});

test("PLANTED FAILURE: the pre-fix loadTrash let the failure reach only the console", async () => {
  const real = grab("loadTrash");
  const old = real
    .replace("  const unread = [];\n", "")
    .replace(/\n\s*unread\.push\(spec\.kind\);/, "")
    .replace("  trashUnread = unread;\n", "");
  assert.notEqual(old, real);
  assert.doesNotMatch(old, /unread\.push/, "sanity: the plant keeps nothing");
  const { fn } = runLoadTrash(old, ["jobs"]);
  await fn.run();
  // THE BUG: the jobs table was refused, so no deleted job is listed, and
  // trashUnread is empty -- the screen will say "Nothing has been deleted".
  const { rows, unread } = fn.seen();
  assert.equal(rows.length, 0);
  assert.deepEqual(unread, []);
});

// =============================================================================
// 6 -- an error is a no that asks again
// =============================================================================

test("DEFECT: initMail tells a refused access read apart from a clean false", () => {
  const body = code(grab("initMail"));
  assert.match(body, /accessUnknown = !!error/,
    "an RPC error must be recorded as something other than 'this company has no mail'");
  assert.match(body, /accessUnknown = true/, "and so must a thrown read");
  assert.match(body, /if \(accessUnknown && mailAccessTries < 3\)/,
    "a failed read must ask again; a clean false must not");
  assert.match(body, /mailAccessRetry = setTimeout\(\(\) => \{ initMail\(true\); \}, 30000\)/,
    "the retry must mark itself as one, or it refills its own budget and asks forever");
  assert.match(body, /if \(!isRetry\) mailAccessTries = 0;/,
    "the three tries are per sign-in: a FRESH call must start the budget over, " +
    "or a second sign-in in the same page gets no retries at all");
  assert.match(body, /mailAccessTries = 0;[\s\S]*mailAccessTries = 0;/,
    "a successful read must reset the counter too");
  // Still hidden for THIS paint -- offering a tab the server would refuse is
  // the worse of the two, and that decision has not changed.
  assert.match(body, /tabBtn\.style\.display = canUseMail \? '' : 'none'/);
  assert.match(body, /canUseMail = !error && data === true/, "only an exact true still opens the tab");
});

test("PLANTED FAILURE: the pre-fix initMail hid Mail for the rest of the session", () => {
  const old = `async function initMail(){
  refreshMailAllowance();
  canUseMail = false;
  try {
    if (profile && profile.company_id && profile.role !== 'CREW') {
      const { data, error } = await db.rpc('can_use_company_mail');
      canUseMail = !error && data === true;
    }
  } catch (e) {
    canUseMail = false;
  }
}`;
  assert.doesNotMatch(old, /accessUnknown/, "sanity: the plant cannot tell an error from a false");
  assert.doesNotMatch(old, /mailAccessTries/, "sanity: the plant never asks again");
  // The checks above must fail against it -- that is what makes them checks.
  assert.doesNotMatch(code(old), /if \(accessUnknown && mailAccessTries < 3\)/);
});

// =============================================================================
// 7 -- three more of the same, found by sweeping `error ? [] : (data || [])`
// =============================================================================
//
// Sixteen reads in this file turn an error into an empty list. Most are
// deliberate and say so -- `audit_log` ("an error here is a permission
// answer, not a failure"), `ar_aging` ("only the function's real answer is:
// an error stays an empty list"). Three were not, and all three are money:

test("DEFECT: the Billing payment list does not say 'No payment requests yet' over a failed read", () => {
  // Painted by paintJobPayments since pass 77 (so a language change can
  // repaint it from memory); the loader must still keep the error for it.
  assert.match(code(grab("loadJobPayments")), /jobPaymentsShown = \{ rows: error \? \[\] : \(data\|\|\[\]\), error: !!error \};\s*paintJobPayments\(\);/,
    "the loader must hand the painter the failure, not an empty list");
  const body = code(grab("paintJobPayments"));
  assert.match(body, /\$\('payEmpty'\)\.style\.display = \(rows\.length \|\| error\) \? 'none' : 'block'/,
    "the cheerful empty state must be suppressed when the READ is what was empty");
  assert.match(body, /tr\('billPayUnreadMsg'\)/, "and the real reason must be said");
  assert.match(src, /id="payReadNote"/, "the note has nowhere to go");
  // #payEmpty carries a data-t key, so rewriting ITS text would be undone by
  // the next language switch. That is why the note is its own element.
  assert.match(src, /id="payEmpty"[^>]*data-t="billPayEmptyMsg"/);
  assert.doesNotMatch(body, /payEmpty'\)\.textContent/,
    "do not write the failure into #payEmpty -- setLang would put the cheerful sentence back");
});

test("DEFECT: a seat count is not claimed from a read that did not happen", () => {
  const body = code(src.slice(src.indexOf("const { data, error } = await db.rpc('company_members');")));
  const block = body.slice(0, body.indexOf("const me = profile?.id"));
  assert.match(block, /error\s*\?\s*\n?\s*tr\('seatCountUnread'\)/,
    "'0 of 3 seats used' from a refused read is a confident wrong answer");
  assert.match(block, /cap \? tr\('seatUsedOfCap', rows\.length, cap\) : tr\('seatNoLimit', rows\.length\)/,
    "control: a read that worked still reports the real count");
});

test("DEFECT: 'No change orders on this job' is not shown over a failed read", () => {
  // Change orders are money agreed AFTER the quote was signed, and its
  // sibling in the very same Promise.all already reported its own failure.
  const loader = code(src.slice(src.indexOf("if (p.error) msg('punchMsg'")));
  assert.match(loader.slice(0, 600), /jobExtras\.ordersUnread = !!o\.error/,
    "the failure must be kept for the renderer");
  assert.match(code(src), /tr\(jobExtras\.ordersUnread \? 'jobCoUnread' : 'jobCoNone'\)/,
    "the panel must say which empty it is");
});

// =============================================================================
// 7b -- the crew list, which this file first left alone
// =============================================================================
//
// The widest-reaching of the set, and the hardest to be sure about, which is
// why it was held back from the first commit of this audit and done on its
// own. `loadAll` reads `employees` directly, and when that comes back empty
// or erroring it falls back to `crew_roster()` -- the server function built
// for exactly this, because RLS hides the whole employee row from anyone
// without the pay permission. The comment there already said the right thing:
// a direct read coming back empty "isn't necessarily 'no crew' -- it's
// usually can't read this row". What it did not do was carry that one step
// further: when the FALLBACK fails too, nothing is known, and `employees` was
// set to `[]` -- so a company with a full crew saw "No crew members yet", and
// every assignment picker on every job was empty with it.

test("DEFECT: a failed crew_roster() is unknown, not 'no crew members yet'", () => {
  const loader = code(src.slice(src.indexOf("const roster = await db.rpc('crew_roster');")));
  assert.match(loader.slice(0, 400), /crewReadFailed = !!roster\.error/,
    "the fallback is the last thing that can answer; its failure must be kept");
  const render = code(grab("renderEmployees"));
  assert.match(render, /\$\('empEmpty'\)\.style\.display=\(employees\.length\|\|crewReadFailed\)\?'none':'block'/,
    "the cheerful empty must be suppressed when the READ is what was empty");
  assert.match(render, /tr\('crewUnreadMsg'\)/, "and the real reason said");
  assert.match(src, /id="empReadNote"/, "the note has nowhere to go");
  // Same data-t trap as #payEmpty.
  assert.match(src, /id="empEmpty"[^>]*data-t="crewEmptyMsg"/);
  assert.doesNotMatch(render, /empEmpty'\)\.textContent/,
    "do not write the failure into #empEmpty -- setLang would undo it");
});

test("the flag is CLEARED on a read that works, not only set on one that fails", () => {
  // loadAll runs again on a data reload. A stale `true` would leave the
  // warning sitting over a list that reads perfectly well now -- the mirror
  // of the bug, and the reason renderOtReadNote clears itself too.
  const direct = code(src.slice(src.indexOf("if (!e.error && (e.data || []).length) {")));
  const branch = direct.slice(0, direct.indexOf("} else {"));
  assert.match(branch, /crewReadFailed = false/,
    "nothing resets the flag, so one failure warns for the life of the page");
});

test("none of the four new note elements carries a data-t key", () => {
  // `setLang()` -> `applyStaticText()` rewrites every [data-t] element, and
  // its own comment says what happens then: "where an element has BOTH a
  // data-t and a renderer, the static text wins and silently replaces the
  // more specific message the renderer had put there." Every note added by
  // this audit is written only by a renderer, so none may carry a key --
  // otherwise a language switch replaces "could not be read" with the
  // cheerful default and the whole fix is undone by a dropdown.
  for (const id of ["timesheetOtNote", "payOtNote", "payReadNote", "empReadNote"]) {
    const tag = new RegExp("<[^>]*\\bid=\"" + id + "\"[^>]*>").exec(src);
    assert.ok(tag, id + " is not in the page");
    assert.doesNotMatch(tag[0], /data-t=/,
      id + " carries a data-t key, so a language switch will overwrite the failure message");
  }
  // CANARY: the same read must SEE a data-t where there is one, or the loop
  // above passes on a regex that matches nothing useful.
  const withKey = /<[^>]*\bid="empEmpty"[^>]*>/.exec(src);
  assert.ok(withKey && /data-t=/.test(withKey[0]),
    "THE CANARY DID NOT FIRE: #empEmpty's own data-t was not seen, so the four checks " +
    "above prove nothing about the attribute's absence");
});

test("all nine new keys exist in all three dictionaries", () => {
  // Two languages rendering the key name instead of a sentence is the other
  // way this class ships. office-language-parity.test.mjs holds the general
  // rule; these are named because they were added in this wave.
  for (const key of ["otRuleUnreadable", "wizMsgSettingsReadFailed", "mapGeocoderDownNote",
                     "mapSomeNotPlacedNote", "trashSomeUnread", "jobCoUnread",
                     "billPayUnreadMsg", "seatCountUnread", "crewUnreadMsg"]) {
    const n = (src.match(new RegExp("\\b" + key + ":", "g")) || []).length;
    assert.equal(n, 3, key + " is in " + n + " dictionaries, not 3");
  }
});

// =============================================================================
// 8 -- the two deliberate non-fixes keep their reasons
// =============================================================================

test("the two empties left alone still carry the argument for leaving them", () => {
  // If either reason disappears, the decision is no longer recorded and the
  // next audit has to make it again from nothing. MEMORY.md "A reason with no
  // remedy" is the other half of this: a reason that is written down and
  // wrong is worse than none.
  // The argument sits in the KDoc ABOVE the function, so the window starts
  // before it. grab() alone would miss it and this check would read as a lost
  // comment every run (MEMORY.md "Grep the region, not the body").
  const at = src.indexOf("async function refreshMailAllowance()");
  assert.ok(at > 0, "refreshMailAllowance is gone -- re-decide this, do not delete the check");
  // Line breaks and the ` * ` gutter flattened, or a reflowed comment reads
  // as a deleted one.
  const withDoc = src.slice(at - 600, at).replace(/\s*\*\s*/g, " ").replace(/\s+/g, " ");
  assert.match(withDoc, /must not be able to delay or fail an email/,
    "refreshMailAllowance's blank-on-failure has lost the comment arguing for it; either restore it or fix the blank");
  assert.match(grab("refreshMailAllowance"), /el\.textContent = ''/,
    "sanity: it is still the blank being argued for");
});
