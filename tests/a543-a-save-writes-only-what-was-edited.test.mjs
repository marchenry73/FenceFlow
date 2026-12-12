// Save on the office job sheet wrote EVERY field back as the sheet showed it.
// A customer who approved (or said no, or paid) while the sheet was open had
// that answer overwritten by somebody adding a note. And a new quote emailed
// after a no left the job Declined.
//
// Runs the page's own code against a fake database. Nothing touches a network.
//   node --test tests/a543-a-save-writes-only-what-was-edited.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { grab, load } from "./a27-pricelist-lib.mjs";

const AT = "2026-12-01T15:00:00Z";
const STORED = { id: 1, sync_id: "J1", status: "SENT", payment_status: "UNPAID", notes: "", contract_total: 5000,
  discount_percent: null, scheduled_date: null, assigned_employee_sync_id: "E1", opted_out_at: null, locate_not_required: false };

/** Opens job 1, lets `meanwhile` change the stored row, types `set`, saves. */
async function save({ set = {}, meanwhile = {}, remember = true } = {}) {
  const row = { ...STORED }, els = {}, sent = [], notes = [], msgs = [], offers = [];
  const $ = (id) => (els[id] ??= { value: "", checked: false, disabled: false, on: false,
    type: ["j_opted_out", "j_locate_not_required"].includes(id) ? "checkbox" : "text",
    classList: { remove: () => { els[id].on = false; }, contains: () => els[id].on } });
  const page = load(["localDayInput", "scheduledDatePatch", "rememberJobSheetFill", "saveJob"], {
    $, tr: (k) => k, canEdit: () => true, num: Number, openJob: { ...STORED }, showJob() {},
    J_TEXT: ["notes"], J_NUM: ["discount_percent"], J_SEL: ["status", "payment_status"],
    msg: (id, text, kind) => msgs.push({ id, text, kind }), savedNote: (text, kind) => notes.push({ text, kind }), loadAll: async () => {},
    repricedNote: () => "", officePricingErrorMessage: () => "", callPriceJob: async () => ({ status: 200, body: { output: {} } }),
    closeLinksOfDeletedJob: async () => {},
    offerToHideDeclined: async () => offers.push("hide"), offerBalanceEmail: async () => offers.push("balance"), offerScheduledEmail: async () => offers.push("date"),
    db: { from: () => ({ update: (patch) => { sent.push(patch); Object.assign(row, patch);
      return { eq: () => ({ select: async () => ({ data: [{ id: 1, sync_id: "J1", updated_at: "x" }], error: null }) }) }; } }) },
  });
  // As showJob fills them.
  $("j_notes").value = ""; $("j_discount_percent").value = "0"; $("j_status").value = "SENT";
  $("j_payment_status").value = "UNPAID"; $("j_assigned_employee_id").value = "E1"; $("jobOverlay").on = true;
  if (remember) page.rememberJobSheetFill();
  Object.assign(row, meanwhile);
  for (const [k, v] of Object.entries(set)) $("j_" + k)[typeof v === "boolean" ? "checked" : "value"] = v;
  await page.saveJob();
  return { row, sent, notes, msgs, offers, open: els.jobOverlay.on };
}

test("a note saved from an old sheet leaves the customer's answer and payment alone", async () => {
  for (const status of ["ACCEPTED", "DECLINED"]) {
    const w = await save({ set: { notes: "gate code" },
      meanwhile: { status, payment_status: "PAID_IN_FULL", opted_out_at: AT, locate_not_required: true, assigned_employee_sync_id: "E2" } });
    assert.deepEqual(w.sent, [{ notes: "gate code" }]);
    assert.deepEqual([w.row.status, w.row.payment_status, w.row.opted_out_at, w.row.locate_not_required, w.row.assigned_employee_sync_id],
      [status, "PAID_IN_FULL", AT, true, "E2"]);
  }
  // The control: without the note of what was filled in, the old loss is back.
  const old = await save({ set: { notes: "gate code" }, meanwhile: { status: "ACCEPTED" }, remember: false });
  assert.equal(old.row.status, "SENT");
});

