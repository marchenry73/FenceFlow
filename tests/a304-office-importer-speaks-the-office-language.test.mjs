// a304 -- THE "IMPORT THEIR DATA" OVERLAY SPEAKS THE OFFICE'S LANGUAGE.
//
//   node --test tests/a304-office-importer-speaks-the-office-language.test.mjs
//
// WHY THIS EXISTS. The CSV importer (Jobs > Import, and the setup wizard's
// Supplier prices step) was English from top to bottom in a Spanish or French
// office: the overlay's title, intro, buttons and kind picker; the preview's
// column heads, "N will be added to the catalog" counts and "already here"
// notes; the category column (bizPretty(p.category) printed "Hardware" where
// the Catalog's own band says "Herrajes"); the Stage column (the stored code,
// "ACCEPTED"); and every message after the import. It also said "1 jobs".
//
// THE FIX (pass 59). The markup carries data-t keys (the intro, which bolds
// three words, is filled by applyStaticText). The preview's words moved into
// paintImportPreview, which writes from impView in the office's language,
// names a category through catCategoryLabel and a stage through
// jobStatusLabel, and counts with One/Many keys. setLang repaints it without
// recomputing, so a language change mid-import can't re-enable Import.
// What the import STORES (source_doc label, notes, ledger note) stays English:
// the phone recognises the source_doc label by its exact text (a37).
//
// This test runs the real paintImportPreview against a stub DOM with the real
// helpers and dictionaries in en/es/fr, and pins the markup and the callers.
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
const line = (head) => region(head, "\n");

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

const PAINT = fn("function paintImportPreview(){");
const PREVIEW = fn("function previewImport(reuse){");
const RUN = fn("async function runImport(){");
const OVERLAY = region('<div class="overlay" id="impOverlay">', "</div></div>");

const HELPERS = [
  line("const money = n =>"),
  line("const esc = s =>"),
  region("const JOB_STATUS_KEYS = {", "\n\n"),
  fn("function bizPretty(s){"),
  fn("function catCategoryLabel(cat){"),
  fn("function wizFenceTypeLabel(t){"),
  fn("function catFenceTypeLabel(t){"),
  fn("function impStatus(v){"),
  PAINT,
].join("\n");

// A stub DOM: the three elements paintImportPreview writes, plus impGo/impMsg
// so the test can prove it leaves them alone.
function paint(c, view) {
  const els = {};
  for (const id of ["impHead", "impRows", "impCounts", "impGo", "impMsg"]) {
    els[id] = { innerHTML: "", textContent: "", disabled: "untouched", style: {} };
  }
  const $ = (id) => { assert.ok(id in els, `paintImportPreview touched #${id}`); return els[id]; };
  new Function("tr", "$", "impView", HELPERS + "\npaintImportPreview();")(trFor(c), $, view);
  return els;
}
const cells = (s) => [...s.matchAll(/<t[hd][^>]*>([^<]*)<\/t[hd]>/g)].map((m) => m[1]);

const PRICELIST = {
  kind: "pricelist", ready: 1, dupes: 1, noName: 2,
  shown: [
    { name: "T-Hinge Pair", price: 12.5, unit: "EA", fence_type: "WOOD", category: "HARDWARE" },
    // A duplicate is pushed before impMaterial runs: no fence type, no category.
    { name: "Cedar Picket 6ft", price: 3, skip: "impSkipInCatalog" },
  ],
};
const JOBS = {
  kind: "jobs", ready: 3, dupes: 0, noName: 1,
  shown: [{ name: "Jane Halloran", address: "812 Palm Ridge Dr", total: 4200, paid: 1000, statusRaw: "Signed Contract" }],
};
const CUSTOMERS = {
  kind: "customers", ready: 1, dupes: 2, noName: 0,
  shown: [
    { name: "Ana Ruiz", phone: "555-0100", email: "ana@example.com", address: "1 Main St" },
    { name: "Bo Li", phone: "", email: "", address: "", skip: "impSkipAlreadyHere" },
  ],
};

