// a258 -- THE SIGNATURE PAD ON THE QUOTE PAGE SAVES THE SHAPE SHE DREW.
//
//   node --test tests/a258-quote-signature-pad-keeps-its-shape.test.mjs
//
// WHY THIS EXISTS. The drawn-signature canvas had a 600x200 buffer (3:1)
// shown in a box of width:100% by a fixed height:150px. At 390px, the width
// customers open the page at, that box is about 328x150 (2.2:1), so the buffer
// was stretched to fit it unevenly. point() rescales x and y separately, so
// the pen stayed under her finger and nothing looked wrong on screen. But the
// PNG that was uploaded and embedded in her copy came out about 1.4x wider
// than what she drew, with uprights thinner than crossbars. On a laptop the
// box ran to about 4.8:1 and squeezed the signature the other way.
//
// WHAT IT CHECKS. The CSS box takes its shape from the buffer (an
// aspect-ratio equal to width/height, with height:auto and no fixed height),
// and the mode buttons are honest toggle buttons rather than tabs that never
// say which one is selected.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/quote.html"), "utf8");
const head = html.slice(0, html.indexOf("</style>"));

function sigRule() {
  const m = head.match(/#sigCanvas\{([^}]*)\}/);
  assert.ok(m, "#sigCanvas rule not found in quote.html's stylesheet");
  return m[1].replace(/\s+/g, "");
}

test("the canvas buffer has a real width and height", () => {
  const m = html.match(/<canvas id="sigCanvas" width="(\d+)" height="(\d+)"/);
  assert.ok(m, "the sigCanvas element must declare its buffer size");
  assert.ok(Number(m[1]) > 0 && Number(m[2]) > 0);
});

test("the CSS box has the buffer's own aspect ratio", () => {
  const [, w, h] = html.match(/<canvas id="sigCanvas" width="(\d+)" height="(\d+)"/);
  const rule = sigRule();
  const ar = rule.match(/aspect-ratio:(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)/);
  assert.ok(ar, "#sigCanvas needs an aspect-ratio taken from its buffer");
  assert.equal(Number(ar[1]) / Number(ar[2]), Number(w) / Number(h),
    `aspect-ratio ${ar[1]}/${ar[2]} does not match the ${w}x${h} buffer`);
  assert.match(rule, /(^|;)height:auto(;|$)/, "height must be auto so the ratio governs it");
  assert.doesNotMatch(rule, /(^|;)height:\d/, "a fixed height brings the stretching back");
});

test("the type/draw choice is a pair of toggle buttons, not unlabelled tabs", () => {
  const row = html.slice(html.indexOf('id="signatureModeRow"'), html.indexOf('id="sigCanvasWrap"'));
  assert.ok(row.length > 0, "signature mode row not found");
  assert.doesNotMatch(row, /role="tab(list)?"/,
    "role=tab reports its state through aria-selected, which nothing sets");
  assert.match(row, /id="sigModeTypeBtn"[^>]*aria-pressed=/);
  assert.match(row, /id="sigModeDrawBtn"[^>]*aria-pressed=/);
});

test("the checker goes red on the shape it was written for", () => {
  const broken = "width:100%;height:150px;display:block".replace(/\s+/g, "");
  assert.doesNotMatch(broken, /aspect-ratio:/);
  assert.match(broken, /(^|;)height:\d/);
});
