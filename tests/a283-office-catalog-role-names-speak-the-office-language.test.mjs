// a283 -- CATALOG ROLE NAMES SPEAK THE OFFICE'S LANGUAGE.
//
//   node --test tests/a283-office-catalog-role-names-speak-the-office-language.test.mjs
//
// WHY THIS EXISTS. The item dialog's Role select already read "Juego de
// bisagras" / "Jeu de charnières" in es/fr, but every other place the office
// shows a role printed the stored code through bizPretty: "Hinge set" in the
// Catalog table's Role column, "Falta: Line post, Post cap" on each fence type's
// missing line, the setup wizard's "Check my catalog", and the price-list
// preview. Searching the catalog for the word on screen ("bisagra") found
// nothing either.
//
// catRoleLabel(role) now gives a role its words, using the SAME keys as the
// item dialog's <select id="ci_role">. This test pins:
//   1. its map and the dialog's options are the same list, so they can't drift;
//   2. every role the seed catalog uses has a name (none falls back to English);
//   3. es/fr really translate, and unknown roles still read as words;
//   4. all five places use it, and none still calls bizPretty on a role;
//   5. the catalog search matches the shown name, and is unchanged without one.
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
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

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

const labelSrc = fn("function catRoleLabel(role){");
const prettySrc = fn("function bizPretty(s){");
const filterSrc = fn("function catalogFilterItems(items, filterText, supplierNameOf, roleLabelOf, categoryLabelOf, typeLabelOf){");
const labelFor = (c) => new Function("tr", prettySrc + "\n" + labelSrc + "\nreturn catRoleLabel;")(trFor(c));
const catalogFilterItems = new Function(filterSrc + "\nreturn catalogFilterItems;")();

// The map inside catRoleLabel, read as data.
const MAP = Object.fromEntries([...labelSrc.matchAll(/\b([A-Z_]+):'([A-Za-z]+)'/g)].map((m) => [m[1], m[2]]));
// The item dialog's Role select, read as data.
const SELECT = Object.fromEntries([...region('<select id="ci_role">', "</select>")
  .matchAll(/<option value="([A-Z_]+)" data-t="([A-Za-z]+)">/g)].map((m) => [m[1], m[2]]));

test("catRoleLabel's map and the item dialog's Role select are the same list", () => {
  assert.ok(Object.keys(SELECT).length >= 28, `read only ${Object.keys(SELECT).length} options from #ci_role`);
  assert.deepEqual(MAP, SELECT);
});

test("every role the seed catalog uses has a name of its own", () => {
  const seed = region("const CATALOG_SEED = [", "\n];");
  const roles = new Set([...seed.matchAll(/role:"([A-Z_]+)"/g)].map((m) => m[1]));
  assert.ok(roles.size >= 25, `read only ${roles.size} seed roles`);
  for (const r of roles) assert.ok(r in MAP, `seed role ${r} has no translated name`);
});

test("es and fr read their own words; unknown roles still read as words", () => {
  const en = labelFor("en"), es = labelFor("es"), fr = labelFor("fr");
  assert.equal(en("HINGE_SET"), "Hinge set");
  assert.equal(en("LINE_POST"), "Line post");
  assert.equal(es("HINGE_SET"), "Juego de bisagras");
  assert.equal(fr("HINGE_SET"), "Jeu de charnières");
  assert.equal(es("LINE_POST"), lang.es.ciRoleLinePost);
  assert.equal(fr("PANEL"), lang.fr.catCategoryPanel);
  for (const [role, key] of Object.entries(MAP)) {
    for (const c of ["en", "es", "fr"]) {
      assert.ok(typeof lang[c][key] === "string" && lang[c][key].trim(), `${c}.${key} missing`);
    }
    assert.equal(en(role), lang.en[key]);
  }
  // Most really differ from English (a few, like "Panel", are the same word in Spanish).
  const roles = Object.keys(MAP);
  assert.ok(roles.filter((r) => es(r) !== en(r)).length >= roles.length - 2, "es mostly untranslated");
  assert.ok(roles.filter((r) => fr(r) !== en(r)).length >= roles.length - 1, "fr mostly untranslated");
  // Fallbacks.
  assert.equal(es("GATE_WHEEL"), "Gate wheel", "an unknown role falls back to bizPretty");
  assert.equal(es(null), "");
  assert.equal(es(undefined), "");
  for (const proto of ["constructor", "__proto__", "toString"]) {
    assert.equal(typeof es(proto), "string", `${proto} must not reach Object.prototype`);
    assert.equal(es(proto), new Function(prettySrc + "\nreturn bizPretty;")()(proto));
  }
});

