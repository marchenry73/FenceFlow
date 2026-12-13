// TWO PEOPLE CHANGE THE SAME FIELD OF ONE JOB. THE SECOND IS ASKED FIRST.
//
// Save sends only what was edited (a543), but a field that somebody else had
// also changed since the sheet opened was overwritten without a word: two sets
// of notes, and the first was gone.
//
// Runs the page's own saveJob against a made-up job row. No network.
//   node --test tests/a615-two-people-changing-one-field-are-told.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, src, loadTL } from "./a27-pricelist-lib.mjs";

const STORED = { id: 1, sync_id: "J1", customer_name: "Ana", status: "SENT", payment_status: "UNPAID", notes: "", phone: "555-0100",
  discount_percent: null, scheduled_date: null, assigned_employee_sync_id: "E1", opted_out_at: null, locate_not_required: false };
const STATUS = [["SENT", "Quote sent"], ["ACCEPTED", "Accepted"], ["DECLINED", "Declined"], ["COMPLETED", "Completed"]];

/** Opens job 1, types `set`, lets `meanwhile` land, saves, answers `yes` if asked. */
async function save({ set = {}, meanwhile = {}, yes = false, read = "ok" }) {
  const row = { ...STORED }, els = {}, sent = [], asked = [], msgs = [], notes = [], reads = [];
  let reloads = 0;
  const $ = (id) => (els[id] ??= { value: "", checked: false, disabled: false, on: false,
    type: ["j_opted_out", "j_locate_not_required"].includes(id) ? "checkbox" : "text",
    options: id === "j_status" ? STATUS.map(([value, textContent]) => ({ value, textContent })) : undefined,
    closest: () => null, previousElementSibling: { textContent: "label of " + id },
    classList: { remove: () => { els[id].on = false; }, contains: () => els[id].on } });
  const page = load(["localDayInput", "scheduledDatePatch", "rememberJobSheetFill", "saveJob"], {
    $, tr: (k, a) => (a ? k + ":" + a : k), canEdit: () => true, num: (v) => Number(v) || 0, openJob: { ...STORED }, showJob() {},
    J_TEXT: ["notes", "phone"], J_NUM: ["discount_percent"], J_SEL: ["status", "payment_status"],
    d: (s) => new Date(s), dateLocale: () => "en-US", document: { querySelector: () => null },
    ask: async (q) => { asked.push(q); assert.equal(els.saveJob.disabled, true, "Save is held while it asks"); return yes; },
    msg: (id, text, kind) => msgs.push({ id, text, kind }), savedNote: (text) => notes.push(text), loadAll: async () => { reloads++; },
    repricedNote: () => "", officePricingErrorMessage: () => "", callPriceJob: async () => ({ status: 200, body: { output: {} } }),
    closeLinksOfDeletedJob: async () => {}, offerToHideDeclined: async () => {}, offerBalanceEmail: async () => {}, offerScheduledEmail: async () => {},
    db: { from: () => ({
      select: (cols) => { reads.push(cols); return { eq: () => ({ maybeSingle: async () => {
        if (read === "throws") throw new TypeError("Failed to fetch");
        if (read === "error") return { data: null, error: { message: "down" } };
        if (read === "gone") return { data: null, error: null };
        return { data: Object.fromEntries(cols.split(",").map((c) => [c, row[c]])), error: null };
      } }) }; },
      update: (patch) => { sent.push(patch); Object.assign(row, patch);
        return { eq: () => ({ select: async () => ({ data: [{ id: 1, sync_id: "J1", updated_at: "x" }], error: null }) }) }; },
    }) },
  });
  $("j_phone").value = "555-0100"; $("j_discount_percent").value = "0"; $("j_status").value = "SENT";
  $("j_payment_status").value = "UNPAID"; $("j_assigned_employee_id").value = "E1"; $("jobOverlay").on = true;
  page.rememberJobSheetFill();
  Object.assign(row, meanwhile);
  for (const [k, v] of Object.entries(set)) $("j_" + k)[typeof v === "boolean" ? "checked" : "value"] = v;
  await page.saveJob();
  return { row, sent, asked, msgs, notes, reads, reloads, open: els.jobOverlay.on, els };
}

