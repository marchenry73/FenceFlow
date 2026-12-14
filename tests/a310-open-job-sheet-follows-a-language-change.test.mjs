// a310 -- AN OPEN JOB SHEET FOLLOWS A LANGUAGE CHANGE, WITHOUT LOSING TYPING.
//
//   node --test tests/a310-open-job-sheet-follows-a-language-change.test.mjs
//
// WHY THIS EXISTS. Pass 64 (a309) made the office's data tabs repaint on a
// language change, but the job sheet is an overlay, not a tab. Everything on
// it that code draws (the readiness checklist and header, the quote status,
// the paid / total readouts, the run captions, items, hours, progress, punch
// list, change orders, field changes) kept the old language until the sheet
// was closed and reopened. The sheet is also a form, so the fix cannot be "run
// showJob again": that refills every input from the stored job and would
// throw away unsaved edits.
//
// So showJob's read-only drawing now lives in small paint functions, and
// setLang repaints just those (repaintJobSheetForLang). Three strings found on
// the way were English in every language: the materials panel's "ordered /
// received <date>", a change order's "N ft", and the hours list's "7.50"
// (now the office's number style, like the rest of the page since pass 41).
//
// WHAT IT CHECKS.
//   1. repaintJobSheetForLang, run for real with stub panels: nothing when the
//      sheet is closed; every read-only panel when open; the ledger and the
//      field changes only once THIS job's data is really in; one panel
//      throwing stops neither the others nor the language change.
//   2. It never re-runs anything that writes an input, closes a half-done
//      cancellation, opens the composer, or fetches.
//   3. No paint function writes an input's value.
//   4. The lead picker is relabelled in place: its choice survives.
//   5. The materials dates, change-order feet and hours read in es / fr.
//   6. The wiring: showJob calls the paint functions; it stops after its
//      top-up if another job was opened meanwhile; setLang calls the repaint
//      before the data-tab step; the field-change flag is set only by a read
//      that worked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");
const DICT = {};
for (const lang of ["en", "es", "fr"]) {
  DICT[lang] = (await import(new URL(`../website/js/i18n/${lang}.mjs`, import.meta.url))).default;
}

function region(from, to) {
  const i = html.indexOf(from);
  assert.ok(i >= 0, `missing: ${from}`);
  const j = html.indexOf(to, i + from.length);
  assert.ok(j > i, `missing end: ${to}`);
  return html.slice(i, j);
}
const fn = name => region(`\nfunction ${name}(`, "\n}\n") + "\n}\n";
// showJob up to the comment that opens its paint helpers.
const showJobSrc = () => region("async function showJob(id){", "\n/* THE JOB SHEET'S READ-ONLY PANELS");

// The page's own tr(): every %s filled in one pass.
const trFor = lang => (k, ...a) => {
  let i = 0;
  return String(DICT[lang][k] ?? k).replace(/%s/g, () => (i < a.length ? String(a[i++]) : "%s"));
};

const repaint = fn("repaintJobSheetForLang");
const PAINTS = ["paintJobReadouts", "paintJobRuns", "paintJobLedger", "paintMaterialsWhen",
  "relabelJobLeadPicker", "paintCancelledNote"];

function harness({ open = true, job = { sync_id: "J1", id: 7 }, ledgerFor = "J1", readFor = "J1",
  reapprovalFor = 7, failing = [] } = {}) {
  const calls = [], errors = [];
  const names = new Set([...repaint.matchAll(/\b((?:render|paint|relabel)\w+)\b/g)].map(m => m[1]));
  names.delete("repaintJobSheetForLang");
  const ctx = {
    console: { error: (...a) => errors.push(a.join(" ")) },
    openJob: job, jobLedgerFor: ledgerFor, jobFieldChangesReadFor: readFor, reapprovalRowsFor: reapprovalFor,
    $: id => (id === "jobOverlay" ? { classList: { contains: c => c === "on" && open } } : null),
  };
  for (const n of names) ctx[n] = () => { calls.push(n); if (failing.includes(n)) throw new Error(n + " broke"); };
  vm.createContext(ctx);
  vm.runInContext(repaint, ctx);
  return { run: () => ctx.repaintJobSheetForLang(), calls, errors };
}

test("a closed sheet, or no job, is left alone", () => {
  for (const h of [harness({ open: false }), harness({ job: null })]) {
    h.run();
    assert.deepEqual(h.calls, []);
  }
});

test("an open sheet repaints every read-only panel", () => {
  const h = harness();
  h.run();
  for (const n of ["renderJobHeader", "renderReadiness", "renderQuoteBlock", "paintContactState",
    "paintJobReadouts", "relabelJobLeadPicker", "renderJobCrewAccess", "paintJobRuns",
    "paintMaterialsWhen", "renderJobExtras", "paintCancelledNote", "paintJobLedger", "renderJobFieldChanges",
    "paintReapprovalHistory"]) {
    assert.ok(h.calls.includes(n), `${n} was not repainted`);
  }
  assert.equal(new Set(h.calls).size, h.calls.length, "each panel once");
});

