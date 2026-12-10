// a302 -- CATALOG CATEGORIES SPEAK THE OFFICE'S LANGUAGE (and the CSV says what the screen says).
//
//   node --test tests/a302-office-catalog-categories-speak-the-office-language.test.mjs
//
// WHY THIS EXISTS. The Catalog tab groups each fence type's items into
// category bands. The band printed the stored code ("HARDWARE", "CONCRETE",
// "OTHER"), uppercased by CSS. In English that happened to look right; a
// Spanish or French office read English codes between translated rows, though
// the item dialog's <select id="ci_category"> already had a key for every
// category. The catalog CSV did the same for Role and Category (HINGE_SET,
// HARDWARE) while its Fence type column was already the shown label.
//
// catCategoryLabel(cat) now names a category through the dialog's own keys.
// This test pins:
//   1. its map, the dialog's options and MATERIAL_CATEGORIES are one list;
//   2. es/fr translate, blank reads "Other", unknown codes read as words;
//   3. catSectionHtml, run for real, writes the office's words in each band;
//   4. the CSV handler, run for real, writes Role and Category as the screen
//      names them (blank when there is none), with a planted regression caught.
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
const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const catsSrc = region("const MATERIAL_CATEGORIES = [", ";\n") + ";";
const labelSrc = fn("function catCategoryLabel(cat){");
const prettySrc = fn("function bizPretty(s){");
const roleSrc = fn("function catRoleLabel(role){");
const sectionSrc = fn("function catSectionHtml(g, filteredItems, expanded, hasFilter){");
const csvSrc = region("const csv = $('catCsv');", "\n}\n");
const HELPERS = [catsSrc, prettySrc, labelSrc, roleSrc].join("\n");

const labelFor = (c) => new Function("tr", HELPERS + "\nreturn catCategoryLabel;")(trFor(c));
const MATERIAL_CATEGORIES = new Function(catsSrc + "\nreturn MATERIAL_CATEGORIES;")();

const MAP = Object.fromEntries([...labelSrc.matchAll(/\b([A-Z_]+):'([A-Za-z]+)'/g)].map((m) => [m[1], m[2]]));
const SELECT = Object.fromEntries([...region('<select id="ci_category"', "</select>")
  .matchAll(/<option value="([A-Z_]+)" data-t="([A-Za-z]+)">/g)].map((m) => [m[1], m[2]]));

test("catCategoryLabel's map, the item dialog's Category select and MATERIAL_CATEGORIES are one list", () => {
  assert.equal(Object.keys(SELECT).length, 11, `read ${Object.keys(SELECT).length} options from #ci_category`);
  assert.deepEqual(MAP, SELECT);
  assert.deepEqual(Object.keys(MAP).sort(), [...MATERIAL_CATEGORIES].sort());
});

test("es and fr read their own words; blank reads Other; unknown codes read as words", () => {
  const en = labelFor("en"), es = labelFor("es"), fr = labelFor("fr");
  assert.equal(en("HARDWARE"), "Hardware");
  assert.equal(es("HARDWARE"), "Herrajes");
  assert.equal(fr("HARDWARE"), lang.fr.catCategoryHardware);
  assert.equal(es("CONCRETE"), "Concreto");
  for (const [cat, key] of Object.entries(MAP)) {
    for (const c of ["en", "es", "fr"]) {
      assert.ok(typeof lang[c][key] === "string" && lang[c][key].trim(), `${c}.${key} missing`);
    }
  }
  for (const c of ["en", "es", "fr"]) assert.ok(lang[c].catCategoryOther, `${c}.catCategoryOther missing`);
  assert.equal(en(null), "Other");
  assert.equal(es(""), "Otros");
  assert.equal(fr("  "), "Autres");
  assert.equal(es("WIRE_MESH"), "Wire mesh", "an unknown code is prettified, not dropped");
  for (const proto of ["constructor", "__proto__", "toString"]) {
    assert.equal(es(proto), new Function(prettySrc + "\nreturn bizPretty;")()(proto), `${proto} must not reach Object.prototype`);
  }
});

