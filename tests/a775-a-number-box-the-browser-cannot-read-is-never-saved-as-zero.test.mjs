// a775 -- a number box the browser cannot read is never saved as 0.
//
// THE FAULT (live). An <input type="number"> holding "15%", "$1500" or "25/hr"
// (Firefox and Safari let the letters in; Chrome lets "1-2" in) answers '' for
// its value. The office's saves read every such box with num(), and num('') is
// 0. So the job sheet wrote markup_percent 0 or deposit_amount 0 (a box that no
// longer reads as it was filled counts as edited), the crew sheet wrote
// hourly_rate 0, the tier and catalog windows a 0 rate or price, the New client
// wizard 0 rates and a 0 deposit, and each said Saved. Settings skipped the box
// as blank and also said Saved.
//
// The browser tells the two apart: validity.badInput is true only for text it
// could not read. Every one of those saves now asks first (notANumber), names
// the box, and writes nothing. A box emptied on purpose is not badInput and
// saves as before.
//
// js/lib/number-boxes.mjs runs as it is, and so do the page's own functions,
// lifted out of dashboard.html with stand-ins for the DOM and the database.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a775-a-number-box-the-browser-cannot-read-is-never-saved-as-zero.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unreadableNumberBox, numberBoxLabel } from "../website/js/lib/number-boxes.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SRC = read("website/dashboard.html");