test("the ledger and field changes wait until this job's data is really in", () => {
  // showJob's top-up still in flight, and the field-change read not back.
  let h = harness({ ledgerFor: null, readFor: null });
  h.run();
  assert.equal(h.calls.includes("paintJobLedger"), false, "would paint 'No time clocked.' from a half-loaded list");
  assert.equal(h.calls.includes("renderJobFieldChanges"), false, "would paint an empty list as the answer");
  // Another job's data is in memory, not this one's.
  h = harness({ ledgerFor: "J0", readFor: "J0" });
  h.run();
  assert.equal(h.calls.includes("paintJobLedger"), false);
  assert.equal(h.calls.includes("renderJobFieldChanges"), false);
  assert.ok(h.calls.includes("renderReadiness"), "the rest still repaint");
});

test("one panel throwing stops neither the others nor the language change", () => {
  const h = harness({ failing: ["renderReadiness", "paintJobRuns"] });
  assert.doesNotThrow(() => h.run());
  assert.ok(h.calls.includes("renderJobExtras") && h.calls.includes("paintJobLedger"));
  assert.equal(h.errors.filter(e => /could not redraw a panel/.test(e)).length, 2);
});

test("it never re-runs anything that writes an input, closes a cancellation, or fetches", () => {
  const code = repaint.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  for (const banned of ["showJob", "renderMaterials", "showCancellationState", "renderJobMail",
    "loadReapprovalHistory", "loadJobFieldChanges", "loadJobPhotos", "loadJobExtras", "fetch", "db"]) {
    assert.doesNotMatch(code, new RegExp(`\\b${banned}\\b`), `repaint must not call ${banned}`);
  }
});

