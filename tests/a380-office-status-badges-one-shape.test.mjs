// a380 -- the office's status badges have ONE .pill base and one shape.
//
// WHY. dashboard.html defined `.pill{...}` twice: once beside the table rules
// (3px 9px, 20px corners, 11px) and again beside `.pill.ok` (2px 9px, 20px,
// 11px, border, nowrap). The second redeclared every property of the first,
// so the first was dead weight that an edit could "fix" with no effect. The
// owner's Phase 2 spec for status badges is 6px corners and 12px words (the
// 12px floor): the base and the five job-status tints now both use that.
// The words stay (colour is never the only signal), and the job statuses keep
// their currentColor dot.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
// Drop comments so a quoted rule in a comment can't count.
const live = css.replace(/\/\*[\s\S]*?\*\//g, "");

// A bare `.pill{` at the start of a selector (not `.rd-item .pill{`).
const BASE = /(?:^|[}\n])[ \t]*\.pill\{/g;

function depthAt(src, idx) {
  let d = 0;
  for (let i = 0; i < idx; i++) { if (src[i] === "{") d++; else if (src[i] === "}") d--; }
  return d;
}

test("there is exactly one bare .pill base rule, and it is top level", () => {
  const hits = [...live.matchAll(BASE)];
  assert.equal(hits.length, 1, "one `.pill{` rule");
  assert.equal(depthAt(live, hits[0].index + hits[0][0].length - 1), 0, "not inside an @media block");
});

test("the base badge is 6px corners and 12px words, with its border and weight", () => {
  const body = live.match(/(?:^|[}\n])[ \t]*\.pill\{([^}]*)\}/)[1];
  assert.match(body, /border-radius:6px/);
  assert.match(body, /font-size:12px/);
  assert.match(body, /font-weight:700/);
  assert.match(body, /border:1px solid transparent/);
  assert.match(body, /display:inline-block/);
});

test("the five job statuses share the same 6px / 12px shape and keep the dot", () => {
  const body = live.match(/\.pill\.DRAFT,\.pill\.SENT,\.pill\.ACCEPTED,\.pill\.COMPLETED,\.pill\.DECLINED\{([^}]*)\}/)[1];
  assert.match(body, /border-radius:6px/);
  assert.match(body, /font-size:12px/);
  assert.match(live, /\.pill\.DECLINED::before\{\s*content:"";[^}]*background:currentColor\}/);
});

test("no stylesheet .pill rule sets a font under 12px or the old lozenge on a state", () => {
  for (const m of live.matchAll(/([^{}]*\.pill[^{}]*)\{([^}]*)\}/g)) {
    const sel = m[1].trim(), body = m[2];
    if (/mail-badge/.test(sel)) continue; // a count bubble, not a status (a333)
    const fs = body.match(/font-size:([\d.]+)px/);
    if (fs) assert.ok(Number(fs[1]) >= 12, `${sel} font ${fs[1]}px`);
    if (/^\.pill(\.[A-Za-z]+)*$/.test(sel)) assert.doesNotMatch(body, /border-radius:20px/, sel);
  }
});

test("the per-state colours are untouched in light and both dark forms", () => {
  assert.match(css, /\n\s*\.pill\.SENT\{background:#FEF3DC;color:#8A4B00\}/);
  assert.match(css, /:root\[data-theme="dark"\] \.pill\.ACCEPTED\{background:#123029;color:#8FE7D0\}/);
  assert.match(css, /:root:not\(\[data-theme="light"\]\) \.pill\.DRAFT\{background:#232B36;color:#AEBBCC\}/);
  assert.match(live, /\.pill\.ok\{background:var\(--ok-bg\);color:var\(--ok-fg\);border-color:var\(--ok\)\}/);
});

test("on the Jobs phone card a badge may wrap, so es/fr status + stage fit 360px", () => {
  const i = live.indexOf("#jobRows .pill{white-space:normal}");
  assert.ok(i > 0, "rule present");
  const before = live.slice(0, i);
  const open = before.lastIndexOf("@media screen and (max-width:640px){");
  assert.ok(open > 0 && depthAt(live, i) === 1 && before.slice(open).includes("#jobRows tr{display:grid"),
    "inside the Jobs phone-card media block, not desktop");
});

test("CANARY: the planted old duplicate would be caught", () => {
  const planted = ".pill{display:inline-block;padding:3px 9px;border-radius:20px;font-size:11px;font-weight:700}\n" + live;
  assert.equal([...planted.matchAll(BASE)].length, 2);
});