function renderSection(c, items) {
  const make = new Function("tr", "esc", "catFenceTypeLabel", "catalogHasSupplierPrice", "catalogHasSupplierSku",
    "catalogHasHeight", "catalogSortRows", "manufacturerName", "catItemRowHtml", "canEdit",
    HELPERS + "\n" + sectionSrc + "\nreturn catSectionHtml;");
  const catSectionHtml = make(trFor(c), esc, (t) => t, () => false, () => false, () => false,
    (rows) => rows, () => "", (it) => `<tr class="item"><td>${esc(it.name)}</td></tr>`, () => false);
  return catSectionHtml({ type: "WOOD", items, missing: [] }, items, true, false);
}

test("each category band, rendered for real, carries the office's word", () => {
  const items = [
    { name: "Hinge", category: "HARDWARE", role: "HINGE_SET" },
    { name: "Bag", category: "CONCRETE", role: "CONCRETE_BAG" },
    { name: "Odd one", category: null, role: null },
  ];
  const bands = (out) => [...out.matchAll(/<tr class="mcat-cat-head"><td colspan="\d+">([^<]*)<\/td><\/tr>/g)].map((m) => m[1]);
  assert.deepEqual(bands(renderSection("en", items)), ["Concrete", "Hardware", "Other"]);
  assert.deepEqual(bands(renderSection("es", items)), ["Concreto", "Herrajes", "Otros"]);
  assert.deepEqual(bands(renderSection("fr", items)),
    [lang.fr.catCategoryConcrete, lang.fr.catCategoryHardware, "Autres"]);
  // The CSS still uppercases it, so English looks as it did.
  assert.match(html, /\.mcat-cat-head td\{[^}]*text-transform:uppercase/);
});

function runCsv(c, items, src = csvSrc) {
  let handler = null, sent = null;
  const $ = (id) => id === "catCsv" ? { addEventListener: (ev, f) => { handler = f; } }
    : id === "catFilter" ? { value: "" } : null;
  new Function("$", "tr", "catalog", "catStructuralFilter", "catalogFilterItems", "manufacturerName",
    "catFenceTypeLabel", "downloadCsv",
    HELPERS + "\n" + src)($, trFor(c), items, (r) => r, (r) => r, () => "Acme",
    (t) => `type:${t}`, (name, header, rows) => { sent = { name, header, rows }; });
  assert.ok(handler, "the CSV button was not wired");
  handler();
  return sent;
}

test("the catalog CSV writes Role and Category as the screen names them, blank when there is none", () => {
  const items = [
    { name: "Hinge", fence_type: "WOOD", role: "HINGE_SET", category: "HARDWARE", unit: "EA", unit_price: 12 },
    { name: "Loose", fence_type: "WOOD", role: "NONE", category: "", unit: "EA", unit_price: 1 },
    { name: "Bare", fence_type: "WOOD", role: null, category: null, unit: "EA", unit_price: 2, is_active: false },
  ];
  const es = runCsv("es", items);
  assert.equal(es.name, "catalog.csv");
  assert.deepEqual(es.header.slice(0, 4), ["Item", "Fence type", "Role", "Category"], "headers stay English");
  assert.deepEqual(es.rows.map((r) => r.slice(0, 4)), [
    ["Hinge", "type:WOOD", "Juego de bisagras", "Herrajes"],
    ["Loose", "type:WOOD", "", ""],
    ["Bare", "type:WOOD", "", ""],
  ]);
  assert.equal(es.rows[2][9], "no");
  const en = runCsv("en", items);
  assert.deepEqual(en.rows[0].slice(2, 4), ["Hinge set", "Hardware"]);

  // POSITIVE CONTROL: the old stored-code columns are caught.
  const planted = csvSrc.replace("roleCell(c.role), categoryCell(c.category)", "c.role, c.category");
  assert.notEqual(planted, csvSrc, "the plant did not apply");
  assert.deepEqual(runCsv("es", items, planted).rows[0].slice(2, 4), ["HINGE_SET", "HARDWARE"]);
});
