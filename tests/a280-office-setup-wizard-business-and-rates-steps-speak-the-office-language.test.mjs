// a280 -- THE BUSINESS SETUP WIZARD'S "BUSINESS" AND "RATES" STEPS SPEAK THE
// OFFICE'S LANGUAGE.
//
//   node --test tests/a280-office-setup-wizard-business-and-rates-steps-speak-the-office-language.test.mjs
//
// WHY THIS EXISTS. a279 translated the setup wizard's frame and its Build step.
// The first two steps a new owner sees were still all English on a Spanish or
// French page: the "Business" and "Rates" headings, every field label, the
// "Optional -- Next moves on..." paragraph, "Skip this step for now", and the
// note that deposits are set per job.
//
// The field labels are the same fields as the Settings tab's, so they reuse its
// settingsLabel* keys (Email and the labour flat fee, which Settings words
// differently or lacks, reuse the job sheet's). The headings reuse the step
// names. Only four sentences are new keys.
//
// WHAT IT CHECKS.
//   1. None of the old English literals is left (positive control on the old
//      markup).
//   2. swBusinessHtml and swRatesHtml, run for real in es and fr, show no
//      English; English reads word for word as before; ids, values and the
//      blob-then-companies precedence are untouched.
//   3. Stored values are escaped (a quote in a settings value cannot end the
//      attribute).
//   4. Every key used exists in en/es/fr with the same %s count; new keys are
//      translated.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8").split("\r\n").join("\n");

function region(from, to) {
  const i = html.indexOf(from);
  assert.ok(i >= 0, `missing: ${from}`);
  const j = html.indexOf(to, i + from.length);
  assert.ok(j > i, `missing end: ${to}`);
  return html.slice(i, j);
}

const lang = {};
for (const c of ["en", "es", "fr"]) {
  lang[c] = (await import(pathToFileURL(resolve(ROOT, `website/js/i18n/${c}.mjs`)).href)).default;
}

const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const fn = (head) => region(head, "\n}\n") + "\n}";

const bizValueSrc = fn("function swBizValue(blobKey, companyCol){");
const bizSrc = fn("function swBusinessHtml(){");
const ratesSrc = fn("function swRatesHtml(){");

const trFor = (c) => (key, ...args) => {
  const out = lang[c][key] || lang.en[key] || "";
  let i = 0;
  return out.replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
};
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const shown = (h) => h.replace(/<[^>]*>/g, " ").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");

function renderBiz(c, settings = {}, company = {}) {
  return new Function("sw", "tr", "esc", [bizValueSrc, bizSrc].join("\n") + "\nreturn swBusinessHtml();")(
    { settings, company }, trFor(c), esc);
}
function renderRates(c, settings = {}) {
  return new Function("sw", "tr", "esc", ratesSrc + "\nreturn swRatesHtml();")({ settings }, trFor(c), esc);
}

test("the Business and Rates steps have none of the old English", () => {
  const src = code(bizSrc + "\n" + ratesSrc);
  const OLD = ["<h2>Business</h2>", "<h2>Rates</h2>", "Shown on quotes", "<label>Business name",
    "<label>Owner name", "<label>Phone", "<label>Email", "<label>License number", "Optional --",
    "Skip this step", "<label>Labor rate", "<label>Labor flat fee", "<label>Markup", "<label>Tax rate",
    "<label>Minimum job charge", "<label>Gate rate", "<label>Waste", "Deposits are set per job"];
  // POSITIVE CONTROL: the old lines are caught.
  const old = `<div class="panel"><h2>Business</h2> <label>Business name</label> Skip this step for now <h2>Rates</h2> <label>Waste (%)</label>`;
  assert.deepEqual(OLD.filter((s) => old.includes(s)),
    ["<h2>Business</h2>", "<h2>Rates</h2>", "<label>Business name", "Skip this step", "<label>Waste"]);
  for (const english of OLD) assert.ok(!src.includes(english), `"${english}" is still hard-coded`);
});

test("rendered for real in Spanish and French, the two steps have no English left", () => {
  const ENGLISH = ["Business", "Owner", "Phone", "Email", "License", "Shown on", "Optional", "Next moves",
    "checklist", "Skip", "Labor", "flat fee", "Markup", "Tax rate", "Minimum", "Gate", "Waste", "Deposits",
    "New client", "up front", "Settings tab"];
  for (const c of ["es", "fr"]) {
    const page = shown(renderBiz(c) + renderRates(c));
    for (const s of ENGLISH) assert.ok(!page.includes(s), `English in ${c}: "${s}"`);
    assert.ok(!page.includes("%s"), `${c}: unfilled %s`);
    for (const k of ["swStepBusiness", "swBizSub", "settingsLabelBizName", "settingsLabelOwnerName",
      "settingsLabelPhone", "jobLabelEmail", "settingsLabelLicense", "swBizSkipBtn", "swStepRates",
      "settingsLabelLabor", "jobLabelLaborFlat", "settingsLabelMarkup", "settingsLabelTax",
      "settingsLabelMinCharge", "settingsLabelGateRate", "settingsLabelWaste", "swRatesDepositNote"]) {
      assert.ok(page.includes(lang[c][k]), `${c}: missing ${k}`);
    }
    // The note names the checklist line, in the language.
    assert.ok(page.includes(trFor(c)("swBizOptionalNote", lang[c].setupStepBusinessLabel)), `${c}: optional note`);
  }
});

