// a303 -- THE CATALOG SEARCH FINDS A CATEGORY OR FENCE TYPE BY THE NAME THE SCREEN SHOWS.
//
//   node --test tests/a303-office-catalog-search-finds-shown-category-and-type.test.mjs
//
// WHY THIS EXISTS. Pass 29 taught the catalog search a role's shown name
// ("bisagra" finds "Juego de bisagras"); pass 57 made the category bands read
// "HERRAJES" / "OTROS" in a Spanish office. But the search still matched a
// category or fence type only by its stored code (hardware, wood), so typing
// the word printed on the band ("herrajes") or the section ("madera") found
// nothing. catalogFilterItems now takes two more resolvers, categoryLabelOf
// (catCategoryLabel) and typeLabelOf (catFenceTypeLabel), and every caller
// passes them.
//
// This test runs the real catalogFilterItems with the real label helpers and
// the real dictionaries in en/es/fr, and pins the callers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8").split("\r\n").join("\n");

function region(from, to) {
  const i = html.indexOf(from);
  assert.ok(i >= 0, `missing: ${from}`);
  const j = html.indexOf(to, i + from.length);
  assert.ok(j > i, `missing end: ${to}`);
  return html.slice(i, j);
}
const fn = (head) => region(head, "\n}\n") + "\n}";

const lang = {};
for (const c of ["en", "es", "fr"]) {
  lang[c] = (await import(pathToFileURL(resolve(ROOT, `website/js/i18n/${c}.mjs`)).href)).default;
}
const trFor = (c) => (key, ...args) => {
  assert.ok(key in lang.en, `tr(): no such key ${key}`);
  const out = lang[c][key] || lang.en[key];
  let i = 0;
  return out.replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
};

const HEAD = "function catalogFilterItems(items, filterText, supplierNameOf, roleLabelOf, categoryLabelOf, typeLabelOf){";
const HELPERS = [
  fn("function bizPretty(s){"),
  fn("function catCategoryLabel(cat){"),
  fn("function wizFenceTypeLabel(t){"),
  fn("function catFenceTypeLabel(t){"),
  fn("function catRoleLabel(role){"),
  fn(HEAD),
].join("\n");
const load = (c) => new Function("tr", HELPERS +
  "\nreturn { catalogFilterItems, catCategoryLabel, catFenceTypeLabel, catRoleLabel };")(trFor(c));

const ITEMS = [
  { name: "Cedar Picket 6ft", fence_type: "WOOD", category: "PICKET", role: "PICKET" },
  { name: "T-Hinge Pair", fence_type: "WOOD", category: "HARDWARE", role: "HINGE_SET" },
  { name: "Fabric 9ga 6ft", fence_type: "CHAIN_LINK", category: "FABRIC", role: "FABRIC" },
  { name: "Quikrete 50lb", fence_type: "UNIVERSAL", category: "CONCRETE", role: "CONCRETE_BAG" },
  { name: "Loose Odd Part", fence_type: "VINYL", category: null, role: null },
];
const names = (rows) => rows.map((c) => c.name);
// Search for a word as the office types it: part of the shown label, any case.
const typed = (s) => s.slice(0, Math.max(4, Math.ceil(s.length * 0.8))).toUpperCase();

test("every catalog search passes all three shown-name resolvers, in order", () => {
  const calls = [...html.matchAll(/catalogFilterItems\(([^;\n]*)\)/g)].map((m) => m[1])
    .filter((a) => !a.startsWith("items, filterText"));
  assert.ok(calls.length >= 4, `found only ${calls.length} catalog searches`);
  for (const a of calls) {
    assert.match(a, /, manufacturerName, catRoleLabel, catCategoryLabel, catFenceTypeLabel\)?$/, `a search missing a resolver: ${a}`);
  }
  // POSITIVE CONTROL: pass 29's call shape (role only) is caught.
  assert.doesNotMatch("catalog, f, manufacturerName, catRoleLabel)",
    /, manufacturerName, catRoleLabel, catCategoryLabel, catFenceTypeLabel\)?$/);
});

