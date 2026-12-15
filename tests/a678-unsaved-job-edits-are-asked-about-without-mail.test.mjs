// UNSAVED EDITS ON THE JOB SHEET ARE ASKED ABOUT, WITH OR WITHOUT COMPANY MAIL.
//
// "Was anything edited?" compared with a copy that only the Email panel made. A
// person without company mail has no such panel, so the answer was always no: the
// customer page closed the sheet and their notes were gone without a question.
// The two ticks (no 811 ticket needed, no emails) were not compared at all, and
// a payment that moved the status box read as an edit nobody had made.
//
// Runs the page's own functions on made-up boxes. No network.
//   node --test tests/a678-unsaved-job-edits-are-asked-about-without-mail.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, src, grab } from "./a27-pricelist-lib.mjs";

const lists = ["J_TEXT", "J_NUM", "J_SEL"].map((n) => {
  const m = new RegExp("const " + n + "\\s*=\\s*(\\[[^\\]]*\\]);").exec(src);
  assert.ok(m, n);
  return `const ${n} = ${m[1]};`;
}).join("\n");

function sheet({ mail = false, edit = true, questions = [], yes = false } = {}) {
  const els = {};
  const $ = (id) => (els[id] ??= { value: "", checked: false, disabled: false, style: {}, textContent: "", innerHTML: "",
    type: id === "j_locate_not_required" || id === "j_opted_out" ? "checkbox" : "text",
    on: true, classList: { contains: () => els[id].on, remove: () => { els[id].on = false; } } });
  const openJob = { id: 1, sync_id: "J1", payment_status: "UNPAID" };
  const page = load(["rememberJobSheetFill", "jobSheetValues", "jobSheetEdited", "renderJobMail", "repaintAfterPayment", "leaveForCustomer"], {
    $, openJob, canEdit: () => edit, canUseMail: mail, tr: (k) => k, esc: (s) => s, updateJobMailBtn() {}, loadJobMailRows() {},
    paintJobReadouts() {}, renderJobHeader() {}, renderReadiness() {}, paintJobLedger() {}, closeCustomer() {},
    ask: async (q) => { questions.push(q.title); return yes; },
  }, lists + "\nlet jobMailSeq = 0, jobMailBaseline = null;");
  $("j_notes").value = "old"; $("j_payment_status").value = "UNPAID"; $("j_scheduled_date").value = "2026-12-20";
  page.rememberJobSheetFill();
  page.renderJobMail();
  return { ...page, $, openJob, questions };
}

test("an edit is seen without company mail, as it is with it", () => {
  for (const mail of [false, true]) {
    const s = sheet({ mail });
    assert.equal(s.jobSheetEdited(), false, "just opened");
    s.$("j_notes").value = "gate code 12";
    assert.equal(s.jobSheetEdited(), true, "mail: " + mail);
    s.$("j_notes").value = "old";
    assert.equal(s.jobSheetEdited(), false, "typed back to what it was");
  }
});

test("every kind of box counts: a day, an 811 day, a person, a figure and the two ticks", () => {
  for (const id of ["j_scheduled_date", "j_locate_dig_after", "j_locate_expires_at", "j_assigned_employee_id", "j_markup_percent", "j_status"]) {
    const s = sheet();
    s.$(id).value = "7";
    assert.equal(s.jobSheetEdited(), true, id);
  }
  for (const id of ["j_locate_not_required", "j_opted_out"]) {
    const s = sheet();
    s.$(id).checked = true;
    assert.equal(s.jobSheetEdited(), true, id);
  }
});

test("a payment that moves the status is not an edit, and does not hide a real one", () => {
  const s = sheet({ mail: true });
  s.openJob.payment_status = "DEPOSIT_PAID";
  s.repaintAfterPayment();
  assert.equal(s.$("j_payment_status").value, "DEPOSIT_PAID");
  assert.equal(s.jobSheetEdited(), false);
  s.$("j_notes").value = "new";
  s.openJob.payment_status = "PAID_IN_FULL";
  s.repaintAfterPayment();
  assert.equal(s.jobSheetEdited(), true);
});

test("the customer page asks before it closes an edited sheet, and No keeps it", async () => {
  const s = sheet();
  s.$("j_notes").value = "new";
  assert.equal(await s.leaveForCustomer(), false);
  assert.deepEqual([s.questions.length, s.$("jobOverlay").on], [1, true]);
  const clean = sheet();
  assert.equal(await clean.leaveForCustomer(), true);
  assert.equal(clean.questions.length, 0);
});

test("somebody who may only read is never asked", () => {
  const s = sheet({ edit: false });
  s.$("j_notes").value = "new";
  assert.equal(s.jobSheetEdited(), false);
});

test("the boxes are remembered after the last one is filled", () => {
  const show = grab("showJob"), at = show.indexOf("rememberJobSheetFill()");
  for (const fill of ["$('j_scheduled_date').value=", "$('j_' + k).value = localDayInput", "sel.value=openJob.assigned", "box.checked = "]) {
    const i = show.indexOf(fill);
    assert.ok(i > 0 && i < at, fill);
  }
});