test("no paint function writes an input's value or fetches", () => {
  for (const n of PAINTS) {
    const body = fn(n).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(body, /\.value\s*=[^=]|\.checked\s*=[^=]/, `${n} writes an input`);
    assert.doesNotMatch(body, /\bdb\.|\bfetch\(|\bawait\b/, `${n} fetches`);
  }
});

test("the lead picker is relabelled in place, and its choice survives", () => {
  const mkOpt = (value, text, off) => ({ value, textContent: text, off });
  const opts = [mkOpt("", "Unassigned"), mkOpt("e1", "Ana"), mkOpt("e9", "Bob (no longer on the crew)", true)];
  const sel = { options: opts, value: "e9", disabled: true, title: "old",
    querySelector: q => (q === "option[data-off-crew]" ? opts.find(o => o.off) : null) };
  const date = { disabled: true, title: "old" }, pay = { disabled: false, title: "" };
  const ctx = {
    openJob: { sync_id: "J1" }, tr: trFor("es"),
    employees: [{ sync_id: "e9", name: "Bob", is_active: false }],
    $: id => ({ j_assigned_employee_id: sel, j_scheduled_date: date, j_payment_status: pay })[id] || null,
  };
  vm.createContext(ctx);
  vm.runInContext(fn("relabelJobLeadPicker"), ctx);
  ctx.relabelJobLeadPicker();
  assert.equal(opts[0].textContent, DICT.es.jobHdrUnassigned);
  assert.equal(opts[2].textContent, trFor("es")("jobCrewOffSuffix", "Bob"));
  assert.equal(opts[1].textContent, "Ana", "people's names are not touched");
  assert.equal(sel.value, "e9", "the choice on screen stays");
  assert.equal(sel.title, DICT.es.jobAssignNeedsPerm);
  assert.equal(date.title, DICT.es.jobAssignNeedsPerm);
  assert.equal(pay.title, "", "an unlocked control gets no 'why locked' tooltip");
  // showJob marks the gone assignee's option so the relabel can find it.
  assert.match(showJobSrc(),
    /<option value="\$\{esc\(openJob\.assigned_employee_sync_id\)\}" data-off-crew="1">/);
});

test("the materials panel's dates read in the office's language", () => {
  // The page's own locale helpers (dateLocale, pass 69), so the date itself
  // follows the office language too, not only the words around it.
  const helpers = region("const HRS_LOCALE =", "\n/* A CREW MEMBER'S PAY RATE");
  for (const [lang, ordered, received, day] of [["en", "ordered", "received", "12/1/2026"],
    ["es", "pedido el", "recibido el", "1/12/2026"], ["fr", "commandé le", "reçu le", "2026-12-01"]]) {
    const el = { textContent: "x" };
    const ctx = {
      LANG: lang, tr: trFor(lang), d: x => new Date(x), $: id => (id === "materialsWhen" ? el : null),
      openJob: { materials_ordered_at: "2026-12-01T12:00:00Z", materials_received_at: "2026-12-05T12:00:00Z" },
    };
    vm.createContext(ctx);
    vm.runInContext(helpers + "\n" + fn("paintMaterialsWhen"), ctx);
    ctx.paintMaterialsWhen();
    assert.match(el.textContent, new RegExp(`^${ordered} \\S+ · ${received} \\S+$`), `${lang}: ${el.textContent}`);
    assert.ok(el.textContent.startsWith(`${ordered} ${day} `), `${lang} date style: ${el.textContent}`);
    ctx.openJob = {};
    ctx.paintMaterialsWhen();
    assert.equal(el.textContent, "", "nothing ordered, nothing said");
  }
  assert.doesNotMatch(html, /bits\.push\('ordered '|bits\.push\('received '/);
  // renderMaterials still fills its inputs, then paints the dates through the helper.
  assert.match(fn("renderMaterials"), /\$\('j_materials_note'\)\.value = j\.materials_note \|\| '';\s*paintMaterialsWhen\(\);/);
});

test("change-order feet and the hours list use the office's units and number style", () => {
  const extras = fn("renderJobExtras");
  assert.doesNotMatch(extras, /\} ft<\/span>/, "a change order's feet printed an English 'ft'");
  assert.match(extras, /esc\(tr\('satFt', fmtFeetPart\(o\.additional_feet\)\)\)/);
  const ledger = fn("paintJobLedger");
  assert.match(ledger, /tr\('jobTimeHours', fmtHrs\(hoursOf\(t\), 2\)\)/);
  assert.match(ledger, /tr\('jobTimeHours', fmtHrs\(th, 1\)\)/);
  assert.doesNotMatch(ledger, /toFixed\(/, "on-screen hours go through fmtHrs, not toFixed");
  // What that prints, through the page's own helpers.
  const helpers = region("const HRS_LOCALE =", "\n/* A CREW MEMBER'S PAY RATE");
  for (const [lang, feet, hrs] of [["en", "12.5 ft", "7.50"], ["es", "12.5 pies", "7.50"], ["fr", "12,5 pi", "7,50"]]) {
    const ctx = { LANG: lang, tr: trFor(lang) };
    vm.createContext(ctx);
    vm.runInContext(helpers + "\nthis.feet = v => tr('satFt', fmtFeetPart(v)); this.hrs = v => fmtHrs(v, 2);", ctx);
    assert.equal(ctx.feet(12.5), feet);
    assert.equal(ctx.hrs(7.5), hrs);
  }
});

test("the new strings exist in all three languages, each its own", () => {
  for (const k of ["matWhenOrdered", "matWhenReceived"]) {
    const vals = ["en", "es", "fr"].map(l => DICT[l][k]);
    vals.forEach((v, i) => assert.equal((String(v).match(/%s/g) || []).length, 1, `${["en", "es", "fr"][i]} ${k}`));
    assert.equal(new Set(vals).size, 3, `${k} is copied, not translated`);
  }
});

test("showJob paints through the helpers and stops if another job was opened meanwhile", () => {
  const show = showJobSrc();
  for (const call of ["paintJobReadouts();", "paintJobRuns();", "paintJobLedger();"]) {
    assert.ok(show.includes(call), `showJob no longer calls ${call}`);
  }
  // The readouts come after the inputs are filled (renderJobMail remembers
  // the filled form), and the runs after renderJobMail, as before.
  assert.ok(show.indexOf("paintJobReadouts();") > show.indexOf("J_SEL.forEach"));
  assert.ok(show.indexOf("paintJobRuns();") > show.indexOf("renderJobMail();"));
  const afterAwait = show.slice(show.indexOf("await Promise.all([ensureItemsForJobs"));
  assert.match(afterAwait,
    /if \(!openJob \|\| openJob\.sync_id !== sid\) return;\s*(?:\/\/[^\n]*\n\s*)?jobLedgerMissed = \{[^}]*\};\s*jobLedgerFor = sid;\s*paintJobLedger\(\);\s*[\s\S]*showCancellationState\(\);\s*\$\('jobOverlay'\)\.classList\.add\('on'\);\s*\}\s*$/);
  // showCancellationState prints its sentence through the narrow painter.
  assert.match(fn("showCancellationState"), /if\(when\)\{\s*paintCancelledNote\(\);/);
  assert.doesNotMatch(fn("paintCancelledNote"), /cancelFigures|cancelMsg/, "the narrow painter must not close a half-filled cancellation");
});

test("setLang repaints the open sheet, before the data-tab step", () => {
  const setLang = region("async function setLang(code) {", "\n}\n");
  const at = setLang.indexOf("try { repaintJobSheetForLang(); }");
  assert.ok(at > 0, "setLang never repaints the open job sheet");
  assert.ok(at < setLang.indexOf("if (dataPainted) {"), "a309 needs the data-tab step to stay last");
});

test("the field-change flag is set only by a read that worked, for that job", () => {
  const load = region("async function loadJobFieldChanges(job){", "\nfunction fieldHalfHead(");
  const reset = load.indexOf("jobFieldChangesReadFor = null;");
  const fetch = load.indexOf("await db.from('field_changes')");
  const failed = load.indexOf("if (error) {");
  const set = load.indexOf("jobFieldChangesReadFor = job.sync_id;");
  assert.ok(reset >= 0 && reset < fetch, "cleared before the read starts");
  assert.ok(set > failed && set > load.indexOf("jobFieldChanges = data || [];"), "set only after a read that worked");
  assert.doesNotMatch(load.slice(failed, load.indexOf("return;", failed)), /jobFieldChangesReadFor = job/);
});
