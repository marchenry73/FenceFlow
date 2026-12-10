// a311 -- the job sheet's withdrawn-approval rows follow a language change,
// and a late read never paints one job's withdrawals under another.
//
// WHY. Pass 65 taught the open job sheet to repaint itself on a language
// change (repaintJobSheetForLang, a310), but left the withdrawn-approval rows
// out because their only painter was the loader, which fetches. They kept the
// old language until the sheet was reopened. Reading the loader on the way
// found three more things:
//   * a nameless approver read "the customer" in English in es/fr;
//   * opening job B left job A's withdrawals (with restore buttons) on screen
//     under B's name until B's read came back;
//   * if A's read came back after B was opened, A's rows were painted into
//     B's sheet and stayed there.
//
// WHAT IT CHECKS, with the page's own loader and painter run in a vm:
//   1. the rows read in the office's language, "el cliente" included;
//   2. a language change repaints them from memory, without a read, and
//      leaves the restore-outcome line alone;
//   3. switching job clears the old rows before the read; reloading the same
//      job (after a restore) keeps them up;
//   4. a late answer for a job no longer open paints nothing;
//   5. the "which job's rows are in memory" flag is set only by a read that
//      worked and found rows;
//   6. repaintJobSheetForLang asks for the painter only for that job.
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
const fn = (name, prefix = "function") => region(`\n${prefix} ${name}(`, "\n}\n") + "\n}\n";
const constBlock = name => region(`\nconst ${name} = {`, "\n};") + "\n};\n";

const trFor = lang => (k, ...a) => {
  let i = 0;
  return String(DICT[lang][k] ?? k).replace(/%s/g, () => (i < a.length ? String(a[i++]) : "%s"));
};

const SRC = [
  "let reapprovalRows = [];",
  "let reapprovalRowsFor = null;",
  // The rows' dates follow the office language through the page's dateLocale.
  region("\nconst HRS_LOCALE =", ";\n") + ";\n", region("\nconst dateLocale =", ";\n") + ";\n",
  constBlock("REAPPROVAL_RESTORE_WHY_NOT"),
  constBlock("REAPPROVAL_ROW_WHY_NOT"),
  fn("reapprovalRestoreState"), fn("reapprovalOldestUnresolvedIds"),
  fn("takeoffParts"), fn("feetWord"), fn("takeoffWords"), fn("reapprovalHalfHead"),
  fn("loadReapprovalHistory", "async function"), fn("paintReapprovalHistory"),
  "this.api = { load: loadReapprovalHistory, paint: paintReapprovalHistory," +
  " get rows(){ return reapprovalRows; }, get rowsFor(){ return reapprovalRowsFor; }," +
  " set rowsFor(v){ reapprovalRowsFor = v; }, set rows(v){ reapprovalRows = v; } };",
].join("\n");

