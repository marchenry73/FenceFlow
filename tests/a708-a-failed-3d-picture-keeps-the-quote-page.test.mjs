// A FAILED 3D PICTURE KEEPS THE QUOTE PAGE.
//
// render() drew the 3D picture last, unguarded, and load() draws the cancel,
// decline and change-order panels (and, after it, the call/text/email row)
// only once render() returns. When three.min.js did not load, or WebGL would
// not start although the check said yes, build3D() threw and every one of
// those panels was gone. The picture now falls back to the flat plan.
//
//   node --test tests/a708-a-failed-3d-picture-keeps-the-quote-page.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const PAGE = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");
const fn = (name) => {
  const start = PAGE.indexOf("function " + name + "(");
  assert.ok(start >= 0, name);
  const at = PAGE.lastIndexOf("\n", start) + 1;
  let depth = 0;
  for (let j = PAGE.indexOf("{", start); j < PAGE.length; j++) {
    if (PAGE[j] === "{") depth++;
    else if (PAGE[j] === "}" && !--depth) return PAGE.slice(at, j + 1);
  }
  throw new Error("unbalanced: " + name);
};
const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);
const ESC = PAGE.match(/const esc=[^\n]*/)[0];
const RUNS = [{ points: "0,0 100,0 100,100", type: "WOOD" }];

// The page's own showFence, build3D and renderFlatPlan, with THREE absent (the
// script did not load) and a WebGL check that says yes.
function stage(lang = "en", { width = 360, widths } = {}) {
  const els = {};
  const $ = (id) => (els[id] ??= { style: {}, innerHTML: "", clientWidth: width,
    getBoundingClientRect: () => ({ width }), insertBefore() {} });
  if (widths) {
    Object.defineProperty($("stage"), "clientWidth", { get: () => widths.shift() ?? width });
    $("stage").getBoundingClientRect = () => ({ width: widths.shift() ?? width });
  }
  const timers = [];
  const win = { __fence: { attachSatellite() {} } };
  const run = new Function("$", "LANG", "window", "setTimeout",
    `${TABLE}\n${ESC}\n${fn("tr")}\n${fn("renderFlatPlan")}\n${fn("showFence")}\n${fn("build3D")}
     function sceneWebglAvailable(){ return true; }
     function sceneFlatPlanSVG(){ return '<svg data-flat></svg>'; }
     return showFence;`)($, lang, win, (f) => timers.push(f));
  return { els, win, timers, showFence: run };
}

test("no three.js: the flat plan is drawn and nothing is thrown", () => {
  const { els, win, showFence } = stage();
  assert.doesNotThrow(() => showFence(RUNS));
  assert.match(els.stage.innerHTML, /<svg data-flat>/);
  assert.match(els.stage.innerHTML, /here is the plan/);
  assert.equal(win.__fence, null, "a half-built scene is not reached by the map attach");
});

test("a stage that had no width yet retries through the same guard", () => {
  const { els, timers, showFence } = stage("en", { widths: [0, 0] });
  showFence(RUNS);
  assert.equal(els.stage.innerHTML, "", "nothing drawn before the stage has a width");
  assert.equal(timers.length, 1);
  assert.doesNotThrow(() => timers.shift()());
  assert.match(els.stage.innerHTML, /<svg data-flat>/);
});

test("the flat plan's note is in the reader's language", () => {
  const L = new Function(TABLE + "; return L;")();
  for (const lang of ["en", "es", "fr"]) {
    assert.ok(L[lang].flatPlanNote, lang);
    const { els, showFence } = stage(lang);
    showFence(RUNS);
    assert.ok(els.stage.innerHTML.includes(L[lang].flatPlanNote.replace(/&/g, "&amp;")), lang);
  }
});

test("the panels under the picture are drawn after a picture that fails", async () => {
  const drawn = [];
  const els = {};
  const $ = (id) => (els[id] ??= { style: {}, innerHTML: "", textContent: "", clientWidth: 360,
    getBoundingClientRect: () => ({ width: 360 }), insertBefore() {}, querySelectorAll: () => [] });
  const load = new Function("$", "LANG", "window", "fetch", "drawn",
    `${TABLE}\n${ESC}\n${fn("tr")}\n${fn("renderFlatPlan")}\n${fn("showFence")}\n${fn("build3D")}
     const token='t', API='';
     let quote;
     function applyStaticText(){}
     function sceneWebglAvailable(){ return true; }
     function sceneFlatPlanSVG(){ return '<svg data-flat></svg>'; }
     function render(){ showFence(quote.runs); }
     function renderCancelAsk(){ drawn.push('cancel'); }
     function renderDecline(){ drawn.push('decline'); }
     function renderChangeOrders(){ drawn.push('changeOrders'); }
     function renderProgress(){ drawn.push('progress'); }
     function renderCalendarAdd(){ drawn.push('calendar'); }
     function renderTrust(){ drawn.push('trust'); }
     function renderAgreement(){ drawn.push('agreement'); }
     function renderOptions(){ drawn.push('options'); }
     ${fn("load")}
     return load;`)($, "en", {}, async () => ({ ok: true, status: 200, json: async () => ({ runs: RUNS }) }), drawn);
  await load();
  assert.deepEqual(drawn, ["cancel", "decline", "changeOrders", "progress", "calendar", "trust", "agreement", "options"]);
  assert.match(els.stage.innerHTML, /<svg data-flat>/);
});

test("the page never calls build3D outside the guard", () => {
  // Calls only: "build3D()" with nothing inside is a comment naming it.
  const calls = [...PAGE.matchAll(/build3D\((?!\))/g)].map((m) => m.index);
  const guard = PAGE.indexOf("function showFence(");
  const guardEnd = guard + fn("showFence").length;
  const own = PAGE.indexOf("function build3D(");
  for (const at of calls)
    assert.ok((at > guard && at < guardEnd) || at === own + "function ".length,
      "unguarded build3D( at " + PAGE.slice(at - 40, at + 20));
  assert.match(fn("render"), /showFence\(q\.runs\)/);
});
