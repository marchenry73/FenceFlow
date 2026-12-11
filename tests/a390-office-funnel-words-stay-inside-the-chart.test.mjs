// a390 -- the funnel chart's words stay inside the chart.
//
// WHY. funnelV drew its bars out to x=555 of a 560-wide chart, so the top
// step's count always started at x=565, past the edge, and a near-100% step's
// "x% of the step above" ran ~150 units further. The SVG is overflow:visible,
// so on a 360px phone the words spilled out of the Reports / business-report
// panel (found 11 Dec 2026, night shift cycle 70 audit). The bars now leave
// room on the right sized from the longest word line, in every language.
//
// This runs the real funnelV from dashboard.html with small stubs and measures
// each <text> it draws at ~6.6 units a character (12px).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const langs = {};
for (const code of ["en", "es", "fr"]) {
  langs[code] = (await import(new URL(`../website/js/i18n/${code}.mjs`, import.meta.url))).default;
}

function fnSource(src, name) {
  const start = src.indexOf(`\nfunction ${name}(`);
  assert.ok(start >= 0, `function ${name} not found`);
  const next = src.indexOf("\nfunction ", start + 10);
  return src.slice(start, next < 0 ? undefined : next);
}

/** Draw a funnel in one language; returns the SVG markup. */
function draw(code, steps, fmt = (v) => String(v)) {
  const out = {};
  const tr = (key, ...args) => {
    let i = 0;
    return (langs[code][key] || langs.en[key] || "").replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
  };
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const make = new Function("$", "tr", "esc", "noData", "SERIES",
    `${fnSource(html, "funnelV")}\nreturn funnelV;`);
  const funnelV = make(() => out, tr, esc, () => { out.innerHTML = "NODATA"; }, ["#123"]);
  funnelV("x", steps, fmt);
  return out.innerHTML;
}

/** Right edge of every left-anchored <text>, at 6.6 units a character. */
function rightEdges(svg) {
  const out = [];
  for (const m of svg.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)) {
    if (/text-anchor="(end|middle)"/.test(m[1])) continue;
    const x = Number(m[1].match(/\bx="([\d.]+)"/)[1]);
    const words = m[2].trim().replace(/&[a-z]+;/g, "&");
    out.push({ words, right: x + words.length * 6.6 });
  }
  return out;
}

const W = 560;
const CASES = {
  "top step's count": [{ label: "Leads", value: 120 }, { label: "Quoted", value: 60 }],
  "a 100% step's drop line": [{ label: "Leads", value: 40 }, { label: "Quoted", value: 40 }, { label: "Won", value: 39 }],
  "a huge count": [{ label: "Leads", value: 9876543 }, { label: "Quoted", value: 9876542 }],
};

for (const code of ["en", "es", "fr"]) {
  for (const [name, steps] of Object.entries(CASES)) {
    test(`${code}: ${name} stays inside the 560-wide chart`, () => {
      const svg = draw(code, steps);
      const edges = rightEdges(svg);
      assert.ok(edges.length >= steps.length, "drew the words");
      for (const e of edges) assert.ok(e.right <= W, `"${e.words}" ends at ${e.right.toFixed(0)} > ${W}`);
    });
  }
}

test("bars stay in proportion: the second bar is half the first", () => {
  const svg = draw("fr", CASES["top step's count"]);
  const widths = [...svg.matchAll(/<rect class="bar"[^>]*width="([\d.]+)"/g)].map((m) => Number(m[1]));
  assert.equal(widths.length, 2);
  assert.ok(Math.abs(widths[1] - widths[0] / 2) < 0.01, widths.join(","));
  assert.ok(widths[0] >= 170, `top bar still reads as a bar (${widths[0]})`);
});

test("fewer than two live steps still shows the empty message", () => {
  assert.equal(draw("en", [{ label: "Leads", value: 5 }, { label: "Won", value: 0 }]), "NODATA");
});

test("CANARY: the old fixed width (bars to x=555) would be caught", () => {
  const old = fnSource(html, "funnelV").replace(/const plotW=w-185-room;/, "const plotW=w-190;");
  assert.notEqual(old, fnSource(html, "funnelV"), "the plotW line moved; update the canary");
  const out = {};
  const make = new Function("$", "tr", "esc", "noData", "SERIES", `${old}\nreturn funnelV;`);
  make(() => out, (k, n) => `${n}% of the step above`, String, () => {}, ["#123"])("x", CASES["top step's count"], String);
  assert.ok(rightEdges(out.innerHTML).some((e) => e.right > W));
});