test("every place that shows a role uses catRoleLabel, and none uses bizPretty on a role", () => {
  const row = code(fn("function catItemRowHtml("));
  const section = code(fn("function catSectionHtml("));
  const check = code(fn("function swRenderCatalogCheck(){"));
  const preview = code(region("function ppPreviewHtml(st, selected, supName, h){", "const t = H.tr"));
  assert.match(row, /esc\(catRoleLabel\(c\.role\)\)/);
  assert.match(section, /g\.missing\.map\(r=>esc\(catRoleLabel\(r\)\)\)/);
  assert.match(check, /missing\.map\(r=>catRoleLabel\(r\)\)/);
  assert.match(preview, /role: catRoleLabel/);
  for (const [name, src] of [["row", row], ["section", section], ["check", check], ["preview", preview]]) {
    assert.ok(!/bizPretty\((c\.role|r)\)|role: bizPretty/.test(src), `${name} still prints a role through bizPretty`);
  }
  // POSITIVE CONTROL: the old forms are caught.
  assert.ok(/bizPretty\((c\.role|r)\)|role: bizPretty/.test("<td>${esc(bizPretty(c.role))}</td>"));
  // Every catalog search passes the shown name in.
  const calls = [...html.matchAll(/catalogFilterItems\(([^;\n]*)\)/g)].map((m) => m[1])
    .filter((a) => !a.startsWith("items, filterText"));
  assert.ok(calls.length >= 3, `found only ${calls.length} catalog searches`);
  for (const a of calls) assert.match(a, /manufacturerName, catRoleLabel, catCategoryLabel, catFenceTypeLabel\)?$/, `a catalog search without the shown names: ${a}`);
});

test("a language change repaints a drawn Catalog tab, keeping its filter", () => {
  const setLang = code(fn("async function setLang(code) {"));
  assert.match(setLang,
    /if \(\$\('catSections'\) && \$\('catSections'\)\.childElementCount && \$\('catFilter'\)\) \{\s*renderCatalogSections\('catSections', \$\('catFilter'\)\.value\);/);
  // Guarded on its own, so a failed redraw can't stop the language change.
  assert.match(setLang, /\} catch \(e\) \{ console\.error\('setLang: could not redraw the catalog:', e\); \}/);
});

test("the catalog search finds the role by its shown name, and is unchanged without one", () => {
  const items = [
    { name: "T-Hinge Pair", fence_type: "WOOD", category: "HARDWARE", role: "HINGE_SET" },
    { name: "Wood Gate Latch", fence_type: "WOOD", category: "HARDWARE", role: "LATCH" },
  ];
  const es = labelFor("es"), fr = labelFor("fr");
  assert.deepEqual(catalogFilterItems(items, "bisagra", null, es).map((c) => c.role), ["HINGE_SET"]);
  assert.deepEqual(catalogFilterItems(items, "CHARNIÈRES", null, fr).map((c) => c.role), ["HINGE_SET"]);
  assert.deepEqual(catalogFilterItems(items, "pasador", null, es).map((c) => c.role), ["LATCH"]);
  assert.deepEqual(catalogFilterItems(items, "hinge", null, es).map((c) => c.role), ["HINGE_SET"], "the stored code still matches");
  assert.deepEqual(catalogFilterItems(items, "bisagra"), [], "without a label function it matches what it always did");
  assert.equal(catalogFilterItems(items, "  ", null, es), items);
});
