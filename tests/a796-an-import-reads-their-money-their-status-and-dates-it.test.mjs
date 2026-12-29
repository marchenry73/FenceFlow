// a796: what "Import their data" got wrong about somebody else's file.
//
// 1. Money: every comma was dropped, so a Spanish or French sheet's "12,50"
//    came in as 1250 and "1.234,56" as 1.23456.
// 2. Status: "Unpaid", "Unsigned" and "Not approved yet" hold the word they
//    deny, and came in as finished or won jobs.
// 3. Dates: money already collected was stamped with the moment of the import,
//    so years of old deposits read as collected this month, and went into this
//    month's QuickBooks file.
//
// And the two report functions the office reads (job_costing, ar_aging) are
// paged: the server cuts any answer at a thousand rows and does not say so.
//
// The page's own functions, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const page = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const fn = (head) => {
  const at = page.indexOf(head);
  assert.ok(at >= 0, head);
  return page.slice(at, page.indexOf("\n}\n", at) + 2);
};
const M = new Function([fn("function impMoney(v){"), fn("function impStatus(v){")].join("\n") + "\nreturn { impMoney, impStatus };")();

test("money: a decimal comma is a decimal, a thousands comma is not", () => {
  for (const [text, want] of [
    ["12,50", 12.5], ["12,5", 12.5], ["54,99875", 54.99875], ["1.234,56", 1234.56], ["1 234,56 €", 1234.56], ["1.234.567,89", 1234567.89],
    ["8,988", 8988], ["$8,988.00", 8988], ["1,234,567", 1234567], ["1.234.567", 1234567], ["12,345.6", 12345.6],
    ["1234.5", 1234.5], ["24.50", 24.5], ["8 000", 8000], ["($1,250.75)", -1250.75], ["-12,50", -12.5], ["", 0], ["n/a", 0], ["-", 0], [null, 0],
  ]) assert.equal(M.impMoney(text), want, String(text));
});

test("status: a denied word does not count as the word", () => {
  for (const [text, want] of [
    ["Unpaid", "DRAFT"], ["Unsigned", "DRAFT"], ["Incomplete", "DRAFT"], ["Incompleto", "DRAFT"], ["Not approved yet", "DRAFT"], ["Not yet scheduled", "DRAFT"],
    ["Estimate - unsigned", "SENT"], ["Proposal, not signed", "SENT"], ["No aprobado", "DRAFT"], ["Pas encore signé", "DRAFT"], ["Inactive", "DRAFT"],
    // What the rest of the words still say.
    ["Invoiced - unpaid", "COMPLETED"], ["Completed, not paid", "COMPLETED"], ["Signed, no deposit", "ACCEPTED"],
    // And nothing that was right has moved.
    ["Paid & Closed", "COMPLETED"], ["Unsold", "DECLINED"], ["No sale", "DECLINED"], ["Signed Contract", "ACCEPTED"], ["Active", "ACCEPTED"], ["Awaiting Response", "SENT"], ["", "DRAFT"],
  ]) assert.equal(M.impStatus(text), want, text);
});

/** "Import these" on a job list, with this in the date box. */
async function importedOn(box) {
  const rows = [{ name: "Pat", phone: "", email: "", address: "", notes: "", total: 9000, paid: 3000 }], ledger = [], els = {};
  const $ = (id) => (els[id] ??= { value: id === "impKind" ? "jobs" : id === "impPaidOn" ? box : "", style: {}, disabled: false });
  const db = { from: (t) => ({ insert: async (list) => { if (t === "payment_records") ledger.push(...list); return { error: null }; } }) };
  await new Function("$", "db", "rows", `
    let impReady = rows, impParsed = {}; const profile = { company_id: "c" }, canEdit = () => true, loadAll = async () => {};
    const tr = (k) => k, msg = () => {}, plainError = (t) => t, numOr = (x, d) => d, settingOr = (s, k, d) => d;
    const companySettingsRow = async () => ({ ok: true, error: null, settings: {} }), money = String, impStatus = () => "ACCEPTED", REFERRAL_IMPORTED = "x";
    ${fn("async function runImport(){")}
    return runImport();`)($, db, rows);
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].amount, 3000);
  return new Date(ledger[0].received_at);
}
const day = (d) => [d.getFullYear(), d.getMonth(), d.getDate()];

test("money already collected is dated the day chosen, whatever the time zone", async () => {
  assert.deepEqual(day(await importedOn("2025-12-31")), [2025, 11, 31]);
});

test("an empty box, nonsense or a day still to come is the last day of last month, never today", async () => {
  const now = new Date(), last = day(new Date(now.getFullYear(), now.getMonth(), 0));
  for (const box of ["", "junk", `${now.getFullYear() + 1}-01-15`]) assert.deepEqual(day(await importedOn(box)), last, box);
});

test("the box shows only for a job list with money in it, starts at last month's end, and refuses a day to come", () => {
  const src = fn("function previewImport(reuse){");
  const block = src.slice(src.indexOf("  const today=new Date();"), src.indexOf("  $('impPreviewBox').style.display='';"));
  const show = (kind, paid, value = "") => {
    const els = { impPaidOnBox: { style: {} }, impPaidOn: { value } };
    new Function("$", "kind", "impReady", fn("function localDayStr(dt){") + block)((id) => els[id], kind, [{ paid: 0 }, { paid }]);
    return els;
  };
  assert.equal(show("jobs", 50).impPaidOnBox.style.display, "");
  for (const [kind, paid] of [["jobs", 0], ["customers", 50], ["pricelist", 50]]) assert.equal(show(kind, paid).impPaidOnBox.style.display, "none", kind);
  const now = new Date(), p = (n) => String(n).padStart(2, "0"), end = new Date(now.getFullYear(), now.getMonth(), 0);
  const box = show("jobs", 50).impPaidOn;
  assert.equal(box.value, `${end.getFullYear()}-${p(end.getMonth() + 1)}-${p(end.getDate())}`);
  assert.equal(box.max, `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`);
  assert.equal(show("jobs", 50, "2025-06-30").impPaidOn.value, "2025-06-30", "a day already chosen is kept");
  for (const d of [en, es, fr]) for (const k of ["impPaidOnLabel", "impPaidOnNote"]) assert.ok(d[k], k);
  assert.ok(page.includes(en.impPaidOnNote) && page.includes(en.impPaidOnLabel));
});

test("both report functions are read a thousand rows at a time, on a column no two rows share", async () => {
  for (const name of ["job_costing", "ar_aging"]) {
    const m = new RegExp(`pagedRows\\(\\(\\) => (db\\.rpc\\('${name}'[^;]*?\\)), 'job_sync_id'\\);`).exec(page);
    assert.ok(m, `${name} is paged`);
    const all = Array.from({ length: 2300 }, (_, i) => ({ job_sync_id: "j" + i })), asked = [];
    const db = { rpc: (n) => ({ order(key, o) { assert.deepEqual([n, key, o.ascending], [name, "job_sync_id", true]); return this; },
      range: async (a, b) => { asked.push([a, b]); return { data: all.slice(a, b + 1), error: null }; } }) };
    const res = await new Function("db", `${fn("async function pagedRows(build, key = 'id'){")}\nreturn pagedRows(() => ${m[1]}, 'job_sync_id');`)(db);
    assert.equal(res.data.length, 2300, name);
    assert.deepEqual(asked, [[0, 999], [1000, 1999], [2000, 2999]]);
  }
  assert.doesNotMatch(page, /await db\.rpc\('(?:job_costing|ar_aging)'/);
});
