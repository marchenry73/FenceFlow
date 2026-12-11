// a275 -- THE DRAWN SIGNATURE IS SAVED AT THE SCREEN'S SHARPNESS.
//
//   node --test tests/a275-quote-signature-is-sharp-on-dense-screens.test.mjs
//
// WHY THIS EXISTS. quote.html's signature pad had a fixed 600x240 buffer. On
// a 390px phone at 3x the pad is about 984 device pixels wide, so the PNG a
// customer signed with (and that lands in their downloaded copy) was a 600px
// image blown up: soft, blurry strokes on the one mark that is a legal record.
// The buffer now follows devicePixelRatio, capped at 2x (1200x480), while the
// drawing space stays 600x240 so strokes, line width, pointer mapping and the
// CSS aspect-ratio (a258) don't move. quote-view refuses a PNG over 300 KB,
// so a dense scribble that would get near that is sent as the 600x240 copy.
//
// WHAT IT CHECKS. The real signature code from quote.html, run in a VM with a
// stub canvas: the buffer size at each pixel ratio, that the context is
// scaled to match, that blank() covers the whole buffer, that a pointer on a
// phone-sized box lands in the drawing space at every scale, and the
// size fallback in signatureCanvasDataUrl().
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/quote.html"), "utf8");
const START = "/* ================== drawn signature";
const END = "let lastDrawnSignatureDataUrl";
const section = html.slice(html.indexOf(START), html.indexOf(END));

function makeCanvas(w, h, dataUrlFor) {
  const calls = [];
  const listeners = {};
  const ctx = {
    calls,
    setTransform: (...a) => calls.push(["setTransform", ...a]),
    fillRect: (...a) => calls.push(["fillRect", ...a]),
    beginPath: () => {},
    moveTo: (...a) => calls.push(["moveTo", ...a]),
    lineTo: (...a) => calls.push(["lineTo", ...a]),
    stroke: () => {},
    drawImage: (...a) => calls.push(["drawImage", ...a]),
  };
  const attrs = { width: String(w), height: String(h) };
  const canvas = {
    width: w, height: h, ctx, listeners,
    getAttribute: (k) => attrs[k] ?? null,
    getContext: () => ctx,
    addEventListener: (ev, fn) => { listeners[ev] = fn; },
    setPointerCapture: () => {},
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 328, height: 131.2 }),
    toDataURL: () => dataUrlFor(canvas),
  };
  return canvas;
}

function load({ dpr, dataUrlFor = () => "data:image/png;base64,AAAA" }) {
  assert.ok(section.length > 500, "signature section not found in quote.html");
  const [, w, h] = html.match(/<canvas id="sigCanvas" width="(\d+)" height="(\d+)"/);
  const canvas = makeCanvas(Number(w), Number(h), dataUrlFor);
  const created = [];
  const el = () => ({ style: {}, setAttribute() {}, addEventListener() {} });
  const els = { sigCanvas: canvas };
  const ctx = vm.createContext({
    window: { devicePixelRatio: dpr },
    document: {
      createElement: (tag) => {
        assert.equal(tag, "canvas");
        const c = makeCanvas(0, 0, (self) => `data:image/png;base64,small-${self.width}x${self.height}`);
        created.push(c);
        return c;
      },
    },
    $: (id) => els[id] || (els[id] = el()),
  });
  vm.runInContext(section + "\n;globalThis.__sig={signatureCanvasDataUrl,signatureBufferScale,SIG_W,SIG_H};", ctx);
  return { canvas, created, api: ctx.__sig };
}

test("the buffer follows the screen's pixel ratio, capped at 2x", () => {
  const cases = [
    [undefined, 1], [0, 1], [NaN, 1], [-2, 1], [1, 1],
    [1.25, 2], [1.5, 2], [2, 2], [2.75, 2], [3, 2], [4, 2],
  ];
  for (const [dpr, k] of cases) {
    const { canvas } = load({ dpr });
    assert.equal(canvas.width, 600 * k, `dpr ${dpr}: width`);
    assert.equal(canvas.height, 240 * k, `dpr ${dpr}: height`);
    assert.equal(canvas.width / canvas.height, 600 / 240, `dpr ${dpr}: shape must not change (a258)`);
  }
});

