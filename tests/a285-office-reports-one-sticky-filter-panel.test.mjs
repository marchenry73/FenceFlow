// a285 -- REPORTS HAS ONE STICKY FILTER PANEL, NOT TWO STACKED ON EACH OTHER.
//
//   node --test tests/a285-office-reports-one-sticky-filter-panel.test.mjs
//
// WHY THIS EXISTS. The Reports tab's filter panel (preset chips, From / To,
// hours of day) is `.panel.filters`, and `.filters` is position:sticky under
// the top bar (top:57px, z-index 5). The Business report's own panel
// (employee / fence type / status / source / compare, Export, Print, scope
// note) is `.panel.filters.biz-filters`, so it inherited the same sticky
// spot. On desktop, scrolling the Business report slid that taller panel over
// the period panel and kept it pinned there for the whole report: the From /
// To dates the report is measured over were hidden, and ~200px of a laptop
// screen was lost. Now only the tab's own panel sticks; the Business panel
// scrolls away with its report.
//
// WHAT IT CHECKS.
//   1. The head stylesheet still makes .filters sticky under the top bar
//      (the period panel must keep sticking on desktop).
//   2. #bizSection's style block opts .biz-filters out of sticky at every
//      width (not inside a media query), with a selector that outranks
//      `.filters` regardless of order.
//   3. In the Reports markup there are exactly two filter panels: the period
//      panel (not biz-filters, so it still sticks) and the Business one,
//      which sits inside #bizSection.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");

// Every style rule in css, with the at-rule preludes it sits inside.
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
          out.push({ media, selector: sel, body: src.slice(f.start, i).replace(/\s+/g, "") });
        }
      }
      pre = i + 1;
    }
  }
  return out;
}

function styleBlock(from) {
  const a = html.indexOf("<style>", from), b = html.indexOf("</style>", a);
  assert.ok(a >= 0 && b > a, "style block not found");
  return html.slice(a + 7, b);
}

const headRules = rules(styleBlock(0));
const secAt = html.indexOf('id="bizSection"');
assert.ok(secAt > 0, "#bizSection not found");
const bizRules = rules(styleBlock(secAt));

test("the period panel still sticks under the top bar on desktop", () => {
  const top = headRules.filter((r) => r.selector === ".filters" && r.media === "");
  assert.ok(top.some((r) => /position:sticky/.test(r.body)), ".filters lost position:sticky");
  assert.ok(top.some((r) => /top:57px/.test(r.body)), ".filters no longer sticks under the 57px top bar");
  // Only the phone block (and print) may unstick the tab's panel.
  for (const r of headRules) {
    if (/#tab-reports \.filters$/.test(r.selector) && /position:static/.test(r.body)) {
      assert.match(r.media, /max-width:640px|print/, `unexpected unsticking of the Reports panel: ${r.media}`);
    }
  }
});

test("the Business report's panel opts out of sticky at every width", () => {
  const hit = bizRules.filter((r) => r.selector === "#bizSection .biz-filters" && /position:static/.test(r.body));
  assert.equal(hit.length, 1, "#bizSection .biz-filters{position:static} missing from the section's style block");
  assert.equal(hit[0].media, "", "the opt-out must apply at every width, not inside a media query");
  // Nothing in the section makes it sticky again.
  for (const r of bizRules) {
    if (/biz-filters/.test(r.selector)) assert.doesNotMatch(r.body, /position:sticky/, r.selector);
  }
});

test("Reports has two filter panels: the sticky period panel and the Business one inside its section", () => {
  const tabAt = html.indexOf('<div id="tab-reports"');
  assert.ok(tabAt > 0, "#tab-reports not found");
  const end = html.indexOf("</section>", html.indexOf('id="bizSection"'));
  const panels = [...html.slice(tabAt, end).matchAll(/<div class="([^"]*\bfilters\b[^"]*)"/g)].map((m) => ({
    cls: m[1].split(/\s+/),
    at: tabAt + m.index,
  }));
  assert.equal(panels.length, 2, `expected 2 filter panels in Reports, found ${panels.length}`);
  const [period, biz] = panels;
  assert.ok(!period.cls.includes("biz-filters"), "the period panel must not carry biz-filters (it would stop sticking)");
  assert.ok(period.at < secAt, "the period panel should sit above the report groups");
  assert.ok(biz.cls.includes("biz-filters"), "the Business filter panel lost its biz-filters class");
  assert.ok(biz.at > secAt, "the Business filter panel should sit inside #bizSection");
  assert.ok(html.slice(biz.at, biz.at + 2000).includes('id="repBizApply"'), "the Business panel moved away from its Apply button");
});
