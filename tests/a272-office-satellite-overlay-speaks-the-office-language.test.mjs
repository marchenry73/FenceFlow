// a272 -- THE OFFICE'S "MEASURE FROM SATELLITE" OVERLAY SPEAKS THE OFFICE'S LANGUAGE.
//
//   node --test tests/a272-office-satellite-overlay-speaks-the-office-language.test.mjs
//
// WHY THIS EXISTS. website/dashboard.html's #satOverlay was static English
// markup: the title, Close, the gate popup (New gate / Width / Mounting /
// Swing / Add / Remove / Cancel), the toolbar, the how-to paragraph, the run
// form and "Save as a fence run". The code that writes into it was English
// too: "Placing a gate -- click the line", "Edit gate", "3 points · 1 corner",
// "Next leg: ...", the "12 ft gate" labels drawn on the map, and the wizard's
// "Use this trace" swap. A Spanish or French office measured a fence in
// English, with "ft" where the rest of its page says "pies" / "pi".
//
// Three labels change with state (gate mode, the popup title, the Save
// button). applyStaticText repaints every [data-t] on a language change, so a
// data-t left at its markup key would put "Place a gate" / "New gate" / "Save
// as a fence run" back over the current label. setSatText moves the data-t
// with the text.
//
// WHAT IT CHECKS.
//   1. The overlay's markup has no English text node without a data-t.
//   2. The overlay's code writes no English literals; state labels use setSatText.
//   3. satWriteSummary, run for real, reads in each language.
//   4. Every key the overlay uses exists in en/es/fr with the same %s count,
//      and the new ones are translated.
//   5. applyStaticText fills the how-to paragraph; setLang repaints the summary.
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
const stripHtmlComments = (src) => src.replace(/<!--[\s\S]*?-->/g, "");

const markup = stripHtmlComments(region('<div class="overlay" id="satOverlay">', "\n</div></div>\n"));
const drawSrc = code(region("function satOverlayDraw(g){", "function satWriteSummary(){"));
const summarySrc = code(region("function satWriteSummary(){", "\n}\n") + "\n}");
const modeSrc = code(region("function satSetMode(mode){", "function hideSatGatePopup("));
const popSrc = code(region("function openSatGatePopup(", "function handleSatGateClick("));
const liveSrc = code(region("function updateSatLiveLength(canvasPos){", "function satNudgeLastPoint("));
const wizSrc = code(region("async function openSatelliteForWizard(){", "/** The satellite overlay's \"Use this trace\""));
const applySrc = code(region("function applyStaticText() {", "async function setLang(code) {"));
const setLangSrc = code(region("async function setLang(code) {", "function ask({"));
// The office's number helpers (fmtHrs / fmtFeet / fmtFt), run for real.
const numSrc = code(region("const HRS_LOCALE =", "const fmtFt =")) + region("const fmtFt =", ";\n") + ";";

// The same substitution as js/i18n.mjs's tr (a270 pins every copy to it).
const trFor = (c) => (key, ...args) => {
  const out = lang[c][key] || lang.en[key] || "";
  let i = 0;
  return out.replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
};

