// a281 -- THE BUSINESS SETUP WIZARD'S "SUPPLIER PRICES" AND "PRICING TIERS"
// STEPS SPEAK THE OFFICE'S LANGUAGE.
//
//   node --test tests/a281-office-setup-wizard-supplier-and-tiers-steps-speak-the-office-language.test.mjs
//
// WHY THIS EXISTS. a279/a280 translated the setup wizard's frame and its
// Business, Rates and Build steps. Steps 4 and 5 were still all English on a
// Spanish or French page: the "Supplier prices" heading and paragraph, "Import
// price list", "Start from FenceFlowApp's catalog", "Skip for now", the filter
// box, the "Check my catalog" panel ("Vinyl: missing ..."), and the whole
// Pricing tiers step (paragraph, buttons, column heads, empty line).
//
// The seed button and filter box are the Catalog tab's own controls, so they
// reuse its keys. The tiers step is the Settings tab's Pricing Tiers list, so it
// reuses settingsTier* (the empty line now says what the Settings one says).
//
// Catalog ROLE names ("Line post") go through catRoleLabel since a283, the same
// words as the Catalog tab's own "Missing:" line and the item dialog's Role
// select, so in es/fr the role names are translated too.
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

const lang = {};
for (const c of ["en", "es", "fr"]) {
  lang[c] = (await import(pathToFileURL(resolve(ROOT, `website/js/i18n/${c}.mjs`)).href)).default;
}

const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const fn = (head) => region(head, "\n}\n") + "\n}";

const supplierSrc = fn("function swSupplierHtml(){");
const typesSrc = fn("function swSupplierFenceTypes(templates){");
const checkSrc = fn("function swRenderCatalogCheck(){");
const tiersSrc = fn("function swTiersHtml(){");
const prettySrc = fn("function bizPretty(s){") + "\n" + fn("function catRoleLabel(role){");

const trFor = (c) => (key, ...args) => {
  const out = lang[c][key] || lang.en[key] || "";
  let i = 0;
  return out.replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
};
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const shown = (h) => h.replace(/<[^>]*>/g, " ").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const TYPE = { es: { VINYL: "Vinilo", WOOD: "Madera" }, fr: { VINYL: "Vinyle", WOOD: "Bois" }, en: { VINYL: "Vinyl", WOOD: "Wood" } };

const renderSupplier = (c) => new Function("tr", "esc", supplierSrc + "\nreturn swSupplierHtml();")(trFor(c), esc);
const renderTiers = (c, tiers = []) =>
  new Function("tr", "esc", "tiers", tiersSrc + "\nreturn swTiersHtml();")(trFor(c), esc, tiers);
function renderCheck(c, missingByType) {
  const el = { innerHTML: "unset" };
  const templates = Object.keys(missingByType).map((t) => ({ fence_type: t, is_shipped: true }));
  new Function("tr", "esc", "$", "buildTemplates", "catalog", "catalogMissingRoles", "catFenceTypeLabel",
    [prettySrc, typesSrc, checkSrc].join("\n") + "\nswRenderCatalogCheck();")(
    trFor(c), esc, (id) => (id === "sw_catCheck" ? el : null), templates, [],
    (_cat, t) => missingByType[t], (t) => TYPE[c][t]);
  return el.innerHTML;
}

test("the Supplier prices and Pricing tiers steps have none of the old English", () => {
  const src = code(supplierSrc + "\n" + checkSrc + "\n" + tiersSrc);
  const OLD = ["<h2>Supplier prices</h2>", "What you actually pay", ">Import price list<",
    ">Start from FenceFlowApp's catalog<", ">Skip for now<", 'placeholder="Filter by', "> missing ",
    "every role covered", ">Check my catalog<", "<h2>Pricing tiers</h2>", "Different rates for",
    ">Add a tier<", ">Add starter tiers<", "<th>Name</th>", "<th>Labor $/ft</th>", "<th>Markup %</th>",
    "<th>Discount %</th>", "No pricing tiers yet"];
  // POSITIVE CONTROL: the old lines are caught.
  const old = `<h2>Supplier prices</h2><button>Skip for now</button><th>Name</th><div>No pricing tiers yet.</div>`;
  assert.deepEqual(OLD.filter((s) => old.includes(s)),
    ["<h2>Supplier prices</h2>", ">Skip for now<", "<th>Name</th>", "No pricing tiers yet"]);
  for (const english of OLD) assert.ok(!src.includes(english), `"${english}" is still hard-coded`);
});

