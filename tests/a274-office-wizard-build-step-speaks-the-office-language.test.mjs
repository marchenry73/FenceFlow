// a274 -- THE NEW-JOB WIZARD'S "BUILD" STEP SPEAKS THE OFFICE'S LANGUAGE.
//
//   node --test tests/a274-office-wizard-build-step-speaks-the-office-language.test.mjs
//
// WHY THIS EXISTS. a273 translated the wizard's frame ("Paso 2 de 7 --
// Construcción"), but the Build step under it stayed English on a Spanish or
// French page: "Start from", the template picker's headings ("Recent",
// "Company default"), every field label, the gate-default mountings, "Save as
// my template" and "Make this my default for …".
//
// The type-specific fields (wood style and rails, chain-link options,
// split-rail count, aluminum style) come from fenceTypeBlockHtml, which the
// Business setup wizard and the Settings template dialog share, so those were
// English in all three places. They go through tr() now.
//
// The field labels reuse the Settings template dialog's tplField* keys (both
// screens edit the same build template), and the picker's last two headings
// reuse Settings' own. wizTemplateGroups returns KEYS, read through tr() where
// shown, like WIZ_STEP_NAMES.
//
// WHAT IT CHECKS.
//   1. The Build step and the type block have none of the old English literals
//      (with a positive control on the old markup).
//   2. wizStepBuildHtml, run for real in Spanish and French, has no English
//      left, for every fence type, with and without templates.
//   3. Every key used exists in en/es/fr with the same %s count, and the new
//      ones are translated.
//   4. The default template name that gets SAVED follows the language too.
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

const groupsSrc = fn("function wizTemplateGroups(templates){");
const typesSrc = region("const WIZ_FENCE_TYPES = ", "\n");
const labelSrc = fn("function wizFenceTypeLabel(t){");
const lockSrc = fn("function wizLockedSpacing(fenceType){");
const blockSrc = fn("function fenceTypeBlockHtml(spec, prefix){");
const buildSrc = fn("function wizStepBuildHtml(){");
const saveSrc = fn("async function wizSaveBuild(){");

const trFor = (c) => (key, ...args) => {
  const out = lang[c][key] || lang.en[key] || "";
  let i = 0;
  return out.replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
};
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const TEMPLATES = [
  { sync_id: "a", name: "Vinyl privacy 6 ft", is_shipped: true, is_default: false, my_last_used_at: null },
  { sync_id: "b", name: "Ours", is_shipped: false, is_default: true, my_last_used_at: "2026-12-01T00:00:00Z" },
  { sync_id: "c", name: "Mine", is_shipped: false, is_default: false, my_last_used_at: null },
];

function render(c, spec, templates = TEMPLATES, runs = []) {
  const body = [groupsSrc, typesSrc, labelSrc, lockSrc, blockSrc,
    "function wizTypeBlockHtml(){ return fenceTypeBlockHtml(wiz.spec, 'wz'); }", buildSrc].join("\n");
  return new Function("wiz", "tr", "esc", "runs", body + "\nreturn wizStepBuildHtml();")(
    { templates, spec, templateSyncId: "b", job: { sync_id: "j" } }, trFor(c), esc, runs);
}

test("once a fence is added, the Build step says it keeps its own build", () => {
  const spec = { fence_type: "VINYL" };
  assert.doesNotMatch(render("es", spec), /wizBuildKeeps/);
  assert.doesNotMatch(render("es", spec, TEMPLATES, [{ job_sync_id: "other" }]), /wizBuildKeeps/);
  assert.match(render("es", spec, TEMPLATES, [{ job_sync_id: "j" }]), /id="wizBuildKeeps">Las cercas ya/);
});

test("the Build step and the shared fence-type block have none of the old English", () => {
  const src = code([groupsSrc, blockSrc, buildSrc, saveSrc].join("\n"));
  const OLD = ["'Recent'", "'Company default'", "'Your templates'", "'FenceFlowApp templates'",
    ">Start from<", "No templates yet", ">The build<", ">Fence type<", ">Colour / finish<", ">Height (ft)<",
    ">Panel width (ft)<", ">Post spacing (ft)<", ">Bags of concrete", "Post spacing follows", ">Gate defaults",
    "What a new gate", ">Gate width (ft)<", ">Mounting<", ">Line<", ">Wall<", ">Line to wall<", ">Latches to a wall<",
    "Save as my template", ">Template name<", "— mine", "Make this my default", ">Style<", ">Privacy<",
    ">Spaced picket<", ">Rails<", "Picket width", "Picket gap", "Fabric height", " Top rail<", " Tension wire<",
    " Barbed wire arms<", " Privacy slats<", ">Rackable<", ">Flat top<"];
  // POSITIVE CONTROL: the old markup's lines are caught.
  const old = `<div class="panel"><h2>Start from</h2> <div><label>Rails</label> style="width:auto"> Top rail</label> ['Recent', recent],`;
  assert.deepEqual(OLD.filter((s) => old.includes(s)), ["'Recent'", ">Start from<", ">Rails<", " Top rail<"]);
  for (const english of OLD) assert.ok(!src.includes(english), `"${english}" is still hard-coded`);
});

