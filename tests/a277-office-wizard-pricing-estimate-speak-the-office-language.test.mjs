// a277 -- THE NEW-JOB WIZARD'S "PRICING" AND "ESTIMATE" STEPS SPEAK THE
// OFFICE'S LANGUAGE.
//
//   node --test tests/a277-office-wizard-pricing-estimate-speak-the-office-language.test.mjs
//
// WHY THIS EXISTS. a273/a274 translated the wizard's frame and its Who, Build
// and Send steps, but steps 4 and 5 stayed English on a Spanish or French
// page: every rate label ("Tax rate (%)", "Gate $/ft"), the "Old fence &
// teardown" panel, the live sentence under it that says what teardown will
// charge (including the warning that 0 feet prices along the WHOLE NEW FENCE,
// the one line on that panel that can quietly multiply a bill), and on the
// Estimate step "Try again", "Looks right", "Re-run pricing" and the "add a
// catalog item" form.
//
// The rate labels reuse the job sheet's jobLabel* keys (the same job columns),
// Waste reuses Settings' settingsLabelWaste, and the catalog form reuses the
// catalog item dialog's ciLabel* keys (the same material_items columns).
//
// WHAT IT CHECKS.
//   1. None of the old English literals are left in the four functions (with a
//      positive control on the old markup).
//   2. wizStepPricingHtml and the Estimate step's result, run for real in es
//      and fr, have no English left; English still reads exactly as before.
//   3. teardownNote says all four cases in es and fr, with the figures, and
//      keeps the "whole new fence" warning in capitals in every language.
//   4. Every key used exists in en/es/fr with the same %s count, and the new
//      ones are translated.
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
const fn = (head) => region(head, "\n}\n") + "\n}";
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/^\s*\/\/.*$/gm, "");

const lang = {};
for (const c of ["en", "es", "fr"]) {
  lang[c] = (await import(pathToFileURL(resolve(ROOT, `website/js/i18n/${c}.mjs`)).href)).default;
}
const trFor = (c) => (key, ...args) => {
  const out = lang[c][key] || lang.en[key] || "";
  let i = 0;
  return out.replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
};
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const pricingSrc = fn("function wizStepPricingHtml(){");
const tdPriceSrc = fn("function teardownPricing(v){");
const tdNoteSrc = fn("function teardownNote(v){");
const estHtmlSrc = fn("function wizStepEstimateHtml(){");
const dryRunSrc = fn("async function wizRunDryRun(){");
const estSrc = fn("function wizRenderEstimateResult(){");
const commitSrc = fn("async function wizCommitEstimate(){");
const ALL = [pricingSrc, tdNoteSrc, estHtmlSrc, dryRunSrc, estSrc, commitSrc];

const JOB = { tax_rate_percent: 7, markup_percent: 10, discount_percent: 0, labor_rate_per_ft: 12,
  labor_flat_fee: 0, minimum_job_charge: 500, minimum_labor_charge: 0, waste_percent: 5,
  gate_rate_per_ft: 20, teardown_enabled: true, teardown_feet: 0, teardown_flat_fee: 0,
  teardown_rate_per_ft: 3, trash_haul_fee: 150 };

const renderPricing = (c) =>
  new Function("wiz", "tr", "esc", pricingSrc + "\nreturn wizStepPricingHtml();")({ job: JOB }, trFor(c), esc);
const moneySrc = html.match(/^const money = .*$/m)[0];
const note = (c, v) =>
  new Function("tr", moneySrc + "\n" + tdPriceSrc + "\n" + tdNoteSrc + "\nreturn teardownNote;")(trFor(c))(
    { enabled: true, feet: 0, flat: 0, ratePerFt: 0, haul: 0, ...v });

/** Runs the real wizRenderEstimateResult with one unmatched role and returns the HTML it writes. */
function renderEstimate(c) {
  const els = {};
  const $ = (id) => (els[id] ||= { addEventListener() {}, innerHTML: "" });
  const document = { querySelectorAll: () => [] };
  const wiz = { officePricing: { output: { unmatched_roles: [{ role: "PANEL", run_sync_id: "r1" }] } }, job: {} };
  const runs = [{ sync_id: "r1", label: "", fence_type: "VINYL" }];
  new Function("wiz", "runs", "tr", "esc", "$", "document", "renderOfficePricingResult", "wizFenceTypeLabel",
    "wizAddCatalogItem", "wizCommitEstimate", "wizRunDryRun", estSrc + "\nwizRenderEstimateResult();")(
    wiz, runs, trFor(c), esc, $, document, () => "", (t) => t, () => {}, () => {}, () => {});
  return els.wizEstResult.innerHTML;
}

