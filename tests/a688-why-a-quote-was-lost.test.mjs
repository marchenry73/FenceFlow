// WHY A QUOTE WAS LOST: PICKED BESIDE THE STATUS, COUNTED IN THE BUSINESS REPORT.
//
// The choice needs r119. The page may be live before that file has run, so the
// reasons are read apart from the job list and the choice stays hidden until the
// database has answered.
//
// Runs the page's own code against made-up jobs. No network.
//   node --test --import ./scripts/sandbox/register.mjs tests/a688-why-a-quote-was-lost.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load, grab, grabConstLine, src, loadTL } from "./a27-pricelist-lib.mjs";
import { LOST_REASONS, lostLabelKey, lostRows } from "../website/js/lib/lost-reasons.mjs";

/** A select as a browser has it: a value without an option reads as ''. */
function select(values = []) {
  let now = values[0] ?? "";
  return { type: "select-one", style: {}, disabled: false, options: values.map((value) => ({ value })),
    set innerHTML(html) {
      this.html = html;
      this.options = [...html.matchAll(/<option value="([^"]*)">/g)].map((m) => ({ value: m[1] }));
      now = this.options[0].value;
    },
    get value() { return now; },
    set value(v) { now = this.options.some((o) => o.value === v) ? v : ""; } };
}

/** The page, with what the database says to the read of the reasons. */
function page(answer, job = { id: 1, sync_id: "J1", status: "SENT" }) {
  const els = { j_status: select(["DRAFT", "SENT", "ACCEPTED", "COMPLETED", "DECLINED"]), j_lost_reason: select() };
  const $ = (id) => (els[id] ??= { value: "", style: {}, classList: { remove() {}, contains: () => false } });
  const sent = [], reads = [];
  const p = load(["loadLostReasons", "lostReasonLabel", "fillLostReason", "showLostReason", "rememberJobSheetFill",
    "jobSheetValues", "jobSheetEdited", "saveJob"], {
    $, openJob: job, LOST_REASONS, lostLabelKey,
    J_TEXT: [], J_NUM: [], J_SEL: ["status", "lost_reason"], esc: String, tr: (k) => k, num: Number,
    canEdit: () => true, hasPerm: () => true, localDayInput: () => "", scheduledDatePatch: () => undefined,
    msg() {}, savedNote() {}, loadAll: async () => {}, showJob() {}, ask: async () => true, jobs: [job],
    closeLinksOfDeletedJob() {}, offerToHideDeclined: async () => {},
    pagedRows: async (build) => { build(); return answer; },
    db: { from: () => ({
      select: (cols) => { reads.push(cols); return { neq: () => ({}), eq: () => ({ maybeSingle: async () => ({ data: null, error: {} }) }) }; },
      update: (patch) => { sent.push(patch); return { eq: () => ({ select: async () => ({ data: [{ id: 1 }], error: null }) }) }; },
    }) },
  }, "let lostReasons = null;\n" + grabConstLine("lostReasonOf"));
  /** What showJob does with the two boxes. */
  const open = () => {
    p.fillLostReason(job);
    for (const k of ["status", "lost_reason"]) $("j_" + k).value = job[k] || $("j_" + k).options[0].value;
    p.showLostReason();
    p.rememberJobSheetFill();
  };
  return { p, $, job, sent, reads, open, shown: () => $("j_lost_row").style.display !== "none" };
}
const KEPT = (...rows) => ({ data: rows, error: null });

test("a no is marked: the choice comes up with it, and both are saved together", async () => {
  const s = page(KEPT());
  assert.deepEqual(await s.p.loadLostReasons(), { error: null });
  assert.deepEqual(s.reads, ["id, lost_reason"]);
  s.open();
  assert.equal(s.shown(), false, "the quote is still out");
  s.$("j_status").value = "DECLINED";
  s.p.showLostReason();
  assert.equal(s.shown(), true);
  assert.deepEqual(s.$("j_lost_reason").options.map((o) => o.value), ["", ...LOST_REASONS.map(([v]) => v)]);
  s.$("j_lost_reason").value = "Price too high";
  await s.p.saveJob();
  assert.deepEqual(s.sent, [{ status: "DECLINED", lost_reason: "Price too high" }]);
});