test("both wrote notes: the second sees the first's, and No keeps both", async () => {
  const w = await save({ set: { notes: "gate code 4411" }, meanwhile: { notes: "dog in the yard" } });
  assert.equal(w.asked.length, 1);
  assert.match(w.asked[0].title, /Ana/);
  assert.match(w.asked[0].body, /label of j_notes: dog in the yard/);
  assert.deepEqual(w.sent, [], "nothing is written");
  assert.equal(w.row.notes, "dog in the yard");
  assert.equal(w.els.j_notes.value, "gate code 4411", "what was typed stays");
  assert.equal(w.open, true);
  assert.equal(w.els.saveJob.disabled, false);
  assert.equal(w.reloads, 1, "opening it again shows their version");
  assert.deepEqual(w.msgs, [{ id: "jobMsg", text: "jobClashKept", kind: "err" }]);
});

test("Yes saves this one over it", async () => {
  const w = await save({ set: { notes: "gate code 4411" }, meanwhile: { notes: "dog in the yard" }, yes: true });
  assert.deepEqual(w.sent, [{ notes: "gate code 4411" }]);
  assert.equal(w.open, false);
  assert.deepEqual(w.notes, ["jobSavedNote"]);
});

test("a customer's answer is named as the sheet names it, not as the database does", async () => {
  const w = await save({ set: { status: "COMPLETED" }, meanwhile: { status: "DECLINED" } });
  assert.match(w.asked[0].body, /label of j_status: Declined/);
});

test("nothing is asked when the other change is to another field, or is the same change", async () => {
  for (const [set, meanwhile] of [
    [{ notes: "gate" }, { phone: "555-0199", status: "ACCEPTED" }],
    [{ notes: "gate" }, { notes: "gate" }],
    [{ discount_percent: "5" }, { discount_percent: 5 }],
    [{ discount_percent: "5" }, { discount_percent: 0 }],
    [{ opted_out: true }, { opted_out_at: "2026-12-01T15:00:00Z" }],
    [{ scheduled_date: "2027-01-12" }, {}],
  ]) {
    const w = await save({ set, meanwhile });
    assert.deepEqual([w.asked.length, w.sent.length], [0, 1], JSON.stringify([set, meanwhile]));
  }
});

test("every kind of box is compared: number, date, lead, tick", async () => {
  for (const [set, meanwhile, line] of [
    [{ discount_percent: "5" }, { discount_percent: 10 }, /j_discount_percent: 10/],
    [{ scheduled_date: "2027-01-12" }, { scheduled_date: "2027-01-20T13:00:00+00:00" }, /j_scheduled_date: Jan 20, 2027/],
    [{ assigned_employee_id: "E2" }, { assigned_employee_sync_id: "E3" }, /j_assigned_employee_id: E3/],
    [{ phone: "555-0111" }, { phone: "" }, /j_phone: jobClashEmpty/],
    [{ notes: "a" }, { notes: "x".repeat(5000) }, /j_notes: x{300}…/],
  ]) {
    const w = await save({ set, meanwhile });
    assert.equal(w.asked.length, 1, JSON.stringify(set));
    assert.match(w.asked[0].body, line);
  }
});

test("only the edited fields are read, and a job that cannot be read is saved as before", async () => {
  assert.deepEqual((await save({ set: { notes: "gate" } })).reads, ["notes"]);
  for (const read of ["throws", "error", "gone"]) {
    const w = await save({ set: { notes: "gate" }, meanwhile: { notes: "dog" }, read });
    assert.deepEqual([w.asked.length, w.sent.length], [0, 1], read);
  }
});

test("every box's label is where the page looks for it", () => {
  const TEXT = [...src.matchAll(/^const J_(?:TEXT|NUM|SEL)=\[([^\]]*)\]/gm)].flatMap((m) => [...m[1].matchAll(/'(\w+)'/g)].map((x) => x[1]));
  assert.ok(TEXT.length > 15);
  for (const k of [...TEXT, "scheduled_date", "assigned_employee_id"])
    assert.match(src, new RegExp(`<label data-t="\\w+"(?: for="j_${k}")?>[^<]*</label><(?:input|select|textarea) id="j_${k}"`), k);
  assert.match(src, /<label for="j_opted_out"/);
  assert.match(src, /<label [^>]*>\s*<input type="checkbox" id="j_locate_not_required"/);
});

test("the words are there in all three languages", () => {
  const TL = loadTL();
  for (const lang of ["en", "es", "fr"]) for (const k of ["Title", "Body", "Ask", "Yes", "Empty", "Kept"])
    assert.ok(TL[lang]["jobClash" + k], lang + k);
});