const shown = (out) => out.replace(/<[^>]*>/g, " ") + " " +
  [...out.matchAll(/placeholder="([^"]*)"/g)].map((m) => m[1]).join(" ");

test("the Pricing and Estimate steps have none of the old English literals", () => {
  const src = code(ALL.join("\n"));
  const OLD = [">Rates<", ">Tax rate (%)<", ">Markup (%)<", ">Discount (%)<", ">Labor $/ft<", ">Labor flat fee",
    ">Minimum charge", ">Minimum labor charge", ">Waste (%)<", ">Gate $/ft<", "Old fence &amp; teardown",
    "Tearing down an old fence", ">Teardown feet<", ">Teardown flat fee", ">Teardown $/ft<", ">Trash haul fee",
    "Teardown is off", "'Charges '", "WHOLE NEW FENCE", "per-foot rate", ">Estimate<", ">Try again<",
    ">Name<", ">Unit<", ">Unit price ($)<", "6 ft white privacy panel", "Add to catalog and re-price",
    ">Looks right<", ">Re-run pricing<", "Re-running"];
  // POSITIVE CONTROL: the old lines are caught.
  const old = `<div class="panel"><h2>Rates</h2> <div><label>Gate $/ft</label> return 'Charges ' + m(p.fixed) id="wizLooksRight">Looks right</button>`;
  assert.deepEqual(OLD.filter((s) => old.includes(s)), [">Rates<", ">Gate $/ft<", "'Charges '", ">Looks right<"]);
  for (const english of OLD) assert.ok(!src.includes(english), `"${english}" is still hard-coded`);
});

test("rendered for real in Spanish and French, the two steps have no English left", () => {
  const ENGLISH = ["Rates", "Tax rate", "Markup", "Discount", "Labor", "Minimum", "Waste", "Gate", "Old fence",
    "Tearing", "Teardown", "Trash", "Name", "Unit", "privacy panel", "Add to catalog", "Looks right", "Re-run",
    "No catalog match", "a run"];
  for (const c of ["es", "fr"]) {
    for (const out of [renderPricing(c), renderEstimate(c)]) {
      const text = shown(out);
      // Whole words only: French "Unité" is not the English "Unit".
      for (const s of ENGLISH) {
        assert.ok(!new RegExp(`(?<!\\p{L})${s.replace(/[$()]/g, "\\$&")}(?!\\p{L})`, "u").test(text),
          `English in ${c}: "${s}"\n${text}`);
      }
    }
    const p = renderPricing(c);
    for (const k of ["wizPriceRatesHead", "jobLabelTaxRate", "jobLabelLaborRate", "settingsLabelWaste",
      "wizPriceGateRate", "wizTdHead", "wizTdOnLbl", "wizTdFeetLbl", "wizTdFlatLbl", "wizTdRateLbl", "wizTdHaulLbl"]) {
      assert.ok(p.includes(esc(lang[c][k])), `${c}: Pricing step is missing ${k}`);
    }
    const e = renderEstimate(c);
    for (const k of ["ciLabelName", "ciLabelUnit", "ciLabelPrice", "wizEstCatNamePh", "wizEstAddCatBtn",
      "wizEstLooksRightBtn", "wizEstRerunBtn", "opUntitledRun"]) {
      assert.ok(e.includes(esc(lang[c][k])), `${c}: Estimate step is missing ${k}`);
    }
  }
  // English reads as before, and the ids the save code reads are untouched.
  const en = renderPricing("en");
  for (const s of ["Rates", "Tax rate (%)", "Labor $/ft", "Waste (%)", "Gate $/ft", "Old fence &amp; teardown",
    "Tearing down an old fence", "Teardown $/ft", "Trash haul fee ($)"]) assert.ok(en.includes(s), `en lost: ${s}`);
  for (const id of ["wz_tax", "wz_markup", "wz_discount", "wz_labor_ft", "wz_labor_flat", "wz_min_charge",
    "wz_min_labor_charge", "wz_waste", "wz_gate_rate", "wz_teardown_on", "wz_teardown_feet", "wz_teardown_flat",
    "wz_teardown_ft", "wz_trash_haul", "wz_teardown_note"]) {
    assert.ok(renderPricing("fr").includes(`id="${id}"`), `fr lost #${id}`);
  }
  assert.match(renderPricing("es"), /id="wz_gate_rate" type="number" step="0\.5" value="20"/);
  const enEst = renderEstimate("en");
  for (const s of ["Name", "Unit price ($)", 'placeholder="6 ft white privacy panel"', "Add to catalog and re-price",
    "Looks right", "Re-run pricing"]) assert.ok(enEst.includes(s), `en Estimate lost: ${s}`);
});

