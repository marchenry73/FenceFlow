// The job sheet said "No estimate yet", "No time clocked" and "No expenses
// logged" when the read had failed. Runs the page's own code.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a648-a-list-that-failed-is-not-an-empty-list.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, grab } from "./a27-pricelist-lib.mjs";

const FNS = ["pagedRows", "ensureItemsForJobs", "ensureTimesForJobs", "ensureExpensesForJobs"];
const db = (bad) => ({ from: (table) => {
  const q = { select: () => q, is: () => q, in: () => q, order: () => q, range: () => q,
    then: (ok) => Promise.resolve(table === bad ? { data: null, error: { message: "off" } }
      : { data: [{ id: 1, job_sync_id: "J1" }], error: null }).then(ok) };
  return q;
} });

for (const [fn, table] of [["ensureItemsForJobs", "estimate_line_items"], ["ensureTimesForJobs", "time_entries"],
  ["ensureExpensesForJobs", "expenses"]]) {
  test(`${fn} says which job it could not read`, async () => {
    const at = (bad) => load(FNS, { db: db(bad), items: [], times: [], expenses: [], timesTable: "time_entries" })[fn];
    assert.deepEqual([...(await at(table)(["J1"])).failedIds], ["J1"]);
    assert.equal((await at(null)(["J1"])).failedIds.size, 0);
    assert.equal((await at(table)([])).failedIds.size, 0, "nothing asked, nothing failed");
  });
}

function sheet(missed, rows = {}) {
  const els = {};
  load(["paintJobLedger"], {
    openJob: { sync_id: "J1", status: "DRAFT" }, jobLedgerMissed: missed, items: [], expenses: [], times: [], ...rows,
    $: (id) => (els[id] ||= { innerHTML: "" }), esc: (s) => String(s ?? ""), money: (n) => "$" + n, tr: (k) => k,
    uiIcon: () => "", canSeeMoney: () => false, paintNoMaterials() {}, renderJobCosts() {}, expenseCatLabel: (c) => c,
    billableTotalOf: () => 0, anchorOrdersOf: () => [], depositAskedOf: () => 0, netPaid: () => 0,
  }).paintJobLedger();
  return els;
}

test("a failed read never reads as none", () => {
  const ok = sheet({});
  assert.match(ok.jobItems.innerHTML, /jobItemsEmpty/);
  assert.match(ok.jobTime.innerHTML, /jobTimeEmpty/);
  assert.match(ok.jobExpenses.innerHTML, /jobExpEmpty/);
  const bad = sheet({ items: true, times: true, expenses: true });
  for (const id of ["jobItems", "jobTime", "jobExpenses"]) {
    assert.match(bad[id].innerHTML, /jobListUnread/, id);
    assert.doesNotMatch(bad[id].innerHTML, /Empty/, id);
  }
  // One list failing says nothing about the others.
  assert.match(sheet({ times: true }).jobExpenses.innerHTML, /jobExpEmpty/);
});

test("a list already partly in memory still says the read failed", () => {
  const part = sheet({ expenses: true }, { expenses: [{ job_sync_id: "J1", description: "Fuel", amount: 5 }] });
  assert.match(part.jobExpenses.innerHTML, /Fuel[\s\S]*jobListUnread/);
});

test("the sheet hands the result over before it paints", () => {
  assert.match(grab("showJob"), /jobLedgerMissed = \{ items: gotItems\.failedIds\.has\(sid\)[\s\S]*?\};\s*jobLedgerFor = sid;\s*paintJobLedger\(\);/);
  assert.match(grab("paintNoMaterials"), /!jobLedgerMissed\.items/, "an unread list is not 'no materials priced'");
});

test("the new lines exist in every language", async () => {
  for (const l of ["en", "es", "fr"]) {
    const t = (await import(`../website/js/i18n/${l}.mjs`)).default;
    assert.ok(t.jobListUnread, l);
    assert.equal(t.matNoList.split("%s").length, 2, l);
    assert.ok(t.matNoList.includes(t.jobOptNotNeeded), `${l}: names the choice as the job sheet spells it`);
  }
});
