// a278 -- THE NEW-JOB WIZARD'S "SCHEDULE & PAPERWORK" STEP SPEAKS THE
// OFFICE'S LANGUAGE.
//
//   node --test tests/a278-office-wizard-schedule-speaks-the-office-language.test.mjs
//
// WHY THIS EXISTS. a273/a274/a277 translated every other wizard step. Step 6
// stayed English on a Spanish or French office: the three panel headings, the
// date / hours / crew labels, "Unassigned", the deposit sentence that tells the
// estimator the quote page asks the customer for exactly this amount, and every
// HOA and permit label and status. The labels reuse the job sheet's jobLabel* /
// jobOpt* keys, because these inputs write the same job columns.
//
// WHAT IT CHECKS.
//   1. None of the old English literals are left (with a positive control).
//   2. wizStepScheduleHtml, run for real in es and fr, shows no English; English
//      reads exactly as before; the ids and stored option values are untouched,
//      and the saved status is still the selected option.
//   3. A crew member's name and sync id are escaped; a nameless one reads as the
//      translated "Unnamed".
//   4. Every key used exists in en/es/fr with the same %s count; the new ones are
//      translated.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8").split("\r\n").join("\n");

const head = "function wizStepScheduleHtml(){";
const i = html.indexOf(head);
assert.ok(i >= 0, `missing: ${head}`);
// The date box reads the job's day through localDayInput (a342), so it rides along.
const dayHead = "function localDayInput(s){";
const di = html.indexOf(dayHead);
assert.ok(di >= 0, `missing: ${dayHead}`);
const src = html.slice(di, html.indexOf("\n}\n", di)) + "\n}\n" + html.slice(i, html.indexOf("\n}\n", i)) + "\n}";
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const lang = {};
for (const c of ["en", "es", "fr"]) {
  lang[c] = (await import(pathToFileURL(resolve(ROOT, `website/js/i18n/${c}.mjs`)).href)).default;
}
const trFor = (c) => (key, ...args) => {
  const out = lang[c][key] || lang.en[key] || "";
  let n = 0;
  return out.replace(/%s/g, (m) => (n < args.length ? String(args[n++]) : m));
};
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const JOB = { scheduled_date: "2026-12-14T13:00:00.000Z", estimated_duration_hours: 6, assigned_employee_sync_id: "e2",
  deposit_amount: 250, hoa_name: "Oak Ridge", hoa_email: "board@example.com", hoa_approval_status: "DENIED",
  permit_number: "P-17", permit_status: "PENDING" };
const CREW = [{ sync_id: "e1", name: "Ana <b>", is_active: true }, { sync_id: "e2", name: "", is_active: true },
  { sync_id: 'x"y', name: "Bo" }, { sync_id: "gone", name: "Old", is_active: false }];

const render = (c, job = JOB, employees = CREW) =>
  new Function("wiz", "employees", "tr", "esc", src + "\nreturn wizStepScheduleHtml();")({ job }, employees, trFor(c), esc);
const shown = (out) => out.replace(/<[^>]*>/g, " ");

test("the Schedule step has none of the old English literals", () => {
  const OLD = [">Schedule<", ">Scheduled date<", ">Estimated hours<", ">Assigned crew<", ">Unassigned<", "'Unnamed'",
    ">Deposit<", "leave blank to ask", ">HOA &amp; permits<", ">HOA name<", ">HOA email<", ">HOA status<",
    ">Not required<", ">Pending<", ">Approved<", ">Denied<", ">Permit number<", ">Permit status<"];
  // POSITIVE CONTROL: the old lines are caught.
  const old = `<div class="panel"><h2>Schedule</h2> ${"${esc(e.name)||'Unnamed'}"} <option value="">Unassigned</option>`;
  assert.deepEqual(OLD.filter((s) => old.includes(s)), [">Schedule<", ">Unassigned<", "'Unnamed'"]);
  for (const english of OLD) assert.ok(!code(src).includes(english), `"${english}" is still hard-coded`);
});