test("a stored reason is shown and is no edit, also one this page's list does not have", async () => {
  for (const reason of ["Postponed", "Moved away"]) {
    const s = page(KEPT({ id: 1, lost_reason: reason }), { id: 1, sync_id: "J1", status: "DECLINED" });
    await s.p.loadLostReasons();
    s.open();
    assert.equal(s.$("j_lost_reason").value, reason);
    assert.equal(s.shown(), true);
    assert.equal(s.p.jobSheetEdited(), false);
    s.$("j_lost_reason").value = "";
    assert.equal(s.p.jobSheetEdited(), true, "taking it back is an edit");
    await s.p.saveJob();
    assert.deepEqual(s.sent, [{ lost_reason: "" }]);
  }
});

test("a database without r119: no choice, no warning, and Save never names the column", async () => {
  const s = page({ data: null, error: { code: "42703", message: "column jobs.lost_reason does not exist" } });
  assert.deepEqual(await s.p.loadLostReasons(), { error: null });
  s.open();
  s.$("j_status").value = "DECLINED";
  s.p.showLostReason();
  assert.equal(s.shown(), false);
  await s.p.saveJob();
  assert.deepEqual(s.sent, [{ status: "DECLINED" }]);
});

test("a failed read is reported", async () => {
  const s = page({ data: null, error: { code: "57014", message: "timeout" } });
  assert.equal((await s.p.loadLostReasons()).error.code, "57014");
});

test("the groups: most common first, the customer's own words apart, not recorded last", () => {
  const jobs = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => ({ id }));
  const picked = { 1: "Price too high", 2: "price  TOO high ", 3: "Postponed" };
  const words = { 3: "maybe next year", 4: "too dear" };
  const rows = lostRows(jobs, (j) => picked[j.id], (j) => words[j.id] || "");
  assert.deepEqual(rows.map((r) => [r.kind, r.reason, r.jobs.length]),
    [["picked", "Price too high", 2], ["customer", "", 1], ["picked", "Postponed", 1], ["none", "", 4]]);
  assert.deepEqual(lostRows([], () => "", () => ""), []);
  assert.equal(lostLabelKey(" HOA or  PERMIT"), "lostRules");
  assert.equal(lostLabelKey("Moved away"), "");
});

test("the page: wired to the sheet and the report, and no column the job list could trip over", () => {
  const list = src.slice(src.indexOf("const JOB_COLUMNS = ["), src.indexOf("].join(',')", src.indexOf("const JOB_COLUMNS = [")));
  assert.ok(!list.includes("lost_reason"), "would refuse the whole job list before r119");
  assert.match(src, /const J_SEL=\[[^\]]*'lost_reason'\]/);
  const show = grab("showJob");
  const fill = show.indexOf("fillLostReason(openJob)"), boxes = show.indexOf("J_SEL.forEach"), seen = show.indexOf("showLostReason()");
  assert.ok(fill > 0 && fill < boxes && boxes < seen && seen < show.indexOf("rememberJobSheetFill()"), "options, value, shown, remembered");
  assert.ok(src.includes("$('j_status').addEventListener('change', showLostReason);"));
  assert.match(src, /reportLoadIssue\('lwLostReasons', await lostReasonsLoad\)/);
  assert.match(src, /\$\('bizLostPanel'\)\.style\.display = lostReasons \? '' : 'none';\s+if \(lostReasons\) \{/);
  const TL = loadTL();
  for (const lang of ["en", "es", "fr"]) {
    for (const k of ["lwLostReasons", "jobLabelLostReason", "lostNotRecorded", "lostCustomerWords", "bizLostHead", "bizLostSub",
      "bizLostXpHow", "bizColReason", "bizColLostQuotes", "bizColShare", "bizColLostValue", ...LOST_REASONS.map(([, k]) => k)]) {
      assert.ok(TL[lang][k], lang + " " + k);
    }
  }
});

test("r119: one blank column, kept out of the crew's list", () => {
  const sql = readFileSync(new URL("../supabase_r119_why_a_quote_was_lost.sql", import.meta.url), "utf8");
  assert.match(sql, /add column if not exists lost_reason text not null default ''/);
  assert.match(sql, /table_name = 'jobs_crew' and column_name = 'lost_reason'\) then\s+raise exception/);
  assert.match(sql, /notify pgrst, 'reload schema';/);
  const crew = readFileSync(new URL("../supabase_r6_crew_writes.sql", import.meta.url), "utf8");
  assert.ok(!crew.includes("lost_reason"));
});