test("the teardown note says all four cases in every language, with the figures", () => {
  // The warning is the reason the note exists (a169): keep it shouting.
  const LOUD = { en: "WHOLE NEW FENCE", es: "TODA LA CERCA NUEVA", fr: "TOUTE LA NOUVELLE CLÔTURE" };
  for (const c of ["en", "es", "fr"]) {
    const off = note(c, { enabled: false, feet: 120, ratePerFt: 9 });
    assert.equal(off, lang[c].wizTdOff);
    const known = note(c, { feet: 120, flat: 250, ratePerFt: 4.5, haul: 300 });
    assert.ok(known.includes("$1,090.00") && known.includes("$550.00") && known.includes("$4.50") && known.includes("120"),
      `${c}: priced case lost a figure: ${known}`);
    const noRate = note(c, { ratePerFt: 0, flat: 400, haul: 125 });
    assert.ok(noRate.includes("$525.00") && !noRate.includes(LOUD[c]), `${c}: ${noRate}`);
    const unknown = note(c, { ratePerFt: 6, flat: 100 });
    assert.ok(unknown.includes(LOUD[c]), `${c}: the whole-new-fence warning is gone: ${unknown}`);
    assert.ok(unknown.includes("$6.00") && unknown.includes("$100.00"), `${c}: ${unknown}`);
    for (const s of [off, known, noRate, unknown]) assert.ok(!s.includes("%s"), `${c}: an unfilled hole: ${s}`);
    if (c !== "en") {
      for (const s of [off, known, noRate, unknown]) {
        assert.ok(!/Charges|Teardown|per-foot|length/.test(s), `${c}: English in the note: ${s}`);
      }
    }
  }
});

test("the teardown note's money follows the office's money(), not the browser's locale", () => {
  // Pass 24. The note used toLocaleString(undefined), so the same office read
  // "$1,090.00" on one laptop and "$1 090,00" on another. It now calls the
  // page's own money() like every other amount.
  assert.ok(!/toLocaleString|Intl\./.test(code(tdNoteSrc)), "teardownNote formats money itself again");
  assert.match(code(tdNoteSrc), /\bmoney\b/, "teardownNote no longer uses the office's money()");
  // Pretend the browser is French: any browser-locale formatting would show.
  const real = Number.prototype.toLocaleString;
  Number.prototype.toLocaleString = function () { return real.call(this, "fr-FR", { minimumFractionDigits: 2 }); };
  try {
    // POSITIVE CONTROL: the old formatter is fooled by this.
    const oldM = (n) => "$" + (Math.round(n * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2 });
    assert.notEqual(oldM(1090), "$1,090.00");
    for (const c of ["en", "es", "fr"]) {
      const known = note(c, { feet: 120, flat: 250, ratePerFt: 4.5, haul: 300 });
      assert.ok(known.includes("$1,090.00"), `${c}: the note follows the browser locale: ${known}`);
    }
  } finally {
    Number.prototype.toLocaleString = real;
  }
  // A negative fixed part reads like money elsewhere on the page, not "$-5.00".
  assert.ok(note("en", { flat: -5 }).includes("-$5.00"));
});

test("every key the two steps use exists in en/es/fr with the same %s count", () => {
  const used = new Set();
  for (const src of ALL) for (const m of code(src).matchAll(/\btr\(\s*'([A-Za-z0-9_]+)'/g)) used.add(m[1]);
  assert.ok(used.size >= 35, `expected 35+ keys, found ${used.size}`);
  const count = (s) => (s.match(/%s/g) || []).length;
  for (const key of used) {
    for (const c of ["en", "es", "fr"]) {
      assert.ok(typeof lang[c][key] === "string" && lang[c][key].trim(), `${c}.${key} missing`);
      assert.equal(count(lang[c][key]), count(lang.en[key]), `${c}.${key} has the wrong number of %s`);
    }
  }
  const NEW = ["wizPriceRatesHead", "wizPriceGateRate", "wizTdHead", "wizTdOnLbl", "wizTdFeetLbl", "wizTdFlatLbl",
    "wizTdRateLbl", "wizTdHaulLbl", "wizTdOff", "wizTdKnown", "wizTdNoRate", "wizTdUnknown", "wizEstRetryBtn",
    "wizEstRerunning", "wizEstCatNamePh", "wizEstAddCatBtn", "wizEstLooksRightBtn", "wizEstRerunBtn"];
  for (const key of NEW) {
    assert.ok(used.has(key), `${key} is defined but no longer used`);
    assert.notEqual(lang.es[key], lang.en[key], `es.${key} is English`);
    assert.notEqual(lang.fr[key], lang.en[key], `fr.${key} is English`);
  }
});
