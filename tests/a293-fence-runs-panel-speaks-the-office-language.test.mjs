// a293 -- THE FENCE RUNS PANEL SPEAKS THE OFFICE'S LANGUAGE.
//
//   node --test tests/a293-fence-runs-panel-speaks-the-office-language.test.mjs
//
// WHY THIS EXISTS. The job sheet's Fence Runs panel (and the run editor's
// preview, which draws through the same drawRunCanvas) wrote English into a
// Spanish or French office: the footage line under each run ("120 ft measured",
// "ft (typed)", "No geometry yet"), the gate label drawn on the canvas
// ("4 ft gate"), the scale bar ("10 ft") and the typed-only bar ("120 ft
// (typed, not drawn)"). They now go through tr() and the office's fmtFeet /
// fmtFt, and reuse the satellite overlay's gate words (satGateCanvasLbl).
// The es/fr gate label is about twice as long, so a gate near the right edge
// now puts its label on its left instead of off the canvas.
//
// WHAT IT CHECKS.
//   1. runFootageLabel, run for real, in en/es/fr (number style + words).
//   2. drawRunCanvas / drawManualFeetBar, run for real against a recording
//      canvas, write only translated text, and a right-edge gate's label stays
//      on the canvas.
//   3. The four keys exist in every language with one %s where expected.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8").split("\r\n").join("\n");
const pay = readFileSync(resolve(ROOT, "website/js/lib/pay.mjs"), "utf8").split("\r\n").join("\n");

const lang = {};
for (const code of ["en", "es", "fr"]) {
  lang[code] = (await import(pathToFileURL(resolve(ROOT, `website/js/i18n/${code}.mjs`)).href)).default;
}

// The same substitution as js/i18n.mjs's tr (a270 pins every copy to it).
const trFor = (c) => (key, ...args) => {
  const out = (lang[c] || lang.en)[key] || lang.en[key] || "";
  let i = 0;
  return out.replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
};

function line(startsWith) {
  const i = html.indexOf(startsWith);
  assert.ok(i >= 0, `missing: ${startsWith}`);
  return html.slice(i, html.indexOf(";\n", i) + 1);
}

function fn(name) {
  for (const [text, prefix] of [[html, "function "], [pay, "export function "]]) {
    const start = text.indexOf(prefix + name + "(");
    if (start < 0) continue;
    let depth = 0;
    for (let j = text.indexOf("{", start); j < text.length; j++) {
      if (text[j] === "{") depth++;
      else if (text[j] === "}" && !--depth) return text.slice(start + prefix.length - "function ".length, j + 1);
    }
  }
  throw new Error("not found: " + name);
}

const FNS = ["decodeRunPoints", "decodeRunGates", "effectiveClosedLoop", "runLengthFt", "runBoundsFit",
  "classifyRunVertices", "runScaleBarFeet", "runFootageLabel", "drawRunCanvas", "drawManualFeetBar"];
const CONSTS = ["const HRS_LOCALE =", "const fmtHrs =", "const fmtFeet =", "const fmtFt =",
  "const RUN_COLOR_FENCE =", "const RUN_COLOR_TEARDOWN =", "const RUN_COLOR_GATE =", "const RUN_COLOR_CORNER ="];

// fmtFeetPart (gate widths, a294) is a multi-line arrow; up to its "};".
function arrow(startsWith) {
  const i = html.indexOf(startsWith);
  assert.ok(i >= 0, `missing: ${startsWith}`);
  return html.slice(i, html.indexOf("\n};", i) + 3);
}

function pageIn(LANG) {
  const ctx = { LANG, tr: trFor(LANG) };
  vm.createContext(ctx);
  vm.runInContext(CONSTS.map(line).join("\n") + "\n" + arrow("const fmtFeetPart =") + "\n" + FNS.map(fn).join("\n") +
    "\nthis.M = {" + FNS.join(",") + "};", ctx);
  return ctx.M;
}

// A canvas that records every piece of text and where it went. measureText
// is ~6.5px a character, close to 11px system-ui.
function recordingCanvas(W = 640, H = 220) {
  const texts = [];
  const g = new Proxy({}, {
    get(_, k) {
      if (k === "fillText") return (s, x, y) => texts.push({ s, x, y });
      if (k === "measureText") return (s) => ({ width: s.length * 6.5 });
      return () => {};
    },
    set() { return true; },
  });
  return { canvas: { width: W, height: H, getContext: () => g }, texts };
}

// The stored formats (pay.mjs decodeRunPoints / the page's decodeRunGates):
// points "x:y,x:y", gates "x:y:widthFt".
const encodePts = (pts) => pts.map((p) => `${p.x}:${p.y}`).join(",");
// An L whose right-hand leg carries a 4 ft gate, so the gate sits at the
// canvas's right edge once the drawing is fitted.
const L_RUN = encodePts([{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }]);
const EDGE_GATE = "400:150:4";