function page(lang = "en") {
  const boxes = {
    jobChangesPanel: { style: { display: "none" } },
    reapprovalHistoryRows: { innerHTML: "" },
    reapprovalHistoryMsg: { textContent: "", className: "msg" },
  };
  const pending = [];
  const ctx = {
    LANG: lang, tr: trFor(lang), openJob: null, runs: [],
    $: id => boxes[id] || null,
    esc: s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"),
    d: s => new Date(s), money: n => "$" + Number(n).toFixed(2),
    canSeeMoney: () => true, canEdit: () => true,
    fmtFeetPart: n => String(Math.round(Number(n) * 10) / 10),
    syncJobChangesPanel: () => {}, msg: (id, t) => { boxes[id].textContent = t; },
    // Every read waits until the test answers it, so the test decides the order.
    db: { from: () => ({ select: () => ({ eq: () => ({ order: () => new Promise(res => pending.push(res)) }) }) }) },
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return { ctx, boxes, api: ctx.api, pending, setLang: l => { ctx.LANG = l; ctx.tr = trFor(l); } };
}

const flush = () => new Promise(r => setImmediate(r));
const ROW = { id: 1, at: "2026-12-01T12:00:00Z", run_label: "Back yard", prior_approved_name: null,
  prior_approved_at: "2026-11-20T12:00:00Z", takeoff_before: "b=100", takeoff_after: "b=120",
  resolved_at: null, told_at: null, run_snapshot_before: "" };
const JOB_A = { id: 7, sync_id: "A", reapproval_required_at: "2026-12-01T12:00:00Z" };
const JOB_B = { id: 8, sync_id: "B", reapproval_required_at: null };

async function loaded(lang, job = JOB_A, rows = [ROW]) {
  const p = page(lang);
  p.ctx.openJob = job;
  const done = p.api.load(job);
  p.pending.shift()({ data: rows, error: null });
  await done;
  return p;
}

test("the rows read in the office's language, a nameless approver included", async () => {
  for (const lang of ["es", "fr"]) {
    const p = await loaded(lang);
    const out = p.boxes.reapprovalHistoryRows.innerHTML;
    assert.ok(out.includes(DICT[lang].qStatusTheCustomer), `${lang}: no "${DICT[lang].qStatusTheCustomer}"`);
    assert.ok(!out.includes("the customer"), `${lang}: English "the customer" still printed`);
    assert.ok(out.includes(p.ctx.esc(DICT[lang].reapprovalHistoryTitle)), `${lang}: heading not translated`);
    assert.ok(out.includes(p.ctx.esc(DICT[lang].reapprovalNotTold)));
  }
});

test("a language change repaints the rows from memory, without a read, and keeps the outcome line", async () => {
  const p = await loaded("en");
  assert.ok(p.boxes.reapprovalHistoryRows.innerHTML.includes(DICT.en.reapprovalNotTold));
  p.boxes.reapprovalHistoryMsg.textContent = "The drawing is back.";
  p.setLang("fr");
  p.api.paint(JOB_A);
  const out = p.boxes.reapprovalHistoryRows.innerHTML;
  assert.ok(out.includes(p.ctx.esc(DICT.fr.reapprovalNotTold)), "still English after the repaint");
  assert.ok(!out.includes(DICT.en.reapprovalNotTold));
  assert.equal(p.pending.length, 0, "the repaint fetched");
  assert.equal(p.boxes.reapprovalHistoryMsg.textContent, "The drawing is back.", "the restore outcome was wiped");
});

test("the painter with nothing in memory leaves the box alone", () => {
  const p = page("en");
  p.boxes.reapprovalHistoryRows.innerHTML = "<p>could not be read</p>";
  p.api.paint(JOB_A);
  assert.equal(p.boxes.reapprovalHistoryRows.innerHTML, "<p>could not be read</p>");
});

test("opening another job clears the old rows before its read; reloading the same job keeps them", async () => {
  const p = await loaded("en");
  const drawn = p.boxes.reapprovalHistoryRows.innerHTML;
  assert.ok(drawn.length > 0);
  // Same job again (what the restore handler does): no blink.
  p.api.load(JOB_A);
  assert.equal(p.boxes.reapprovalHistoryRows.innerHTML, drawn, "the same job's rows blinked out");
  p.pending.shift()({ data: [ROW], error: null });
  await flush();
  // Another job: A's rows go before the first await.
  p.ctx.openJob = JOB_B;
  p.api.load(JOB_B);
  assert.equal(p.boxes.reapprovalHistoryRows.innerHTML, "", "job A's withdrawals shown under job B");
  assert.equal(p.api.rows.length, 0, "a restore click could still find job A's row");
  assert.equal(p.api.rowsFor, null);
});

test("a late answer for a job that is no longer open paints nothing", async () => {
  const p = page("en");
  p.ctx.openJob = JOB_A;
  const a = p.api.load(JOB_A);
  p.ctx.openJob = JOB_B;
  const b = p.api.load(JOB_B);
  // B answers first (nothing withdrawn), then A's late answer arrives.
  p.pending[1]({ data: [], error: null });
  await b;
  p.pending[0]({ data: [ROW], error: null });
  await a;
  assert.equal(p.boxes.reapprovalHistoryRows.innerHTML, "", "job A's rows were painted into job B's sheet");
  assert.equal(p.api.rows.length, 0);
  assert.equal(p.api.rowsFor, null);
});

test("the in-memory flag is set only by a read that worked and found rows", async () => {
  let p = await loaded("en");
  assert.equal(p.api.rowsFor, 7);
  p = await loaded("en", JOB_A, []);
  assert.equal(p.api.rowsFor, null, "an empty answer");
  p = page("en");
  p.ctx.openJob = JOB_A;
  const done = p.api.load(JOB_A);
  p.pending.shift()({ data: null, error: { message: "boom" } });
  await done;
  assert.equal(p.api.rowsFor, null, "a failed read");
  assert.ok(p.boxes.reapprovalHistoryMsg.textContent.includes("boom"));
});

test("repaintJobSheetForLang asks for the painter only when the open job's rows are in memory", () => {
  const repaint = fn("repaintJobSheetForLang");
  for (const [rowsFor, want] of [[7, true], ["7", true], [8, false], [null, false]]) {
    const calls = [];
    const ctx = {
      console: { error: () => {} },
      openJob: { sync_id: "A", id: 7 }, jobLedgerFor: null, jobFieldChangesReadFor: null,
      reapprovalRowsFor: rowsFor,
      $: id => (id === "jobOverlay" ? { classList: { contains: c => c === "on" } } : null),
    };
    const names = new Set([...repaint.matchAll(/\b((?:render|paint|relabel)\w+)\b/g)].map(m => m[1]));
    names.delete("repaintJobSheetForLang");
    for (const n of names) ctx[n] = job => calls.push([n, job]);
    vm.createContext(ctx);
    vm.runInContext(repaint, ctx);
    ctx.repaintJobSheetForLang();
    const hit = calls.find(c => c[0] === "paintReapprovalHistory");
    assert.equal(!!hit, want, `rowsFor=${rowsFor}`);
    if (hit) assert.equal(hit[1].id, 7, "painted for the open job");
  }
});

test("the painter never fetches and the loader no longer draws rows itself", () => {
  const paint = fn("paintReapprovalHistory").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(paint, /\bdb\.|\bfetch\(|\bawait\b/);
  assert.doesNotMatch(paint, /reapprovalHistoryMsg/, "the painter must not touch the outcome line");
  const load = fn("loadReapprovalHistory", "async function");
  assert.doesNotMatch(load, /data-reapprestore/, "the rows are drawn in two places");
  assert.match(load, /paintReapprovalHistory\(job\)/);
  assert.doesNotMatch(html, /\|\| 'the customer'/, "an English fallback name is back");
});