test("the context is scaled to the buffer and blank() paints all of it white", () => {
  for (const dpr of [1, 3]) {
    const { canvas } = load({ dpr });
    const k = canvas.width / 600;
    const calls = canvas.ctx.calls;
    const t = calls.find((c) => c[0] === "setTransform");
    assert.deepEqual(t, ["setTransform", k, 0, 0, k, 0, 0]);
    const fill = calls.find((c) => c[0] === "fillRect");
    assert.ok(calls.indexOf(t) < calls.indexOf(fill), "the transform must be set before the first fill");
    // In drawing-space units, which the transform carries to the full buffer.
    assert.deepEqual(fill, ["fillRect", 0, 0, 600, 240]);
  }
});

test("a pointer on a phone-sized pad lands in the drawing space at every scale", () => {
  for (const dpr of [1, 2, 3]) {
    const { canvas } = load({ dpr });
    const pe = (x, y) => ({ clientX: x, clientY: y, pointerId: 1, preventDefault() {} });
    // The box is 328 x 131.2 CSS px at (10,20): its far corner must be (600,240).
    canvas.listeners.pointerdown(pe(10, 20));
    canvas.listeners.pointermove(pe(10 + 328, 20 + 131.2));
    const mv = canvas.ctx.calls.find((c) => c[0] === "moveTo");
    const ln = canvas.ctx.calls.find((c) => c[0] === "lineTo");
    assert.deepEqual(mv.slice(1), [0, 0], `dpr ${dpr}`);
    assert.ok(Math.abs(ln[1] - 600) < 1e-9 && Math.abs(ln[2] - 240) < 1e-9,
      `dpr ${dpr}: far corner mapped to ${ln[1]},${ln[2]}, not 600,240 -- ` +
      "point() must map into the 600x240 drawing space, not the scaled buffer");
  }
});

test("a normal signature is sent at full sharpness", () => {
  const { canvas, created, api } = load({ dpr: 3, dataUrlFor: () => "data:image/png;base64," + "A".repeat(40000) });
  assert.equal(canvas.width, 1200);
  assert.equal(api.signatureCanvasDataUrl().length, 22 + 40000);
  assert.equal(created.length, 0, "no downscaled copy for an ordinary signature");
});

test("a signature heading for quote-view's 300 KB cap is sent as the 600x240 copy", () => {
  const huge = "data:image/png;base64," + "A".repeat(300000); // ~220 KB decoded
  const { created, api } = load({ dpr: 2, dataUrlFor: () => huge });
  assert.equal(api.signatureCanvasDataUrl(), "data:image/png;base64,small-600x240");
  assert.equal(created.length, 1);
  const draw = created[0].ctx.calls.find((c) => c[0] === "drawImage");
  assert.deepEqual(draw.slice(2), [0, 0, 600, 240]);
  // And the threshold sits well under the server's cap.
  const maxChars = vm.runInNewContext(section.match(/const SIG_SEND_MAX_CHARS=([^;]+);/)[1], { Math });
  assert.ok(maxChars * 3 / 4 < 300 * 1024 * 0.75, "the fallback must start well before quote-view's 300 KB");
});

test("at 1x there is nothing smaller to fall back to, so the PNG goes as it is", () => {
  const huge = "data:image/png;base64," + "A".repeat(300000);
  const { created, api } = load({ dpr: 1, dataUrlFor: () => huge });
  assert.equal(api.signatureCanvasDataUrl(), huge);
  assert.equal(created.length, 0);
});

test("the checker goes red on the old fixed buffer", () => {
  // The old code never touched canvas.width, so at 3x it stayed 600 wide.
  const old = section.replace(/canvas\.width=SIG_W\*scale; canvas\.height=SIG_H\*scale;/, "");
  assert.notEqual(old, section, "the buffer sizing line moved; update this control");
  const canvas = makeCanvas(600, 240, () => "");
  const ctx = vm.createContext({
    window: { devicePixelRatio: 3 }, document: {},
    $: (id) => (id === "sigCanvas" ? canvas : { style: {}, setAttribute() {}, addEventListener() {} }),
  });
  vm.runInContext(old, ctx);
  assert.equal(canvas.width, 600, "control: without the sizing line the buffer is the soft 600px one");
});
