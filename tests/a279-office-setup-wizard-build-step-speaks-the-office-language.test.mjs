// a279 -- THE BUSINESS SETUP WIZARD'S FRAME AND "STANDARD BUILD" STEP SPEAK
// THE OFFICE'S LANGUAGE.
//
//   node --test tests/a279-office-setup-wizard-build-step-speaks-the-office-language.test.mjs
//
// WHY THIS EXISTS. a274 translated the shared fence-type block
// (fenceTypeBlockHtml), which the Business setup wizard's Build step also
// shows. Everything around it stayed English on a Spanish or French page: the
// sheet's title, Close/Back/Next, "Step 3 of 8 — Your standard build", "Start
// from", every field label, "Save as my standard build" and the paragraph under
// it. And the template that step SAVES was named "Madera — mine".
//
// The fields reuse the template dialog's tplField* keys and the New client
// wizard's Build step keys (all three edit the same build template); the step
// line reuses wizStepOf. Only the setup wizard's own words are new keys.
//
// WHAT IT CHECKS.
//   1. None of the old English literals is left (positive control on the old
//      markup).
//   2. swBuildHtml and swStepLabel, run for real in es and fr, show no English;
//      English reads as before; ids and option values are untouched.
//   3. The frame: the title and buttons carry data-t, the step line is written
//      by swPaintFrame, and setLang repaints it.
//   4. Every key used exists in en/es/fr with the same %s count; new keys are
//      translated.
//   5. The default template name that gets saved follows the language.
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

const typesSrc = region("const WIZ_FENCE_TYPES = ", "\n");
const labelSrc = fn("function wizFenceTypeLabel(t){");
const lockSrc = fn("function wizLockedSpacing(fenceType){");
const blockSrc = fn("function fenceTypeBlockHtml(spec, prefix){");
const groupsSrc = fn("function tplGroups(");
const stepLabelSrc = fn("function swStepLabel(key){");
const paintSrc = fn("function swPaintFrame(){");
const renderSrc = fn("async function swRenderStep(){");
const buildSrc = fn("function swBuildHtml(){");
const saveSrc = fn("async function swSaveBuild(){");
const markup = region('<div class="overlay" id="swOverlay">', "</div></div>");

const trFor = (c) => (key, ...args) => {
  const out = lang[c][key] || lang.en[key] || "";
  let i = 0;
  return out.replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
};
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const TEMPLATES = [
  { sync_id: "a", name: "Vinyl privacy 6 ft", fence_type: "VINYL", is_shipped: true, is_default: false },
  { sync_id: "b", name: "Ours", fence_type: "WOOD", is_shipped: false, is_default: true },
];

function render(c, spec, templates = TEMPLATES) {
  const body = [typesSrc, labelSrc, lockSrc, blockSrc, groupsSrc, buildSrc].join("\n");
  return new Function("sw", "buildTemplates", "tr", "esc", "swApplyTemplateSpec", body + "\nreturn swBuildHtml();")(
    { spec, templateSyncId: "b" }, templates, trFor(c), esc, () => {});
}
const stepLabel = (c, key) => new Function("tr", stepLabelSrc + "\nreturn swStepLabel;")(trFor(c))(key);

test("the setup wizard's frame and Build step have none of the old English", () => {
  const src = code([stepLabelSrc, paintSrc, renderSrc, buildSrc, saveSrc].join("\n"));
  const OLD = ["business:'Business'", "'Supplier prices'", "done:'Done'", "'Step '", "' of '", ">Start from<",
    "No templates yet.", ">Your standard build<", ">Fence type<", ">Colour / finish<", ">Height (ft)<",
    ">Panel width (ft)<", ">Post spacing (ft)<", ">Bags of concrete", "Post spacing follows",
    "Save as my standard build", "Sets this as your default", "' — mine'"];
  // POSITIVE CONTROL: the old lines are caught.
  const old = `return { business:'Business', rates:'Rates' ... 'Step ' + (sw.stepIndex+1) + ' of ' ... <h2>Start from</h2> (x + ' — mine')`;
  assert.deepEqual(OLD.filter((s) => old.includes(s)), ["business:'Business'", "'Step '", "' of '", ">Start from<", "' — mine'"]);
  for (const english of OLD) assert.ok(!src.includes(english), `"${english}" is still hard-coded`);
});

