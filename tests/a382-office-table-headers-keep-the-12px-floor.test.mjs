// a382 -- office table headers keep the 12px text floor.
//
// WHY. The owner's Phase 2 rule is a 12px minimum font in the office. a380 and
// a381 (cycles 60-61) brought every badge up to it. Table headers were next:
// both `th` base rules in dashboard.html set 11px, and the later one (the
// "High-density tables" block) is the one that wins. Every table in the office
// -- Jobs, Materials, Team, Reports, the catalog, the business report -- was
// headed in 11px uppercase grey, the smallest words on the page. On 11 Dec 2026
// (night shift cycle 62) both rules went to 12px. They stay the quietest words
// in a table (uppercase, letter-spaced, secondary ink), only no longer under
// the floor. The sort arrow (`th.sortable .arw`, 10px) is a glyph, not words,
// so its rule is not a header rule and is left alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

// A rule styles a header itself when one of its selectors ends in a compound
// that starts with the `th` tag (`th`, `th.sortable`, `#x thead th`), not when
// `th` is only an ancestor (`th.sortable .arw`, `th.selcol input`).
function headerRules(src) {
  return [...src.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({ sel: m[1].trim(), dec: m[2] }))
    .filter((r) => r.sel.split(",").some((s) => /^th(?=$|[.:\[])/.test(s.trim().split(/[\s>+~]+/).pop())));
}

function smallHeaderRules(src) {
  return headerRules(src).filter((r) => {
    const f = r.dec.match(/font-size:\s*([\d.]+)px/);
    return f && Number(f[1]) < 12;
  });
}

test("both table header base rules are 12px", () => {
  const bases = headerRules(css).filter((r) => r.sel === "th" && /font-size:/.test(r.dec));
  assert.equal(bases.length, 2, bases.map((r) => r.dec.slice(0, 60)).join(" | "));
  for (const r of bases) assert.match(r.dec, /font-size:12px/);
  // The later one wins and keeps its quiet look.
  assert.match(css, /th\{background:var\(--paper\);font-size:12px;letter-spacing:\.08em;\s*color:var\(--text-secondary\)/);
});

test("no rule that styles a header sets a font under 12px", () => {
  assert.ok(headerRules(css).length >= 8, `found ${headerRules(css).length} header rules`);
  assert.deepEqual(smallHeaderRules(css).map((r) => r.sel), []);
});

test("no header in the markup or the scripts sets an inline font under 12px", () => {
  const small = [...html.matchAll(/<th\b[^>]*>/g)].map((m) => m[0])
    .filter((t) => { const f = t.match(/font-size:\s*([\d.]+)px/); return f && Number(f[1]) < 12; });
  assert.deepEqual(small, []);
});

test("the sort arrow is a glyph inside the header, not a header rule", () => {
  assert.match(css, /th\.sortable \.arw\{[^}]*font-size:10px/);
  assert.ok(!headerRules(css).some((r) => r.sel.includes(".arw")));
});

test("CANARY: a planted 11px header rule would be caught", () => {
  assert.equal(smallHeaderRules(css + "\n#tab-x thead th{font-size:11px}").length, 1);
  assert.equal(smallHeaderRules(css + "\nth.sortable{font-size:10.5px}").length, 1);
  assert.equal(smallHeaderRules(css + "\nth .arw{font-size:9px}").length, 0);
});