test("the price-list preview reads in the office's language, category included", () => {
  const es = paint("es", PRICELIST);
  assert.deepEqual(cells(es.impHead.innerHTML), ["Artículo", "Precio", "Unidad", "Se archivará en", ""]);
  const rows = es.impRows.innerHTML.split("</tr>").filter(Boolean).map(cells);
  // The category is named as the Catalog's band names it (pass 57), not prettified English.
  assert.equal(rows[0][3], lang.es.fenceTypeWood + " · " + lang.es.catCategoryHardware);
  assert.notEqual(lang.es.catCategoryHardware, "Hardware", "control: Spanish really differs");
  // The skipped row has no category: its cell is empty, not "Otros", and its note is Spanish.
  assert.deepEqual(rows[1].slice(3), ["", "ya está en el catálogo"]);
  assert.equal(es.impCounts.textContent,
    "Se agregará 1 artículo al catálogo · 1 omitido porque ya está · 2 omitidos por no tener nombre " + lang.es.impPricelistNoUpdate);
  assert.equal(es.impGo.disabled, "untouched", "painting must not touch the Import button");
  assert.equal(es.impMsg.textContent, "", "painting must not clear the message");

  // English reads as it did, but with a noun and a singular for one.
  const en = paint("en", PRICELIST);
  assert.match(en.impCounts.textContent, /^1 item will be added to the catalog · 1 skipped as already there · 2 skipped with no name /);
  assert.equal(cells(en.impRows.innerHTML)[3], "Wood · Hardware");
});

test("the jobs preview names the stage, not the stored code, and counts in the plural", () => {
  for (const c of ["en", "es", "fr"]) {
    const out = paint(c, JOBS);
    const row = cells(out.impRows.innerHTML);
    assert.equal(row[4], lang[c].jobStatusAccepted, `${c}: "Signed Contract" is shown as the Accepted label`);
    assert.notEqual(row[4], "ACCEPTED");
    assert.equal(cells(out.impHead.innerHTML)[4], lang[c].impColStage);
    assert.ok(out.impCounts.textContent.startsWith(trFor(c)("impJobsWillImportMany", 3)), c);
  }
  assert.equal(paint("fr", JOBS).impCounts.textContent, "3 chantiers seront importés · 1 ignoré car sans nom");
  assert.equal(paint("en", { ...JOBS, ready: 1, noName: 0 }).impCounts.textContent, "1 job will be imported");
});

test("the customers preview and its skip notes are translated", () => {
  const fr = paint("fr", CUSTOMERS);
  assert.deepEqual(cells(fr.impHead.innerHTML), ["Nom", "Téléphone", "Courriel", "Adresse", ""]);
  assert.equal(fr.impCounts.textContent, "1 client sera importé · 2 ignorés car déjà ici");
  assert.ok(fr.impRows.innerHTML.includes("<td>déjà ici</td>"));
  assert.ok(fr.impRows.innerHTML.includes('style="opacity:.45"'), "a skipped row is still dimmed");
});

test("previewImport keeps no English sentence; skip notes are dictionary keys", () => {
  for (const s of ["will be added", "will be imported", "skipped as", "skipped with", "Filed under", "<th>Item", "<th>Customer", "<th>Name",
                   "already in the catalog'", "already here'", "worked out from the columns"]) {
    assert.equal(PREVIEW.includes(s), false, `previewImport still has "${s}"`);
    assert.equal(PAINT.includes(s), false, `paintImportPreview still has "${s}"`);
  }
  assert.match(PREVIEW, /skip:'impSkipInCatalog'/);
  assert.match(PREVIEW, /skip:'impSkipAlreadyHere'/);
  assert.match(PREVIEW, /paintImportPreview\(\);/);
  assert.equal(PAINT.includes("bizPretty("), false, "the category goes through catCategoryLabel");
});

