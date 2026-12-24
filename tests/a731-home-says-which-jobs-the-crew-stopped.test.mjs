// a731: review of a729 (the office sees why a crew stopped a job).
//
// The strip was on the open job only, so the office still had to open the
// right job to learn a crew had walked off it: Home now has a line per stopped
// job. Two smaller faults of the strip are pinned here too: its words stayed
// in the old language after a language change, and "customer told" was
// stamped with this computer's clock, which a phone's blocked_at a little
// ahead of it turned into "Marked" followed by "NOT told".
//
// js/lib/crew-hold.mjs runs as it is; the page's detector is cut out of
// dashboard.html and run (as a542 does). Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  crewHoldShown, toldStampIso, crewStops, crewHoldStillMatters, crewHoldLine, crewHoldRowsWith, CREW_HOLD_LIST_COLUMNS,
} from "../website/js/lib/crew-hold.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const DASH = read("website/dashboard.html");
const fnBody = (start, end) => {
  const a = DASH.indexOf(start);
  assert.ok(a >= 0, start);
  const b = DASH.indexOf(end, a + start.length);
  assert.ok(b > a, end);
  return DASH.slice(a, b);
};

test("'customer told' is never stamped before the hold it is about", () => {
  const now = Date.parse("2026-12-23T10:00:00.000Z");
  // The usual case: the hold is older than now.
  assert.equal(toldStampIso("2026-12-22T15:00:00Z", now), "2026-12-23T10:00:00.000Z");
  // The phone's clock wrote the hold 90 seconds ahead of this computer's.
  const ahead = "2026-12-23T10:01:30.250Z";
  const stamp = toldStampIso(ahead, now);
  assert.equal(stamp, ahead);
  const shown = crewHoldShown({ blocked_reason: "dog", blocked_at: ahead, customer_notified_at: stamp });
  assert.ok(shown.toldAt, "the strip reads it as told about this hold");
  // Without the rule the same press reads as NOT told (what a729 did).
  assert.equal(crewHoldShown({ blocked_reason: "dog", blocked_at: ahead, customer_notified_at: new Date(now).toISOString() }).toldAt, null);
  // A Date (the strip's own `since`) keeps its milliseconds; no day at all is just now.
  assert.equal(toldStampIso(new Date(ahead), now), ahead);
  assert.equal(toldStampIso(null, now), "2026-12-23T10:00:00.000Z");
  assert.equal(toldStampIso("garbage", now), "2026-12-23T10:00:00.000Z");
});

test("crewStops: the stopped jobs that are still work to do, oldest first", () => {
  const jobs = [
    { id: 1, status: "ACCEPTED" }, { id: 2, status: "ACCEPTED" }, { id: 3, status: "COMPLETED" },
    { id: 4, status: "ACCEPTED", cancelled_at: "2026-12-20T00:00:00Z" }, { id: 5, status: "DECLINED" },
    { id: 6, status: "SENT" }, { id: 7, status: "ACCEPTED" },
  ];
  const rows = [
    { id: 2, blocked_reason: "Gate locked", blocked_at: "2026-12-22T15:00:00Z", customer_must_clear: "", customer_notified_at: "2026-12-22T16:00:00Z" },
    { id: 1, blocked_reason: "Dog in the yard", blocked_at: "2026-12-21T15:00:00Z", customer_must_clear: "the dog", customer_notified_at: null },
    { id: 3, blocked_reason: "finished since", blocked_at: "2026-12-01T15:00:00Z" },
    { id: 4, blocked_reason: "cancelled since", blocked_at: "2026-12-01T15:00:00Z" },
    { id: 5, blocked_reason: "declined since", blocked_at: "2026-12-01T15:00:00Z" },
    { id: 6, blocked_reason: "   ", blocked_at: "2026-12-01T15:00:00Z" },
    { id: 99, blocked_reason: "not in this login's list (trash, a test job)", blocked_at: "2026-12-01T15:00:00Z" },
    // An earlier hold's stamp: not told about this one.
    { id: 7, blocked_reason: "Hedge on the line", blocked_at: "2026-12-23T09:00:00Z", customer_notified_at: "2026-12-10T09:00:00Z" },
    null,
  ];
  const got = crewStops(jobs, rows);
  assert.deepEqual(got.map((s) => s.job.id), [1, 2, 7]);
  assert.equal(got[0].hold.reason, "Dog in the yard");
  assert.equal(got[0].hold.mustClear, "the dog");
  assert.equal(got[0].hold.toldAt, null);
  assert.ok(got[1].hold.toldAt);
  assert.equal(got[2].hold.toldAt, null);
  // Nothing read yet, or nothing stopped: nothing claimed.
  assert.deepEqual(crewStops(jobs, null), []);
  assert.deepEqual(crewStops(null, rows), []);
  assert.deepEqual(crewStops(jobs, []), []);
  // Ids compare as text (a uuid here, a number there).
  assert.equal(crewStops([{ id: "8" }], [{ id: 8, blocked_reason: "x" }]).length, 1);
});