test("a category is found by the word on its band, in each language", () => {
  for (const c of ["en", "es", "fr"]) {
    const H = load(c);
    const hw = H.catCategoryLabel("HARDWARE"), conc = H.catCategoryLabel("CONCRETE");
    assert.deepEqual(names(H.catalogFilterItems(ITEMS, typed(hw), null, H.catRoleLabel, H.catCategoryLabel, H.catFenceTypeLabel)),
      ["T-Hinge Pair"], `${c}: "${typed(hw)}" (from "${hw}")`);
    assert.ok(names(H.catalogFilterItems(ITEMS, conc, null, null, H.catCategoryLabel, null)).includes("Quikrete 50lb"),
      `${c}: "${conc}"`);
  }
  // The concrete Spanish case the backlog named.
  const es = load("es");
  assert.deepEqual(names(es.catalogFilterItems(ITEMS, "herrajes", null, null, es.catCategoryLabel, null)), ["T-Hinge Pair"]);
});

test("a fence type is found by its section's name, in each language, UNIVERSAL included", () => {
  for (const c of ["en", "es", "fr"]) {
    const H = load(c);
    const wood = H.catFenceTypeLabel("WOOD"), chain = H.catFenceTypeLabel("CHAIN_LINK"), uni = H.catFenceTypeLabel("UNIVERSAL");
    assert.deepEqual(names(H.catalogFilterItems(ITEMS, typed(wood), null, null, null, H.catFenceTypeLabel)),
      ["Cedar Picket 6ft", "T-Hinge Pair"], `${c}: "${typed(wood)}" (from "${wood}")`);
    assert.deepEqual(names(H.catalogFilterItems(ITEMS, chain, null, null, null, H.catFenceTypeLabel)),
      ["Fabric 9ga 6ft"], `${c}: "${chain}"`);
    assert.ok(names(H.catalogFilterItems(ITEMS, uni, null, null, null, H.catFenceTypeLabel)).includes("Quikrete 50lb"), `${c}: "${uni}"`);
  }
  const es = load("es");
  assert.notEqual(es.catFenceTypeLabel("WOOD"), "Wood", "es must really translate the fence type for this test to mean anything");
  assert.deepEqual(names(es.catalogFilterItems(ITEMS, es.catFenceTypeLabel("WOOD").toLowerCase(), null, null, null, es.catFenceTypeLabel)),
    ["Cedar Picket 6ft", "T-Hinge Pair"]);
});

test("an item with no category is found by its band's Other", () => {
  for (const c of ["en", "es", "fr"]) {
    const H = load(c);
    const other = lang[c].catCategoryOther;
    assert.ok(names(H.catalogFilterItems(ITEMS, other, null, null, H.catCategoryLabel, null)).includes("Loose Odd Part"), `${c}: "${other}"`);
  }
});

test("stored codes still match, and without resolvers it matches exactly what it did before", () => {
  const es = load("es");
  const all = [null, es.catRoleLabel, es.catCategoryLabel, es.catFenceTypeLabel];
  assert.deepEqual(names(es.catalogFilterItems(ITEMS, "hardware", ...all)), ["T-Hinge Pair"], "stored category code");
  assert.deepEqual(names(es.catalogFilterItems(ITEMS, "chain_link", ...all)), ["Fabric 9ga 6ft"], "stored fence type code");
  assert.deepEqual(names(es.catalogFilterItems(ITEMS, "herrajes")), [], "no category resolver: shown name not searched");
  assert.deepEqual(names(es.catalogFilterItems(ITEMS, es.catFenceTypeLabel("WOOD"))), [], "no type resolver: shown name not searched");
  assert.equal(es.catalogFilterItems(ITEMS, "   ", ...all), ITEMS, "a blank search is the list itself");
  assert.deepEqual(es.catalogFilterItems(null, "x", ...all), []);
  assert.deepEqual(names(es.catalogFilterItems(ITEMS, "zzqq", ...all)), []);
  // A resolver that is not a function is ignored, not called.
  assert.deepEqual(names(es.catalogFilterItems(ITEMS, "herrajes", null, null, "nope", 42)), []);
});