test("everything that was edited is still saved, cleared boxes and ticks included", async () => {
  const w = await save({ set: { status: "DECLINED", payment_status: "DEPOSIT_PAID", discount_percent: "5", assigned_employee_id: "",
    opted_out: true, locate_not_required: true, scheduled_date: "2027-01-12" } });
  const { opted_out_at, scheduled_date, ...rest } = w.sent[0];
  assert.deepEqual(rest, { status: "DECLINED", payment_status: "DEPOSIT_PAID", discount_percent: 5,
    assigned_employee_sync_id: null, locate_not_required: true });
  assert.ok(opted_out_at && scheduled_date);
  assert.deepEqual(w.offers, ["hide", "date"]);
});

test("Save with nothing edited closes the sheet, writes nothing and reports no failure", async () => {
  const w = await save();
  assert.deepEqual([w.sent.length, w.open, w.msgs.length], [0, false, 0]);
  assert.deepEqual(w.notes, [{ text: "jobSavedNote", kind: "ok" }]);
});

test("showJob notes the values only after every box has been filled", () => {
  const show = grab("showJob"), at = show.indexOf("rememberJobSheetFill()");
  assert.ok(at > 0);
  for (const fill of ["J_TEXT.forEach", "J_NUM.forEach", "J_SEL.forEach", "noLocate.checked =", "box.checked =",
    "sel.value=openJob", "sel.value = openJob", "renderMaterials()"]) {
    assert.ok(show.indexOf(fill) > 0 && show.lastIndexOf(fill) < at, fill);
  }
});

/** Emails the quote of a job this page believes is `seen`, while the row says
    `stored`. With `wizard`, presses "Mark as sent" in the new-client wizard. */
async function resend(seen, stored = seen, wizard = false) {
  const row = { sync_id: "J1", quote_sent_at: AT, quote_approved_at: null, signed_at: null, cancelled_at: null, ...stored };
  const job = { sync_id: "J1", quote_sent_at: AT, ...seen }, msgs = [];
  const db = { from: () => ({ update: (patch) => {
    const tests = [];
    const run = async () => {
      const hit = tests.every((t) => t());
      if (hit) Object.assign(row, patch);
      return { data: q.one ? { ...row } : hit ? [{ id: 1 }] : [], error: null };
    };
    const q = { in: (k, l) => { tests.push(() => l.includes(row[k])); return q; }, maybeSingle: () => { q.one = true; return q; }, eq: (k, v) => { tests.push(() => row[k] === v); return q; }, is: (k, v) => { tests.push(() => row[k] === v); return q; },
      select: () => q, then: (a, b) => run().then(a, b) };
    return q;
  } }) };
  row.id = job.id = 1;
  const page = load(["markQuoteSentAfterEmail", "markSentUnlessAgreed", "wizMarkSent", "wizPatchJob"], { db, jobs: [job], openJob: null,
    wiz: { job }, wizRenderStep: async () => {}, msg: (...a) => msgs.push(a), tr: (k) => k,
    parseAddressList: () => ({ ok: [] }), renderQuoteBlock() {} });
  await (wizard ? page.wizMarkSent(true) : page.markQuoteSentAfterEmail("J1", []));
  return { row, job, msgs };
}

test("a quote sent for the first time, or again after a no, makes the job Quote Sent", async () => {
  for (const wizard of [false, true]) for (const status of ["DRAFT", "DECLINED"]) {
    const w = await resend({ status }, undefined, wizard);
    assert.deepEqual([w.row.status, w.job.status, w.row.quote_sent_at, w.msgs.length], ["SENT", "SENT", AT, 0], status + wizard);
  }
});

test("but never over an approval, a signature or a cancellation this page has not seen", async () => {
  for (const wizard of [false, true]) {
    for (const seen of ["DRAFT", "SENT", "DECLINED"]) {
      for (const now of [{ status: "ACCEPTED", quote_approved_at: AT }, { status: "DECLINED", signed_at: AT },
        { status: "DECLINED", cancelled_at: AT }, { status: "DECLINED", quote_approved_at: AT }]) {
        assert.equal((await resend({ status: seen }, now, wizard)).row.status, now.status, JSON.stringify([wizard, seen, now]));
      }
    }
    for (const status of ["ACCEPTED", "COMPLETED"]) assert.equal((await resend({ status }, undefined, wizard)).row.status, status);
  }
});
