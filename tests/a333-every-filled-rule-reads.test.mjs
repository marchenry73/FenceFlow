// a333 -- every CSS rule that paints its own text on its own fill reads (WCAG AA).
//
// WHY. Cycles 4-10 (a325-a331) fixed white-on-orange and orange/teal/red words
// page by page, one test file per page. Each of those pins a decision. None of
// them stops the NEXT rule like `.chip{background:var(--orange);color:#fff}`
// (3.1:1) from shipping on any page. This one does: it walks every <style>
// block of every website/*.html page (and website/**/*.css), resolves each
// page's own custom properties for light and, where the page has one, dark
// mode, and measures every rule that sets BOTH a solid background and a text
// colour. That pair is what the rule's own text sits on, so the measurement
// can't be fooled by inheritance.
//
// SCOPE, deliberately narrow so it never cries wolf:
//   - only rules setting both `background(-color)` and `color`;
//   - only values that resolve to one solid colour (hex / white / black /
//     rgb() / rgba() with alpha 1). Gradients, images, translucent fills,
//     `transparent`, `inherit`, `currentColor` are skipped;
//   - `@media print` is skipped (browsers drop backgrounds when printing);
//   - `:disabled` / `[disabled]` / `[aria-disabled]` rules are skipped (WCAG
//     1.4.3 exempts inactive controls);
//   - large text (>= 24px, or >= 18.66px bold, set in the same rule) needs 3:1.
// Known exceptions live in ALLOW with a reason each, and the test fails if an
// ALLOW entry stops matching, so the list can only shrink.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve, relative, sep } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = resolve(ROOT, "website");

// ---------- colour maths ----------
const NAMED = { white: "#FFFFFF", black: "#000000" };
function toHex(v) {
  if (!v) return null;
  v = v.trim().replace(/\s*!important$/i, "");
  const low = v.toLowerCase();
  if (NAMED[low]) return NAMED[low];
  let m = v.match(/^#([0-9a-f]{3})$/i);
  if (m) return "#" + m[1].split("").map((c) => c + c).join("").toUpperCase();
  m = v.match(/^#([0-9a-f]{6})$/i);
  if (m) return "#" + m[1].toUpperCase();
  m = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[,/]\s*([\d.]+%?))?\s*\)$/i);
  if (m) {
    if (m[4] !== undefined) {
      const a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      if (a < 1) return null;
    }
    return "#" + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  return null;
}
const lum = (hex) => {
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

// ---------- CSS walking ----------
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

// Yields { selector, body, media[] } for every style rule, recursing into @media / @supports.
function* rules(css, media = []) {
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf("{", i);
    if (open < 0) return;
    const prelude = css.slice(i, open).trim();
    // find the matching close brace
    let depth = 1, j = open + 1;
    while (j < css.length && depth) { if (css[j] === "{") depth++; else if (css[j] === "}") depth--; j++; }
    const inner = css.slice(open + 1, j - 1);
    if (prelude.startsWith("@media") || prelude.startsWith("@supports")) {
      yield* rules(inner, [...media, prelude]);
    } else if (!prelude.startsWith("@")) {
      yield { selector: prelude.replace(/^[;\s]+/, ""), body: inner, media };
    }
    i = j;
  }
}

function decls(body) {
  const out = {};
  for (const part of body.split(";")) {
    const k = part.indexOf(":");
    if (k < 0) continue;
    const prop = part.slice(0, k).trim().toLowerCase();
    if (!prop) continue;
    out[prop] = part.slice(k + 1).trim();
  }
  return out;
}

