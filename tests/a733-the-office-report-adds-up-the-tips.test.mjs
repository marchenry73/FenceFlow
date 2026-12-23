// a733: the office's report adds up the tips.
//
// a732 put the phone's tip (jobs.tip_amount) on the office job sheet, but the
// office's Reports tab still had no "Tips" line, where the phone's report has
// had one for months (ReportsViewModel.tipsToInstallers, shown above 0 only).
// The office now shows one line between the statement and "Needs your
// attention", by the phone's rule (a job counts on scheduledDate ?: createdAt),
// outside Collected, the contract value and the profit, and only to a login
// that sees money.
//
// js/lib/job-tip.mjs runs as it is; the page's wiring is read as text. Nothing
// touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tipsOfPeriod, tipsLineHtml } from "../website/js/lib/job-tip.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const DASH = read("website/dashboard.html");
const VM = read("app/src/main/java/com/fenceestimator/app/ui/reports/ReportsViewModel.kt");
const SCREEN = read("app/src/main/java/com/fenceestimator/app/ui/reports/ReportsScreen.kt");
const fnBody = (start, end) => {
  const a = DASH.indexOf(start);
  assert.ok(a >= 0, start);
  const b = DASH.indexOf(end, a + start.length);
  assert.ok(b > a, end);
  return DASH.slice(a, b);
};

// The report's own window test, as inPeriod does it.
const from = new Date("2026-12-01T00:00:00"), to = new Date("2026-12-31T23:59:59");
const inWindow = (s) => !!s && new Date(s) >= from && new Date(s) <= to;

test("a tip counts on the day the job is booked for, else the day it was made", () => {
  const t = tipsOfPeriod([
    { sync_id: "a", tip_amount: 40, scheduled_date: "2026-12-10T14:00:00Z", created_at: "2026-10-01T00:00:00Z" },
    { sync_id: "b", tip_amount: 25, scheduled_date: null, created_at: "2026-12-05T12:00:00Z" },
    // Made in the window but booked for next month: not this period's.
    { sync_id: "c", tip_amount: 99, scheduled_date: "2027-01-08T14:00:00Z", created_at: "2026-12-02T00:00:00Z" },
  ], inWindow);
  assert.equal(t.total, 65);
  assert.deepEqual(t.rows.map(r => r.job.sync_id), ["a", "b"]);
});

test("no tip, a zero, a minus or rubbish adds nothing", () => {
  const day = "2026-12-10T14:00:00Z";
  const t = tipsOfPeriod([
    { tip_amount: 0, scheduled_date: day }, { tip_amount: null, scheduled_date: day },
    { tip_amount: -5, scheduled_date: day }, { tip_amount: "abc", scheduled_date: day },
    { tip_amount: Infinity, scheduled_date: day }, { scheduled_date: day }, null,
  ], inWindow);
  assert.equal(t.total, 0);
  assert.equal(t.rows.length, 0);
  assert.deepEqual(tipsOfPeriod(null, inWindow), { total: 0, rows: [] });
});

test("cents add up without float dust, biggest tip first", () => {
  const day = "2026-12-10T14:00:00Z";
  const t = tipsOfPeriod([
    { sync_id: "x", tip_amount: 0.1, scheduled_date: day },
    { sync_id: "y", tip_amount: "20.2", scheduled_date: day },
    { sync_id: "z", tip_amount: 0.2, scheduled_date: day },
  ], inWindow);
  assert.equal(t.total, 20.5);
  assert.deepEqual(t.rows.map(r => r.job.sync_id), ["y", "z", "x"]);
});

