// THE PRICING TIER DIALOG'S SAVE HOLDS ITSELF WHILE THE WRITE IS OUT.
//
// saveTierDialog had no in-flight guard and mints a fresh crypto.randomUUID()
// sync_id for a new tier on every call, so a double tap on Save upserted two
// different rows: a duplicate tier in every quote's tier picker. Save is now
// disabled while the upsert is out, the way the catalog dialogs (a349) and a
// job's Add cost (a350) are.
//
// This lifts the REAL function (and the real tierFormPayload) out of the
// office and runs it against a hand-answered db stub. No network.
//
// Run:  node --test tests/a351-tier-dialog-saves-once.test.mjs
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

function harness({ canEdit = true, plant = false, name = "Better", openTier = null } = {}) {
  const pending = [];   // upserts, answered by hand
  const msgs = [];
  let refreshed = 0, uuid = 0;
  const els = {};
  const overlayClasses = new Set(["on"]);
  const $ = (id) => (els[id] ||= { value: "", disabled: false });
  els.tierOverlay = { classList: { remove: (c) => overlayClasses.delete(c), contains: (c) => overlayClasses.has(c) } };
  $("t_name").value = name;
  $("t_labor_rate").value = "12.5";
  $("t_labor_flat").value = "150";
  $("t_markup").value = "35";
  $("t_discount").value = "0";
  $("t_sort").value = "1";
  const env = {
    canEdit: () => canEdit, $, profile: { company_id: "co-1" }, openTier,
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    tr: (k) => k,
    num: (v) => Number(v) || 0,
    crypto: { randomUUID: () => "new-uuid-" + ++uuid },
    db: { from: (table) => ({ upsert: (row, opts) => new Promise((resolve, reject) => pending.push({ table, row, opts, resolve, reject })) }) },
    refreshTiers: async () => { refreshed++; },
  };
  const names = Object.keys(env);
  const body = (plant ? stripGuard(grab("saveTierDialog")) : grab("saveTierDialog")) + "\n" + grab("tierFormPayload");
  const save = new Function(...names, body + "\nreturn saveTierDialog;")(...names.map((n) => env[n]));
  // The real button: a click on a disabled <button> never fires its listener.
  const click = () => ($("tierDialogSave").disabled ? undefined : save());
  const tick = () => new Promise((r) => setImmediate(r));
  return { save, click, pending, msgs, $, tick, open: () => overlayClasses.has("on"), refreshed: () => refreshed };
}

test("a triple tap on a new tier writes one row, then Save comes back and the dialog closes", async () => {
  const h = harness();
  const first = h.click(); h.click(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 1, "one upsert, not three");
  assert.equal(h.pending[0].table, "pricing_tiers");
  assert.equal(h.pending[0].row.sync_id, "new-uuid-1");
  assert.equal(h.pending[0].row.company_id, "co-1");
  assert.equal(h.pending[0].row.name, "Better");
  assert.equal(h.pending[0].row.labor_rate_per_ft, 12.5);
  assert.deepEqual(h.pending[0].opts, { onConflict: "company_id,sync_id" });
  assert.equal(h.$("tierDialogSave").disabled, true, "Save is held while the write is out");
  h.pending[0].resolve({ error: null });
  await first;
  assert.equal(h.$("tierDialogSave").disabled, false, "Save is given back for the next open");
  assert.equal(h.open(), false, "the dialog closes");
  assert.equal(h.refreshed(), 1);
});

test("editing an existing tier keeps its sync_id and is guarded the same way", async () => {
  const h = harness({ openTier: { sync_id: "tier-old", name: "Good" } });
  const p = h.click(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 1);
  assert.equal(h.pending[0].row.sync_id, "tier-old");
  h.pending[0].resolve({ error: null });
  await p;
  assert.equal(h.$("tierDialogSave").disabled, false);
});

test("an error and an offline rejection both give Save back with a message, and the dialog stays open", async () => {
  const h = harness();
  let p = h.click(); await h.tick();
  h.pending[0].resolve({ error: { message: "new row violates row-level security policy" } });
  await p;
  assert.equal(h.$("tierDialogSave").disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "tierDialogMsg", text: "new row violates row-level security policy", kind: "err" });
  assert.equal(h.open(), true, "the typed tier is not thrown away");

  p = h.click(); await h.tick();
  h.pending[1].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.$("tierDialogSave").disabled, false, "not stuck after a thrown request");
  assert.deepEqual(h.msgs.at(-1), { box: "tierDialogMsg", text: "Failed to fetch", kind: "err" });
  assert.equal(h.open(), true);
  assert.equal(h.refreshed(), 0);
});

test("a blank name refuses without touching Save; a read-only role's disabled Save stays disabled", async () => {
  for (const name of ["", "   "]) {
    const h = harness({ name });
    await h.click();
    assert.equal(h.pending.length, 0, JSON.stringify(name));
    assert.deepEqual(h.msgs.at(-1), { box: "tierDialogMsg", text: "tierNameRequiredMsg", kind: "err" });
    assert.equal(h.$("tierDialogSave").disabled, false);
  }
  const ro = harness({ canEdit: false });
  ro.$("tierDialogSave").disabled = true;
  await ro.save();   // called directly: the guard must not re-enable it
  assert.equal(ro.pending.length, 0, "a read-only role writes nothing");
  assert.equal(ro.$("tierDialogSave").disabled, true);
});

test("PLANTED: without the guard a double tap writes two tiers with different sync_ids", async () => {
  assert.notEqual(stripGuard(grab("saveTierDialog")), grab("saveTierDialog"), "control: the guard lines were found and stripped");
  const h = harness({ plant: true });
  h.click(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 2, "the defect: two upserts");
  assert.notEqual(h.pending[0].row.sync_id, h.pending[1].row.sync_id, "two different rows, so a real duplicate");
  for (const p of h.pending) p.resolve({ error: null });
});

test("the tier dialog's Save exists once and is wired to saveTierDialog once", () => {
  assert.equal([...SRC.matchAll(/id="tierDialogSave"/g)].length, 1);
  assert.equal([...SRC.matchAll(/\$\('tierDialogSave'\)\.addEventListener\('click', whileSaving\('tierOverlay', saveTierDialog\)\);/g)].length, 1);
});