const isPrint = (media) => media.some((m) => /\bprint\b/.test(m));
const inDarkMedia = (media) => media.some((m) => /prefers-color-scheme:\s*dark/.test(m));
const inLightMedia = (media) => media.some((m) => /prefers-color-scheme:\s*light/.test(m));
const darkSel = (s) => /\[data-theme=["']?dark/.test(s);
const lightOnlySel = (s) => /(^|[^(])\[data-theme=["']?light/.test(s) && !/:not\(\[data-theme=["']?light/.test(s);

// Which themes a rule applies in.
function themesOf(selector, media) {
  if (inDarkMedia(media) || darkSel(selector)) return ["dark"];
  if (inLightMedia(media) || lightOnlySel(selector)) return ["light"];
  return ["light", "dark"];
}

// Is this rule a variable-defining root block?
const isRootSel = (s) => s.split(",").every((p) => /^\s*(:root|html)(\[[^\]]+\]|:not\([^)]*\))*\s*$/.test(p));

function pageVars(css) {
  const light = {}, darkOnly = {};
  let hasDark = false;
  for (const r of rules(css)) {
    if (isPrint(r.media) || !isRootSel(r.selector)) continue;
    const d = decls(r.body);
    const custom = Object.entries(d).filter(([k]) => k.startsWith("--"));
    if (!custom.length) continue;
    const themes = themesOf(r.selector, r.media);
    for (const [k, v] of custom) {
      if (themes.length === 2 || themes[0] === "light") light[k] = v;
      if (themes.length === 1 && themes[0] === "dark") { darkOnly[k] = v; hasDark = true; }
    }
  }
  return { light, dark: { ...light, ...darkOnly }, hasDark };
}

function resolveVal(v, vars, depth = 0) {
  if (v == null || depth > 10) return null;
  v = v.replace(/\s*!important$/i, "").trim();
  const m = v.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/);
  if (m) return vars[m[1]] != null ? resolveVal(vars[m[1]], vars, depth + 1) : resolveVal(m[2], vars, depth + 1);
  return v;
}

function bgOf(d) {
  const v = d["background-color"] ?? d["background"];
  return v;
}

const isInactive = (s) => /:disabled|\[disabled\]|\[aria-disabled/.test(s);

function largeText(d) {
  // `font-size: 24px`, or the size inside the shorthand `font: 700 24px/1 ...`.
  const short = (d.font || "").match(/^(?:(bold|[1-9]00)\s+)?([\d.]+)(px|rem|em)\b/);
  const fs = (d["font-size"] || "").match(/^([\d.]+)(px|rem|em)$/) || (short && [null, short[2], short[3]]);
  if (!fs) return false;
  const px = parseFloat(fs[1]) * (fs[2] === "px" ? 1 : 16);
  const weight = (d["font-weight"] || (short && short[1]) || "").trim();
  const bold = /^(bold|[6-9]00)$/.test(weight);
  return px >= 24 || (px >= 18.66 && bold);
}

function sources() {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = resolve(dir, name);
      if (statSync(p).isDirectory()) { if (name !== "node_modules") walk(p); continue; }
      const rel = relative(SITE, p).split(sep).join("/");
      if (name.endsWith(".html")) {
        // Scripts first: quote.html's JS builds a "<style>" string, and reading
        // that JS as CSS let its braces swallow everything after it.
        const html = readFileSync(p, "utf8").replace(/<script\b[\s\S]*?<\/script>/gi, "");
        const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
        if (css.trim()) out.push({ file: rel, css: stripComments(css) });
      } else if (name.endsWith(".css")) {
        out.push({ file: rel, css: stripComments(readFileSync(p, "utf8")) });
      }
    }
  };
  walk(SITE);
  return out;
}

export function scan(srcs = sources()) {
  const findings = [];
  let measured = 0;
  for (const { file, css } of srcs) {
    const V = pageVars(css);
    for (const r of rules(css)) {
      if (isPrint(r.media) || isInactive(r.selector) || isRootSel(r.selector)) continue;
      const d = decls(r.body);
      if (bgOf(d) == null || d.color == null) continue;
      for (const theme of themesOf(r.selector, r.media)) {
        if (theme === "dark" && !V.hasDark && !inDarkMedia(r.media) && !darkSel(r.selector)) continue;
        const vars = V[theme];
        const bg = toHex(resolveVal(bgOf(d), vars));
        const fg = toHex(resolveVal(d.color, vars));
        if (!bg || !fg) continue;
        measured++;
        const ratio = contrast(fg, bg);
        const need = largeText(d) ? 3 : 4.5;
        if (ratio < need) findings.push({ file, selector: r.selector.replace(/\s+/g, " "), theme, fg, bg, ratio: Math.round(ratio * 100) / 100 });
      }
    }
  }
  return { findings, measured };
}

// key: `${file} | ${selector} | ${theme}` -> reason. Fix the rule, then delete its line.
// LOGO entries are permanent (WCAG 1.4.3 exempts logotypes). KNOWN entries are
// real defects found when this test was written (2026-12-11, cycle 12); each is
// a NIGHT_SHIFT.md backlog item. Fix one, delete its lines, and the second test
// below makes sure nobody forgets.
const LOGO = "logo mark (the FF letters on the brand tile): WCAG exempts logotypes";
const KNOWN = "known defect, NIGHT_SHIFT.md backlog (cycle 12): fix with the page's CTA/danger tokens";
const ALLOW = {
  "dashboard.html | .side-mark | light": LOGO,
  "dashboard.html | .side-mark | dark": LOGO,
  "dashboard.html | .auth-badge | light": LOGO,
  "dashboard.html | .auth-badge | dark": LOGO,
  // The Email tab's unread count: white on --orange.
  "dashboard.html | .tab .mail-badge | light": KNOWN,
  "dashboard.html | .tab .mail-badge | dark": KNOWN,
  "dashboard.html | .tab .mail-badge,.pill.mail-badge | light": KNOWN,
  "dashboard.html | .tab .mail-badge,.pill.mail-badge | dark": KNOWN,
  // The bell's count: white on --bad, fine in light (#8C1114), 2.3:1 on dark's coral #FF8A80.
  "dashboard.html | .bell-count | dark": KNOWN,
  // Internal admin page: white on #FF5A1F; the page has no --cta token yet.
  "admin.html | button.primary | light": KNOWN,
  "admin.html | button.primary | dark": KNOWN,
  // 3D studio toolbar: raw hex, white on #FF5A1F and on #0E8C7B.
  "fence3d.html | button.active, button.primary | light": KNOWN,
  "fence3d.html | button.teal | light": KNOWN,
};

const keyOf = (f) => `${f.file} | ${f.selector} | ${f.theme}`;

test("every rule that sets its own fill and text colour clears AA in every theme the page has", () => {
  const { findings, measured } = scan();
  assert.ok(measured > 100, `measured ${measured} pairs; the walker must actually reach the pages`);
  const fresh = findings.filter((f) => !(keyOf(f) in ALLOW));
  assert.deepEqual(fresh.map((f) => `${keyOf(f)}: ${f.fg} on ${f.bg} = ${f.ratio}:1`), []);
});

test("every ALLOW entry still matches a real finding (the list can only shrink)", () => {
  const live = new Set(scan().findings.map(keyOf));
  assert.deepEqual(Object.keys(ALLOW).filter((k) => !live.has(k)), []);
});

test("the walker resolves themes, fallbacks and large text the way the tests above assume", () => {
  const css = `:root{--a:#FF5A1F;--b:#FFF}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){--a:#FF7A45;--b:#0B111C}}
:root[data-theme="dark"]{--a:#FF7A45;--b:#0B111C}`;
  const V = pageVars(stripComments(css));
  assert.equal(V.hasDark, true);
  assert.equal(toHex(resolveVal("var(--a)", V.light)), "#FF5A1F");
  assert.equal(toHex(resolveVal("var(--b)", V.dark)), "#0B111C");
  assert.equal(toHex(resolveVal("var(--nope, #fff)", V.light)), "#FFFFFF");
  assert.equal(toHex("rgba(0,0,0,.5)"), null, "translucent fills are skipped");
  assert.equal(toHex("linear-gradient(#000,#fff)"), null, "gradients are skipped");
  assert.deepEqual(themesOf(':root[data-theme="dark"] .x', []), ["dark"]);
  assert.deepEqual(themesOf(".x", ["@media (prefers-color-scheme: dark)"]), ["dark"]);
  assert.deepEqual(themesOf(':root:not([data-theme="light"]) .x', []), ["light", "dark"]);
  assert.deepEqual(themesOf(".x", ["@media (max-width:639px)"]), ["light", "dark"]);
  assert.equal(largeText({ "font-size": "24px" }), true);
  assert.equal(largeText({ "font-size": "19px", "font-weight": "700" }), true);
  assert.equal(largeText({ "font-size": "19px" }), false);
  assert.equal(largeText({ font: "700 19px/1 var(--font-display)" }), true, "shorthand size and weight");
  assert.equal(largeText({ font: "700 14px/30px var(--font-display)" }), false);
});

test("every page's collected CSS has balanced braces (nothing read as CSS that isn't)", () => {
  for (const { file, css } of sources()) {
    assert.equal((css.match(/{/g) || []).length, (css.match(/}/g) || []).length, file);
  }
});

test("CANARY: a white-on-orange chip planted in the real office and quote stylesheets goes red, in both themes", () => {
  const plant = "\n.zz-planted{background:var(--orange);color:#fff}\n";
  const real = sources().filter((s) => s.file === "dashboard.html" || s.file === "quote.html");
  assert.equal(real.length, 2, "both pages found");
  const hits = scan(real.map((s) => ({ ...s, css: s.css + plant }))).findings
    .filter((f) => f.selector === ".zz-planted").map((f) => `${f.file}:${f.theme}`).sort();
  assert.deepEqual(hits, ["dashboard.html:dark", "dashboard.html:light", "quote.html:light"]);
});

test("CANARY: white on the brand orange is caught, and the fixed pairs pass", () => {
  assert.ok(contrast("#FFFFFF", "#FF5A1F") < 4.5, "white on #FF5A1F");
  assert.ok(contrast("#FFFFFF", "#C43B08") >= 4.5, "white on --cta");
  assert.ok(contrast("#0B111C", "#FF7A45") >= 4.5, "navy on dark --cta");
  const css = stripComments(`:root{--orange:#FF5A1F}.chip{background:var(--orange);color:#fff}`);
  const V = pageVars(css);
  const r = [...rules(css)].find((x) => x.selector === ".chip");
  const d = decls(r.body);
  assert.ok(contrast(toHex(resolveVal(d.color, V.light)), toHex(resolveVal(bgOf(d), V.light))) < 4.5);
});