test("crewHoldLine: one line for a list, cut with an ellipsis", () => {
  assert.equal(crewHoldLine("Gate locked\n\n dog\u0007 loose "), "Gate locked dog loose");
  const long = crewHoldLine("x".repeat(500));
  assert.equal(Array.from(long).length, 140);
  assert.ok(long.endsWith("…"));
  assert.equal(crewHoldLine(null), "");
});

test("crewHoldRowsWith: one job's fresh row replaces its old one; a cleared reason takes it out", () => {
  const rows = [{ id: 1, blocked_reason: "dog", customer_notified_at: null }, { id: 2, blocked_reason: "gate" }];
  const told = crewHoldRowsWith(rows, 1, { blocked_reason: "dog", customer_notified_at: "2026-12-23T10:00:00Z" });
  assert.equal(told.length, 2);
  assert.equal(told.find((r) => r.id === 1).customer_notified_at, "2026-12-23T10:00:00Z");
  assert.equal(rows[0].customer_notified_at, null, "the old list is not changed in place");
  assert.deepEqual(crewHoldRowsWith(rows, "1", { blocked_reason: "" }).map((r) => r.id), [2]);
  assert.deepEqual(crewHoldRowsWith(rows, 3, { blocked_reason: "hedge" }).map((r) => r.id), [1, 2, 3]);
  assert.equal(crewHoldRowsWith(null, 1, { blocked_reason: "dog" }), null, "one job's answer is not the whole list");
});

// ------------------------------------------------------------ the office --

test("Home: one line per stopped job, saying whether the customer was told", () => {
  const at = DASH.indexOf("if (alertOn('crew_stopped'))");
  assert.ok(at > DASH.indexOf("function renderDash(){"), "inside renderDash");
  const block = DASH.slice(at, DASH.indexOf("}));", at) + 4);
  const run = (jobs, crewHolds, muted = false) => {
    const items = [];
    new Function("alertOn", "crewStops", "crewHoldLine", "jobs", "crewHolds", "items", "tr", "name", block)(
      () => !muted, crewStops, crewHoldLine, jobs, crewHolds, items,
      (k, ...a) => [k, ...a].join("~"), (j) => j.customer_name);
    return items;
  };
  const jobs = [{ id: "a", customer_name: "Pat TESTONLY", status: "ACCEPTED" }, { id: "b", customer_name: "Lee TESTONLY", status: "ACCEPTED" }];
  const rows = [
    { id: "a", blocked_reason: "Gate locked\nno key", blocked_at: "2026-12-22T15:00:00Z", customer_notified_at: null },
    { id: "b", blocked_reason: "Dog", blocked_at: "2026-12-21T15:00:00Z", customer_notified_at: "2026-12-21T16:00:00Z" },
  ];
  const items = run(jobs, rows);
  assert.deepEqual(items.map((i) => i.key), ["crew_stopped:b", "crew_stopped:a"]);
  assert.equal(items[1].text, "alertTxtCrewStopped~Pat TESTONLY~Gate locked no key alertTxtCrewStoppedNotTold");
  assert.equal(items[0].text, "alertTxtCrewStopped~Lee TESTONLY~Dog alertTxtCrewStoppedTold");
  assert.equal(items[1].id, "a", "pressing the line opens the job");
  assert.equal(items[1].severity, "warn");
  // Telling the customer moves the fingerprint, so a dismissed "NOT told" does not linger.
  assert.equal(items[1].fp, "2026-12-22T15:00:00.000Z|nottold");
  assert.equal(items[0].fp, "2026-12-21T15:00:00.000Z|told");
  assert.deepEqual(run(jobs, rows, true), [], "switched off in Your alerts");
  assert.deepEqual(run(jobs, null), [], "the read has not answered: nothing claimed");
});

