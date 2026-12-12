// A JOB'S PUNCH LIST "ADD" HOLDS ITSELF WHILE THE INSERT IS OUT.
//
// addPunchItem had no in-flight guard and mints a fresh crypto.randomUUID()
// sync_id on every call, so a double tap on Add (or a held Enter in the box,
// which repeats) inserted the same punch item two or more times. The crew then
// sees "Re-hang the gate" twice and has to resolve both. Add is now disabled
// while the insert is out, and because Enter in the box bypasses the button,
// the function itself refuses while Add is disabled -- the same family as
// a347-a351.
//
// This lifts the REAL function out of the office and runs it against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a352-punch-item-adds-once.test.mjs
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

function harness({ canEdit = true, plant = false, text = "Re-hang the gate", job = { sync_id: "job-1", id: 7 } } = {}) {
  const pending = [];   // inserts, answered by hand
  const msgs = [];
  const reloads = [];
  let uuid = 0;
  const els = {};
  const $ = (id) => (els[id] ||= { value: "", disabled: false });
  $("punchNew").value = text;
  const env = {
    canEdit: () => canEdit, $, profile: { company_id: "co-1" }, openJob: job,
    msg: (box, t, kind) => msgs.push({ box, text: t, kind }),
    tr: (k) => k,
    plainError: (s) => s,
    crypto: { randomUUID: () => "new-uuid-" + ++uuid },
    db: { from: (table) => ({ insert: (row) => ({ select: (cols) =>
      new Promise((resolve, reject) => pending.push({ table, row, cols, resolve, reject })) }) }) },
    loadJobExtras: async (id) => { reloads.push(id); },
  };
  const names = Object.keys(env);
  const src = plant ? stripGuard(grab("addPunchItem")) : grab("addPunchItem");
  const add = new Function(...names, src + "\nreturn addPunchItem;")(...names.map((n) => env[n]));
  // The real button: a click on a disabled <button> never fires its listener.
  const click = () => ($("punchAdd").disabled ? undefined : add());
  // The real Enter listener calls addPunchItem directly, disabled button or not.
  const enter = () => add();
  const tick = () => new Promise((r) => setImmediate(r));
  return { add, click, enter, pending, msgs, reloads, $, tick };
}

test("a triple tap writes one punch item, then Add comes back, the box clears and the list reloads", async () => {
  const h = harness();
  const first = h.click(); h.click(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 1, "one insert, not three");
  const { table, row, cols } = h.pending[0];
  assert.equal(table, "punch_list_items");
  assert.equal(cols, "sync_id");
  assert.deepEqual({ ...row, updated_at: "x" }, {
    company_id: "co-1", sync_id: "new-uuid-1", job_sync_id: "job-1", job_id: 7,
    description: "Re-hang the gate", resolved: false, updated_at: "x",
  });
  assert.equal(h.$("punchAdd").disabled, true, "Add is held while the insert is out");
  h.pending[0].resolve({ data: [{ sync_id: "new-uuid-1" }], error: null });
  await first;
  assert.equal(h.$("punchAdd").disabled, false, "Add is given back");
  assert.equal(h.$("punchNew").value, "");
  assert.deepEqual(h.msgs.at(-1), { box: "punchMsg", text: "", kind: "ok" });
  assert.deepEqual(h.reloads, ["job-1"]);
});

test("a held Enter in the box (repeating keydowns) also writes one item", async () => {
  const h = harness();
  const first = h.enter(); h.enter(); h.enter(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 1, "Enter can't slip past a held Add");
  h.pending[0].resolve({ data: [{ sync_id: "new-uuid-1" }], error: null });
  await first;
  assert.equal(h.$("punchAdd").disabled, false);
  // After the answer the box is empty, so the next Enter refuses as blank.
  await h.enter();
  assert.equal(h.pending.length, 1);
  assert.deepEqual(h.msgs.at(-1), { box: "punchMsg", text: "jobPunchNeedText", kind: "err" });
});

test("an RLS error, a filtered insert and an offline rejection all give Add back and keep the typed text", async () => {
  const h = harness();
  let p = h.click(); await h.tick();
  h.pending[0].resolve({ data: null, error: { message: "new row violates row-level security policy" } });
  await p;
  assert.equal(h.$("punchAdd").disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "punchMsg", text: "new row violates row-level security policy", kind: "err" });

  p = h.click(); await h.tick();
  h.pending[1].resolve({ data: [], error: null });
  await p;
  assert.equal(h.$("punchAdd").disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "punchMsg", text: "jobPunchNoRows", kind: "err" });

  p = h.click(); await h.tick();
  h.pending[2].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.$("punchAdd").disabled, false, "not stuck after a thrown request");
  assert.deepEqual(h.msgs.at(-1), { box: "punchMsg", text: "Failed to fetch", kind: "err" });
  assert.equal(h.$("punchNew").value, "Re-hang the gate", "the typed text is not thrown away");
  assert.equal(h.reloads.length, 0, "nothing was saved, so nothing reloads");
});

test("no open job refuses up front; a sheet closed mid-insert does not throw on the reload", async () => {
  // The harness binds openJob by value, so the mid-insert close is pinned by
  // the source line; the up-front refusal is run for real.
  const closed = harness({ job: null });
  await closed.add();
  assert.equal(closed.pending.length, 0);
  assert.match(grab("addPunchItem"), /if \(openJob\) await loadJobExtras\(openJob\.sync_id\);/);
});

test("blank or spaces refuse without touching Add; a read-only role writes nothing and its Add is left alone", async () => {
  for (const text of ["", "   "]) {
    const h = harness({ text });
    await h.click();
    assert.equal(h.pending.length, 0, JSON.stringify(text));
    assert.deepEqual(h.msgs.at(-1), { box: "punchMsg", text: "jobPunchNeedText", kind: "err" });
    assert.equal(h.$("punchAdd").disabled, false);
  }
  const ro = harness({ canEdit: false });
  ro.$("punchAdd").disabled = true;
  await ro.add();
  assert.equal(ro.pending.length, 0);
  assert.equal(ro.$("punchAdd").disabled, true);
  // A very long item is sent as typed (trimmed), once.
  const long = harness({ text: "  " + "x".repeat(5000) + "  " });
  long.click(); long.click();
  await long.tick();
  assert.equal(long.pending.length, 1);
  assert.equal(long.pending[0].row.description.length, 5000);
  long.pending[0].resolve({ data: [{ sync_id: "new-uuid-1" }], error: null });
});

test("PLANTED: without the guard a double tap writes two punch items with different sync_ids", async () => {
  const h = harness({ plant: true });
  assert.notEqual(stripGuard(grab("addPunchItem")), grab("addPunchItem"), "control: the guard lines were found and stripped");
  h.click(); h.enter();
  await h.tick();
  assert.equal(h.pending.length, 2, "the defect: two inserts");
  assert.notEqual(h.pending[0].row.sync_id, h.pending[1].row.sync_id, "two different rows, so a real duplicate");
  for (const p of h.pending) p.resolve({ data: [{}], error: null });
});

test("Add and the box exist once and are wired to addPunchItem", () => {
  assert.equal([...SRC.matchAll(/id="punchAdd"/g)].length, 1);
  assert.equal([...SRC.matchAll(/id="punchNew"/g)].length, 1);
  assert.match(SRC, /\$\('punchAdd'\)\.addEventListener\('click', addPunchItem\);/);
  assert.match(SRC, /\$\('punchNew'\)\.addEventListener\('keydown', e => \{ if \(e\.key === 'Enter'\) addPunchItem\(\); \}\);/);
});
