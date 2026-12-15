/**
 * The office's supplier window wrote all six boxes back from the copy loaded
 * with the page. A phone number corrected on a phone since then was undone by
 * somebody in the office who only added the opening hours.
 *
 * Runs the real function against a stand-in database. No network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("website/dashboard.html", "utf8");
const from = SRC.indexOf("async function saveSupplierDialog(){");
const FN = SRC.slice(from, SRC.indexOf("\nasync function retireSupplierDialog", from));
const WHY = /const notSavedWhy = .*;/.exec(SRC)[0];

const ON_PAGE = { sync_id: "s1", name: "Yard One", phone: "555-0100", email: null, address: "1 Mill Rd ", hours: "", notes: "" };

async function save(typed, { openSupplier = ON_PAGE, answer = { data: [{ sync_id: "s1" }], error: null }, fn = FN } = {}) {
  const sent = [], msgs = [], where = [];
  const boxes = { ...ON_PAGE, email: "", ...typed };
  const els = {};
  const $ = (id) => (els[id] ||= { value: boxes[id.replace("sup_", "")] ?? "", disabled: false, open: true, classList: { remove() { els[id].open = false; } } });
  $("supOverlay");
  const query = { eq: (k, v) => (where.push([k, v]), query), is: (k, v) => (where.push([k, v]), query), select: async () => answer };
  const db = { from: () => ({
    update: (row) => (sent.push({ how: "update", row }), query),
    upsert: async (row) => (sent.push({ how: "upsert", row }), answer),
  }) };
  let refreshed = 0;
  const env = { canEdit: () => true, $, db, openSupplier, profile: { company_id: "co" }, tr: (k) => k,
    msg: (_box, text) => msgs.push(text), refreshManufacturers: async () => { refreshed++; }, crypto: { randomUUID: () => "new" } };
  await new Function(...Object.keys(env), `${WHY}\n${fn}\nreturn saveSupplierDialog;`)(...Object.values(env))();
  return { sent, msgs, where, refreshed, open: els.supOverlay.open, held: els.supDialogSave.disabled };
}

test("only the changed box goes up, on that company's live supplier", async () => {
  const r = await save({ hours: "Mon-Fri 7-4" });
  assert.deepEqual(r.sent, [{ how: "update", row: { hours: "Mon-Fri 7-4" } }]);
  assert.deepEqual(r.where, [["company_id", "co"], ["sync_id", "s1"], ["deleted_at", null]]);
  assert.equal(r.open, false);
  assert.equal(r.refreshed, 1);
});

test("emptying a box is a change; spaces and a missing value are not", async () => {
  assert.deepEqual((await save({ phone: "" })).sent[0].row, { phone: "" });
  const same = await save({ address: "1 Mill Rd" });
  assert.deepEqual(same.sent, [], "nothing was changed, so nothing is written");
  assert.equal(same.open, false);
});

test("a supplier removed meanwhile, or a refusal, is said and the window stays", async () => {
  const gone = await save({ hours: "x" }, { answer: { data: [], error: null } });
  assert.deepEqual([gone.msgs.at(-1), gone.open, gone.held], ["jobPunchNoRows", true, false]);
  const refused = await save({ hours: "x" }, { answer: { data: null, error: { message: "no" } } });
  assert.deepEqual([refused.msgs.at(-1), refused.open, refused.held], ["no", true, false]);
});

test("a new supplier still goes up whole", async () => {
  const r = await save({ name: "Yard Two" }, { openSupplier: null });
  assert.equal(r.sent[0].how, "upsert");
  assert.equal(r.sent[0].row.phone, "555-0100");
  assert.equal(r.sent[0].row.company_id, "co");
});

test("TEETH: writing the whole row back is caught", async () => {
  const planted = FN.replace("if (openSupplier) {", "if (false) {");
  assert.notEqual(planted, FN);
  const r = await save({ hours: "Mon-Fri 7-4" }, { fn: planted });
  assert.equal(r.sent[0].row.phone, "555-0100", "the page's old number goes over the newer one");
});