test("every message runImport shows is translated", () => {
  const calls = [...RUN.matchAll(/msg\('impMsg',\s*([^\n]*)/g)].map((m) => m[1]);
  assert.ok(calls.length >= 5, `found only ${calls.length} messages`);
  for (const a of calls) {
    assert.doesNotMatch(a, /^(done|opened)\s*\+|^['"`]/, `an English message: ${a}`);
  }
  // POSITIVE CONTROL: the old shape is caught.
  assert.match("done+' saved, then it stopped: '", /^(done|opened)\s*\+|^['"`]/);
  // The stored label is untouched (a37 relies on its exact text).
  assert.match(RUN, /source_doc:'Imported — check this one'/);
});

test("the overlay's markup carries a key for every word it shows", () => {
  const keys = [...OVERLAY.matchAll(/data-t="([^"]+)"/g)].map((m) => m[1]);
  for (const k of ["impTitle", "ciCloseBtn", "ppPasteLabel", "impPreviewBtn", "impPreviewHead", "impKindLabel",
                   "impKindCustomers", "impKindJobs", "impKindPricelist", "impGuess", "impGoBtn"]) {
    assert.ok(keys.includes(k), `missing data-t="${k}"`);
  }
  // Every element that holds text either has a data-t or is the intro (filled by applyStaticText).
  const bare = [...OVERLAY.matchAll(/<(b|button|label|h2|option|span)\b([^>]*)>([^<]+)</g)]
    .filter((m) => m[3].trim() && !/data-t=/.test(m[2]))
    .map((m) => m[0]);
  const intro = region('id="impIntro"', "</p>");
  assert.deepEqual(bare.filter((b) => !intro.includes(b.slice(0, 20))), [], "untranslated text in the overlay");
  assert.match(fn("function applyStaticText() {"), /impIntro\.innerHTML = tr\('impIntro',/);
});

test("a language change repaints the preview without recomputing it", () => {
  const setLang = fn("async function setLang(code) {");
  assert.match(setLang, /paintImportPreview\(\)/);
  assert.equal(/previewImport\(/.test(setLang), false, "recomputing would re-enable Import mid-import");
  assert.equal(/impGo|impMsg/.test(PAINT), false, "paintImportPreview leaves the button and the message alone");
});

test("every imp* key exists in en/es/fr, with the same %s count, and One/Many come in pairs", () => {
  const used = new Set([...(PAINT + PREVIEW + RUN + OVERLAY + fn("function applyStaticText() {"))
    .matchAll(/['"](imp[A-Z]\w*)['"]/g)].map((m) => m[1])
    // Element ids ($('impMsg'), id="impKind") are not dictionary keys.
    .filter((k) => !html.includes(`id="${k}"`)));
  // Every key is written out whole (reports-orphans-resolved forbids built keys), so each is a real key.
  const keys = used;
  assert.ok(keys.size > 40, `found only ${keys.size} keys`);
  for (const k of keys) {
    if (k.endsWith("One")) assert.ok(keys.has(k.slice(0, -3) + "Many"), `${k} has no Many partner in use`);
    if (k.endsWith("Many")) assert.ok(keys.has(k.slice(0, -4) + "One"), `${k} has no One partner in use`);
  }
  const slots = (s) => (s.match(/%s/g) || []).length;
  for (const k of keys) {
    for (const c of ["en", "es", "fr"]) assert.equal(typeof lang[c][k], "string", `${c}.${k} missing`);
    assert.equal(slots(lang.es[k]), slots(lang.en[k]), `es.${k} %s count`);
    assert.equal(slots(lang.fr[k]), slots(lang.en[k]), `fr.${k} %s count`);
    if (lang.en[k].length > 12) {
      assert.notEqual(lang.es[k], lang.en[k], `es.${k} is a copy of the English`);
      assert.notEqual(lang.fr[k], lang.en[k], `fr.${k} is a copy of the English`);
    }
    if (k.endsWith("One")) assert.equal(slots(lang.en[k]), 0, `${k}: a One string spells out its 1`);
    if (k.endsWith("Many")) assert.ok(slots(lang.en[k]) >= 1, `${k}: a Many string takes the count`);
  }
});