test("rendered for real in Spanish and French, the two steps have no English left", () => {
  const ENGLISH = ["Supplier", "What you", "Import price", "Start from", "Skip", "Filter", "Check my", "missing",
    "every role", "Pricing", "Different rates", "Optional", "Next moves", "Add a tier", "starter", "Name",
    "Labor", "Markup", "Discount", "No pricing", "price list"];
  for (const c of ["es", "fr"]) {
    const supplier = renderSupplier(c);
    const page = shown(supplier + renderTiers(c)) + " " + (supplier.match(/placeholder="([^"]*)"/) || [])[1];
    // The roles come out translated (catRoleLabel) and contain none of the words above.
    const check = shown(renderCheck(c, { VINYL: ["LINE_POST", "POST_CAP"], WOOD: [] }));
    for (const s of ENGLISH) {
      assert.ok(!page.includes(s), `English in ${c} step: "${s}"`);
      assert.ok(!check.includes(s), `English in ${c} catalog check: "${s}"`);
    }
    for (const t of [page, check]) assert.ok(!t.includes("%s"), `${c}: unfilled %s`);
    for (const k of ["swStepSupplier", "swSupplierSub", "swSupplierImportBtn", "catStartSeedBtn", "swSkipForNowBtn",
      "catFilterPh", "swStepTiers", "swTiersSub", "settingsTierAddBtn", "settingsTierAddStarterBtn",
      "settingsTierColName", "settingsTierColLabor", "settingsTierColMarkup", "settingsTierColDiscount",
      "settingsTierEmpty"]) {
      assert.ok(page.includes(lang[c][k]), `${c}: missing ${k}`);
    }
    const t = trFor(c);
    assert.ok(check.includes(lang[c].swCatCheckHead), `${c}: check heading`);
    assert.ok(check.includes(`${t("swCatCheckType", TYPE[c].VINYL)} ${t("swCatCheckMissing", `${lang[c].ciRoleLinePost}, ${lang[c].ciRolePostCap}`)}`),
      `${c}: missing line`);
    assert.ok(check.includes(`${t("swCatCheckType", TYPE[c].WOOD)} ${t("swCatCheckCovered")}`), `${c}: covered line`);
  }
  // French puts a space before the colon.
  assert.ok(shown(renderCheck("fr", { WOOD: [] })).includes("Bois :"));
});

test("English reads as before (the tiers empty line now matches the Settings tab's)", () => {
  const sup = renderSupplier("en");
  const s = shown(sup);
  for (const x of ["Supplier prices",
    "What you actually pay for panels, posts, rails and concrete -- every quote is priced off this list, never off a guess. Import a price list, start from FenceFlowApp's own catalog, or add items by hand below -- nothing here sends you to another page.",
    "Import price list", "Start from FenceFlowApp's catalog", "Skip for now"]) {
    assert.ok(s.includes(x), `en Supplier lost: ${x}`);
  }
  assert.match(sup, /placeholder="Filter by name, supplier, fence type, category or role…"/);
  const check = shown(renderCheck("en", { VINYL: ["LINE_POST", "POST_CAP"], WOOD: [] }));
  assert.ok(check.includes("Check my catalog Vinyl: missing Line post, Post cap Wood: every role covered."), check);

  const tiers = shown(renderTiers("en"));
  for (const x of ["Pricing tiers",
    "Different rates for different kinds of work. Optional -- Next moves on with none at all if that is how you price.",
    "Add a tier", "Add starter tiers", "Name Labor $/ft Markup % Discount %",
    'No pricing tiers yet — add one above, or press "Add starter tiers" for five to start from.']) {
    assert.ok(tiers.includes(x), `en Tiers lost: ${x}`);
  }
});

test("ids, wiring hooks and the tiers empty/starter state are untouched", () => {
  const sup = renderSupplier("fr");
  for (const id of ["sw_import_prices", "sw_seed_catalog", "sw_skip_supplier", "sw_catCheck", "sw_cat_filter", "sw_catSections"]) {
    assert.ok(sup.includes(`id="${id}"`), `lost #${id}`);
  }
  const none = renderTiers("es", []);
  assert.match(none, /id="sw_tier_add"/);
  assert.match(none, /id="sw_tier_starter"/, "starter offered when there are no tiers");
  assert.match(none, /id="sw_tierEmpty" style="display:block"/);
  assert.match(none, /<tbody id="sw_tierRows"><\/tbody>/);
  const some = renderTiers("es", [{ sync_id: "t1" }]);
  assert.ok(!some.includes("sw_tier_starter"), "starter not offered once a tier exists");
  assert.match(some, /id="sw_tierEmpty" style="display:none"/);
  // No fence types at all: the check stays empty rather than showing a bare heading.
  assert.equal(renderCheck("es", {}), "");
});

test("every key the two steps use exists in en/es/fr with the same %s count", () => {
  const used = new Set();
  for (const m of code(supplierSrc + "\n" + checkSrc + "\n" + tiersSrc).matchAll(/\btr\(\s*'([A-Za-z0-9_]+)'/g)) used.add(m[1]);
  assert.ok(used.size >= 19, `expected 19+ keys, found ${used.size}`);
  const count = (s) => (s.match(/%s/g) || []).length;
  for (const key of used) {
    for (const c of ["en", "es", "fr"]) {
      assert.ok(typeof lang[c][key] === "string" && lang[c][key].trim(), `${c}.${key} missing`);
      assert.equal(count(lang[c][key]), count(lang.en[key]), `${c}.${key} has the wrong number of %s`);
    }
  }
  const NEW = ["swSupplierSub", "swSupplierImportBtn", "swSkipForNowBtn", "swCatCheckHead", "swCatCheckMissing",
    "swCatCheckCovered", "swTiersSub"];
  for (const key of [...NEW, "swCatCheckType"]) assert.ok(used.has(key), `${key} is defined but no longer used`);
  for (const key of NEW) {
    assert.notEqual(lang.es[key], lang.en[key], `es.${key} is English`);
    assert.notEqual(lang.fr[key], lang.en[key], `fr.${key} is English`);
  }
  // The step name agrees with the Settings tab's heading for the same list.
  for (const c of ["es", "fr"]) assert.equal(lang[c].swStepTiers.toLowerCase(), lang[c].settingsTiersHead.toLowerCase());
});
