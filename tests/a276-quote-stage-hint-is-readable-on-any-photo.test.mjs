// The 3D quote stage's drag hint must be readable over any satellite photo.
//
// WHY THIS EXISTS. #stageHint ("Drag to look around · two fingers to move ·
// pinch to zoom", or the walk / top-view / slide hints that replace it) had
// only a dark text colour and a white text-shadow. Once the county satellite
// photo is laid under the stage, the hint often sits on a dark roof, a tree
// canopy or asphalt, and the 11.5px phone hint all but disappeared. #mapNote,
// in the same column, already had a translucent white pill. The hint now
// has the same one.
//
// This test parses the real rule out of quote.html and works out the WCAG
// contrast of the hint's text over its own backing, composited over the two
// extremes a photo can be: pure black and pure white. Both must reach 4.5:1
// (AA for small text). A control runs the same sum on the old rule (no
// backing) and confirms it fails over black, so the check has teeth.
//
//   node --test tests/a276-quote-stage-hint-is-readable-on-any-photo.test.mjs   (no network, no writes)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");
const style = (() => {
  const a = src.indexOf("<style>"), b = src.indexOf("</style>");
  assert.ok(a !== -1 && b > a, "no <style> block in quote.html");
  // Comments out, so prose that names a selector can't be read as a rule.
  return src.slice(a, b).replace(/\/\*[\s\S]*?\*\//g, "");
})();

/** Declarations of every rule whose whole selector is `sel`, as a map (later wins). */
const decls = (sel) => {
  const re = new RegExp("(^|[}\\n])[ \\t]*" + sel.replace(/[.#]/g, "\\$&") + "[ \\t]*\\{([^}]*)\\}", "g");
  const out = {};
  let m, n = 0;
  while ((m = re.exec(style))) {
    n++;
    for (const d of m[2].split(";")) {
      const i = d.indexOf(":");
      if (i > 0) out[d.slice(0, i).trim().toLowerCase()] = d.slice(i + 1).trim();
    }
  }
  return n ? out : null;
};

const rgba = (s) => {
  const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(s || "");
  assert.ok(m, `not an rgb()/rgba() colour: ${s}`);
  return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
};
const over = ([r, g, b, a], [R, G, B]) => [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a)];
const lum = (c) => {
  const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (x, y) => { const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p); return (hi + 0.05) / (lo + 0.05); };

/** Worst-case contrast of a hint rule's text over its backing, over a black and a white photo. */
const worst = (d) => {
  const text = rgba(d.color);
  const pill = d.background ? rgba(d.background) : [0, 0, 0, 0];
  return Math.min(...[[0, 0, 0], [255, 255, 255]].map((photo) => {
    const behind = over(pill, photo);
    return contrast(over(text, behind), behind);
  }));
};

test("positive control: the hint and #mapNote rules are found and parsed", () => {
  assert.ok(decls("#stageHint"), "no #stageHint rule in quote.html");
  assert.ok(decls("#mapNote")?.background, "#mapNote lost its pill; this test models the hint on it");
  assert.equal(decls("#noSuchThing"), null);
  assert.ok(src.includes('id="stageHint"'), "the hint element is gone");
});

test("the hint has a translucent backing, padded and rounded like #mapNote", () => {
  const d = decls("#stageHint");
  assert.ok(d.background, "#stageHint has no background: over a dark roof the text vanishes");
  const [, , , a] = rgba(d.background);
  assert.ok(a > 0.4 && a < 1, `the backing should be translucent (alpha ${a}): opaque hides the photo, too faint reads nothing`);
  assert.ok(d.padding && d["border-radius"], "a bare background is a hard box; it needs the pill's padding and radius");
  assert.ok(d["max-width"], "without a max-width a long es/fr hint pill could run edge to edge");
});

test("the hint's text reaches 4.5:1 over its backing on a black and on a white photo", () => {
  const c = worst(decls("#stageHint"));
  assert.ok(c >= 4.5, `worst-case contrast is ${c.toFixed(2)}:1, under WCAG AA 4.5:1`);
});

test("the phone rule does not undo the backing", () => {
  const at = style.indexOf("@media (max-width:560px)");
  assert.notEqual(at, -1, "the phone media query is gone");
  const phone = style.slice(at);
  const m = /#stageHint\s*\{([^}]*)\}/.exec(phone);
  if (m) assert.doesNotMatch(m[1], /background\s*:\s*(none|transparent)/, "the phone rule strips the hint's backing");
});

test("control: the old shadow-only rule fails the same contrast check over black", () => {
  const old = { color: "rgba(11,18,32,.78)" };
  assert.ok(worst(old) < 4.5, "the contrast model can't tell the old unreadable hint from the new one");
});
