// a294 -- A LENGTH WITH A HALF READS IN THE OFFICE'S NUMBER STYLE.
//
//   node --test tests/a294-half-feet-read-in-the-office-number-style.test.mjs
//
// WHY THIS EXISTS. Three office figures printed feet raw, so a French office
// read the English decimal point and no thousands grouping:
//   - the gate label on the run canvas and the satellite overlay
//     ("portail de 4.5 pi"; the wizard's gate width steps by 0.5),
//   - the re-approval change list ("415.3 pi → 1234 pi"), through feetWord,
//   - the satellite overlay's "saved" line ("1234 pi enregistrés…").
// They now read through fmtFeetPart (whole feet whole, else one decimal, in
// the office's number style) or fmtFeet.
//
// WHAT IT CHECKS.
//   1. fmtFeetPart, run for real, in en/es/fr.
//   2. takeoffWords, run for real: the change list reads "415,3 pi → 1 234 pi"
//      in French, and an unreadable side still drops its line.
//   3. drawRunCanvas, run for real, draws a 4.5 ft gate as "portail de 4,5 pi".
//   4. No call site passes a raw width or footage to those three keys.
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

// fmtFeetPart is a multi-line arrow; take it up to its closing "};".
function arrow(startsWith) {
  const i = html.indexOf(startsWith);
  assert.ok(i >= 0, `missing: ${startsWith}`);
  return html.slice(i, html.indexOf("\n};", i) + 3);
}

const FNS = ["decodeRunPoints", "decodeRunGates", "effectiveClosedLoop", "runLengthFt", "runBoundsFit",
  "classifyRunVertices", "runScaleBarFeet", "drawRunCanvas", "takeoffParts", "feetWord", "takeoffWords"];
const CONSTS = ["const HRS_LOCALE =", "const fmtHrs =", "const fmtFeet =", "const fmtFt =",
  "const RUN_COLOR_FENCE =", "const RUN_COLOR_TEARDOWN =", "const RUN_COLOR_GATE =", "const RUN_COLOR_CORNER ="];

function pageIn(LANG) {
  const ctx = { LANG, tr: trFor(LANG) };
  vm.createContext(ctx);
  vm.runInContext(CONSTS.map(line).join("\n") + "\n" + arrow("const fmtFeetPart =") + "\n" +
    FNS.map(fn).join("\n") + "\nthis.M = {fmtFeetPart," + FNS.join(",") + "};", ctx);
  return ctx.M;
}

const plain = (s) => s.replace(/[  ]/g, " ");

test("fmtFeetPart: whole feet whole, a half to one decimal, in each office's style", () => {
  const en = pageIn("en"), es = pageIn("es"), fr = pageIn("fr");
  assert.equal(en.fmtFeetPart(4), "4");
  assert.equal(en.fmtFeetPart(4.5), "4.5");
  assert.equal(es.fmtFeetPart(4.5), "4.5");
  assert.equal(fr.fmtFeetPart(4.5), "4,5");
  assert.equal(en.fmtFeetPart(4.04), "4", "rounded before deciding, so no '4.0'");
  assert.equal(en.fmtFeetPart(1234.5), "1,234.5");
  assert.equal(plain(fr.fmtFeetPart(1234.5)), "1 234,5");
  assert.equal(en.fmtFeetPart(undefined), "0");
  assert.equal(en.fmtFeetPart("12.0"), "12", "stored strings read as numbers");
});

test("the re-approval change list reads feet in the office's number style", () => {
  const before = "b=415.3|t=0.0|c=4|e=2|g=1|gf=4.0|gm=LINE";
  const after = "b=1234.0|t=0.0|c=4|e=2|g=1|gf=4.5|gm=LINE";
  const en = pageIn("en"), fr = pageIn("fr");
  assert.equal(en.takeoffWords(before, after),
    trFor("en")("reapprovalChangeFeet", "415.3", "1,234") + ", " +
    trFor("en")("reapprovalChangeGateFeet", "4", "4.5"));
  assert.equal(plain(fr.takeoffWords(before, after)),
    plain(trFor("fr")("reapprovalChangeFeet", "415,3", "1 234") + ", " +
    trFor("fr")("reapprovalChangeGateFeet", "4", "4,5")));
  // An unreadable side still drops its line rather than printing "NaN".
  assert.equal(en.takeoffWords("b=abc|c=4", "b=100|c=4"), trFor("en")("reapprovalChangeShapeOnly"));
});

test("the run canvas draws a 4.5 ft gate in the office's number style", () => {
  const texts = [];
  const g = new Proxy({}, {
    get(_, k) {
      if (k === "fillText") return (s) => texts.push(s);
      if (k === "measureText") return (s) => ({ width: s.length * 6.5 });
      return () => {};
    },
    set() { return true; },
  });
  const canvas = { width: 640, height: 220, getContext: () => g };
  pageIn("fr").drawRunCanvas(canvas, { points_encoded: "0:0,400:0,400:300", gates_encoded: "200:0:4.5" }, 20);
  assert.ok(texts.includes(trFor("fr")("satGateCanvasLbl", "4,5")), `drawn: ${texts.join(" | ")}`);
});

test("no call site passes a raw width or footage to the gate / saved-run keys", () => {
  const gateCalls = [...html.matchAll(/tr\('satGateCanvasLbl',\s*([^)]*\)?)\)/g)].map((m) => m[1]);
  assert.equal(gateCalls.length, 2, "the run canvas and the satellite overlay");
  for (const a of gateCalls) assert.match(a, /^fmtFeetPart\(/, `gate label arg: ${a}`);
  const savedCalls = [...html.matchAll(/tr\('satSavedRun(?:GateOne|Gates)?',\s*(\w+)/g)].map((m) => m[1]);
  assert.equal(savedCalls.length, 3);
  for (const a of savedCalls) assert.equal(a, "ftLbl");
  assert.match(html, /const ftLbl = fmtFeet\(ft\);/);
});
