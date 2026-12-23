// a734: the weekly timesheet says when a day's clock taps were away from the
// job or had no location.
//
// Location at clock in / out (r122, a713) put the place under each punch on
// Time > Clock In / Out, but the Weekly timesheet, where a week is checked
// before pay, said nothing: a day clocked a mile from the job read like any
// other. Each day line now carries one red note when a punch of that day was
// away or had no location, by clock-place.mjs's own readPunch verdicts. A
// company that does not record the place (no clock_*_fix) sees nothing new.
//
// js/lib/clock-place.mjs runs as it is; the page's wiring is read as text.
// Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { punchFlags, punchFlagHtml, readPunch } from "../website/js/lib/clock-place.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const DASH = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const fnBody = (start, end) => {
  const a = DASH.indexOf(start);
  assert.ok(a >= 0, start);
  const b = DASH.indexOf(end, a + start.length);
  assert.ok(b > a, end);
  return DASH.slice(a, b);
};
const fmt = (dict) => (k, ...a) => { let i = 0; return String(dict[k]).replace(/%s/g, () => a[i++]); };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const JOB = { sync_id: "j1", site_lat: 40.0, site_lon: -75.0 };
const jobOf = () => JOB;
const at = (which, extra = {}) => ({ [`clock_${which}_fix`]: "ok", [`clock_${which}_lat`]: 40.0, [`clock_${which}_lng`]: -75.0, ...extra });
// About 0.01 degrees of latitude north: some 3,600 ft from the job.
const far = (which) => at(which, { [`clock_${which}_lat`]: 40.01 });

test("a day clocked at the job, or never stamped, has nothing to flag", () => {
  assert.deepEqual(punchFlags([{ ...at("in"), ...at("out") }], jobOf, 500), { away: 0, none: 0 });
  // A company that does not record the place: no fix on either punch.
  assert.deepEqual(punchFlags([{ started_at: "x", ended_at: "y" }], jobOf, 500), { away: 0, none: 0 });
  assert.deepEqual(punchFlags(null, jobOf, 500), { away: 0, none: 0 });
  assert.equal(punchFlagHtml({ away: 0, none: 0 }, fmt(en), esc), "");
  assert.equal(punchFlagHtml(null, fmt(en), esc), "");
});

test("punches away and without a location are counted, by readPunch's own verdicts", () => {
  const shifts = [
    { ...far("in"), ...at("out") },                               // in away
    { ...at("in"), clock_out_fix: "denied" },                      // out no location
    { ...far("in"), ...far("out") },                               // both away
    null,
  ];
  assert.equal(readPunch(shifts[0], "in", JOB, 500).verdict, "away");
  assert.equal(readPunch(shifts[1], "out", JOB, 500).verdict, "no-location");
  assert.deepEqual(punchFlags(shifts, jobOf, 500), { away: 3, none: 1 });
  // The company's radius decides: at 5,280 ft the same taps are at the job.
  assert.deepEqual(punchFlags(shifts, jobOf, 5280), { away: 0, none: 1 });
  // A job with no point on the map is not "away" (the Clock In / Out row says why).
  assert.deepEqual(punchFlags([far("in")], () => ({ site_lat: 0, site_lon: 0 }), 500), { away: 0, none: 0 });
});

test("the note reads in every language, one and many", () => {
  assert.equal(punchFlagHtml({ away: 1, none: 0 }, fmt(en), esc),
    ' <span class="sub clock-place-flag">(1 clock tap away from the job)</span>');
  assert.equal(punchFlagHtml({ away: 2, none: 1 }, fmt(en), esc),
    ' <span class="sub clock-place-flag">(2 clock taps away from the job; 1 clock tap with no location)</span>');
  assert.match(punchFlagHtml({ away: 0, none: 3 }, fmt(en), esc), /\(3 clock taps with no location\)/);
  assert.match(punchFlagHtml({ away: 2, none: 0 }, fmt(es), esc), /\(2 marcaciones lejos del trabajo\)/);
  assert.match(punchFlagHtml({ away: 0, none: 1 }, fmt(fr), esc), /\(1 pointage sans position\)/);
  for (const k of ["timesheetPlaceAwayOne", "timesheetPlaceAwayMany", "timesheetPlaceNoneOne", "timesheetPlaceNoneMany"]) {
    for (const [name, dict] of [["en", en], ["es", es], ["fr", fr]]) assert.equal(typeof dict[k], "string", `${name}.${k}`);
    assert.notEqual(es[k], en[k]); assert.notEqual(fr[k], en[k]);
  }
  for (const dict of [en, es, fr]) {
    assert.equal((dict.timesheetPlaceAwayMany.match(/%s/g) || []).length, 1);
    assert.equal((dict.timesheetPlaceNoneMany.match(/%s/g) || []).length, 1);
  }
});

test("the timesheet's day line carries the note, judged by the company's radius", () => {
  const body = fnBody("function renderTimesheet(ot){", "\n}\n");
  assert.match(body, /entry\.shifts\.push\(t\);/);
  assert.match(body, /const placeNote = punchFlagHtml\(punchFlags\(e\.shifts, t => jobBySync\(t\.job_sync_id\), clockPlaceRadiusFt\), tr, esc\);/);
  assert.match(body, /'h' \+ breakNote \+ placeNote \+/);
  assert.match(DASH, /import \{ punchFlags, punchFlagHtml \} from '\.\/js\/lib\/clock-place\.mjs';/);
  // In red on the theme token, like the Clock In / Out rows.
  assert.match(DASH, /#timesheetRows \.sub\.clock-place-flag\{color:var\(--bad\)\}/);
  // The radius is read before the timesheet is drawn.
  const time = fnBody("async function renderTime(){", "\n}\n");
  assert.ok(time.indexOf("await loadClockPlaceRadius();") < time.indexOf("renderTimesheet(ot);"));
});
