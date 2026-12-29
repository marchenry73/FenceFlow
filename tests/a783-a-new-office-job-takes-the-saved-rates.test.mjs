// a783 -- A NEW JOB MADE IN THE OFFICE IS PRICED FROM WHAT THE COMPANY HAS SAVED.
//
// The New client wizard and the customer/job import copied tax, markup, the
// labour rate and both minimums from the BOXES of the Settings tab, though the
// stored row was read two lines above for the gate rate and waste. Boxes that
// never filled (Settings failed to load) gave a company with its own rates the
// built-in 7% / 15% / $8 / $200 / $200 with nothing said, and a markup typed
// in Settings and never saved went onto the next job. Runs the page's own
// wizSaveWho and runImport against a made-up page and database. No network.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const page = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const grab = (head) => {
  const at = page.indexOf(head);
  assert.ok(at >= 0, `landmark gone: ${head}`);
  return page.slice(at, page.indexOf("\n}\n", at) + 2);
};
const WHO = grab("async function wizSaveWho(){");
const RUN = grab("async function runImport(){");
const settingOr = new Function("return (" + grab("function settingOr(row, key, fallback){") + ");")();
const numOr = new Function(page.match(/const numOr = \(v, dflt\) => \{[\s\S]*?\n\};/)[0] + " return numOr;")();
const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };

const RATES = ["tax_rate_percent", "markup_percent", "labor_rate_per_ft", "minimum_job_charge", "minimum_labor_charge"];
const rates = (row) => RATES.map((k) => row[k]);
const SAVED = { tax_rate: 6.5, markup: 22, labor_rate: 9, min_job_charge: 250, min_labor_charge: 300 };
const read = (settings) => ({ ok: true, error: null, settings });
const UNREAD = { ok: false, error: { message: "could not read company_settings" }, settings: {} };

/** The wizard as it was: the five rates read from the Settings tab's boxes. */
const BOX = { tax_rate: "s_tax", markup: "s_markup", labor_rate: "s_labor", min_job_charge: "s_min", min_labor_charge: "s_min_labor" };
const asItWas = (src) => src.replace(/settingOr\(stored, '(\w+)', ''\)/g, (all, key) => (BOX[key] ? `$('${BOX[key]}').value` : all));

/** The wizard's first Next for a new client. `boxes` is what the Settings tab's form holds. */
async function newJob(boxes, row, src = WHO) {
  let inserted = null;
  const said = [];
  const fields = { wz_customer_name: "A. Homeowner", ...boxes };
  const db = { from: () => ({ insert: (r) => {
    inserted = r;
    return { select: () => ({ maybeSingle: async () => ({ data: { ...r, id: 1 }, error: null }) }) };
  } }) };
  const fn = new Function("$", "db", "companySettingsRow", "settingOr", "profile", "wiz", "msg", "tr", "jobs", "num", "numOr",
    src + "\nreturn wizSaveWho;")(
    (id) => ({ value: fields[id] ?? "" }), db, async () => row, settingOr, { company_id: "c-1" }, { job: null, revisit: false },
    (el, text, kind) => said.push({ el, text, kind }), (k) => k, [], num, numOr);
  const ok = await fn();
  return { ok, row: inserted, said };
}

/** The import window's "Import these". `answers` is what each read of the settings row gives, in order. */
function office(kind, rows, answers, boxes = {}) {
  const tables = { jobs: [], payment_records: [], material_items: [] }, said = [], els = {};
  let reads = 0;
  const $ = (id) => (els[id] ??= { value: id === "impKind" ? kind : (boxes[id] ?? ""), style: {}, disabled: false });
  const db = { from: (t) => ({ async insert(list) { tables[t].push(...list); return { error: null }; } }) };
  const tr = (k, ...a) => { assert.ok(k in en, `no such key: ${k}`); let i = 0; return en[k].replace(/%s/g, () => a[i++]); };
  const run = new Function("$", "db", "tr", "msg", "rows", "numOr", "settingOr", "companySettingsRow", `
    let impReady = rows, impParsed = {}; const profile = { company_id: "c" }, canEdit = () => true, loadAll = async () => {};
    const money = String, impStatus = () => "ACCEPTED", REFERRAL_IMPORTED = "x", maybeRefreshSetupSupplierStep = () => {};
    const plainError = (t) => t;
    ${RUN}
    return { press: runImport };`)($, db, tr, (id, text, tone) => said.push([tone, text]), rows, numOr, settingOr,
    async () => answers[Math.min(reads++, answers.length - 1)]);
  return { ...run, tables, said, $, reads: () => reads };
}
const people = (n) => Array.from({ length: n }, (_, i) => ({ name: "P" + i, phone: "", email: "", address: "", notes: "", paid: 0, total: 100 }));

