// a392 -- the office-search group heads keep the 12px text floor, and the
// dead sidebar-heading CSS stays gone.
//
// WHY. The owner's Phase 2 rule is a 12px minimum font in the office. a380-a391
// (cycles 60-71) brought badges, headers, labels, captions, chart labels and
// counters up to it. The next slice (11 Dec 2026, night shift cycle 72) was the
// "section heads":
//  - `.osr-group` -- "CUSTOMERS / JOBS / MAIL" over the office-search results,
//    10.5px. Now 12px; still bold, uppercase and muted.
//  - `.nav-head` -- the old sidebar group headings, 9.5-10.5px. No markup has
//    used the class since a241 3f removed the headings (and that test keeps it
//    at zero), so its six rules were dead weight that still counted against
//    the floor. They are removed rather than resized.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

const HEAD = /(^|[\s>+~])\.osr-group(\.[\w-]+|\[[^\]]+\])*$/;

function headRules(src) {
  return [...src.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({ sel: m[1].trim(), dec: m[2] }))
    .filter((r) => r.sel.split(",").some((s) => HEAD.test(s.trim())));
}

function smallHeadRules(src) {
  return headRules(src).filter((r) => {
    const f = r.dec.match(/font-size:\s*([\d.]+)px/) || r.dec.match(/font:[^;]*?\b([\d.]+)px/);
    return f && Number(f[1]) < 12;
  });
}

test("the search group head is 12px and keeps its heading look", () => {
  assert.match(css, /\.osr-group\{font-size:12px;font-weight:700;letter-spacing:\.07em;text-transform:uppercase;\s*color:var\(--muted\);padding:8px 10px 4px\}/);
});

test("no search group head rule sets a font under 12px", () => {
  assert.ok(headRules(css).length >= 1);
  assert.deepEqual(smallHeadRules(css).map((r) => r.sel), []);
});

test("the search still writes its group heads with that class", () => {
  assert.match(html, /'<div class="osr-group">' \+ esc\(heads\[r\.kind\] \|\| r\.kind\) \+ '<\/div>'/);
});

test("the dead .nav-head CSS is gone, and so is any markup for it", () => {
  assert.doesNotMatch(css, /\.nav-head\b/);
  assert.doesNotMatch(html, /nav-head/);
});

test("the collapsed-rail label hiding still covers tab labels and the logo", () => {
  assert.match(css, /body\.side-collapsed #officeSide \.tab > span:not\(\.mail-badge\),\s*body\.side-collapsed #officeSide \.logo,/);
});

test("CANARY: planted small heads would be caught, other layouts would not", () => {
  assert.equal(smallHeadRules(css + "\n.osr-group{font-size:10.5px}").length, 1);
  assert.equal(smallHeadRules(css + "\n#x .osr-group{font:700 9.5px/1 serif}").length, 1);
  assert.equal(smallHeadRules(css + "\n.osr-item{font-size:11px}").length, 0);
  assert.equal(smallHeadRules(css + "\n.osr-groups{font-size:11px}").length, 0);
});
