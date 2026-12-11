// The 3D quote page's view buttons ("Walk it" / "Top view") and the drag
// hint must never share a row, in any language, at any width.
//
// WHY THIS EXISTS. a39 put the hint and the imagery credit in a flow column
// (#stageFoot), and on a phone lifted that column to bottom:46px so it sat
// above the view buttons. On a desktop it stayed at bottom:10px, the same row
// as the buttons, with the hint centred across the full stage. In English the
// hint is short enough to clear the buttons on an 800px page. In Spanish and
// French it is roughly 525-560px wide ("Arrastre para mirar alrededor · dos
// dedos para desplazarse · pellizque para acercar"), so it ran underneath
// "RECORRERLA / VISTA DESDE ARRIBA" on every desktop stage. Separately,
// #viewCtl was anchored only on the right. At 320px the Spanish pair
// (~290px) was wider than the room left of right:10px, so the left button
// slid past the stage's edge and overflow:hidden clipped it: a dead control.
//
// THE RULE NOW.
//   #stageFoot starts above the buttons' row at EVERY width (base rule).
//   #viewCtl is bounded on both sides and packs right, so a pair that does
//   not fit shrinks and wraps its labels instead of leaving the stage.
//   The 50px offset allows for a two-line wrapped button: 10px offset +
//   2 x 11px label (line-height 1) + 16px padding = 48px, plus a 2px gap.
//
// Static checks only: pixels were reasoned from the label lengths, not
// measured in a browser (see MORNING_REPORT.md, 2026-12-10 pass 3).
//
//   node --test tests/a259-quote-stage-hint-clears-view-buttons.test.mjs   (no network, no writes)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const PAGE = "website/quote.html";
const src = readFileSync(new URL("../" + PAGE, import.meta.url), "utf8");

const style = (() => {
  const a = src.indexOf("<style>"), b = src.indexOf("</style>");
  assert.ok(a !== -1 && b > a, `no <style> block in ${PAGE}`);
  return src.slice(a, b).replace(/\/\*[\s\S]*?\*\//g, "");
})();

/** Every `@media (...)` block's text, by brace matching. */
const mediaBlocks = (() => {
  const out = [];
  let at = style.indexOf("@media");
  while (at !== -1) {
    let depth = 0, j = style.indexOf("{", at);
    for (; j < style.length; j++) {
      if (style[j] === "{") depth++;
      else if (style[j] === "}" && !--depth) break;
    }
    out.push(style.slice(at, j + 1));
    at = style.indexOf("@media", j);
  }
  return out;
})();
const baseCss = mediaBlocks.reduce((css, m) => css.replace(m, ""), style);

/** Declarations of every rule whose whole selector is `selector`, as a prop -> value map. */
const decls = (css, selector) => {
  const out = {};
  const re = new RegExp("(^|[}\\n])[ \\t]*" + selector.replace(/[.#>*]/g, "\\$&") + "[ \\t]*\\{([^}]*)\\}", "g");
  let m;
  while ((m = re.exec(css))) {
    for (const d of m[2].split(";")) {
      const i = d.indexOf(":");
      if (i > 0) out[d.slice(0, i).trim().toLowerCase()] = d.slice(i + 1).replace(/\s+/g, "").toLowerCase();
    }
  }
  return out;
};
const px = (v) => (v && /^-?[\d.]+px$/.test(v) ? parseFloat(v) : NaN);

test("positive control: the probe reads the stylesheet and the elements exist", () => {
  assert.ok(src.includes('<div id="viewCtl"'), "#viewCtl is gone");
  assert.ok(src.includes('id="walkBtn"') && src.includes('id="topBtn"'), "the view buttons are gone");
  assert.deepEqual(decls(baseCss, "#noSuchThing"), {});
  assert.equal(decls(baseCss, "#stageFoot").position, "absolute", "decls cannot read #stageFoot");
});

test("the hint column starts above the view buttons' row at every width", () => {
  const foot = px(decls(baseCss, "#stageFoot").bottom);
  const ctl = px(decls(baseCss, "#viewCtl").bottom);
  assert.ok(Number.isFinite(foot) && Number.isFinite(ctl), "both #stageFoot and #viewCtl need a px bottom in the base stylesheet");
  // Two wrapped lines of an 11px label + 16px of padding, from the buttons' own offset.
  const tallestButton = 2 * 11 + 16;
  assert.ok(foot >= ctl + tallestButton, `#stageFoot bottom ${foot}px is inside the buttons' row (${ctl}px + ${tallestButton}px); the Spanish/French hint paints under them`);
  // No media query may drop the column back into the row.
  for (const m of mediaBlocks) {
    const b = decls(m, "#stageFoot").bottom;
    if (b !== undefined) assert.ok(px(b) >= ctl + tallestButton, `a media query lowers #stageFoot to ${b}: ${m.slice(0, 40)}`);
  }
});

test("the view buttons are bounded on both sides and pack right, so they wrap rather than leave the stage", () => {
  const c = decls(baseCss, "#viewCtl");
  assert.equal(c.position, "absolute");
  assert.ok(Number.isFinite(px(c.left)) && Number.isFinite(px(c.right)), "#viewCtl needs both left and right; with only right:10px the 320px Spanish pair slid off the left edge");
  assert.equal(c.display, "flex");
  assert.equal(c["justify-content"], "flex-end", "the buttons must keep the bottom-right corner");
  // The full-width box must not swallow drags meant for the fence.
  assert.equal(c["pointer-events"], "none", "#viewCtl spans the stage now; it must pass drags through");
  assert.equal(decls(baseCss, "#viewCtl>*")["pointer-events"], "auto", "the buttons themselves must take clicks back");
  assert.ok(!/white-space:nowrap/.test(src.slice(src.indexOf('id="walkBtn"'), src.indexOf('id="topBtn"') + 400)), "nowrap on a view button would defeat the wrap");
  // Inline positioning would override the stylesheet.
  assert.doesNotMatch(src.match(/<div id="viewCtl"[^>]*>/)[0], /style=/, "#viewCtl is styled inline again; the stylesheet rule is the one these checks read");
});