test("the overlay's markup has no English text node without a data-t", () => {
  // Each element whose own text has letters must carry a data-t, except the
  // two that code fills: the how-to paragraph (applyStaticText) and the
  // total (satWriteSummary).
  const untagged = (src) => [...src.matchAll(/<([a-z0-9]+)([^>]*)>([^<]*[A-Za-z]{2,}[^<]*)</g)]
    .filter((m) => !/\bdata-t="/.test(m[2]))
    .filter((m) => !/\bid="(satHelpBody|satTotal)"/.test(m[2]))
    .map((m) => m[3].trim());
  // POSITIVE CONTROL: the old markup, verbatim, is caught.
  const old = '<b>Measure from satellite</b>\n<label>Swing</label><select id="satGateSwing">\n'
    + '<option value="IN">In</option>\n<button class="btn" id="satSave" disabled>Save as a fence run</button>';
  assert.deepEqual(untagged(old), ["Measure from satellite", "Swing", "In", "Save as a fence run"]);
  // The how-to paragraph's English (with its <b> key names) is only what shows
  // before applyStaticText replaces the whole paragraph, so its insides are skipped.
  const helpAt = markup.indexOf('id="satHelpBody">');
  assert.ok(helpAt > 0, "the how-to paragraph lost its id");
  const helpEnd = markup.indexOf("</p>", helpAt);
  const scanned = markup.slice(0, helpAt) + 'id="satHelpBody">' + markup.slice(helpEnd);
  assert.deepEqual(untagged(scanned), [], "untranslated English in #satOverlay");
  // "Closed loop" sits beside its checkbox inside the label: a data-t on the
  // label itself would erase the checkbox, so the words have their own span.
  assert.match(markup, /<input type="checkbox" id="satLoop"> <span data-t="wizClosedLoopLbl">/);
  // A placeholder is an attribute: applyStaticText puts data-t into it on an input.
  assert.match(markup, /<input id="satLabel" placeholder="Back yard" data-t="wizRunNamePh">/);
});

test("the overlay's code writes no English, and state labels move their data-t with them", () => {
  const src = [drawSrc, summarySrc, modeSrc, popSrc, liveSrc, wizSrc].join("\n");
  for (const english of ["' ft'", "ft gate", "' point'", "' corner'", "closed loop", "Click the first corner",
    "Next leg", "Placing a gate", "'Place a gate'", "'Edit gate'", "'New gate'", "Use this trace",
    "Save as a fence run"]) {
    assert.ok(!src.includes(english), `"${english}" is still hard-coded`);
  }
  // A bare textContent on these three would leave the markup's data-t behind,
  // and the next language change would paint the wrong label over it.
  assert.match(modeSrc, /setSatText\(btn, mode==='gate' \? 'satGateModeOn' : 'satGateModeBtn'\)/);
  assert.match(popSrc, /setSatText\(\$\('satGatePopTitle'\), existing \? 'satGateEdit' : 'satGateNew'\)/);
  assert.match(wizSrc, /setSatText\(\$\('satSave'\), 'satUseTraceBtn'\)/);
  assert.match(wizSrc, /setSatText\(\$\('satSave'\), 'satSaveBtn'\)/);
  for (const id of ["satGateMode", "satGatePopTitle", "satSave"]) {
    assert.doesNotMatch([modeSrc, popSrc, wizSrc].join("\n"), new RegExp(`\\$\\('${id}'\\)\\.textContent\\s*=`),
      `${id} is written without moving its data-t`);
  }

  // setSatText, run for real: the data-t follows the text.
  const helper = region("function setSatText(el, key){", "\n}\n") + "\n}";
  const attrs = {};
  const el = { setAttribute: (k, v) => { attrs[k] = v; }, textContent: "" };
  const ctx = { tr: trFor("es"), el };
  vm.createContext(ctx);
  vm.runInContext(helper + "\nsetSatText(el, 'satUseTraceBtn');", ctx);
  assert.equal(attrs["data-t"], "satUseTraceBtn");
  assert.equal(el.textContent, lang.es.satUseTraceBtn);
});

test("satWriteSummary reads in the office's language", () => {
  const run = (c, pts, loop) => {
    const els = { satTotal: { textContent: "" }, satBreak: { textContent: "" }, satSave: { disabled: null },
      satLoop: { checked: loop } };
    const ctx = {
      LANG: c,
      tr: trFor(c),
      $: (id) => els[id],
      SAT: { pts, cLat: 0, z: 20 },
      effectiveClosedLoop: (p, ticked) => ticked && p.length > 2,
      satLength: (p) => p.length * 10.4,
    };
    vm.createContext(ctx);
    vm.runInContext(numSrc + "\n" + summarySrc + "\nsatWriteSummary();", ctx);
    return { total: els.satTotal.textContent, line: els.satBreak.textContent, saveOff: els.satSave.disabled };
  };
  const pt = { lat: 0, lon: 0 };
  assert.deepEqual(run("en", [], false), { total: "0 ft", line: lang.en.satFirstCorner, saveOff: true });
  assert.deepEqual(run("en", [pt], false), { total: "10 ft", line: "1 point · 0 corners", saveOff: true });
  assert.deepEqual(run("en", [pt, pt, pt], false), { total: "31 ft", line: "3 points · 1 corner", saveOff: false });
  assert.deepEqual(run("en", [pt, pt, pt], true), { total: "31 ft", line: "3 points · 3 corners · closed loop", saveOff: false });
  assert.deepEqual(run("es", [pt, pt, pt], true), { total: "31 pies", line: "3 puntos · 3 esquinas · circuito cerrado", saveOff: false });
  assert.deepEqual(run("fr", [pt, pt, pt], false), { total: "31 pi", line: "3 points · 1 coin", saveOff: false });
  assert.equal(run("es", [], false).line, lang.es.satFirstCorner);
});

test("every key the overlay uses exists in en/es/fr with the same %s count", () => {
  const used = new Set([...markup.matchAll(/\bdata-t="([A-Za-z0-9_]+)"/g)].map((m) => m[1]));
  for (const src of [drawSrc, summarySrc, modeSrc, popSrc, liveSrc, wizSrc]) {
    // tr('key' / setSatText(el, 'key'. Not "mode==='gate'": that is a comparison.
    for (const m of src.matchAll(/\b(?:tr|setSatText)\([^'()=]*'([A-Za-z0-9_]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/\?\s*'(sat\w+)'\s*:\s*'(sat\w+)'/g)) { used.add(m[1]); used.add(m[2]); }
    if (/\bfmtFt\(/.test(src)) used.add("satFt"); // fmtFt writes its feet through satFt
  }
  used.add("satHelpBody");
  assert.ok(used.size >= 40, `expected the overlay to use 40+ keys, found ${used.size}`);
  const count = (s) => (s.match(/%s/g) || []).length;
  for (const key of used) {
    for (const c of ["en", "es", "fr"]) {
      assert.ok(typeof lang[c][key] === "string" && lang[c][key].trim(), `${c}.${key} missing`);
      assert.equal(count(lang[c][key]), count(lang.en[key]), `${c}.${key} has the wrong number of %s`);
    }
  }
  // The new keys are translated, not copied (French "points" is the one word
  // the two languages share).
  for (const key of [...used].filter((k) => k.startsWith("sat") && !["satPointsMany", "satPointOne"].includes(k))) {
    assert.notEqual(lang.es[key], lang.en[key], `es.${key} is English`);
    assert.notEqual(lang.fr[key], lang.en[key], `fr.${key} is English`);
  }
  // Lengths use each language's own unit word, as satSavedRun already does.
  assert.equal(trFor("es")("satFt", 12), "12 pies");
  assert.equal(trFor("fr")("satGateCanvasLbl", 4), "portail de 4 pi");
});

test("the how-to paragraph is filled per language, and setLang repaints the summary", () => {
  assert.match(applySrc, /satHelpBody\.innerHTML = tr\('satHelpBody',\s*'<b>Shift<\/b>', '<b>Ctrl\+Z<\/b>',\s*'<b>' \+ tr\('wizClosedLoopLbl'\) \+ '<\/b>',\s*'<b>' \+ tr\('satGateModeBtn'\) \+ '<\/b>'\)/);
  for (const c of ["en", "es", "fr"]) {
    const filled = trFor(c)("satHelpBody", "<b>Shift</b>", "<b>Ctrl+Z</b>",
      `<b>${lang[c].wizClosedLoopLbl}</b>`, `<b>${lang[c].satGateModeBtn}</b>`);
    assert.doesNotMatch(filled, /%s/, `${c}.satHelpBody left a hole`);
    // It names the buttons as they are labelled on screen in that language.
    assert.ok(filled.includes(`<b>${lang[c].satGateModeBtn}</b>`), `${c} help does not name the gate button`);
  }
  // satDraw repaints the map labels from cached tiles and ends in
  // satOverlayDraw -> satWriteSummary (a287 checks that chain), so it covers
  // the point/corner line too.
  assert.match(setLangSrc, /if \(\$\('satOverlay'\)\.classList\.contains\('on'\)\) \{\s*(satWriteSummary|satDraw)\(\);/,
    "setLang leaves the overlay's point/corner line in the old language");
});
