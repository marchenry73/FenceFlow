// The homeowner's 3D quote: the "Turn the fence to match" panel stays in the
// default view, and its controls are thumb-sized, named and say their state.
//
// WHY. Phase 3 asked to hide #rotCtl from the default homeowner view. That
// was KILLED (cycle 84): the panel only appears over a real satellite photo,
// and the note beside it ("turn it to match your yard" / "slide the fence
// into place") tells the homeowner to use it. Hiding it would leave that
// sentence pointing at nothing. What was really wrong was the panel itself:
// "Slide into place" was about 22px tall (padding 5px on a 10px label), the
// label was 10px, the slider had no accessible name, and the slide toggle's
// on/off state was only a background colour.
//
//   node --test tests/a408-quote-turn-panel-thumb-targets.test.mjs   (no network, no writes)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");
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
  const re = new RegExp("(^|[}\\n])[ \\t]*" + selector.replace(/[.#>*]/g, "\\$&") + "[ \\t]*\\{([^}]*)\\}", "g");
  let m;
  while ((m = re.exec(css))) out.push(...m[2].split(";").map((s) => s.replace(/\s+/g, "").toLowerCase()).filter(Boolean));
  return out;
};
const tagOf = (id) => {
  const m = src.match(new RegExp("<(\\w+)\\s+id=\"" + id + "\"[^>]*>"));
  assert.ok(m, `no element with id="${id}"`);
  return m[0];
};
const px = (rules, prop) => {
  const r = rules.filter((x) => x.startsWith(prop + ":")).pop();
  return r ? parseFloat(r.split(":")[1]) : NaN;
};

test("the panel is still shown over the photo (the hide proposal was killed)", () => {
  const at = src.indexOf("window.__fence.attachSatellite=");
  const body = src.slice(at, src.indexOf("window.__fence.renderOnce", at));
  assert.ok(body.includes("getElementById('rotCtl').style.display=''"), "attachSatellite must still show the turn panel");
  assert.ok(body.includes("slideBtn.style.display=''"), "attachSatellite must still show Slide into place");
  for (const css of [desktopCss, phoneCss]) {
    for (const sel of ["#rotCtl", "#rotSlider", "#slideBtn", "#rotLbl"]) {
      assert.ok(!rulesFor(css, sel).some((x) => /^(display:none|visibility:hidden)/.test(x)), `${sel} is hidden by the stylesheet`);
    }
  }
});

test("the slider is named by its visible label and is a 44px target", () => {
  const lbl = tagOf("rotLbl");
  assert.match(lbl, /data-t="turnFence"/, "the label must stay translated");
  assert.match(tagOf("rotSlider"), /aria-labelledby="rotLbl"/);
  assert.match(tagOf("rotSlider"), /type="range" min="0" max="360"/, "range unchanged");
  assert.ok(px(rulesFor(desktopCss, "#rotSlider"), "height") >= 44, "#rotSlider must be at least 44px tall");
  const l = rulesFor(desktopCss, "#rotLbl").join(";");
  assert.match(l, /font:600(1[2-9]|[2-9]\d)px/, "the label is at least 12px");
});

test("Slide into place is a 44px button that says pressed, not just a colour", () => {
  const tag = tagOf("slideBtn");
  assert.match(tag, /type="button"/);
  assert.match(tag, /aria-pressed="false"/);
  assert.match(tag, /data-t="slideIn"/);
  assert.match(tag, /style="display:none"/, "only the inline display:none that attachSatellite clears may stay inline");
  const r = rulesFor(desktopCss, "#slideBtn");
  assert.ok(px(r, "min-height") >= 44, "min-height 44px");
  assert.match(r.join(";"), /font:600(1[2-9]|[2-9]\d)px/, "the label is at least 12px");
  assert.ok(r.includes("white-space:normal"), "a long es/fr label must wrap, not overflow");
  const click = src.slice(src.indexOf("slideBtn.addEventListener('click'"), src.indexOf("panLimit=sideFt"));
  assert.match(click, /slideBtn\.style\.background=slideMode\?'var\(--cta\)':'transparent';/, "a327's colour pair is unchanged");
  assert.match(click, /slideBtn\.setAttribute\('aria-pressed', String\(slideMode\)\)/);
});

test("at phone width the slider and the button share one row under the label", () => {
  const rot = rulesFor(phoneCss, "#rotCtl");
  assert.ok(rot.includes("display:grid"), "the phone panel is a grid");
  assert.ok(rot.includes("grid-template-columns:minmax(0,1fr)auto"), "slider column flexes, button sized to its words");
  assert.ok(rot.includes("position:static") && rot.includes("order:-1") && rot.includes("width:100%"), "a39's phone placement kept");
  assert.ok(rulesFor(phoneCss, "#rotLbl").includes("grid-column:1/-1"), "the label spans the row above");
  const b = rulesFor(phoneCss, "#slideBtn");
  assert.ok(b.includes("width:auto") && b.includes("margin-top:0"), "the button sits beside the slider");
  assert.ok(b.some((x) => /^max-width:4\dvw$/.test(x)), "the button never takes more than half the row");
  // On a desktop it stays stacked in the 150px corner panel.
  assert.ok(!rulesFor(desktopCss, "#rotCtl").includes("display:grid"));
  // Height check on paper: 8 + 2x14 label + 44 + 8 is under a third of the 300px stage.
  assert.ok(8 + 28 + 44 + 8 < 300 / 3);
});

test("no inline styling left on the panel's label or button (the stylesheet must win at phone width)", () => {
  assert.doesNotMatch(tagOf("rotLbl"), /style=/);
  assert.doesNotMatch(tagOf("slideBtn"), /style="[^"]*(font|padding|margin|width|border)/);
  assert.doesNotMatch(tagOf("rotSlider"), /style=/);
});
