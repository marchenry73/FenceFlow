// a406: the contractor's logo on the homeowner's quote sits on a white tile.
//
// Run with:  node --test tests/a406-quote-logo-on-a-white-tile.test.mjs
//
// quote.html's header is always the navy ink gradient. Most contractor logos
// are dark ink on a transparent PNG, so on that header they all but vanished
// (#0B1220 ink on #16213A is about 1.2:1). The office already shows the logo
// on a white --logo-tile (Settings preview, white in dark mode too), and the
// downloaded copy is a white page, so the quote now does the same: one token,
// one #coLogo rule, the logo's own 56px / 220px size kept (content-box).
// Nothing touches the network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const PAGE = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");
const OFFICE = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const css = PAGE.slice(PAGE.indexOf("<style>"), PAGE.indexOf("</style>"))
  .replace(/\/\*[\s\S]*?\*\//g, "");

function lum(hex) {
  const n = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(n.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const token = (src, name) => {
  const m = src.match(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`));
  assert.ok(m, `${name} is not defined`);
  return m[1];
};

test("quote.html defines --logo-tile, the same white the office uses", () => {
  const tile = token(css, "--logo-tile");
  assert.equal(tile.toLowerCase(), token(OFFICE, "--logo-tile").toLowerCase(),
    "the quote's logo tile should match the office's Settings preview");
  assert.equal(tile.toLowerCase(), "#ffffff");
});

test("#coLogo sits on the tile, padded and rounded, without shrinking the logo", () => {
  const m = css.match(/#coLogo\s*\{([^}]*)\}/);
  assert.ok(m, "no #coLogo rule in the stylesheet");
  const rule = m[1];
  assert.match(rule, /background:\s*var\(--logo-tile\)/, "the tile must come from the token");
  assert.match(rule, /padding:\s*\d/, "a logo flush to the tile's edge looks clipped");
  assert.match(rule, /border-radius:\s*10px/, "radius should be from the 6/10/14 set");
  assert.match(rule, /box-sizing:\s*content-box/,
    "under the page's border-box reset the padding would eat into the 56px max-height");
  assert.ok(!/#[0-9A-Fa-f]{3,6}/.test(rule), "no raw colour in the rule");
});

test("the tile stands off the navy header and keeps a dark logo readable", () => {
  const tile = token(css, "--logo-tile");
  const ink = token(css, "--ink"), ink2 = token(css, "--ink-2");
  // The header is the dark gradient in every theme: that is why the tile exists.
  assert.match(css, /header\{background:linear-gradient\(170deg,var\(--ink-2\),var\(--ink\)\)/);
  for (const bg of [ink, ink2]) {
    assert.ok(ratio(tile, bg) >= 3, `the tile is only ${ratio(tile, bg).toFixed(1)}:1 off ${bg}`);
  }
  // A typical dark-ink logo: invisible on the header, plain on the tile.
  assert.ok(ratio("#0B1220", ink2) < 1.5);
  assert.ok(ratio("#0B1220", tile) >= 4.5);
});

test("the logo tag itself is unchanged: hidden first, max sizes, no fixed height", () => {
  const at = PAGE.indexOf('id="coLogo"');
  const tag = PAGE.slice(PAGE.lastIndexOf("<img", at), PAGE.indexOf(">", at));
  assert.match(tag, /display:none/);
  assert.match(tag, /max-height:56px/);
  assert.match(tag, /max-width:220px/);
  assert.ok(!/background/.test(tag), "the tile belongs in the stylesheet rule, not inline");
  // Shown once loaded, so the padded tile never sits empty while a slow phone
  // fetches the image; a failed load still hides it.
  const at2 = PAGE.indexOf("const logoEl=$('coLogo')");
  const render = PAGE.slice(at2, PAGE.indexOf("$('quoteTitle')", at2));
  assert.match(render, /logoEl\.onload=\(\)=>\{ logoEl\.style\.display='block'; \}/);
  assert.match(render, /logoEl\.onerror=\(\)=>\{ logoEl\.style\.display='none'; \}/);
  assert.ok(render.indexOf("onload") < render.indexOf("logoEl.src=url"),
    "onload must be set before src, or a cached image can load first");
  assert.ok(!/logoEl\.src=url;\s*logoEl\.style\.display='block'/.test(render),
    "showing the logo before it loads flashes an empty white chip");
  // 220px logo + 16px padding fits a 360px phone's header (360 - 2 * 22px padding).
  assert.ok(220 + 16 <= 360 - 44);
});