const plain = (s) => s.replace(/[  ]/g, " ");

test("the footage line reads each office language's number style and words", () => {
  const two = [{ x: 0, y: 0 }, { x: 24680, y: 0 }]; // 1,234 ft at 20 px/ft
  const en = pageIn("en"), es = pageIn("es"), fr = pageIn("fr");
  assert.equal(en.runFootageLabel({}, two, 20), "1,234 ft measured");
  assert.equal(es.runFootageLabel({}, two, 20), "1,234 pies medidos");
  assert.equal(plain(fr.runFootageLabel({}, two, 20)), "1 234 pi mesurés");
  assert.equal(en.runFootageLabel({ manual_linear_feet: 120.4 }, [], 20), "120 ft (typed)");
  assert.equal(es.runFootageLabel({ manual_linear_feet: 120 }, [], 20), "120 pies (escritos a mano)");
  assert.equal(fr.runFootageLabel({ manual_linear_feet: 120 }, [], 20), "120 pi (saisis à la main)");
  assert.equal(es.runFootageLabel({}, [], 20), "Aún sin dibujo");
  assert.equal(fr.runFootageLabel({}, [], 20), "Pas encore de tracé");
});

test("the run canvas and the typed-only bar draw no English in es/fr", () => {
  const es = pageIn("es");
  assert.equal(es.decodeRunPoints(L_RUN).length, 3, "fixture points decode");
  assert.equal(es.decodeRunGates(EDGE_GATE).length, 1, "fixture gate decodes");

  for (const L of ["es", "fr"]) {
    const M = pageIn(L);
    const { canvas, texts } = recordingCanvas();
    M.drawRunCanvas(canvas, { points_encoded: L_RUN, gates_encoded: EDGE_GATE }, 20);
    const all = texts.map((t) => t.s).join(" | ");
    assert.equal(texts.length, 2, `${L}: one gate label and one scale bar: ${all}`);
    assert.doesNotMatch(all, /\bft\b|gate/, `${L}: English on the canvas: ${all}`);
    const gl = texts.find((t) => t.s === trFor(L)("satGateCanvasLbl", 4));
    assert.ok(gl, `${L}: the gate label uses the satellite overlay's words: ${all}`);
    assert.ok(gl.x >= 4 && gl.x + gl.s.length * 6.5 <= canvas.width - 4,
      `${L}: the right-edge gate's label stays on the canvas (x=${gl.x})`);
    const sb = texts.find((t) => t !== gl);
    assert.match(plain(sb.s), /^\d[\d ,]* (pies|pi)$/, `${L}: the scale bar names its unit: ${sb.s}`);
    const bar = recordingCanvas();
    M.drawManualFeetBar(bar.canvas, 1234);
    assert.equal(plain(bar.texts[0].s), trFor(L)("runFtTypedNotDrawn", L === "fr" ? "1 234" : "1,234"));
  }
});

test("a gate with room on its right keeps its label on the right", () => {
  const M = pageIn("en");
  const { canvas, texts } = recordingCanvas();
  M.drawRunCanvas(canvas, { points_encoded: L_RUN, gates_encoded: "0:0:4" }, 20);
  const gl = texts.find((t) => t.s === "4 ft gate");
  assert.ok(gl, "English still reads '4 ft gate'");
  // The gate sits at the left-hand corner; its label starts 8px right of it.
  assert.ok(gl.x < canvas.width / 2, `label stays on the gate's right (x=${gl.x})`);
  // And in English the right-edge gate flips too, rather than running off.
  const right = recordingCanvas();
  M.drawRunCanvas(right.canvas, { points_encoded: L_RUN, gates_encoded: EDGE_GATE }, 20);
  const rl = right.texts.find((t) => t.s === "4 ft gate");
  assert.ok(rl.x + rl.s.length * 6.5 <= right.canvas.width - 4, `right-edge English label fits (x=${rl.x})`);
});

test("the keys exist in every language, and no English literal is left in the drawing code", () => {
  for (const L of ["en", "es", "fr"]) {
    for (const k of ["runFtTyped", "runFtMeasured", "runFtTypedNotDrawn"]) {
      assert.equal((lang[L][k] || "").split("%s").length - 1, 1, `${L}.${k} has one %s`);
    }
    assert.ok(lang[L].runNoGeometry, `${L}.runNoGeometry`);
  }
  // Comments stripped: they may quote the English on purpose.
  const code = ["runFootageLabel", "drawRunCanvas", "drawManualFeetBar"].map(fn).join("\n")
    .replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(code, /' ft|ft gate|No geometry/, "English literal left in the Fence Runs drawing code");
});
