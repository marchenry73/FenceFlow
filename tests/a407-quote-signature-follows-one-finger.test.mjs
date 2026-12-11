// a407: the homeowner's signature pad follows one finger.
//
// Run with:  node --test tests/a407-quote-signature-follows-one-finger.test.mjs
//
// quote.html's pad already had touch-action:none, so the page never scrolled
// under the pen. But every pointerdown restarted the stroke from wherever it
// landed, and every pointermove drew, whatever pointer it came from. A second
// finger or a palm resting on the pad while signing made `last` jump between
// touches and drew streaks across the signature (a legal record). The pad now
// follows the pointer that started the stroke and ignores the rest until it
// lifts; a new PRIMARY pointer always restarts, so a lost pointerup can't lock
// it. The canvas also blocks iOS's long-press callout and text selection.
//
// The real signature code runs in a VM with a stub canvas (as in a275).
// Nothing touches the network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");
const START = "/* ================== drawn signature";
const END = "let lastDrawnSignatureDataUrl";

function load(src = html) {
  const section = src.slice(src.indexOf(START), src.indexOf(END));
  assert.ok(section.length > 500, "signature section not found in quote.html");
  const calls = [];
  const listeners = {};
  const ctx2d = {
    setTransform() {}, fillRect: () => calls.push(["fill"]), beginPath() {}, stroke() {},
    moveTo: (x, y) => calls.push(["moveTo", x, y]),
    lineTo: (x, y) => calls.push(["lineTo", x, y]),
  };
  // A 600x240 CSS box at (0,0), so client coordinates are drawing coordinates.
  const canvas = {
    width: 600, height: 240,
    getAttribute: (k) => ({ width: "600", height: "240" })[k] ?? null,
    getContext: () => ctx2d,
    addEventListener: (ev, fn) => { listeners[ev] = fn; },
    setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 240 }),
  };
  const els = { sigCanvas: canvas };
  const ctx = vm.createContext({
    window: { devicePixelRatio: 1 }, document: {},
    $: (id) => els[id] || (els[id] = { style: {}, setAttribute() {}, addEventListener() {} }),
  });
  vm.runInContext(section + "\n;globalThis.__ink=()=>sigHasInk;", ctx);
  const fire = (type, id, x, y, isPrimary = id === 1) =>
    listeners[type]({ pointerId: id, isPrimary, clientX: x, clientY: y, preventDefault() {} });
  const segments = () => {
    const out = [];
    for (let i = 0; i < calls.length; i++) {
      if (calls[i][0] === "moveTo") out.push([calls[i].slice(1), calls[i + 1].slice(1)]);
    }
    return out;
  };
  return { fire, segments, listeners, ink: ctx.__ink };
}

test("a second finger landing mid-stroke neither moves nor draws", () => {
  const { fire, segments } = load();
  fire("pointerdown", 1, 100, 100);
  fire("pointermove", 1, 110, 100);
  fire("pointerdown", 2, 500, 200, false); // palm / second finger
  fire("pointermove", 2, 510, 210, false);
  fire("pointermove", 1, 120, 100);
  assert.deepEqual(segments(), [
    [[100, 100], [110, 100]],
    [[110, 100], [120, 100]],
  ], "only the first finger's path should be drawn, with no streak to the palm");
});

test("the palm lifting doesn't end the signer's stroke", () => {
  const { fire, segments } = load();
  fire("pointerdown", 1, 100, 100);
  fire("pointerdown", 2, 500, 200, false);
  fire("pointerup", 2, 500, 200, false);
  fire("pointerleave", 2, 500, 200, false);
  fire("lostpointercapture", 2, 500, 200, false);
  fire("pointermove", 1, 130, 100);
  assert.deepEqual(segments(), [[[100, 100], [130, 100]]]);
});

test("after the finger lifts, a fresh stroke starts where the next touch lands", () => {
  const { fire, segments, ink } = load();
  assert.equal(ink(), false);
  fire("pointerdown", 1, 100, 100);
  fire("pointermove", 1, 140, 100);
  fire("pointerup", 1, 140, 100);
  fire("lostpointercapture", 1, 140, 100); // fires after pointerup; must be harmless
  fire("pointermove", 1, 300, 100);        // hover after lifting: no ink
  fire("pointerdown", 3, 200, 50);
  fire("pointermove", 3, 210, 60);
  assert.deepEqual(segments(), [
    [[100, 100], [140, 100]],
    [[200, 50], [210, 60]],
  ]);
  assert.equal(ink(), true);
});

test("a lost pointerup can't lock the pad: the next primary touch restarts", () => {
  const { fire, segments } = load();
  fire("pointerdown", 1, 100, 100);
  // pointerup for id 1 never arrives (browser quirk). The next touch is primary.
  fire("pointerdown", 4, 300, 150, true);
  fire("pointermove", 4, 320, 150, true);
  fire("pointermove", 1, 105, 100);  // the stale pointer no longer draws
  assert.deepEqual(segments(), [[[300, 150], [320, 150]]]);
});

test("the old code drew the streak, so the checker is not vacuous", () => {
  const section = html.slice(html.indexOf(START), html.indexOf(END));
  const old = section
    .replace("if(drawing && !e.isPrimary) return;", "")
    .replace("if(!drawing || e.pointerId!==pen) return;", "if(!drawing) return;");
  assert.notEqual(old, section, "the guards moved; update this control");
  const { fire, segments } = load(html.replace(section, old));
  fire("pointerdown", 1, 100, 100);
  fire("pointerdown", 2, 500, 200, false);
  fire("pointermove", 1, 120, 100);
  assert.deepEqual(segments(), [[[500, 200], [120, 100]]], "control: a streak from the palm");
});

test("the pad blocks the iOS long-press callout and text selection", () => {
  const head = html.slice(0, html.indexOf("</style>"));
  const rule = head.match(/#sigCanvas\{([^}]*)\}/)[1].replace(/\s+/g, "");
  assert.match(rule, /touch-action:none/);
  assert.match(rule, /(^|;)user-select:none/);
  assert.match(rule, /-webkit-user-select:none/);
  assert.match(rule, /-webkit-touch-callout:none/);
});

test("lostpointercapture is wired to the same stop", () => {
  const { listeners } = load();
  assert.equal(listeners.lostpointercapture, listeners.pointerup);
  assert.equal(listeners.pointercancel, listeners.pointerup);
});
