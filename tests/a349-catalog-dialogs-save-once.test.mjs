// THE CATALOG'S TWO EDITORS HOLD SAVE WHILE THE WRITE IS OUT.
//
// saveCatItemDialog and saveSupplierDialog had no in-flight guard. A new row
// gets a fresh crypto.randomUUID() sync_id on every call, so a double tap on
// Save upserted two rows: the same catalog item (or supplier) twice, on the
// office and on every phone. Save is now disabled while the write is out, the
// way saveJob, saveEmp (a347) and saveSettings (a348) are.
//
// This lifts the REAL functions (and the real catalogItemPayload) out of the
// office and runs them against a hand-answered db stub. No network.
//
// Run:  node --test tests/a349-catalog-dialogs-save-once.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("website/dashboard.html", "utf8");

const grab = (name) => {
  let start = SRC.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  if (SRC.slice(start - 6, start) === "async ") start -= 6;
  let i = SRC.indexOf("{", SRC.indexOf(")", start)), depth = 0;
  for (let j = i; j < SRC.length; j++) {
    if (SRC[j] === "{") depth++;
    else if (SRC[j] === "}") { depth--; if (!depth) return SRC.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};

/** The guard lines this cycle added, so a planted copy can be checked to fail without them. */
const stripGuard = (src) => src
  .replace(/\n\s*if \(saveBtn\) saveBtn\.disabled = true;/, "")
  .replace(/\n\s*finally \{ if \(saveBtn\) saveBtn\.disabled = false; \}/, "");

const DIALOGS = {
  item: {
    fn: "saveCatItemDialog", btn: "catItemDialogSave", box: "catItemDialogMsg", table: "material_items",
    overlay: "catItemOverlay", values: { ci_name: "Vinyl panel 6x8", ci_price: "71.40", ci_unit: "EA" },
    blank: "ci_name",
  },
  supplier: {
    fn: "saveSupplierDialog", btn: "supDialogSave", box: "supDialogMsg", table: "manufacturers",
    overlay: "supOverlay", values: { sup_name: "Supplier A" }, blank: "sup_name",
  },
};

function harness(kind, { canEdit = true, plant = false, values } = {}) {
  const d = DIALOGS[kind];
  const pending = [];   // upserts, answered by hand
  const msgs = [];
  let refreshed = 0, uuid = 0;
  const mkEl = () => ({
    value: "", checked: false, disabled: false, style: {}, validity: { badInput: false },
    classList: { on: true, add() { this.on = true; }, remove() { this.on = false; } },
  });
  const els = {};
  const $ = (id) => (els[id] ||= mkEl());
  for (const [id, v] of Object.entries(values || d.values)) $(id).value = v;
  $("ci_confirmed_wrap").style.display = "none";
  const env = {
    canEdit: () => canEdit, $, profile: { company_id: "co-1" },
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    tr: (k) => k,
    num: (v) => Number(v) || 0,
    crypto: { randomUUID: () => "new-uuid-" + ++uuid },
    db: { from: (table) => ({ upsert: (row) => new Promise((resolve, reject) => pending.push({ table, row, resolve, reject })) }) },
    refreshCatalog: async () => { refreshed++; },
    refreshManufacturers: async () => { refreshed++; },
    catalogHasHeight: () => false, catalogHeightApplies: () => false,
    catalogHasSupplierPrice: () => false, catalogHasSupplierSku: () => false,
    catalogItemPayload: new Function(grab("catalogItemPayload") + "\nreturn catalogItemPayload;")(),
    openCatItem: null, catHeightLoaded: "", openSupplier: null,
  };
  const names = Object.keys(env);
  const src = plant ? stripGuard(grab(d.fn)) : grab(d.fn);
  const save = new Function(...names, src + "\nreturn " + d.fn + ";")(...names.map((n) => env[n]));
  // The real button: a click on a disabled <button> never fires its listener.
  const click = () => ($(d.btn).disabled ? undefined : save());
  const tick = () => new Promise((r) => setImmediate(r));
  return { d, save, click, pending, msgs, els, $, tick, refreshed: () => refreshed };
}

for (const kind of Object.keys(DIALOGS)) {
  test(`${kind}: a triple tap on a new row writes one row, then Save comes back and the dialog closes`, async () => {
    const h = harness(kind);
    const first = h.click(); h.click(); h.click();
    await h.tick();
    assert.equal(h.pending.length, 1, "one upsert, not three");
    assert.equal(h.pending[0].table, h.d.table);
    assert.equal(h.pending[0].row.sync_id, "new-uuid-1");
    assert.equal(h.pending[0].row.company_id, "co-1");
    assert.equal(h.$(h.d.btn).disabled, true, "Save is held while the write is out");
    h.pending[0].resolve({ error: null });
    await first;
    assert.equal(h.$(h.d.btn).disabled, false, "Save is given back");
    assert.equal(h.$(h.d.overlay).classList.on, false, "the dialog closed");
    assert.equal(h.refreshed(), 1);
  });

  test(`${kind}: an error and an offline rejection both give Save back with a message, and the dialog stays open`, async () => {
    const h = harness(kind);
    let p = h.click(); await h.tick();
    h.pending[0].resolve({ error: { message: "duplicate key" } });
    await p;
    assert.equal(h.$(h.d.btn).disabled, false);
    assert.deepEqual(h.msgs.at(-1), { box: h.d.box, text: "duplicate key", kind: "err" });
    assert.equal(h.$(h.d.overlay).classList.on, true, "the typed row is not thrown away");

    p = h.click(); await h.tick();
    h.pending[1].reject(new TypeError("Failed to fetch"));
    await p;   // must not reject
    assert.equal(h.$(h.d.btn).disabled, false, "not stuck after a thrown request");
    assert.deepEqual(h.msgs.at(-1), { box: h.d.box, text: "Failed to fetch", kind: "err" });
    assert.equal(h.refreshed(), 0);
  });

  test(`${kind}: a refused (blank name) save leaves Save usable, and a read-only role's disabled Save stays disabled`, async () => {
    const h = harness(kind, { values: { ...DIALOGS[kind].values, [DIALOGS[kind].blank]: "  " } });
    await h.click();
    assert.equal(h.pending.length, 0);
    assert.equal(h.msgs.at(-1).kind, "err");
    assert.equal(h.$(h.d.btn).disabled, false);

    const ro = harness(kind, { canEdit: false });
    ro.$(ro.d.btn).disabled = true;   // the role sweep's state
    await ro.save();                   // called directly: the guard must not re-enable it
    assert.equal(ro.pending.length, 0, "a read-only role writes nothing");
    assert.equal(ro.$(ro.d.btn).disabled, true);
  });

  test(`${kind}: PLANTED: without the guard a double tap writes two rows with different sync_ids`, async () => {
    const h = harness(kind, { plant: true });
    assert.notEqual(stripGuard(grab(h.d.fn)), grab(h.d.fn), "control: the guard lines were found and stripped");
    h.click(); h.click();
    await h.tick();
    assert.equal(h.pending.length, 2, "the defect: two upserts");
    assert.notEqual(h.pending[0].row.sync_id, h.pending[1].row.sync_id, "two different rows, so a real duplicate");
    for (const p of h.pending) p.resolve({ error: null });
  });
}

test("the two Save buttons exist once each and are wired to these functions", () => {
  for (const d of Object.values(DIALOGS)) {
    assert.equal([...SRC.matchAll(new RegExp(`id="${d.btn}"`, "g"))].length, 1, d.btn);
    assert.match(SRC, new RegExp(`\\$\\('${d.btn}'\\)\\.addEventListener\\('click', whileSaving\\('\\w+Overlay', ${d.fn}\\)\\);`));
  }
});
