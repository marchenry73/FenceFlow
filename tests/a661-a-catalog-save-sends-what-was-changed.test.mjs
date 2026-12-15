// a661 -- the office's catalog item window saves only the boxes that were changed.
//
// THE FAULT. The window is filled from the copy of the catalog loaded with the page, and Save
// upserted every box. A price changed on a phone (or in another tab) after the page loaded was put
// back by a save that was only about the item's name, and nothing said so. The supplier window had
// the same fault (a660).
//
// Now an existing item is saved as an update of the columns whose box changed since the window
// opened, aimed at that row. A new item is still one upsert (a349, a614).
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a661-a-catalog-save-sends-what-was-changed.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC = readFileSync(join(ROOT, "website/dashboard.html"), "utf8").replace(/\r\n/g, "\n");

function grabFn(name) {
  const m = new RegExp("(^|\\n)(async )?function " + name + "\\(").exec(SRC);
  if (!m) throw new Error("function not found: " + name);
  const start = m.index + m[1].length;
  const open = SRC.indexOf("{", SRC.indexOf(")", start));
  let depth = 0;
  for (let j = open; j < SRC.length; j++) {
    if (SRC[j] === "{") depth++;
    else if (SRC[j] === "}") { depth--; if (!depth) return SRC.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
}
const grabLine = (name) => {
  const at = SRC.indexOf("\nconst " + name + " = ");
  if (at < 0) throw new Error("const not found: " + name);
  return SRC.slice(at + 1, SRC.indexOf("\n", at + 1));
};

const FUNCS = ["catalogItemPayload", "catalogHeightApplies", "catalogReadHeight", "catalogHasHeight", "catalogHasSupplierPrice",
  "catalogHasSupplierSku", "isSeededUnverifiedPrice", "syncCatHeightField", "openCatItemDialog", "saveCatItemDialog"];
const PAGE = [grabLine("esc"), grabLine("num"), grabLine("notSavedWhy"), ...FUNCS.map(grabFn)].join("\n\n");

const SAVE_GUARD = "if (openCatItem && openCatItemDialog.loaded) {";

function harness(mutate = (s) => s) {
  const els = {}, writes = [], msgs = [];
  const $ = (id) => (els[id] ||= (() => {
    const el = { _v: "", checked: false, disabled: false, style: {}, innerHTML: "", className: "", textContent: "",
      validity: { badInput: false }, classList: { on: false, add() { this.on = true; }, remove() { this.on = false; }, contains() { return this.on; } } };
    Object.defineProperty(el, "value", { get() { return this._v; }, set(x) { this._v = x == null ? "" : String(x); } });
    return el;
  })());
  const db = { from: (table) => ({
    upsert: async (row) => { writes.push({ table, kind: "upsert", row }); return { error: null }; },
    update: (row) => {
      const w = { table, kind: "update", row, eq: {} };
      const chain = { eq(k, v) { w.eq[k] = v; return chain; }, is() { return chain; },
        select: async () => { writes.push(w); return { data: [{ sync_id: w.eq.sync_id }], error: null }; } };
      return chain;
    },
  }) };
  const env = { $, db, writes, msgs, tr: (k) => k, canEdit: () => true, profile: { company_id: "co-1" },
    msg: (box, text, kind) => msgs.push({ box, text, kind }), refreshCatalog: async () => {},
    crypto: { randomUUID: () => "new-uuid" }, setT: (el, k) => { el.textContent = k; } };
  const H = new Function("env", `
    const { $, db, tr, canEdit, profile, msg, refreshCatalog, crypto, setT } = env;
    let catalog = [], manufacturers = [], openCatItem = null, catHeightLoaded = '';
    ${mutate(PAGE)}
    return { setData(c, m) { catalog = c; manufacturers = m; }, openCatItemDialog, saveCatItemDialog };
  `)(env);
  return { H, ...env, els };
}

const PANEL = {
  company_id: "co-1", sync_id: "item-1", name: "Vinyl panel 6x8", fence_type: "VINYL", category: "PANEL", role: "PANEL",
  color_or_finish: "White", unit: "EA", unit_price: 71.4, covers_ft: 8, height_ft: 6, taxable: true, is_active: true,
  source_doc: "Invoice 1182", manufacturer_sync_id: "sup-a", supplier_unit_price: 60, supplier_sku: "VP-68",
};
const SUPPLIERS = [{ sync_id: "sup-a", name: "Supplier A" }];

async function open(h, row, edits) {
  h.H.setData([row], SUPPLIERS);
  h.H.openCatItemDialog(row, "VINYL");
  for (const [id, v] of Object.entries(edits)) {
    if (typeof v === "boolean") h.$(id).checked = v; else h.$(id).value = v;
  }
  await h.H.saveCatItemDialog();
}

const nameOnly = async (mk) => {
  const h = mk();
  await open(h, PANEL, { ci_name: "Vinyl privacy panel 6x8" });
  assert.equal(h.writes.length, 1, "one write");
  const w = h.writes[0];
  assert.equal(w.kind, "update", "an existing item is updated, not upserted whole");
  assert.deepEqual(w.eq, { company_id: "co-1", sync_id: "item-1" }, "aimed at the row that was opened, in this company");
  assert.deepEqual(w.row, { name: "Vinyl privacy panel 6x8" },
    "THE FAULT: a save about the name must not carry the page's old price, supplier, sku or height");
  assert.equal(h.$("catItemOverlay").classList.on, false, "the window closes");
};

test("an existing item: a name change writes the name and nothing else", () => nameOnly(() => harness()));

test("an existing item: each changed box is written, as its column, and only those", async () => {
  const h = harness();
  await open(h, PANEL, { ci_price: "74.10", ci_active: false, ci_sku: "" });
  assert.deepEqual(h.writes[0].row, { unit_price: 74.1, is_active: false, supplier_sku: null });
});

test("an existing item: an unchanged save writes nothing and closes", async () => {
  const h = harness();
  await open(h, PANEL, {});
  assert.equal(h.writes.length, 0);
  assert.equal(h.$("catItemOverlay").classList.on, false);
});

test("an existing item: the database matching no row is said, and the window stays open", async () => {
  const h = harness();
  h.db.from = (table) => ({ update: () => {
    const chain = { eq() { return chain; }, is() { return chain; }, select: async () => ({ data: [], error: null }) };
    return chain;
  } });
  await open(h, PANEL, { ci_name: "Renamed" });
  assert.deepEqual(h.msgs.map((m) => [m.box, m.kind]), [["catItemDialogMsg", "err"]]);
});

test("a new item is still one whole upsert", async () => {
  const h = harness();
  h.H.setData([], SUPPLIERS);
  h.H.openCatItemDialog(null, "VINYL");
  h.$("ci_name").value = "Cap"; h.$("ci_price").value = "4";
  await h.H.saveCatItemDialog();
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].kind, "upsert");
  assert.equal(h.writes[0].row.sync_id, "new-uuid");
  assert.equal(h.writes[0].row.unit_price, 4);
});

