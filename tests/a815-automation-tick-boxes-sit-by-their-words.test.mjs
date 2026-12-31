// a815: Settings > Automation, the tick boxes sit beside their words.
//
// Seen on screen 30 Dec (live too): the page's bare `input{width:100%}` rule
// made each Automation checkbox 454px wide inside its flex label, so the box
// was drawn in the middle of that gap, far from the sentence it switches.
// Every other tick box on the page already had width:auto from its own class
// or an inline style; the three kinds on this tab had neither.
//
// No browser here: this reads the stylesheet and the markup, it does not
// measure a box.
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./a27-pricelist-lib.mjs";

const css = src.slice(src.indexOf("<style"), src.indexOf("</style>"));

test("a checkbox on the Automation tab is as wide as a checkbox, and does not stretch in its row", () => {
  const rule = /#tab-automation input\[type=checkbox\]\{([^}]*)\}/.exec(css);
  assert.ok(rule, "the rule is in the page's stylesheet");
  assert.match(rule[1], /(^|;)width:auto(;|$)/);
  assert.match(rule[1], /(^|;)flex:none(;|$)/);
  // The rule it answers is still the bare one: an id beats it wherever it sits.
  assert.match(css, /\n\s*input,select,textarea\{width:100%/);
});

test("the three kinds of tick box it is for are drawn inside that tab, with no width of their own", () => {
  const from = src.indexOf('<div id="tab-automation"');
  const tab = src.slice(from, src.indexOf('<div class="panel" id="attnPanel">', from));
  assert.ok(from > 0 && tab.length > 500);
  assert.match(tab, /<input type="checkbox" id="fu_enabled">/);
  for (const id of ["fuRulesRows", "automationRulesRows"]) assert.ok(tab.includes(`id="${id}"`), id);
  for (const attr of ["data-automation-key", "data-fu-enabled"]) {
    const drawn = new RegExp(`<input type="checkbox" ${attr}="[^>]*>`).exec(src);
    assert.ok(drawn, attr);
    assert.doesNotMatch(drawn[0], /style=/, attr + " leans on the tab's rule");
  }
  // The number box beside a follow-up rule keeps its own width.
  assert.match(src, /<input type="number" min="0" step="1" style="width:70px" data-fu-delay=/);
});
