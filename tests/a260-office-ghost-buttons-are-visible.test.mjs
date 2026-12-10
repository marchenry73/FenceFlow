// a260 -- THE OFFICE'S GHOST BUTTONS CAN BE SEEN, AND THE SETTINGS SAVE BAR
//         FITS THE PAGE IT SITS ON.
//
//   node --test tests/a260-office-ghost-buttons-are-visible.test.mjs
//
// WHY THIS EXISTS. Two layout defects in website/dashboard.html, both left
// behind when the 3 Dec 2026 restyle moved the office onto a white top bar:
//
// 1. `.btn-ghost` was `color:#fff` on a `#48566B` outline, a style for the
//    old graphite header. The restyle patched `header .btn-ghost` and nothing
//    else, so in the light theme every ghost button on a white surface was a
//    blank box: Settings' Discard, the email composer's Discard and Send
//    later, the run editor's Cancel, the catalog's Clear / Open all /
//    Download CSV / Change prices by %, and Alerts' All on / All off.
//    The base ghost now takes its colours from the page. The one dark
//    surface that holds ghosts, a sheet's title bar, opts back into white by
//    name.
//
// 2. The Settings "Unsaved changes" bar bleeds to the page edges with
//    negative margins. They were -26px down to 761px and -14px below that,
//    but .wrap's padding there is 18px. So the bar overflowed sideways on a
//    tablet and fell 4px short of each edge on a phone.
//
// WHAT IT CHECKS. It reads the page's <head> stylesheet into
// (media, selector, body) rules and checks the cascade, not the markup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");

function headCss(src) {
  const head = src.slice(0, src.indexOf("</head>"));
  const m = head.match(/<style>([\s\S]*?)<\/style>/);
  return m ? m[1] : "";
}

// Every style rule, with the at-rule preludes it sits inside joined by " & ".
function rules(css) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, (c) => " ".repeat(c.length));
  const out = [];
  const stack = [];
  let pre = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === ";") pre = i + 1;
    else if (ch === "{") {
      stack.push({ prelude: src.slice(pre, i).trim().replace(/\s+/g, " "), start: i + 1 });
      pre = i + 1;
    } else if (ch === "}") {
      const f = stack.pop();
      if (f && !f.prelude.startsWith("@")) {
        const media = stack.map((s) => s.prelude).filter((p) => p.startsWith("@")).join(" & ");
        for (const sel of f.prelude.split(",").map((s) => s.trim())) {
          out.push({ media, selector: sel, body: src.slice(f.start, i) });
        }
      }
      pre = i + 1;
    }
  }
  return out;
}

const all = rules(headCss(html));
const find = (selector, media = "") =>
  all.filter((r) => r.selector === selector && r.media === media);
const decl = (body, prop) => {
  const m = body.match(new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([^;]+)`));
  return m ? m[1].trim() : null;
};
// The last value a selector gets for a property, top level only.
const last = (selector, prop, media = "") => {
  let v = null;
  for (const r of find(selector, media)) v = decl(r.body, prop) ?? v;
  return v;
};

test("the stylesheet was read", () => {
  assert.ok(all.length > 200, "parsed too few rules -- the test is reading the wrong thing");
});

test("a ghost button's text is the page's ink, not white", () => {
  const color = last(".btn-ghost", "color");
  assert.ok(color, ".btn-ghost sets no color");
  assert.doesNotMatch(color, /#fff\b|#ffffff|white/i,
    ".btn-ghost is white text again -- invisible on every light surface in the office");
  assert.equal(color, "var(--text)");
  assert.notEqual(last(".btn-ghost", "border"), null);
  assert.match(last(".btn-ghost", "border"), /var\(--line\)/);
});

test("a ghost on a sheet's dark title bar is white, by name", () => {
  const head = last(".sheet-head", "background");
  assert.match(head, /--brand-ink/, "the sheet title bar is no longer dark -- revisit this rule");
  assert.equal(last(".sheet-head .btn-ghost", "color"), "#fff");
  assert.match(find(".sheet-head .btn-ghost:focus-visible").map((r) => r.body).join(";"),
    /outline-color:\s*#fff/, "the focus ring on the dark bar must be visible");
});

test("the ghost hover does not fall back to the orange .btn hover", () => {
  const idx = (sel) => all.findIndex((r) => r.selector === sel && r.media === "");
  assert.ok(idx(".btn-ghost:hover") > idx(".btn:hover"),
    ".btn-ghost:hover must come after .btn:hover, which has the same specificity");
  assert.match(last(".btn-ghost:hover", "background"), /var\(--paper\)/);
});

test("the unsaved-changes bar bleeds exactly .wrap's padding at every width", () => {
  // Below 1024px: .wrap is padding:18px.
  assert.equal(last(".wrap", "padding"), "18px");
  const base = last(".set-dirty", "margin");
  assert.equal(base, "18px -18px -18px", "below 1024px the bar must cancel 18px of .wrap padding");
  assert.match(last(".set-dirty", "padding"), /^\d+px 18px$/);
  // From 1024px: .wrap is padding:20px 26px 48px.
  const wide = "@media (min-width:1024px)";
  assert.equal(last(".wrap", "padding", wide), "20px 26px 48px");
  assert.equal(last(".set-dirty", "margin", wide), "18px -26px -48px");
  assert.match(last(".set-dirty", "padding", wide), /^\d+px 26px$/);
  // And no other breakpoint gives it a margin .wrap does not have.
  const strays = all.filter((r) => r.selector === ".set-dirty" && decl(r.body, "margin")
    && r.media !== "" && r.media !== wide);
  assert.deepEqual(strays.map((r) => r.media), []);
});

test("the bar's buttons wrap rather than overflow a narrow phone", () => {
  assert.equal(last(".set-dirty", "flex-wrap"), "wrap");
});