test("the Build step, rendered for real in Spanish and French, has no English left", () => {
  const ENGLISH = ["Start from", "Recent", "Company default", "Your templates", "The build", "Fence type",
    "Colour", "Height", "Panel width", "Post spacing", "Bags of", "Gate defaults", "Gate width", "Mounting",
    "Line to wall", "Latches", "Save as my", "Template name", "mine", "Make this my default", "Privacy",
    "Spaced picket", "Rails", "Picket", "Fabric", "Top rail", "Tension", "Barbed", "slats", "Rackable", "Flat top"];
  for (const c of ["es", "fr"]) {
    for (const fence_type of ["VINYL", "WOOD", "CHAIN_LINK", "SPLIT_RAIL", "ALUMINUM", "ORNAMENTAL_IRON"]) {
      const out = render(c, { fence_type });
      // Template names are the customer's data, not ours: drop the buttons
      // first. Then compare what's read (text and the placeholder), not ids
      // like "wz_slats".
      const ours = out.replace(/<button[^>]*data-tpl=[\s\S]*?<\/button>/g, "");
      const shown = ours.replace(/<[^>]*>/g, " ") + " " + [...ours.matchAll(/placeholder="([^"]*)"/g)].map((m) => m[1]).join(" ");
      for (const s of ENGLISH) assert.ok(!shown.includes(s), `English in ${c}/${fence_type}: "${s}"`);
    }
    assert.ok(render(c, { fence_type: "WOOD" }).includes(`placeholder="${esc(trFor(c)("wizBuildTplMine", lang[c].fenceTypeWood))}"`));
    const out = render(c, { fence_type: "CHAIN_LINK" });
    for (const k of ["wizTplGroupRecent", "wizTplGroupCompanyDefault", "settingsTplYoursHead",
      "settingsTplShippedHead", "wizBuildSpecHead", "ftbTopRail", "ftbPrivacySlats", "gateMountLatchesToWall"]) {
      assert.ok(out.includes(esc(lang[c][k])), `${c}: missing ${k}`);
    }
    assert.ok(render(c, { fence_type: "VINYL" }, []).includes(esc(lang[c].wizBuildNoTemplates)));
    assert.ok(render(c, { fence_type: "VINYL" }).includes(esc(lang[c].tplSpacingNote)), "locked-spacing note");
    assert.ok(render(c, { fence_type: "WOOD" }).includes(esc(lang[c].ftbWoodSpacedPicket)));
    assert.ok(render(c, { fence_type: "ALUMINUM" }).includes(esc(lang[c].ftbAlumRackable)));
  }
  // English still reads as before.
  const en = render("en", { fence_type: "WOOD" });
  for (const s of ["Start from", "Recent", "Company default", "Your templates", "FenceFlowApp templates",
    "Picket gap (in)", "Latches to a wall", "Make this my default for Wood", "Wood — mine"]) {
    assert.ok(en.includes(esc(s)), `en lost: ${s}`);
  }
  // Ids and the selected values are untouched by translation.
  assert.match(render("fr", { fence_type: "WOOD", wood_style: "SPACED_PICKET" }), /id="wz_wood_style"[\s\S]*value="SPACED_PICKET"\s+selected/);
});

test("every key the Build step uses exists in en/es/fr with the same %s count", () => {
  const used = new Set();
  for (const src of [groupsSrc, blockSrc, buildSrc, saveSrc]) {
    for (const m of code(src).matchAll(/\b(?:tr|t)\(\s*'([A-Za-z0-9_]+)'/g)) used.add(m[1]);
  }
  for (const m of code(groupsSrc).matchAll(/\['([A-Za-z]+)',/g)) used.add(m[1]);
  assert.ok(used.size >= 40, `expected 40+ keys, found ${used.size}`);
  const count = (s) => (s.match(/%s/g) || []).length;
  for (const key of used) {
    for (const c of ["en", "es", "fr"]) {
      assert.ok(typeof lang[c][key] === "string" && lang[c][key].trim(), `${c}.${key} missing`);
      assert.equal(count(lang[c][key]), count(lang.en[key]), `${c}.${key} has the wrong number of %s`);
    }
  }
  const NEW = ["wizTplGroupRecent", "wizTplGroupCompanyDefault", "wizBuildStartFromHead", "wizBuildNoTemplates",
    "wizBuildSpecHead", "wizBuildGateHead", "wizBuildGateSub", "wizBuildSaveTpl", "wizBuildTplName",
    "wizBuildTplMine", "ftbStyle", "ftbWoodPrivacy", "ftbWoodSpacedPicket", "ftbRails", "ftbPicketWidth",
    "ftbPicketGap", "ftbFabricHeight", "ftbTopRail", "ftbTensionWire", "ftbBarbedArms", "ftbPrivacySlats",
    "ftbAlumRackable", "ftbAlumFlatTop"];
  // "Style" is the same word in French.
  const SAME_IN_FR = new Set(["ftbStyle"]);
  for (const key of NEW) {
    assert.ok(used.has(key), `${key} is defined but no longer used`);
    assert.notEqual(lang.es[key], lang.en[key], `es.${key} is English`);
    if (!SAME_IN_FR.has(key)) assert.notEqual(lang.fr[key], lang.en[key], `fr.${key} is English`);
  }
});

test("the default template name that gets saved follows the office's language", () => {
  assert.match(code(saveSrc), /\|\| tr\('wizBuildTplMine', wizFenceTypeLabel\(wiz\.spec\.fence_type\)\);/,
    "wizSaveBuild's fallback name changed shape");
  assert.equal(trFor("es")("wizBuildTplMine", "Madera"), "Madera — mía");
  assert.equal(trFor("en")("wizBuildTplMine", "Wood"), "Wood — mine");
});