function grabFn(name) {
  const m = new RegExp("(^|\\n)(async )?function " + name + "\\(").exec(SRC);
  if (!m) throw new Error("function not found: " + name);
  const start = m.index + m[1].length;
  const open = SRC.indexOf("{", SRC.indexOf(")", start));
  let depth = 0;
  for (let j = open; j < SRC.length; j++) {
    if (SRC[j] === "{") depth++;
    else if (SRC[j] === "}") { depth--; if (!depth) return SRC.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
}
const grabConst = (name) => {
  const at = SRC.indexOf("\nconst " + name + "=");
  if (at < 0) throw new Error("const not found: " + name);
  return SRC.slice(at + 1, SRC.indexOf("];", at) + 2);
};

/* One save of the page, run for real up to its first write. `bad` is the box
   holding text the browser could not read; `locked` boxes are disabled. */
function run(fnName, { bad = [], locked = [], mutate = (s) => s, labels = {} } = {}) {
  const els = {}, msgs = [], touched = [];
  const $ = (id) => (els[id] ||= {
    id, value: "", checked: false, disabled: locked.includes(id), style: {}, focused: false,
    validity: { badInput: bad.includes(id), rangeUnderflow: false, rangeOverflow: false },
    labels: labels[id] ? [{ textContent: labels[id] }] : [],
    focus() { this.focused = true; },
  });
  // Any use of the database is a write this test must not see.
  const db = new Proxy({}, { get: (_, k) => (...a) => { touched.push(String(k)); throw new Error("the database was reached: " + String(k)); } });
  const env = { $, db, msgs, unreadableNumberBox, numberBoxLabel,
    tr: (k, ...a) => [k, ...a].join("|"), canEdit: () => true,
    msg: (box, text, kind) => msgs.push({ box, text, kind }) };
  const fn = new Function("env", `
    const { $, db, tr, canEdit, msg, unreadableNumberBox, numberBoxLabel } = env;
    let openJob = { id: 7, sync_id: "job-7" }, openEmp = { id: 3, name: "Ana" }, openTier = null, openCatItem = null;
    let employeesHavePay = true, wiz = { job: { id: 7 }, step: 4 };
    ${grabConst("J_NUM")}
    ${grabConst("SET_NUM")}
    ${grabFn("notANumber")}
    ${mutate(grabFn(fnName))}
    return ${fnName};
  `)(env);
  return { fn, els, msgs, touched, $ };
}

const refused = (r, box, where) => {
  assert.equal(r.touched.length, 0, "nothing may reach the database");
  assert.equal(r.msgs.length, 1, "one sentence says why");
  assert.equal(r.msgs[0].box, where);
  assert.equal(r.msgs[0].kind, "err");
  assert.match(r.msgs[0].text, /^numUnreadable(Any)?Err/);
  assert.equal(r.els[box].focused, true, "the box that is wrong gets the cursor");
};

test("the rule: a box in use that holds unreadable text is found; an empty or locked one is not", () => {
  const box = (badInput, disabled = false) => ({ disabled, validity: { badInput } });
  const bad = box(true);
  assert.equal(unreadableNumberBox([box(false), null, bad, box(true)]), bad, "the first one");
  assert.equal(unreadableNumberBox([box(false), box(false)]), null, "an emptied box is not unreadable");
  assert.equal(unreadableNumberBox([box(true, true)]), null, "a locked box is never sent, so it is not asked");
  assert.equal(unreadableNumberBox([{ value: "" }]), null, "a stand-in with no validity is left alone");
  assert.equal(unreadableNumberBox(null), null);
});

test("the rule: the box is named by its own label, else the label beside it", () => {
  assert.equal(numberBoxLabel({ labels: [{ textContent: "  Markup\n  % " }] }), "Markup %");
  const beside = { labels: [], closest: () => ({ querySelector: () => ({ textContent: "Deposit" }) }) };
  assert.equal(numberBoxLabel(beside), "Deposit");
  assert.equal(numberBoxLabel({}), "");
  assert.equal(numberBoxLabel(null), "");
});

test("THE FAULT, as it was: the unreadable box reads '' and num('') is 0", () => {
  const num = new Function(SRC.slice(SRC.indexOf("\nconst num = ") + 1, SRC.indexOf("\n", SRC.indexOf("\nconst num = ") + 1)) + " return num;")();
  assert.equal(num(""), 0, "so '15%' in Markup was saved as markup 0");
});

test("job sheet: '15%' in Markup is refused by name, and nothing is written", async () => {
  const r = run("saveJob", { bad: ["j_markup_percent"], labels: { j_markup_percent: "Markup %" } });
  await r.fn();
  refused(r, "j_markup_percent", "jobMsg");
  assert.equal(r.msgs[0].text, "numUnreadableErr|Markup %");
});

test("job sheet: every money and hours box is asked", async () => {
  for (const k of ["tax_rate_percent", "markup_percent", "discount_percent", "minimum_job_charge", "labor_rate_per_ft",
    "labor_flat_fee", "minimum_labor_charge", "estimated_duration_hours", "deposit_amount"]) {
    const r = run("saveJob", { bad: ["j_" + k] });
    await r.fn();
    refused(r, "j_" + k, "jobMsg");
    assert.equal(r.msgs[0].text, "numUnreadableAnyErr", "a box with no label still gets a sentence");
  }
});

test("job sheet: a locked box is not asked (it is never sent)", async () => {
  const r = run("saveJob", { bad: ["j_deposit_amount"], locked: ["j_deposit_amount"] });
  await r.fn().catch(() => {});
  assert.ok(!r.msgs.some((m) => /numUnreadable/.test(m.text)));
});

test("job sheet, canary: without the check the save goes on past it", async () => {
  const r = run("saveJob", { bad: ["j_markup_percent"],
    mutate: (s) => { const out = s.replace(/\n[^\n]*notANumber\([^\n]*\n/, "\n"); assert.notEqual(out, s, "the check is gone from saveJob"); return out; } });
  await r.fn().catch(() => {});
  assert.ok(!r.msgs.some((m) => /numUnreadable/.test(m.text)), "nothing stopped the 0");
});

test("crew sheet: '25/hr' in the hourly rate, or text in the per-foot rate, is refused", async () => {
  for (const id of ["e_hourly_rate", "e_per_foot_rate"]) {
    const r = run("saveEmp", { bad: [id] });
    r.$("e_name").value = "Ana";
    await r.fn();
    refused(r, id, "empMsg");
  }
});

test("crew sheet: an account that cannot see pay has the boxes locked, and saves as before", async () => {
  const r = run("saveEmp", { bad: ["e_hourly_rate"], locked: ["e_hourly_rate", "e_per_foot_rate"] });
  await r.fn().catch(() => {});   // no name typed: the name sentence, or the stand-in database
  assert.ok(!r.msgs.some((m) => /numUnreadable/.test(m.text)));
});

test("pricing tier window: an unreadable rate, markup, discount or order is refused", async () => {
  for (const id of ["t_labor_rate", "t_labor_flat", "t_markup", "t_discount", "t_sort"]) {
    const r = run("saveTierDialog", { bad: [id] });
    r.$("t_name").value = "Commercial";
    await r.fn();
    refused(r, id, "tierDialogMsg");
  }
});

test("catalog item window: an unreadable price, coverage or supplier price is refused", async () => {
  for (const id of ["ci_price", "ci_covers", "ci_supplier"]) {
    const r = run("saveCatItemDialog", { bad: [id] });
    r.$("ci_name").value = "Vinyl panel";
    await r.fn();
    refused(r, id, "catItemDialogMsg");
  }
});

test("New client wizard, Price: an unreadable rate is refused and the step does not go on", async () => {
  for (const id of ["wz_tax", "wz_markup", "wz_discount", "wz_labor_ft", "wz_labor_flat", "wz_min_charge",
    "wz_min_labor_charge", "wz_waste", "wz_gate_rate", "wz_teardown_feet", "wz_teardown_flat", "wz_teardown_ft", "wz_trash_haul"]) {
    const r = run("wizSavePricing", { bad: [id] });
    assert.equal(await r.fn(), false, "false is what keeps the wizard on the step");
    refused(r, id, "wizMsg");
  }
});

test("New client wizard, Schedule: an unreadable deposit or hours is refused", async () => {
  for (const id of ["wz_deposit", "wz_sched_hours"]) {
    const r = run("wizSaveSchedule", { bad: [id] });
    assert.equal(await r.fn(), false);
    refused(r, id, "wizMsg");
  }
});

test("Settings: an unreadable number box is refused instead of skipped with 'Saved'", async () => {
  for (const id of ["s_tax", "s_markup", "s_labor", "s_min", "s_min_labor"]) {
    const r = run("saveSettings", { bad: [id] });
    await r.fn();
    refused(r, id, "setMsg");
    assert.equal(r.els.saveSettings.disabled, false, "the Save button is given back");
  }
});

test("every save asks before it reads a box, and the page defines the question once", () => {
  for (const [fn, firstRead] of [["saveJob", "const patch={};"], ["saveEmp", "const patch={name:"],
    ["saveTierDialog", "const form = {"], ["saveCatItemDialog", "const form = {"],
    ["wizSavePricing", "const patch = {"], ["wizSaveSchedule", "const patch = {"], ["saveSettings", "const payload={};"]]) {
    const body = grabFn(fn);
    const ask = body.indexOf("notANumber(");
    assert.ok(ask > 0, fn + " does not ask");
    assert.ok(ask < body.indexOf(firstRead), fn + " reads its boxes before asking");
  }
  assert.equal(SRC.split("\nfunction notANumber(").length, 2, "one definition, at the top level of the page");
  assert.match(SRC, /import \{ unreadableNumberBox, numberBoxLabel \} from '\.\/js\/lib\/number-boxes\.mjs';/);
});

test("the two sentences are in English, Spanish and French, each in its own words", () => {
  const of = (lang, k) => {
    const m = read(`website/js/i18n/${lang}.mjs`).match(new RegExp("\\b" + k + ":'((?:[^'\\\\]|\\\\.)+)'"));
    assert.ok(m && m[1].trim().length > 10, `${lang} has no ${k}`);
    return m[1];
  };
  for (const k of ["numUnreadableErr", "numUnreadableAnyErr"]) {
    const en = of("en", k), es = of("es", k), fr = of("fr", k);
    assert.notEqual(es, en); assert.notEqual(fr, en); assert.notEqual(fr, es);
  }
  for (const lang of ["en", "es", "fr"]) assert.match(of(lang, "numUnreadableErr"), /%s/, "the box is named");
});
