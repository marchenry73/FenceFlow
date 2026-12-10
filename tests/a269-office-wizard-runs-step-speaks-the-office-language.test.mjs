// a269 -- THE NEW-JOB WIZARD'S "FENCE LINE & GATES" STEP SPEAKS THE OFFICE'S LANGUAGE.
//
//   node --test tests/a269-office-wizard-runs-step-speaks-the-office-language.test.mjs
//
// WHY THIS EXISTS. website/dashboard.html's wizard wrote its run list, its
// "Add a run" form and its gate rows as English literals, so a Spanish or
// French office read "Runs on this job / Untitled run / 6 ft tall · 2 gates /
// Add this run" in the middle of a page in its own language. The fallback
// label it STORES on a nameless run was English too ('Untitled run'), while
// the job sheet already said tr('opUntitledRun') for the same thing. The
// remove-run dialog and the estimate step's "No catalog match ... on a run"
// line were English as well.
//
// Also: the wizard's gate mounting picker offered three of the four mountings.
// "Latches to a wall" (which bills 1.5 bags, not Line's 2.5) was missing, so a
// gate placed with it on the satellite trace, or a template defaulting to it,
// showed as "Line" in the picker.
//
// WHAT IT CHECKS.
//   1. The Runs-step renderers have no English text left between tags.
//   2. The stored label, the remove dialog and the estimate line go through tr().
//   3. wizRunSummary, run for real, reads in each language.
//   4. Every wiz* key the step uses exists in en/es/fr with the same %s count.
//   5. The wizard's gate picker offers every mounting the satellite popup does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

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
for (const code of ["en", "es", "fr"]) {
  lang[code] = (await import(pathToFileURL(resolve(ROOT, `website/js/i18n/${code}.mjs`)).href)).default;
}

// Comments may quote the old English to explain the change; only code counts.
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const stepSrc = code(region("function wizGateRowsHtml(){", "function wizSyncRunFieldsFromDom(){"));
const addRunSrc = code(region("async function wizAddRun(){", "async function wizRemoveRun("));
const removeSrc = region("async function wizRemoveRun(", "async function wizSaveRunsStep(");
const estSrc = region("function wizRenderEstimateResult(){", "async function wizAddCatalogItem(");

test("the Runs step's markup has no English text left between tags", () => {
  // A text node in a template literal: between > and <, with letters, and no
  // ${...} (which is where tr() output goes). Code between two template
  // literals has backticks or brackets in it, so it is not mistaken for text.
  const textNodes = (src) => [...src.matchAll(/>([^<>$`(){};|]*[A-Za-z]{2,}[^<>$`(){};|]*)</g)]
    .map((m) => m[1].trim()).filter(Boolean);
  // POSITIVE CONTROL: the old markup, verbatim, is caught.
  const old = "<div class=\"panel\"><h2>Runs on this job</h2>${list}</div>\n"
    + "      <label>Call it</label><input id=\"wz_run_label\" placeholder=\"Back yard\">\n"
    + "        <option value=\"IN\" ${g.swing==='IN'?'selected':''}>In</option>\n"
    + "      <button class=\"btn\" type=\"button\" id=\"wz_add_run\">Add this run</button>";
  assert.deepEqual(textNodes(old), ["Runs on this job", "Call it", "In", "Add this run"]);
  assert.deepEqual(textNodes(stepSrc), [], "hard-coded English in the wizard's Runs step");
  for (const english of ["Untitled run", "ft tall", "ft typed", "' · measured'", "No fence runs",
    "No gates on this run", "Measured:", "closed loop", "Back yard", "' gate'"]) {
    assert.ok(!stepSrc.includes(english), `"${english}" is still hard-coded`);
  }
  // Placeholders are attributes, not text nodes: checked by name.
  assert.match(stepSrc, /placeholder="\$\{esc\(tr\('wizRunNamePh'\)\)\}"/);
});