test("the line says the total, the number of jobs, and that it is outside the totals", () => {
  const fmt = (dict) => (k, ...a) => { let i = 0; return String(dict[k]).replace(/%s/g, () => a[i++]); };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const money = (v) => "$" + Number(v).toFixed(2);
  const one = { total: 40, rows: [{ job: {}, amount: 40 }] };
  const html = tipsLineHtml(one, { tr: fmt(en), esc, money });
  assert.match(html, /^<button type="button"><b>/);
  assert.match(html, /Tips to the crew: \$40\.00/);
  assert.match(html, /On 1 job\./);
  assert.match(html, /not counted in what was collected, the contract value or the profit/);
  assert.match(tipsLineHtml({ total: 65, rows: [{}, {}] }, { tr: fmt(en), esc, money }), /On 2 jobs\./);
  assert.equal(tipsLineHtml({ total: 0, rows: [] }, { tr: fmt(en), esc, money }), "");
  assert.equal(tipsLineHtml(null, { tr: fmt(en), esc, money }), "");
  // Spanish says "cuadrilla" for the crew (a288), French "équipe".
  assert.match(tipsLineHtml(one, { tr: fmt(es), esc, money }), /Propinas para la cuadrilla: \$40\.00/);
  assert.match(tipsLineHtml(one, { tr: fmt(fr), esc, money }), /Pourboires pour l’équipe : \$40\.00/);
});

test("every word is in English, Spanish and French", () => {
  for (const k of ["rfTipsHead", "rfTipsBody", "rfTipsXpTitle", "rfTipsXpHow", "rfTipsXpRows", "rfJobsOne", "rfJobsMany"]) {
    for (const [name, dict] of [["en", en], ["es", es], ["fr", fr]]) {
      assert.equal(typeof dict[k], "string", `${name}.${k}`);
      assert.ok(dict[k].length > 0, `${name}.${k}`);
    }
    assert.notEqual(es[k], en[k], `es.${k} is translated`);
    assert.notEqual(fr[k], en[k], `fr.${k} is translated`);
  }
  for (const k of ["rfTipsHead", "rfTipsBody"]) {
    for (const dict of [en, es, fr]) assert.equal((dict[k].match(/%s/g) || []).length, 1, k);
  }
});

test("the page draws it only for a login that sees money, outside every total", () => {
  const body = fnBody("async function renderReports(){", "\n}\n");
  assert.match(body, /const tips = heroMoney \? tipsOfPeriod\(jobs, inPeriod\) : \{ total: 0, rows: \[\] \};/);
  assert.match(body, /\$\('repTips'\)\.hidden = !html;/);
  assert.match(body, /\$\('repTips'\)\.querySelector\('button'\)\.addEventListener\('click', \(\) => showExplain\(/);
  // Drawn after the heroMoney decision exists, and never added into a total.
  assert.ok(body.indexOf("const heroMoney") < body.indexOf("tipsOfPeriod("));
  assert.doesNotMatch(body, /(collected|profit|quotedIn)\s*[+-]?=[^;\n]*tips/);
  assert.match(DASH, /import \{[^}]*tipsOfPeriod, tipsLineHtml[^}]*\} from '\.\/js\/lib\/job-tip\.mjs';/);
  // The box sits on the report sheet, hidden until there is something to say.
  assert.match(DASH, /<div class="rf-tips" id="repTips" hidden><\/div>\s*<div class="rf-act">/);
});

test("the line is a 44px button on theme tokens, padded like the sheet at 360px", () => {
  assert.match(DASH, /\.rf-tips button\{[^}]*min-height:44px[^}]*color:var\(--text\)/);
  assert.match(DASH, /\.rf-tips span\{[^}]*color:var\(--muted\)/);
  assert.match(DASH, /\.rf-act,\.rf-tips\{padding-left:18px;padding-right:18px\}/);
});

test("the rule is the phone's own", () => {
  // If the phone changes how it dates a job or which tips it counts, this
  // file must change with it.
  assert.match(VM, /private fun jobDate\(job: Job\): Long = job\.scheduledDate \?: job\.createdAt/);
  assert.match(VM, /tipsToInstallers = jobs\.sumOf \{ it\.tipAmount \}/);
  assert.match(SCREEN, /if \(totals\.tipsToInstallers > 0\.0\)/);
});