test("wizard: Settings never loaded (empty boxes), and the job still takes the company's saved rates", async () => {
  const { ok, row } = await newJob({}, read(SAVED));
  assert.equal(ok, true);
  assert.deepEqual(rates(row), [6.5, 22, 9, 250, 300]);
});

test("wizard: a markup typed in Settings and not saved does not go onto the next job", async () => {
  const { row } = await newJob({ s_tax: "6.5", s_markup: "40", s_labor: "9", s_min: "250", s_min_labor: "300" }, read(SAVED));
  assert.equal(row.markup_percent, 22);
  assert.deepEqual(rates(row), [6.5, 22, 9, 250, 300]);
});

test("wizard: a saved 0 stays 0, numbers saved as text are read, and nothing saved takes 7 / 15 / 8 / 200 / 200", async () => {
  const zero = await newJob({ s_tax: "7", s_markup: "15" }, read({ tax_rate: 0, markup: 0, labor_rate: 0, min_job_charge: 0, min_labor_charge: 0 }));
  assert.deepEqual(rates(zero.row), [0, 0, 0, 0, 0]);
  const text = await newJob({}, read({ tax_rate: "6.5", markup: "22", labor_rate: " 9 ", min_job_charge: "250", min_labor_charge: "300" }));
  assert.deepEqual(rates(text.row), [6.5, 22, 9, 250, 300]);
  const none = await newJob({}, read({ tax_rate: null, markup: "", labor_rate: "about nine" }));
  assert.deepEqual(rates(none.row), [7, 15, 8, 200, 200]);
});

test("wizard, as it was: the same two cases gave the built-in rates and the unsaved markup (so the checks above can tell)", async () => {
  const old = asItWas(WHO);
  assert.notEqual(old, WHO, "the stored rates are no longer read in the shape this control rewrites");
  assert.deepEqual(rates((await newJob({}, read(SAVED), old)).row), [7, 15, 8, 200, 200]);
  assert.equal((await newJob({ s_markup: "40" }, read(SAVED), old)).row.markup_percent, 40);
});

test("neither path reads a Settings box any more", () => {
  const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:"'])\/\/.*$/gm, "$1");
  assert.doesNotMatch(code(WHO), /\$\('s_/);
  assert.doesNotMatch(code(RUN), /\$\('s_/);
  assert.match(code("x: numOr($('s_tax').value, 7), // $('s_min')"), /\$\('s_tax/, "control: the strip leaves code");
});

for (const kind of ["customers", "jobs"]) {
  test(`import (${kind}): every job takes the saved rates, whatever the Settings boxes hold`, async () => {
    const o = office(kind, people(130), [read(SAVED)], { s_markup: "40" });
    await o.press();
    assert.equal(o.tables.jobs.length, 130);
    for (const row of o.tables.jobs) assert.deepEqual(rates(row), [6.5, 22, 9, 250, 300]);
    assert.equal(o.said.at(-1)[0], "ok");
  });
}

test("import: a company with nothing saved gets 7 / 15 / 8 / 200 / 200, the wizard's figures", async () => {
  const o = office("customers", people(3), [read({})]);
  await o.press();
  for (const row of o.tables.jobs) assert.deepEqual(rates(row), [7, 15, 8, 200, 200]);
  assert.deepEqual(rates(o.tables.jobs[0]), rates((await newJob({}, read({}))).row));
});

test("import: settings that cannot be read add nothing and say so; pressing again imports", async () => {
  const o = office("jobs", people(5), [UNREAD, read(SAVED)]);
  await o.press();
  assert.equal(o.tables.jobs.length, 0);
  assert.equal(o.said.at(-1)[0], "err");
  assert.match(o.said.at(-1)[1], /^Could not read your company settings, so nothing was added.*could not read company_settings$/);
  assert.equal(o.$("impGo").disabled, false, "the button must come back");
  await o.press();
  assert.equal(o.tables.jobs.length, 5);
  assert.deepEqual(rates(o.tables.jobs[0]), [6.5, 22, 9, 250, 300]);
  assert.equal(o.said.at(-1)[0], "ok");
});

test("import: a price list writes no rates, so it never waits on the settings", async () => {
  const o = office("pricelist", people(4), [UNREAD]);
  await o.press();
  assert.equal(o.tables.material_items.length, 4);
  assert.equal(o.reads(), 0);
  assert.equal(o.said.at(-1)[0], "ok");
});

test("the refusal is worded in English, Spanish and French", () => {
  const slots = (s) => s.split("%s").length - 1;
  for (const d of [en, es, fr]) {
    assert.equal(typeof d.impSettingsReadFailed, "string");
    assert.equal(slots(d.impSettingsReadFailed), 1);
  }
  assert.notEqual(es.impSettingsReadFailed, en.impSettingsReadFailed);
  assert.notEqual(fr.impSettingsReadFailed, en.impSettingsReadFailed);
  assert.notEqual(fr.impSettingsReadFailed, es.impSettingsReadFailed);
});