test("the stored fallback label, the remove dialog and the estimate line go through tr()", () => {
  assert.match(addRunSrc, /label: \(cr\.label\|\|''\)\.trim\(\) \|\| tr\('opUntitledRun'\)/,
    "a nameless run is stored as English 'Untitled run'");
  assert.doesNotMatch(addRunSrc, /'Untitled run'/);
  assert.doesNotMatch(removeSrc, /this run|moves to the trash|confirmLabel: 'Remove'/);
  assert.match(removeSrc, /tr\('wizRemoveRunAsk', label \|\| tr\('opUntitledRun'\)\)/);
  assert.match(removeSrc, /body: tr\('wizRemoveRunBody'\)/);
  assert.doesNotMatch(estSrc, /No catalog match for|'Untitled run'|'a run'/);
  assert.match(estSrc, /tr\('wizNoMatchOn', u\.role,/);
  assert.match(estSrc, /tr\('wizARunWord'\)/);
});

test("wizRunSummary reads in the office's language", () => {
  // The page's own number helpers (pass 46: the summary reads its feet
  // through fmtFeet / fmtFeetPart, so "1,234 ft typed" / "1 234 pi saisis").
  const helpers = region("const HRS_LOCALE =", ";\n") + ";\n"
    + region("const fmtHrs =", ";\n") + ";\n"
    + region("const fmtFeet =", ";\n") + ";\n"
    + region("const fmtFeetPart =", "\n};") + "\n};\n";
  const fnSrc = helpers + region("function wizFenceTypeLabel(t){", "\n}\n") + "\n}\n"
    + region("function wizRunSummary(r, gateCount){", "\n}\n") + "\n}";
  const run = (code, r, gates) => {
    const ctx = {
      LANG: code,
      // Same substitution as js/i18n.mjs's tr: %s in order, English fallback.
      tr: (key, ...args) => {
        let out = lang[code][key] || lang.en[key] || "";
        for (const a of args) out = out.replace("%s", () => a);
        return out;
      },
    };
    vm.createContext(ctx);
    vm.runInContext(fnSrc + "\nthis.out = wizRunSummary(this.r, this.g);", Object.assign(ctx, { r, g: gates }));
    return ctx.out;
  };
  const typed = { fence_type: "VINYL", panel_height_ft: 6, manual_linear_feet: 120.4, points_encoded: "" };
  const drawn = { fence_type: "WOOD", panel_height_ft: 4, manual_linear_feet: null, points_encoded: "0:0;10:0" };
  assert.equal(run("en", typed, 2), `${lang.en.fenceTypeVinyl} · 6 ft tall · 120 ft typed · 2 gates`);
  assert.equal(run("en", drawn, 1), `${lang.en.fenceTypeWood} · 4 ft tall · measured · 1 gate`);
  assert.equal(run("en", drawn, 0), `${lang.en.fenceTypeWood} · 4 ft tall · measured`);
  assert.equal(run("es", typed, 2), `${lang.es.fenceTypeVinyl} · 6 pies de alto · 120 pies escritos · 2 portones`);
  assert.equal(run("fr", drawn, 1), `${lang.fr.fenceTypeWood} · 4 pi de haut · mesurée · 1 portail`);
  // A long typed run and a half-foot height read in each office's number style.
  const long = { fence_type: "VINYL", panel_height_ft: 4.5, manual_linear_feet: 1234.4, points_encoded: "" };
  assert.equal(run("en", long, 0), `${lang.en.fenceTypeVinyl} · 4.5 ft tall · 1,234 ft typed`);
  assert.equal(run("fr", long, 0).replace(/[  ]/g, " "),
    `${lang.fr.fenceTypeVinyl} · 4,5 pi de haut · 1 234 pi saisis`);
});

test("every key the step uses exists in en/es/fr with the same %s count", () => {
  const used = new Set();
  for (const src of [stepSrc, addRunSrc, removeSrc, estSrc, region("function wizRunSummary(", "\n}\n")]) {
    for (const m of src.matchAll(/tr\(\s*'([A-Za-z0-9_]+)'/g)) used.add(m[1]);
    // tr(cond ? 'a' : 'b', ...) -- both branches.
    for (const m of src.matchAll(/tr\(\s*[\w.]+\s*\?\s*'(\w+)'\s*:\s*'(\w+)'/g)) { used.add(m[1]); used.add(m[2]); }
  }
  assert.ok(used.size >= 30, `expected the step to use 30+ keys, found ${used.size}`);
  const count = (s) => (s.match(/%s/g) || []).length;
  for (const key of used) {
    for (const code of ["en", "es", "fr"]) {
      assert.ok(typeof lang[code][key] === "string" && lang[code][key].trim(), `${code}.${key} missing`);
      assert.equal(count(lang[code][key]), count(lang.en[key]), `${code}.${key} has the wrong number of %s`);
    }
  }
  // The new keys are actually translated, not copied from English.
  for (const key of ["wizRunsHead", "wizAddRunBtn", "wizRunFtTall", "wizGatePlacedNote", "wizNoMatchOn"]) {
    assert.notEqual(lang.es[key], lang.en[key], `es.${key} is English`);
    assert.notEqual(lang.fr[key], lang.en[key], `fr.${key} is English`);
  }
  // The placed-gate note names the Remove button: it must name it as the
  // button is labelled in that language.
  for (const code of ["en", "es", "fr"]) {
    assert.ok(lang[code].wizGatePlacedNote.includes(lang[code].reRemoveGate),
      `${code}.wizGatePlacedNote does not name the "${lang[code].reRemoveGate}" button`);
  }
});

test("the wizard's gate picker offers every mounting the satellite popup does", () => {
  const popup = region('<select id="satGateMounting">', "</select>");
  const values = (src) => [...src.matchAll(/value="([A-Z_]+)"/g)].map((m) => m[1]).sort();
  const rows = region("function wizGateRowsHtml(){", "function wizRunSummary(");
  const wizMount = region('class="wz-gate-m"', "</select>");
  assert.deepEqual(values(wizMount), values(popup),
    "a gate placed on the satellite trace can carry a mounting the wizard cannot show");
  assert.ok(values(popup).includes("LATCHES_TO_WALL"));
  assert.match(rows, /g\.mounting==='LATCHES_TO_WALL'\?'selected':''/);
});