// ------------------------------------------------------------------ the pricing tier window, same fault
const TIER_PAGE = [grabLine("num"), grabLine("notSavedWhy"), grabFn("tierFormPayload"), grabFn("openTierDialog"), grabFn("saveTierDialog")].join("\n\n");
const TIER_GUARD = "if (openTier && saveTierDialog.loaded) {";
function tierHarness(mutate = (s) => s) {
  const h = harness();
  const T = new Function("env", `
    const { $, db, tr, canEdit, profile, msg, setT } = env;
    let tiers = [], openTier = null;
    const refreshTiers = async () => {};
    ${mutate(TIER_PAGE)}
    return { openTierDialog, saveTierDialog };
  `)(h);
  return { ...h, T };
}
const GOOD = { sync_id: "tier-1", name: "Good", labor_rate_per_ft: 12.5, labor_flat_fee: 150, markup_percent: 35, discount_percent: 0, sort_order: 0 };
const tierNameOnly = async (mk) => {
  const h = mk();
  h.T.openTierDialog(GOOD);
  h.$("t_name").value = "Good (wood)";
  await h.T.saveTierDialog();
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].kind, "update");
  assert.deepEqual(h.writes[0].eq, { company_id: "co-1", sync_id: "tier-1" });
  assert.deepEqual(h.writes[0].row, { name: "Good (wood)" }, "THE FAULT: the old markup and rates must not ride along");
};
test("a tier: a name change writes the name and nothing else", () => tierNameOnly(() => tierHarness()));
test("a tier: an unchanged save writes nothing; a new tier is still one upsert", async () => {
  const h = tierHarness();
  h.T.openTierDialog(GOOD);
  await h.T.saveTierDialog();
  assert.equal(h.writes.length, 0);
  h.T.openTierDialog(null);
  h.$("t_name").value = "Best"; h.$("t_markup").value = "40";
  await h.T.saveTierDialog();
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].kind, "upsert");
  assert.equal(h.writes[0].row.markup_percent, 40);
});
test("TEETH: the old whole-row tier save fails the name-only check", async () => {
  const mutate = (s) => s.replace(TIER_GUARD, "if (false) {");
  assert.notEqual(mutate(TIER_PAGE), TIER_PAGE, "the guard text is not in the page");
  await assert.rejects(() => tierNameOnly(() => tierHarness(mutate)));
});

test("TEETH: the old whole-row save fails the name-only check", async () => {
  const mutate = (s) => s.replace(SAVE_GUARD, "if (false) {");
  assert.notEqual(mutate(PAGE), PAGE, "the guard text is not in the page");
  await assert.rejects(() => nameOnly(() => harness(mutate)));
});
