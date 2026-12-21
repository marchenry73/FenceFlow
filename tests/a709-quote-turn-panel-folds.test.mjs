// The homeowner's 3D quote: the turn panel folds behind "Adjust the view",
// and the signature's Clear is a 44px target (product plan item 9, R5 + P4).
//
// WHY. The slider and "Slide into place" sat over her yard from the first
// frame. a408 records why the panel is never HIDDEN (the note under the stage
// tells her to turn or slide the fence), so it folds instead: one 44px button
// that opens it in place. It opens by itself when the position is only
// approximate ("slide the fence into place" must point at something she can
// see) and stays folded when the fence was placed from the house.
//
//   node --test tests/a709-quote-turn-panel-folds.test.mjs   (no network, no writes)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const style = src.slice(src.indexOf("<style>"), src.indexOf("</style>"));

const phoneCss = (() => {
  const at = style.indexOf("@media (max-width:560px)");
  assert.notEqual(at, -1, "the phone breakpoint moved");
  let depth = 0;
  for (let j = style.indexOf("{", at); j < style.length; j++) {
    if (style[j] === "{") depth++;
    else if (style[j] === "}") { depth--; if (!depth) return style.slice(at, j + 1); }
  }
  throw new Error("unbalanced media block");
})();
const desktopCss = style.replace(phoneCss, "");

const rulesFor = (css, selector) => {
  const out = [];
  const re = new RegExp("(^|[}\\n])[ \\t]*" + selector.replace(/[.#>*[\]="]/g, "\\$&") + "[ \\t]*\\{([^}]*)\\}", "g");
  let m;
  while ((m = re.exec(css))) out.push(...m[2].split(";").map((s) => s.replace(/\s+/g, "").toLowerCase()).filter(Boolean));
  return out;
};
const px = (rules, prop) => {
  const r = rules.filter((x) => x.startsWith(prop + ":")).pop();
  return r ? parseFloat(r.split(":")[1]) : NaN;
};
const tagOf = (id) => {
  const m = src.match(new RegExp("<(\\w+)\\s[^>]*\\bid=\"" + id + "\"[^>]*>"));
  assert.ok(m, `no element with id="${id}"`);
  return m[0];
};

test("the panel holds one Adjust the view button and a folded body with the three controls", () => {
  const panel = src.slice(src.indexOf('<div id="rotCtl"'), src.indexOf('<div id="stageFoot"'));
  const btn = tagOf("adjustViewBtn");
  assert.match(btn, /type="button"/);
  assert.match(btn, /aria-expanded="false"/);
  assert.match(btn, /aria-controls="rotBody"/);
  assert.match(btn, /data-t="adjustView"/);
  assert.ok(panel.includes('id="adjustViewBtn"'), "the button lives in #rotCtl");
  assert.match(tagOf("rotBody"), /\shidden(\s|>)/, "the body starts folded in the markup");
  const body = panel.slice(panel.indexOf('id="rotBody"'));
  for (const id of ["rotLbl", "rotSlider", "slideBtn"]) assert.ok(body.includes(`id="${id}"`), `#${id} is inside the fold`);
  assert.ok(panel.indexOf('id="adjustViewBtn"') < panel.indexOf('id="rotBody"'), "the button comes before what it opens");
});

test("the button is a 44px target and the fold keeps the phone grid", () => {
  assert.ok(px(rulesFor(desktopCss, "#adjustViewBtn"), "min-height") >= 44, "#adjustViewBtn must be at least 44px");
  assert.ok(rulesFor(desktopCss, "#rotBody").includes("display:contents"), "the body must not break the phone grid");
  assert.ok(rulesFor(desktopCss, '#rotBody[hidden]').includes("display:none"), "the id rule beats [hidden]: it must be restated");
  assert.ok(rulesFor(phoneCss, "#adjustViewBtn").includes("grid-column:1/-1"), "the button spans the phone row");
});

test("the signature's Clear is a 44px target", () => {
  assert.ok(px(rulesFor(desktopCss, "#sigClearBtn"), "min-height") >= 44, "#sigClearBtn must be at least 44px");
  assert.doesNotMatch(tagOf("sigClearBtn"), /style="[^"]*(height|font-size)/, "no inline size may undo it");
});

test("the button's words are in English, Spanish and French", () => {
  const words = [...src.matchAll(/^\s*adjustView:\s*'([^']+)'/gm)].map((m) => m[1]);
  assert.equal(words.length, 3, "one adjustView per dictionary");
  assert.equal(new Set(words).size, 3, "each language has its own words");
});

function setTurnPanelFn() {
  const at = src.indexOf("function setTurnPanel(");
  assert.ok(at >= 0, "setTurnPanel is gone");
  const end = src.indexOf("\n}", at);
  return src.slice(at, end + 2);
}

function fakeDom(withElements = true) {
  const attrs = {};
  const body = { hidden: true };
  const btn = { setAttribute: (k, v) => { attrs[k] = v; } };
  const document = { getElementById: (id) => (withElements ? { rotBody: body, adjustViewBtn: btn }[id] ?? null : null) };
  return { document, body, attrs };
}

test("setTurnPanel opens and folds the body and says so to a screen reader", () => {
  const dom = fakeDom();
  const setTurnPanel = new Function("document", setTurnPanelFn() + "\nreturn setTurnPanel;")(dom.document);
  setTurnPanel(true);
  assert.equal(dom.body.hidden, false);
  assert.equal(dom.attrs["aria-expanded"], "true");
  setTurnPanel(false);
  assert.equal(dom.body.hidden, true);
  assert.equal(dom.attrs["aria-expanded"], "false");
  // An older page without the fold does not throw.
  const none = fakeDom(false);
  const quiet = new Function("document", setTurnPanelFn() + "\nreturn setTurnPanel;")(none.document);
  assert.doesNotThrow(() => quiet(true));
});

test("the button toggles, and both map paths open the panel only when the position is approximate", () => {
  const click = src.slice(src.indexOf("getElementById('adjustViewBtn').addEventListener('click'"));
  assert.match(click.slice(0, 200), /setTurnPanel\(document\.getElementById\('rotBody'\)\.hidden\)/, "a press flips the fold");
  // Each from its name to the next landmark after it (a408 slices attachSatellite the same way).
  for (const [name, until] of [["window.__fence.attachSatellite=", "window.__fence.renderOnce"], ["function showEarth(", "slideBtn.addEventListener"]]) {
    const at = src.indexOf(name);
    assert.ok(at >= 0, `${name} is gone`);
    const body = src.slice(at, src.indexOf(until, at));
    const show = body.indexOf("getElementById('rotCtl').style.display=''");
    assert.ok(show >= 0, `${name} no longer shows the panel (a408)`);
    assert.match(body.slice(show, show + 120), /setTurnPanel\(!houseAnchor\)/,
      `${name} must open the panel when the position is approximate and fold it when placed from the house`);
  }
});