test("rendered for real in Spanish and French, the step has no English left", () => {
  const ENGLISH = ["Schedule", "Scheduled", "Estimated", "Assigned", "Unassigned", "Unnamed", "Deposit", "leave blank",
    "name", "email", "status", "Not required", "Pending", "Approved", "Denied", "Permit"];
  for (const c of ["es", "fr"]) {
    const text = shown(render(c));
    for (const s of ENGLISH) {
      assert.ok(!new RegExp(`(?<!\\p{L})${s}(?!\\p{L})`, "u").test(text), `English in ${c}: "${s}"\n${text}`);
    }
    for (const k of ["wizSchedHead", "wizDepositHead", "jobSecHoa", "wizDepositLbl", "jobLabelScheduledDate",
      "jobLabelEstHours", "jobLabelAssignedCrew", "jobHdrUnassigned", "jobLabelHoaName", "jobLabelHoaEmail",
      "jobLabelHoaStatus", "jobLabelPermitNumber", "jobLabelPermitStatus", "jobOptNotRequired", "jobOptPending",
      "jobOptApproved", "jobOptDenied", "jobCrewUnnamed"]) {
      assert.ok(render(c).includes(esc(lang[c][k])), `${c}: Schedule step is missing ${k}`);
    }
  }
  const en = render("en");
  for (const s of ["<h2>Schedule</h2>", "Scheduled date", "Estimated hours", "Assigned crew", '<option value="">Unassigned</option>',
    "<h2>Deposit</h2>", "Deposit ($) — leave blank to ask for nothing up front.", "<h2>HOA &amp; permits</h2>",
    "HOA name", "HOA email", "HOA status", "Permit number", "Permit status", ">Not required<", ">Denied<"]) {
    assert.ok(en.includes(s), `en lost: ${s}`);
  }
  const fr = render("fr");
  for (const id of ["wz_sched_date", "wz_sched_hours", "wz_sched_crew", "wz_deposit", "wz_hoa_name", "wz_hoa_email",
    "wz_hoa_status", "wz_permit_number", "wz_permit_status"]) assert.ok(fr.includes(`id="${id}"`), `fr lost #${id}`);
  // The stored codes stay the option values, and the job's status is the one selected.
  const hoa = fr.slice(fr.indexOf('id="wz_hoa_status"'), fr.indexOf("</select>", fr.indexOf('id="wz_hoa_status"')));
  assert.deepEqual([...hoa.matchAll(/value="([A-Z_]+)"/g)].map((m) => m[1]), ["NOT_REQUIRED", "PENDING", "APPROVED", "DENIED"]);
  assert.deepEqual([...hoa.matchAll(/value="([A-Z_]+)" selected/g)].map((m) => m[1]), ["DENIED"]);
  const permit = fr.slice(fr.indexOf('id="wz_permit_status"'));
  assert.match(permit, /value="PENDING" selected/);
  assert.equal((permit.slice(0, permit.indexOf("</select>")).match(/ selected/g) || []).length, 1);
  assert.match(fr, /id="wz_sched_date" type="date" value="2026-12-14"/);
  assert.match(fr, /id="wz_deposit" type="number" step="1" value="250"/);
});

test("crew options escape what they show and say 'Unnamed' in the office's language", () => {
  const es = render("es");
  assert.ok(es.includes("Ana &lt;b&gt;") && !es.includes("Ana <b>"), "a crew name is not escaped");
  assert.ok(es.includes('value="x&quot;y"'), "a crew sync id is not escaped");
  assert.match(es, new RegExp(`<option value="e2" selected>${esc(lang.es.jobCrewUnnamed)}</option>`));
  assert.ok(!es.includes('value="gone"'), "an inactive crew member is offered");
  // No job status set at all: nothing is selected, nothing throws.
  const blank = render("fr", {}, []);
  assert.ok(!/ selected/.test(blank), "a blank job pre-selects a status");
});

test("every key the step uses exists in en/es/fr with the same %s count", () => {
  const used = new Set();
  for (const m of code(src).matchAll(/\b(?:tr|L|opt)\([^)]*?'([A-Za-z][A-Za-z0-9_]+)'\s*\)/g)) used.add(m[1]);
  for (const k of ["jobCrewUnnamed", "wizSchedHead", "jobOptDenied"]) assert.ok(used.has(k), `scan missed ${k}`);
  assert.ok(used.size >= 18, `expected 18+ keys, found ${used.size}`);
  const count = (s) => (s.match(/%s/g) || []).length;
  for (const key of used) {
    for (const c of ["en", "es", "fr"]) {
      assert.ok(typeof lang[c][key] === "string" && lang[c][key].trim(), `${c}.${key} missing`);
      assert.equal(count(lang[c][key]), count(lang.en[key]), `${c}.${key} has the wrong number of %s`);
    }
  }
  for (const key of ["wizSchedHead", "wizDepositHead", "wizDepositLbl"]) {
    assert.ok(used.has(key), `${key} is defined but no longer used`);
    assert.notEqual(lang.es[key], lang.en[key], `es.${key} is English`);
    assert.notEqual(lang.fr[key], lang.en[key], `fr.${key} is English`);
  }
});

// The wizard's HOA panel writes the same job columns as the job sheet's
// #panelHoa, so it carries the same heading key rather than a near-copy that
// drifted ("HOA & permits" vs "HOA & Permits" in English).
test("the wizard's HOA heading is the job sheet's own (one key, one wording)", () => {
  assert.match(html, /<div class="panel" id="panelHoa"><h2 data-t="jobSecHoa">/, "job sheet's HOA panel moved");
  assert.match(code(src), /<h2>\$\{L\('jobSecHoa'\)\}<\/h2>/, "wizard HOA heading is not jobSecHoa");
  for (const c of ["en", "es", "fr"]) {
    assert.equal(lang[c].wizHoaHead, undefined, `${c}.wizHoaHead is back; reuse jobSecHoa`);
    assert.ok(render(c).includes(`<h2>${esc(lang[c].jobSecHoa)}</h2>`), `${c}: wizard heading differs from the job sheet's`);
  }
});
