// A GATE CODE THE CREW CAN READ, AND A SECOND PHONE, ON THE JOB SHEET.
//
// The two boxes need r118. The page may be live before that file has run, and
// one unknown column refuses a whole read, so they are fetched for the open job
// alone and stay hidden until the database has answered.
//
// Runs the page's own code against a made-up job. No network.
//   node --test --import ./scripts/sandbox/register.mjs tests/a687-the-gate-code-and-a-second-phone.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load, grab, src, loadTL } from "./a27-pricelist-lib.mjs";
import { firstPhone } from "../website/js/lib/customer-page.mjs";

const KEYS = ["site_access", "second_phone"];
const tick = () => new Promise((r) => setTimeout(r, 0));

/** A sheet with job 1 open. Every read waits until `answer(n, result)`. */
function sheet() {
  const els = {}, reads = [], sent = [];
  const $ = (id) => (els[id] ??= { value: "", type: "text", style: {}, disabled: false, href: undefined,
    removeAttribute() { this.href = undefined; }, classList: { remove() {}, contains: () => true } });
  const job = { id: 1, sync_id: "J1", notes: "" };
  const page = load(["rememberJobSheetFill", "showSecondPhoneLink", "loadJobAccess", "jobSheetValues", "jobSheetEdited", "saveJob"], {
    $, firstPhone, openJob: job, jobAccessSeq: 0, canEdit: () => true, tr: (k) => k, num: Number,
    J_TEXT: ["notes", ...KEYS], J_NUM: [], J_SEL: [], localDayInput: () => "", scheduledDatePatch: () => undefined,
    msg() {}, savedNote() {}, loadAll: async () => {}, showJob() {}, ask: async () => true,
    db: { from: () => ({
      select: (cols) => ({ eq: () => ({ maybeSingle: () => new Promise((ok, no) => reads.push({ cols, ok, no })) }) }),
      update: (patch) => { sent.push(patch);
        return { eq: () => ({ select: async () => ({ data: [{ id: 1, sync_id: "J1", updated_at: "x" }], error: null }) }) }; },
    }) },
  });
  page.rememberJobSheetFill();
  const shown = (id) => $(id).style.display !== "none";
  return { page, $, job, reads, sent, shown };
}

test("what is stored is shown, the number can be called, and nothing counts as edited", async () => {
  const s = sheet();
  s.page.loadJobAccess();
  assert.equal(s.reads[0].cols, "site_access,second_phone");
  assert.equal(s.shown("j_access_row"), false, "hidden until the job has answered");
  s.reads[0].ok({ data: { site_access: "gate 4411, dog", second_phone: "Anna (555) 010-0199" }, error: null });
  await tick();
  assert.equal(s.shown("j_access_row"), true);
  assert.equal(s.shown("j_access_unread"), false);
  assert.equal(s.$("j_site_access").value, "gate 4411, dog");
  assert.equal(s.$("j_call_second").href, "tel:5550100199");
  assert.equal(s.page.jobSheetEdited(), false);
});

test("a typed code is an unsaved edit, and only it is saved", async () => {
  const s = sheet();
  s.page.loadJobAccess();
  s.reads[0].ok({ data: { site_access: "4411", second_phone: "" }, error: null });
  await tick();
  s.$("j_site_access").value = "";
  assert.equal(s.page.jobSheetEdited(), true, "emptying the box is an edit too");
  const saving = s.page.saveJob();
  await tick();
  assert.equal(s.reads[1].cols, "site_access", "somebody else's change is looked for first");
  s.reads[1].ok({ data: { site_access: "4411" }, error: null });
  await saving;
  assert.deepEqual(s.sent, [{ site_access: "" }]);
});

test("a database without r118: no boxes, no message, and Save never names the columns", async () => {
  const s = sheet();
  s.page.loadJobAccess();
  s.reads[0].ok({ data: null, error: { code: "42703", message: "column jobs.site_access does not exist" } });
  await tick();
  assert.deepEqual([s.shown("j_access_row"), s.shown("j_access_unread")], [false, false]);
  s.$("j_notes").value = "hello";
  const saving = s.page.saveJob();
  await tick();
  s.reads[1].ok({ data: { notes: "" }, error: null });
  await saving;
  assert.deepEqual(s.sent, [{ notes: "hello" }]);
});

test("a failed read is said, not shown as an empty gate code", async () => {
  for (const fail of [(r) => r.no(new TypeError("Failed to fetch")), (r) => r.ok({ data: null, error: { code: "500" } }),
    (r) => r.ok({ data: null, error: null })]) {
    const s = sheet();
    s.page.loadJobAccess();
    fail(s.reads[0]);
    await tick();
    assert.deepEqual([s.shown("j_access_row"), s.shown("j_access_unread")], [false, true]);
  }
});

test("an answer that comes late never goes over what was typed since", async () => {
  const s = sheet();
  s.page.loadJobAccess();
  s.page.loadJobAccess(); // the sheet painted again
  s.reads[1].ok({ data: { site_access: "new", second_phone: "" }, error: null });
  await tick();
  s.$("j_site_access").value = "typed";
  s.reads[0].ok({ data: { site_access: "old", second_phone: "" }, error: null });
  await tick();
  assert.equal(s.$("j_site_access").value, "typed");
});

test("the page: in J_TEXT, not in the job list's columns, loaded after the fill, in every language", () => {
  assert.match(src, /const J_TEXT=\[[^\]]*'site_access','second_phone'\]/);
  const list = src.slice(src.indexOf("const JOB_COLUMNS = ["), src.indexOf("].join(',')", src.indexOf("const JOB_COLUMNS = [")));
  for (const k of KEYS) assert.ok(!list.includes(`'${k}'`), k + " would refuse the whole job list before r118");
  assert.ok(src.includes("$('j_second_phone').addEventListener('input', showSecondPhoneLink);"), "the link follows the typing");
  const show = grab("showJob");
  assert.ok(show.indexOf("loadJobAccess()") > show.indexOf("rememberJobSheetFill()"));
  const TL = loadTL();
  for (const lang of ["en", "es", "fr"]) {
    for (const k of ["jobLabelSiteAccess", "jobSiteAccessHint", "jobLabelSecondPhone", "jobCallSecondBtn", "jobAccessUnread"]) {
      assert.ok(TL[lang][k], lang + " " + k);
    }
  }
});

test("r118: two columns the crew's own list carries, and no way for a crew phone to write them", () => {
  const sql = readFileSync(new URL("../supabase_r118_getting_in_and_a_second_phone.sql", import.meta.url), "utf8");
  for (const k of KEYS) assert.match(sql, new RegExp(`add column if not exists ${k}\\s+text not null default ''`));
  // The live view ends this way (read from the structure saved on 15 Dec).
  const live = " SELECT id,\n    cancelled_at IS NOT NULL AS is_cancelled\n   FROM jobs\n  WHERE company_id = current_company_id()";
  const [, find] = sql.match(/regexp_replace\(was, '([^']+)'/);
  assert.equal(live.replace(new RegExp(find), ",\n    site_access,\n    second_phone\n   FROM jobs\n"),
    " SELECT id,\n    cancelled_at IS NOT NULL AS is_cancelled,\n    site_access,\n    second_phone\n   FROM jobs\n  WHERE company_id = current_company_id()");
  assert.match(sql, /security_barrier = true/);
  const crew = readFileSync(new URL("../supabase_r6_crew_writes.sql", import.meta.url), "utf8");
  for (const k of KEYS) assert.ok(!crew.includes(`'${k}'`));
});