test("the Build step and step names, rendered for real in Spanish and French, have no English left", () => {
  const ENGLISH = ["Start from", "standard build", "Fence type", "Colour", "Height", "Panel width",
    "Post spacing", "Bags of", "Save as", "Sets this", "default template", "New client", "checklist",
    "Privacy", "Rails", "Top rail", "templates yet"];
  for (const c of ["es", "fr"]) {
    for (const fence_type of ["VINYL", "WOOD", "CHAIN_LINK", "SPLIT_RAIL", "ALUMINUM", "ORNAMENTAL_IRON"]) {
      // Template names are the company's data, not ours: drop those buttons.
      const ours = render(c, { fence_type }).replace(/<button[^>]*data-sw-tpl=[\s\S]*?<\/button>/g, "");
      const shown = ours.replace(/<[^>]*>/g, " ");
      for (const s of ENGLISH) assert.ok(!shown.includes(s), `English in ${c}/${fence_type}: "${s}"`);
    }
    const out = render(c, { fence_type: "VINYL" });
    for (const k of ["wizBuildStartFromHead", "setupStepBuildLabel", "tplFieldFenceType", "tplFieldBags",
      "tplSpacingNote", "swStdBuildSaveBtn"]) {
      assert.ok(out.includes(esc(lang[c][k])), `${c}: missing ${k}`);
    }
    // The note names the fence type and the checklist line, in the language.
    assert.ok(out.includes(esc(trFor(c)("swStdBuildNote", lang[c].fenceTypeVinyl, lang[c].setupStepBuildLabel))), `${c}: note`);
    assert.ok(!out.includes("%s"), `${c}: unfilled %s`);
    assert.ok(render(c, { fence_type: "VINYL" }, []).includes(esc(lang[c].wizBuildNoTemplates)), `${c}: empty picker`);
    for (const key of ["business", "rates", "build", "supplier", "tiers", "payments", "crew", "done"]) {
      const shownName = stepLabel(c, key);
      assert.ok(shownName && shownName !== key, `${c}: step ${key} has no name`);
      if (key !== "build") assert.notEqual(shownName, stepLabel("en", key), `${c}: step ${key} is English`);
    }
  }
  // English still reads as before.
  const en = render("en", { fence_type: "WOOD" });
  for (const s of ["Start from", "Your standard build", "Fence type", "Bags of concrete / post",
    "Save as my standard build", "Sets this as your default template for Wood --",
    "&quot;Your standard build&quot; stays on your setup checklist"]) {
    assert.ok(en.includes(s), `en lost: ${s}`);
  }
  assert.deepEqual(["business", "rates", "build", "supplier", "tiers", "payments", "crew", "done"].map((k) => stepLabel("en", k)),
    ["Business", "Rates", "Your standard build", "Supplier prices", "Pricing tiers", "Card payments", "Crew", "Done"]);
  assert.equal(stepLabel("es", "mystery"), "mystery", "an unknown step still shows its key");
  // Ids and the selected value are untouched by translation.
  const fr = render("fr", { fence_type: "WOOD" });
  for (const id of ["sw_fence_type", "sw_color", "sw_panel_h", "sw_panel_w", "sw_spacing", "sw_bags", "sw_save_default"]) {
    assert.ok(fr.includes(`id="${id}"`), `fr lost #${id}`);
  }
  assert.match(fr, /value="WOOD"\s+selected/);
});

test("the frame: data-t on title and buttons, swPaintFrame writes the step line, setLang repaints it", () => {
  assert.match(markup, /<strong data-t="swTitle">/);
  assert.match(markup, /id="swClose"[^>]*data-t="jobCloseBtn"/);
  assert.match(markup, /id="swBack"[^>]*data-t="wizBackBtn"/);
  assert.match(markup, /id="swNext"[^>]*data-t="wizNextBtn"/);
  assert.match(code(renderSrc), /swPaintFrame\(\);/, "swRenderStep no longer paints the frame");
  const setLang = region("try { wizPaintFrame(); }", "\n}\n");
  assert.match(setLang, /try \{ swPaintFrame\(\); \}/, "setLang does not repaint the setup wizard's step line");

  for (const c of ["en", "es", "fr"]) {
    const el = { textContent: "" };
    const sw = { steps: ["business", "rates", "build", "done"], stepIndex: 2 };
    new Function("sw", "$", "tr", "swCurrentKey", [stepLabelSrc, paintSrc].join("\n") + "\nswPaintFrame();")(
      sw, () => el, trFor(c), () => sw.steps[sw.stepIndex]);
    assert.equal(el.textContent, trFor(c)("wizStepOf", 3, 4, lang[c].setupStepBuildLabel), `${c}: step line`);
  }
  assert.doesNotThrow(() => new Function("sw", "$", paintSrc + "\nswPaintFrame();")(null, () => { throw new Error("touched the DOM"); }),
    "with the wizard closed, swPaintFrame must do nothing");
});

test("every key the setup wizard's frame and Build step use exists in en/es/fr with the same %s count", () => {
  const used = new Set();
  for (const src of [stepLabelSrc, paintSrc, buildSrc, saveSrc]) {
    for (const m of code(src).matchAll(/\btr\(\s*'([A-Za-z0-9_]+)'/g)) used.add(m[1]);
    for (const m of code(src).matchAll(/:'(sw[A-Z][A-Za-z]+|setupStep[A-Za-z]+)'/g)) used.add(m[1]);
  }
  for (const m of markup.matchAll(/data-t="([A-Za-z0-9_]+)"/g)) used.add(m[1]);
  assert.ok(used.size >= 25, `expected 25+ keys, found ${used.size}`);
  const count = (s) => (s.match(/%s/g) || []).length;
  for (const key of used) {
    for (const c of ["en", "es", "fr"]) {
      assert.ok(typeof lang[c][key] === "string" && lang[c][key].trim(), `${c}.${key} missing`);
      assert.equal(count(lang[c][key]), count(lang.en[key]), `${c}.${key} has the wrong number of %s`);
    }
  }
  const NEW = ["swTitle", "swStepBusiness", "swStepRates", "swStepSupplier", "swStepTiers", "swStepPayments",
    "swStepCrew", "swStepDone", "swStdBuildSaveBtn", "swStdBuildNote"];
  for (const key of NEW) {
    assert.ok(used.has(key), `${key} is defined but no longer used`);
    assert.notEqual(lang.es[key], lang.en[key], `es.${key} is English`);
    assert.notEqual(lang.fr[key], lang.en[key], `fr.${key} is English`);
  }
});

test("the default template name the setup wizard saves follows the office's language", () => {
  assert.match(code(saveSrc), /name: mine \? t\.name : tr\('wizBuildTplMine', wizFenceTypeLabel\(sw\.spec\.fence_type\)\),/,
    "swSaveBuild's fallback name changed shape");
  assert.equal(trFor("fr")("wizBuildTplMine", lang.fr.fenceTypeWood), lang.fr.wizBuildTplMine.replace("%s", lang.fr.fenceTypeWood));
  assert.equal(trFor("en")("wizBuildTplMine", "Wood"), "Wood — mine");
});
