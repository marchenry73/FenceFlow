// A WOOD OR SPLIT-RAIL BUILD IS NEVER SAVED WITH NO RAILS, NOR WOOD WITH NO PICKET.
//
// buildBoxesRefused (a799) let a 0 through wherever it was "a zero that means
// something" (no concrete, no gap), and the rail boxes were among those. The
// takeoff multiplies the sections by the rail count (takeoff.ts: railQty =
// bays * woodRailCount / splitRailCount), so an emptied Rails box was a wood
// or split-rail fence quoted with no rails. The box is saved rounded, so 0.4
// was the same 0. A picket 0 wide with no gap was ordered at 24 a foot (the
// engine's 0.5 in floor). The phone refuses all three
// (RunTypeChange.specProblem: RAIL_COUNT, PICKET_PITCH).
//
// The page's own function runs, with stand-ins for the DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unreadableNumberBox, numberBoxLabel } from "../website/js/lib/number-boxes.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SRC = read("../website/dashboard.html");

function grab(name, src = SRC) {
  const m = new RegExp("(^|\\n)(async )?function " + name + "\\(").exec(src);
  assert.ok(m, "function not found: " + name);
  const start = m.index + m[1].length, open = src.indexOf("{", src.indexOf(")", start));
  for (let j = open, depth = 0; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && !--depth) return src.slice(start, j + 1);
  }
}
const constOf = (name) => {
  const at = SRC.indexOf("\nconst " + name + " =");
  assert.ok(at > 0, name);
  return SRC.slice(at, SRC.indexOf(";\n", at) + 2);
};

/** buildBoxesRefused as it stood before a814 (a799's), for the canary. */
const OLD = (() => {
  const fn = grab("buildBoxesRefused");
  const old = fn
    .replace(/  \/\/ The rail boxes are on screen[\s\S]*?const rails = \[[^\n]*\n/, "")
    .replace(".map(k => p + '_' + k).concat(rails);", ".map(k => p + '_' + k);")
    .replace("const v = rails.includes(id) ? Math.round(num(el.value)) : num(el.value);", "const v = num(el.value);")
    .replace(/  \/\/ A picket 0 wide[\s\S]*?\n  \}\n(?=  return false;)/, "");
  assert.notEqual(old, fn, "control: the a814 lines were found");
  assert.ok(!/rails|picket_w/.test(old), "control: every a814 line was taken out");
  return old;
})();

function page(boxes, { old = false } = {}) {
  const els = {}, msgs = [];
  for (const [id, v] of Object.entries(boxes)) {
    els[id] = { id, value: v, disabled: false, labels: [{ textContent: id }],
      validity: { badInput: false }, focus() { this.focused = true; } };
  }
  const env = {
    $: (id) => els[id] || null, unreadableNumberBox, numberBoxLabel,
    num: (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; },
    tr: (k, ...a) => [k, ...a].join("|"), msg: (box, text, kind) => msgs.push({ box, text, kind }),
  };
  const refused = new Function(...Object.keys(env), constOf("buildBoxIds") + grab("notANumber")
    + grab("wizLockedSpacing") + (old ? OLD : grab("buildBoxesRefused")) + "\nreturn buildBoxesRefused;")(...Object.values(env));
  return { refused: () => refused("wz", "wizMsg"), els, msgs };
}

const wood = (over = {}) => Object.fromEntries(Object.entries({ fence_type: "WOOD", panel_h: "6", spacing: "8",
  bags: "1", gate_w: "4", wood_rails: "3", picket_w: "5.5", picket_gap: "0", ...over }).map(([k, v]) => ["wz_" + k, v]));
const split = (over = {}) => Object.fromEntries(Object.entries({ fence_type: "SPLIT_RAIL", panel_h: "4", spacing: "10",
  bags: "1", gate_w: "4", split_rails: "2", ...over }).map(([k, v]) => ["wz_" + k, v]));

test("wood: an emptied, 0 or 0.4 Rails box is refused and said; below zero says so", () => {
  for (const [v, key] of [["", "numAboveZeroErr"], ["0", "numAboveZeroErr"], ["0.4", "numAboveZeroErr"], ["-1", "numBelowZeroErr"]]) {
    const w = page(wood({ wood_rails: v }));
    assert.equal(w.refused(), true, JSON.stringify(v));
    assert.deepEqual(w.msgs, [{ box: "wizMsg", text: `${key}|wz_wood_rails`, kind: "err" }]);
    assert.ok(w.els.wz_wood_rails.focused);
  }
});

test("split rail: an emptied or 0 Rails box is refused and said", () => {
  for (const v of ["", "0"]) {
    const w = page(split({ split_rails: v }));
    assert.equal(w.refused(), true, JSON.stringify(v));
    assert.deepEqual(w.msgs, [{ box: "wizMsg", text: "numAboveZeroErr|wz_split_rails", kind: "err" }]);
  }
});

test("wood: a picket 0 wide with no gap is refused; a gap alone is allowed, as on the phone", () => {
  const w = page(wood({ picket_w: "0", picket_gap: "0" }));
  assert.equal(w.refused(), true);
  assert.deepEqual(w.msgs, [{ box: "wizMsg", text: "numAboveZeroErr|wz_picket_w", kind: "err" }]);
  assert.ok(w.els.wz_picket_w.focused);
  const gapOnly = page(wood({ picket_w: "0", picket_gap: "3" }));
  assert.equal(gapOnly.refused(), false);
});

test("control: a usual wood, split-rail, vinyl and chain-link build goes through, with the zeros that mean something", () => {
  const vinyl = Object.fromEntries(Object.entries({ fence_type: "VINYL", panel_h: "6", panel_w: "8", spacing: "8", bags: "0", gate_w: "" })
    .map(([k, v]) => ["wz_" + k, v]));
  const chain = Object.fromEntries(Object.entries({ fence_type: "CHAIN_LINK", fabric_h: "4", spacing: "10", bags: "1" })
    .map(([k, v]) => ["wz_" + k, v]));
  for (const b of [wood(), wood({ wood_rails: "2", bags: "0", gate_w: "" }), wood({ wood_rails: "2.6" }), split(), vinyl, chain]) {
    const w = page(b);
    assert.equal(w.refused(), false, JSON.stringify(b));
    assert.deepEqual(w.msgs, []);
  }
});

test("CANARY: before a814 an emptied Rails box and a 0-wide picket both went through", () => {
  for (const b of [wood({ wood_rails: "" }), wood({ wood_rails: "0.4" }), split({ split_rails: "0" }), wood({ picket_w: "0", picket_gap: "0" })]) {
    const w = page(b, { old: true });
    assert.equal(w.refused(), false, "the defect: " + JSON.stringify(b));
  }
});

test("the phone refuses the same three, so the two do not disagree", () => {
  const kt = read("../app/src/main/java/com/fenceestimator/app/ui/runs/RunTypeChange.kt");
  assert.match(kt, /run\.woodRailCount <= 0 -> SpecProblem\.RAIL_COUNT/);
  assert.match(kt, /FenceType\.SPLIT_RAIL -> if \(run\.splitRailCount <= 0\) SpecProblem\.RAIL_COUNT/);
  assert.match(kt, /!isUsable\(run\.picketWidthIn \+ run\.picketGapIn\) -> SpecProblem\.PICKET_PITCH/);
});
