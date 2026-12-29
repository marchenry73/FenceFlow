// a605 -- AN IMPORT THAT STOPS PARTWAY CAN BE PRESSED AGAIN.
//
// The old one made new ids on every press and started from the first row, so a
// connection that dropped at row 150 of 250 left 100 (or 200) customers in, and
// the second press added them again, with their opening balances. The drop also
// escaped, leaving the button dimmed and nothing said. Runs the page's own
// runImport against a made-up database. No network.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const page = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const at = page.indexOf("async function runImport(){");
const RUN = page.slice(at, page.indexOf("\n}\n", at) + 2);

/** faults: one entry per write, in order: 'lost' saves the rows but the answer never comes back, 'drop' saves nothing, 'refuse' is an error reply. */
function office(kind, rows, faults = []) {
  const tables = { jobs: new Map(), payment_records: new Map(), material_items: new Map() }, said = [], els = {};
  const $ = (id) => (els[id] ??= { value: id === "impKind" ? kind : "", style: {}, disabled: false });
  const db = { from: (t) => ({ async insert(list) {
    const f = faults.shift();
    if (f === "drop") throw new TypeError("Failed to fetch");
    if (f === "refuse") return { error: { message: "value too long" } };
    // One statement: all of it goes in, or a repeated id refuses all of it.
    if (list.some((r) => tables[t].has(r.company_id + r.sync_id))) return { error: { code: "23505", message: "duplicate key" } };
    for (const r of list) tables[t].set(r.company_id + r.sync_id, r);
    if (f === "lost") throw new TypeError("Failed to fetch");
    return { error: null };
  } }) };
  const tr = (k, ...a) => { let i = 0; return en[k].replace(/%s/g, () => a[i++]); };
  const run = new Function("$", "db", "tr", "msg", "rows", `
    let impReady = rows, impParsed = {}; const profile = { company_id: "c" }, canEdit = () => true, loadAll = async () => {};
    const numOr = (x, d) => d, settingOr = (s, k, d) => d, companySettingsRow = async () => ({ ok: true, error: null, settings: {} }), money = String, impStatus = () => "ACCEPTED", REFERRAL_IMPORTED = "x", maybeRefreshSetupSupplierStep = () => {};
    const plainError = (t) => /failed to fetch/i.test(t) ? tr("errNetwork") : t;
    ${RUN}
    return { press: runImport, left: () => impReady.length };`)($, db, tr, (id, text, tone) => said.push([tone, text]), rows);
  return { ...run, tables, said, $ };
}
const people = (n) => Array.from({ length: n }, (_, i) => ({ name: "P" + i, phone: "", email: "", address: "", notes: "", paid: i % 2 ? 50 : 0, total: 100 }));

for (const fault of ["lost", "drop", "refuse"]) {
  test(`jobs: the second write is '${fault}', and pressing again leaves each customer in once`, async () => {
    const o = office("jobs", people(250), [null, fault]);
    await o.press();
    assert.equal(o.$("impGo").disabled, false);
    assert.equal(o.said.at(-1)[0], "err");
    assert.match(o.said.at(-1)[1], /^Saved 100 of 250, then it stopped: .*\. Press "Import these" again/);
    await o.press();
    assert.equal(o.tables.jobs.size, 250);
    assert.equal(new Set([...o.tables.jobs.values()].map((r) => r.customer_name)).size, 250);
    assert.equal(o.tables.payment_records.size, 125);
    for (const p of o.tables.payment_records.values()) assert.ok(o.tables.jobs.has("c" + p.job_sync_id));
    assert.equal(o.said.at(-1)[0], "ok");
    assert.equal(o.left(), 0);
  });
}

test("jobs: only the money failed, so pressing again records the money and no second customer", async () => {
  const o = office("jobs", people(20), [null, "lost"]);
  await o.press();
  assert.match(o.said.at(-1)[1], /could not be recorded/);
  await o.press();
  assert.deepEqual([o.tables.jobs.size, o.tables.payment_records.size], [20, 10]);
});

test("a price list is safe to press again too, and an import with no trouble is unchanged", async () => {
  const o = office("pricelist", people(130), ["lost"]);
  await o.press(); await o.press();
  assert.equal(o.tables.material_items.size, 130);
  const c = office("customers", people(130));
  await c.press();
  assert.deepEqual([c.tables.jobs.size, c.tables.payment_records.size, c.said.at(-1)[0]], [130, 0, "ok"]);
});

test("both lines take the same figures in every language", () => {
  const n = (s) => s.split("%s").length - 1;
  for (const d of [en, es, fr]) { assert.equal(n(d.impStoppedAfter), 3); assert.equal(n(d.impJobsLedgerFailed), 2); }
});
