// SETTINGS → MAIL LABELS "ADD" HOLDS ITSELF WHILE THE INSERT IS OUT.
//
// addMailLabel had no in-flight guard. The case-insensitive unique index on
// mail_labels stops a second row, so a double tap (or a held Enter in the box,
// which repeats) never duplicated data -- but the second insert came back as a
// unique violation and painted "That label already exists" in red over the
// first one's success, so the office was told a save that worked had failed.
// Add is now disabled while the insert is out, and because Enter bypasses a
// disabled button, the function itself refuses while Add is disabled -- the
// same pattern as a352 (punch list).
//
// This lifts the REAL function out of the office and runs it against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a355-mail-label-adds-once.test.mjs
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
  .replace(/\n\s*if \(addBtn && addBtn\.disabled\) return;/, "")
  .replace(/\n\s*if \(addBtn\) addBtn\.disabled = true;/, "")
  .replace(/\n\s*finally \{ if \(addBtn\) addBtn\.disabled = false; \}/, "");

function harness({ plant = false, text = "Permits" } = {}) {
  const pending = [];   // inserts, answered by hand
  const msgs = [];
  let reloads = 0;
  const els = {};
  const $ = (id) => (els[id] ||= { value: "", disabled: false });
  $("mlb_name").value = text;
  const env = {
    $, profile: { company_id: "co-1", id: "user-1" },
    msg: (box, t, kind) => msgs.push({ box, text: t, kind }),
    tr: (k) => k,
    plainError: (s) => s,
    db: { from: (table) => ({ insert: (row) =>
      new Promise((resolve, reject) => pending.push({ table, row, resolve, reject })) }) },
    loadMailLabels: () => { reloads++; },
  };
  const names = Object.keys(env);
  const src = plant ? stripGuard(grab("addMailLabel")) : grab("addMailLabel");
  const add = new Function(...names, src + "\nreturn addMailLabel;")(...names.map((n) => env[n]));
  // The real button: a click on a disabled <button> never fires its listener.
  const click = () => ($("mlb_add").disabled ? undefined : add());
  // The real Enter listener calls addMailLabel directly, disabled button or not.
  const enter = () => add();
  const tick = () => new Promise((r) => setImmediate(r));
  return { add, click, enter, pending, msgs, reloads: () => reloads, $, tick };
}

const DUPE = { message: 'duplicate key value violates unique constraint "mail_labels_company_name_uq"' };

test("a triple tap sends one insert; Add comes back, the box clears, no error shows and the list reloads", async () => {
  const h = harness();
  const first = h.click(); h.click(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 1, "one insert, not three");
  assert.equal(h.pending[0].table, "mail_labels");
  assert.deepEqual(h.pending[0].row, { company_id: "co-1", created_by: "user-1", name: "Permits" });
  assert.equal(h.$("mlb_add").disabled, true, "Add is held while the insert is out");
  h.pending[0].resolve({ error: null });
  await first;
  assert.equal(h.$("mlb_add").disabled, false, "Add is given back");
  assert.equal(h.$("mlb_name").value, "");
  assert.deepEqual(h.msgs, [{ box: "mlb_msg", text: "", kind: "" }], "no false 'already exists'");
  assert.equal(h.reloads(), 1);
});

test("a held Enter in the box (repeating keydowns) also sends one insert", async () => {
  const h = harness();
  const first = h.enter(); h.enter(); h.enter(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 1, "Enter can't slip past a held Add");
  h.pending[0].resolve({ error: null });
  await first;
  assert.equal(h.$("mlb_add").disabled, false);
  // After the answer the box is empty, so the next Enter does nothing.
  await h.enter();
  assert.equal(h.pending.length, 1);
});

test("a real duplicate, an RLS error and an offline rejection all give Add back and keep the typed name", async () => {
  const h = harness();
  let p = h.click(); await h.tick();
  h.pending[0].resolve({ error: DUPE });
  await p;
  assert.equal(h.$("mlb_add").disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "mlb_msg", text: "setLblDupe", kind: "err" });

  p = h.click(); await h.tick();
  h.pending[1].resolve({ error: { message: "new row violates row-level security policy" } });
  await p;
  assert.equal(h.$("mlb_add").disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "mlb_msg", text: "new row violates row-level security policy", kind: "err" });

  p = h.click(); await h.tick();
  h.pending[2].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.$("mlb_add").disabled, false, "not stuck after a thrown request");
  assert.deepEqual(h.msgs.at(-1), { box: "mlb_msg", text: "Failed to fetch", kind: "err" });
  assert.equal(h.$("mlb_name").value, "Permits", "the typed name is not thrown away");
  assert.equal(h.reloads(), 0, "nothing was saved, so nothing reloads");
});

test("blank or spaces do nothing and leave Add alone; a long name is sent once, trimmed", async () => {
  for (const text of ["", "   "]) {
    const h = harness({ text });
    await h.click();
    assert.equal(h.pending.length, 0, JSON.stringify(text));
    assert.equal(h.msgs.length, 0);
    assert.equal(h.$("mlb_add").disabled, false);
  }
  const long = harness({ text: "  " + "é".repeat(40) + "  " });
  const p = long.click(); long.click();
  await long.tick();
  assert.equal(long.pending.length, 1);
  assert.equal(long.pending[0].row.name, "é".repeat(40));
  long.pending[0].resolve({ error: null });
  await p;
});

test("PLANTED: without the guard a double tap sends two inserts and the second paints a false error", async () => {
  const h = harness({ plant: true });
  const a = h.click(); const b = h.click();
  await h.tick();
  assert.equal(h.pending.length, 2, "the planted copy must reproduce the bug");
  h.pending[0].resolve({ error: null });
  h.pending[1].resolve({ error: DUPE });
  await a; await b;
  assert.deepEqual(h.msgs.at(-1), { box: "mlb_msg", text: "setLblDupe", kind: "err" });
});

test("Add and the box exist once and are wired once", () => {
  assert.equal((SRC.match(/id="mlb_add"/g) || []).length, 1);
  assert.equal((SRC.match(/id="mlb_name"/g) || []).length, 1);
  assert.equal((SRC.match(/\$\('mlb_add'\)\.addEventListener\('click', addMailLabel\)/g) || []).length, 1);
  assert.match(SRC, /\$\('mlb_name'\)\.addEventListener\('keydown', e => \{ if \(e\.key === 'Enter'\) \{ e\.preventDefault\(\); addMailLabel\(\); \} \}\)/);
});
