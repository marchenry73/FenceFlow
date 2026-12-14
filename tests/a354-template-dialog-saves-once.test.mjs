// THE BUILD TEMPLATE DIALOG'S SAVE HOLDS ITSELF WHILE THE WRITE IS OUT.
//
// saveTplDialog had no in-flight guard. A new (or copied) template has no
// sync_id yet, and save_build_template mints one per call
// (coalesce(p->>'sync_id', gen_random_uuid()) in
// supabase_build_templates_patch.sql), so a double tap on Save made two
// templates: a duplicate in every run's template picker. Save is now disabled
// while the RPC is out, the way the tier dialog's is (a351).
//
// This lifts the REAL function out of the office and runs it against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a354-template-dialog-saves-once.test.mjs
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

function harness({ canEdit = true, plant = false, name = "Cedar 6 ft", openTpl = null } = {}) {
  const pending = [];   // RPCs, answered by hand
  const msgs = [];
  let reloaded = 0, synced = 0;
  const els = {};
  const overlayClasses = new Set(["on"]);
  const $ = (id) => (els[id] ||= { value: "", disabled: false, checked: false });
  els.tplOverlay = { classList: { remove: (c) => overlayClasses.delete(c), contains: (c) => overlayClasses.has(c) } };
  $("tpl_name").value = name;
  $("tpl_description").value = "  Dog-ear pickets  ";
  $("tpl_make_default").checked = true;
  const env = {
    canEdit: () => canEdit, $, openTpl,
    tplSyncSpecFromDom: () => { synced++; },
    tplDraftSpec: { fence_type: "WOOD_PRIVACY", panel_height_ft: 6 },
    tplDerivedFrom: "shipped-1",
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    tr: (k) => k,
    db: { rpc: (fn, args) => new Promise((resolve, reject) => pending.push({ fn, args, resolve, reject })) },
    reloadTemplates: async () => { reloaded++; },
    // Read by the two helpers for a save that got no answer. a614.
    buildTemplates: [], wizSaveBuild: {}, wiz: null,
  };
  const names = Object.keys(env);
  const body = grab("tplNoAnswer") + "\n" + grab("tplFindLost") + "\n" + (plant ? stripGuard(grab("saveTplDialog")) : grab("saveTplDialog"));
  const save = new Function(...names, body + "\nreturn saveTplDialog;")(...names.map((n) => env[n]));
  // The real button: a click on a disabled <button> never fires its listener.
  const click = () => ($("tplDialogSave").disabled ? undefined : save());
  const tick = () => new Promise((r) => setImmediate(r));
  return { save, click, pending, msgs, $, tick, open: () => overlayClasses.has("on"), reloaded: () => reloaded, synced: () => synced };
}

test("a triple tap on a new template sends one save, then Save comes back and the dialog closes", async () => {
  const h = harness();
  const first = h.click(); h.click(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 1, "one RPC, not three");
  assert.equal(h.pending[0].fn, "save_build_template");
  const p = h.pending[0].args.p;
  assert.equal(p.name, "Cedar 6 ft");
  assert.equal(p.description, "Dog-ear pickets");
  assert.equal(p.is_default, true);
  assert.equal(p.sync_id, undefined, "a new template lets the server mint its id");
  assert.equal(p.derived_from_sync_id, "shipped-1");
  assert.equal(p.fence_type, "WOOD_PRIVACY");
  assert.equal(h.$("tplDialogSave").disabled, true, "Save is held while the write is out");
  h.pending[0].resolve({ error: null });
  await first;
  assert.equal(h.$("tplDialogSave").disabled, false, "Save is given back for the next open");
  assert.equal(h.open(), false, "the dialog closes");
  assert.equal(h.reloaded(), 1);
});

test("editing an existing template keeps its sync_id and is guarded the same way", async () => {
  const h = harness({ openTpl: { sync_id: "tpl-old", name: "Mine" } });
  const p = h.click(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 1);
  assert.equal(h.pending[0].args.p.sync_id, "tpl-old");
  h.pending[0].resolve({ error: null });
  await p;
  assert.equal(h.$("tplDialogSave").disabled, false);
});

test("an error and an offline rejection both give Save back with a message, and the dialog stays open", async () => {
  const h = harness();
  let p = h.click(); await h.tick();
  h.pending[0].resolve({ error: { message: "new row violates row-level security policy" } });
  await p;
  assert.equal(h.$("tplDialogSave").disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "tplDialogMsg", text: "new row violates row-level security policy", kind: "err" });
  assert.equal(h.open(), true, "the typed template is not thrown away");

  p = h.click(); await h.tick();
  h.pending[1].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.$("tplDialogSave").disabled, false, "not stuck after a thrown request");
  assert.deepEqual(h.msgs.at(-1), { box: "tplDialogMsg", text: "Failed to fetch", kind: "err" });
  assert.equal(h.open(), true);
  assert.equal(h.reloaded(), 0);
});

test("a blank name refuses without touching Save; a read-only role's disabled Save stays disabled", async () => {
  for (const name of ["", "   "]) {
    const h = harness({ name });
    await h.click();
    assert.equal(h.pending.length, 0, JSON.stringify(name));
    assert.deepEqual(h.msgs.at(-1), { box: "tplDialogMsg", text: "tplNameRequiredMsg", kind: "err" });
    assert.equal(h.$("tplDialogSave").disabled, false);
  }
  const ro = harness({ canEdit: false });
  ro.$("tplDialogSave").disabled = true;
  await ro.save();   // called directly: the guard must not re-enable it
  assert.equal(ro.pending.length, 0, "a read-only role writes nothing");
  assert.equal(ro.synced(), 0);
  assert.equal(ro.$("tplDialogSave").disabled, true);
});

test("a 5000-character name is sent once, trimmed", async () => {
  const long = "x".repeat(5000);
  const h = harness({ name: "  " + long + "  " });
  const p = h.click(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 1);
  assert.equal(h.pending[0].args.p.name, long);
  h.pending[0].resolve({ error: null });
  await p;
});

test("PLANTED: without the guard a double tap sends two id-less saves (two templates)", async () => {
  assert.notEqual(stripGuard(grab("saveTplDialog")), grab("saveTplDialog"), "control: the guard lines were found and stripped");
  const h = harness({ plant: true });
  h.click(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 2, "the defect: two RPCs");
  assert.equal(h.pending[0].args.p.sync_id, undefined);
  assert.equal(h.pending[1].args.p.sync_id, undefined, "both id-less, so the server mints two rows");
  for (const p of h.pending) p.resolve({ error: null });
});

test("the template dialog's Save exists once and is wired to saveTplDialog once", () => {
  assert.equal([...SRC.matchAll(/id="tplDialogSave"/g)].length, 1);
  assert.equal([...SRC.matchAll(/\$\('tplDialogSave'\)\.addEventListener\('click', whileSaving\('tplOverlay', saveTplDialog\)\);/g)].length, 1);
});