test("the new alert is filed everywhere an alert must be, in en, es and fr", () => {
  const obj = (name) => fnBody(`const ${name} = `, "\n};");
  assert.match(fnBody("const ALERT_DEFS = [", "\n];"), /\{ key:'crew_stopped',\s+labelKey:'alertCrewStopped' \}/);
  assert.match(obj("ALERT_SEVERITY"), /\bcrew_stopped:\s+'warn'/);
  assert.match(obj("ALERT_TOPIC"), /\bcrew_stopped:'field'/);
  assert.match(obj("BRIEFING_SECTION_BY_KEY"), /\bcrew_stopped:'production'/);
  for (const lang of ["en", "es", "fr"]) {
    const src = read(`website/js/i18n/${lang}.mjs`);
    for (const k of ["alertCrewStopped", "alertTxtCrewStopped", "alertTxtCrewStoppedNotTold", "alertTxtCrewStoppedTold", "lwCrewHolds"])
      assert.match(src, new RegExp(`\\b${k}:'[^']+'`), `${lang} ${k}`);
    assert.equal((src.match(/\balertTxtCrewStopped:'[^']*'/)[0].match(/%s/g) ?? []).length, 2, `${lang}: the job and the reason`);
  }
});

test("the read beside the job list: live jobs with a reason, a failure named, the last answer kept", () => {
  assert.equal(CREW_HOLD_LIST_COLUMNS, "id, blocked_reason, blocked_at, customer_must_clear, customer_notified_at");
  const load = fnBody("async function loadCrewHolds(){", "\n}\n");
  assert.match(load, /db\.from\('jobs'\)\.select\(CREW_HOLD_LIST_COLUMNS\)\s*\.neq\('blocked_reason', ''\)\.is\('deleted_at', null\)/);
  assert.match(load, /if \(!res\.error\) crewHolds = res\.data \|\| \[\];/, "a failed read keeps what was there");
  assert.match(load, /catch \(e\) \{[\s\S]*return \{ error:/, "never throws into loadAll");
  assert.match(DASH, /const crewHoldsLoad = loadCrewHolds\(\);/);
  assert.match(DASH, /reportLoadIssue\('lwCrewHolds', await crewHoldsLoad\);/);
});

test("the strip follows a language change from memory, and Home follows the strip", () => {
  const draw = fnBody("function paintCrewHoldWords(){", "\n}\n");
  assert.doesNotMatch(draw, /await|db\.|readCrewHold|quoteSendCompanyFacts/, "no read in a repaint (a310)");
  assert.doesNotMatch(draw, /innerHTML/, "the crew's words are text, never markup");
  assert.match(draw, /if \(on\.facts\) on\.letter = crewHoldLetterOf\(openJob, on\);/, "the letter changes language with the strip");
  // A reason nobody emptied on a job finished since: no strip saying "NOT told" for ever.
  assert.match(draw, /const hold = on && crewHoldStillMatters\(openJob\) \? on\.hold : null;\n  box\.style\.display = hold \? '' : 'none';/);
  assert.equal(crewHoldStillMatters({ status: "ACCEPTED" }), true);
  assert.equal(crewHoldStillMatters({ status: "COMPLETED" }), false);
  assert.equal(crewHoldStillMatters({ status: "DECLINED" }), false);
  assert.equal(crewHoldStillMatters({ status: "ACCEPTED", cancelled_at: "2026-12-20T00:00:00Z" }), false);
  assert.equal(crewHoldStillMatters(null), false);
  const panels = fnBody("function repaintJobSheetForLang(){", "\n}\n");
  assert.match(panels, /\bpaintCrewHoldWords\b/);
  // The company's name and phone are read once per strip, not once per letter.
  const letterFor = fnBody("async function crewHoldLetterFor(", "\n}\n");
  assert.match(letterFor, /if \(!on\.facts\) on\.facts = await quoteSendCompanyFacts\(\);/);

  const paint = fnBody("async function paintCrewHold(", "function paintCrewHoldWords(){");
  assert.match(paint, /if \(row\) noteCrewHoldRow\(j\.id, row\);/, "a failed read changes nothing on Home");
  const note = fnBody("function noteCrewHoldRow(", "\n}\n");
  assert.match(note, /if \(!Array\.isArray\(crewHolds\)\) return;/);
  assert.match(note, /crewHolds = crewHoldRowsWith\(crewHolds, jobId, row\);/);
  assert.match(note, /if \(said\(\) === before\) return;/, "Home is drawn again only when something changed");
});

test("both writers of 'customer told' stamp through toldStampIso", () => {
  const after = fnBody("async function markCrewHoldToldAfterEmail(", "async function markCrewHoldToldByHand(");
  assert.match(after, /const at = toldStampIso\(held, Date\.now\(\)\);/);
  assert.match(after, /markCrewHoldTold\(db, jobId, at\)/);
  const hand = fnBody("async function markCrewHoldToldByHand(", "\n}\n");
  assert.match(hand, /markCrewHoldTold\(db, j\.id, toldStampIso\(\(stored && stored\.blocked_at\) \|\| on\.hold\.since, Date\.now\(\)\)\)/);
  assert.doesNotMatch(DASH, /markCrewHoldTold\(db, [^)]*new Date\(\)\.toISOString\(\)/);
});