test("English reads word for word as before", () => {
  const biz = shown(renderBiz("en"));
  for (const s of ["Business Shown on quotes, and how a customer reaches you back.", "Business name", "Owner name",
    "Phone", "Email", "License number",
    'Optional -- Next moves on even with this blank, and "Your business details" stays on your setup checklist as a reminder until a business name is actually entered, here or on the Settings tab.',
    "Skip this step for now"]) {
    assert.ok(biz.includes(s), `en Business lost: ${s}`);
  }
  const rates = shown(renderRates("en"));
  for (const s of ["Rates", "Labor rate ($/ft)", "Labor flat fee ($)", "Markup (%)", "Tax rate (%)",
    "Minimum job charge ($)", "Gate rate ($/ft)", "Waste (%)",
    "Deposits are set per job, not here -- on the Deposit step of the New client wizard, or in the job's own Deposit ($) box. Leave it blank and the quote page asks for nothing up front."]) {
    assert.ok(rates.includes(s), `en Rates lost: ${s}`);
  }
});

test("ids, stored values and the blob-then-companies precedence are untouched", () => {
  const biz = renderBiz("fr", { business_name: "", owner_name: "Ana", phone: "555" }, { name: "Clôtures Nord", phone: "999", license_no: "L-1", email: "a@b.c" });
  assert.match(biz, /id="sw_business_name" value="Clôtures Nord"/, "blank blob name falls back to companies.name");
  assert.match(biz, /id="sw_owner_name" value="Ana"/);
  assert.match(biz, /id="sw_phone" value="555"/, "the blob wins when it has a value");
  assert.match(biz, /id="sw_email" value="a@b.c"/);
  assert.match(biz, /id="sw_license" value="L-1"/);
  assert.match(biz, /id="sw_skip_business"/);

  const filled = renderRates("es", { labor_rate: 12.5, labor_flat_fee: 150, markup: 30, tax_rate: 7, min_job_charge: 900, gate_rate: 25, waste: 5 });
  for (const [id, v] of [["sw_labor_rate", "12.5"], ["sw_labor_flat", "150"], ["sw_markup", "30"], ["sw_tax", "7"],
    ["sw_min", "900"], ["sw_gate_rate", "25"], ["sw_waste", "5"]]) {
    assert.match(filled, new RegExp(`id="${id}"[^>]*value="${v.replace(".", "\\.")}"`), `${id} lost its value`);
  }
  // The defaults a new company sees are unchanged: blank, except flat fee 0, gate 20, waste 0.
  const empty = renderRates("en", {});
  for (const [id, v] of [["sw_labor_rate", ""], ["sw_labor_flat", "0"], ["sw_markup", ""], ["sw_tax", ""],
    ["sw_min", ""], ["sw_gate_rate", "20"], ["sw_waste", "0"]]) {
    assert.match(empty, new RegExp(`id="${id}"[^>]*value="${v}"`), `${id} default changed`);
  }
  // A zero stays a zero (?? not ||).
  assert.match(renderRates("en", { gate_rate: 0 }), /id="sw_gate_rate"[^>]*value="0"/);
});

test("a stored value with a quote in it cannot break out of its attribute", () => {
  const out = renderRates("en", { markup: '5" onfocus="x' });
  assert.ok(!out.includes('onfocus="x'), "a raw quote ended the value attribute");
  assert.match(out, /id="sw_markup"[^>]*value="5&quot; onfocus=&quot;x"/);
});

test("every key the two steps use exists in en/es/fr with the same %s count", () => {
  const used = new Set();
  for (const m of code(bizSrc + "\n" + ratesSrc).matchAll(/\btr\(\s*'([A-Za-z0-9_]+)'/g)) used.add(m[1]);
  assert.ok(used.size >= 18, `expected 18+ keys, found ${used.size}`);
  const count = (s) => (s.match(/%s/g) || []).length;
  for (const key of used) {
    for (const c of ["en", "es", "fr"]) {
      assert.ok(typeof lang[c][key] === "string" && lang[c][key].trim(), `${c}.${key} missing`);
      assert.equal(count(lang[c][key]), count(lang.en[key]), `${c}.${key} has the wrong number of %s`);
    }
  }
  for (const key of ["swBizSub", "swBizOptionalNote", "swBizSkipBtn", "swRatesDepositNote"]) {
    assert.ok(used.has(key), `${key} is defined but no longer used`);
    assert.notEqual(lang.es[key], lang.en[key], `es.${key} is English`);
    assert.notEqual(lang.fr[key], lang.en[key], `fr.${key} is English`);
  }
});
