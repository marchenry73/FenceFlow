// A JOB'S "ADD COST" HOLDS ITSELF WHILE THE INSERT IS OUT.
//
// addJobCost had no in-flight guard and mints a fresh crypto.randomUUID()
// sync_id on every call, so a double tap on Add cost inserted two expense
// rows: the same delivery charge twice, and the job's costs (and its profit
// in Reports) off by the whole amount. The button is now disabled while the
// insert is out, the way saveJob, saveEmp (a347), saveSettings (a348) and the
// catalog dialogs (a349) are.
//
// This lifts the REAL function out of the office and runs it against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a350-job-cost-adds-once.test.mjs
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
  .replace(/\n\s*if \(addBtn\) addBtn\.disabled = true;/, "")
  .replace(/\n\s*finally \{ if \(addBtn\) addBtn\.disabled = false; \}/, "");

function harness({ canEdit = true, plant = false, amount = "125.50", job = { sync_id: "job-1", id: 7 } } = {}) {
  const pending = [];   // inserts, answered by hand
  const msgs = [];
  const expenses = [];
  let rendered = 0, uuid = 0;
  const els = {};
  const $ = (id) => (els[id] ||= { value: "", disabled: false });
  $("jc_amount").value = amount;
  $("jc_desc").value = "Delivery from the yard";
  $("jc_kind").value = "DELIVERY";
  const env = {
    canEdit: () => canEdit, $, profile: { company_id: "co-1" }, openJob: job, expenses,
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    tr: (k) => k,
    num: (v) => Number(v) || 0,
    crypto: { randomUUID: () => "new-uuid-" + ++uuid },
    db: { from: (table) => ({ insert: (row) => new Promise((resolve, reject) => pending.push({ table, row, resolve, reject })) }) },
    renderJobCosts: () => { rendered++; },
  };
  const names = Object.keys(env);
  const src = plant ? stripGuard(grab("addJobCost")) : grab("addJobCost");
  const add = new Function(...names, src + "\nreturn addJobCost;")(...names.map((n) => env[n]));
  // The real button: a click on a disabled <button> never fires its listener.
  const click = () => ($("jcAdd").disabled ? undefined : add());
  const tick = () => new Promise((r) => setImmediate(r));
  return { add, click, pending, msgs, expenses, $, tick, rendered: () => rendered };
}

test("a triple tap writes one expense, then Add comes back and the boxes clear", async () => {
  const h = harness();
  const first = h.click(); h.click(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 1, "one insert, not three");
  assert.equal(h.pending[0].table, "expenses");
  assert.equal(h.pending[0].row.sync_id, "new-uuid-1");
  assert.equal(h.pending[0].row.amount, 125.5);
  assert.equal(h.pending[0].row.job_sync_id, "job-1");
  assert.equal(h.$("jcAdd").disabled, true, "Add is held while the insert is out");
  h.pending[0].resolve({ error: null });
  await first;
  assert.equal(h.$("jcAdd").disabled, false, "Add is given back");
  assert.equal(h.expenses.length, 1);
  assert.equal(h.$("jc_amount").value, "");
  assert.deepEqual(h.msgs.at(-1), { box: "jcMsg", text: "jobCostAddedMsg", kind: "ok" });
  assert.equal(h.rendered(), 1);
  // A tap after the answer refuses: the amount box is empty now.
  await h.click();
  assert.equal(h.pending.length, 1);
  assert.equal(h.msgs.at(-1).kind, "err");
});

test("an error and an offline rejection both give Add back with a message and keep the typed amount", async () => {
  const h = harness();
  let p = h.click(); await h.tick();
  h.pending[0].resolve({ error: { message: "new row violates row-level security policy" } });
  await p;
  assert.equal(h.$("jcAdd").disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "jcMsg", text: "new row violates row-level security policy", kind: "err" });
  assert.equal(h.$("jc_amount").value, "125.50", "the typed amount is not thrown away");

  p = h.click(); await h.tick();
  h.pending[1].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.$("jcAdd").disabled, false, "not stuck after a thrown request");
  assert.deepEqual(h.msgs.at(-1), { box: "jcMsg", text: "Failed to fetch", kind: "err" });
  assert.equal(h.expenses.length, 0);
});

test("no open job refuses up front; a sheet closed mid-insert does not throw on the repaint", async () => {
  // The harness binds openJob by value, so the mid-insert close is pinned by
  // the source line; the up-front refusal is run for real.
  const closed = harness({ job: null });
  await closed.add();   // refuses up front: no open job
  assert.equal(closed.pending.length, 0);
  assert.match(grab("addJobCost"), /if \(openJob\) renderJobCosts\(openJob\.sync_id\);/);
});

test("a zero, negative or blank amount refuses without touching Add; a read-only role's disabled Add stays disabled", async () => {
  for (const amount of ["0", "-40", "  ", ""]) {
    const h = harness({ amount });
    await h.click();
    assert.equal(h.pending.length, 0, JSON.stringify(amount));
    assert.equal(h.msgs.at(-1).kind, "err");
    assert.equal(h.$("jcAdd").disabled, false);
  }
  const ro = harness({ canEdit: false });
  ro.$("jcAdd").disabled = true;
  await ro.add();   // called directly: the guard must not re-enable it
  assert.equal(ro.pending.length, 0, "a read-only role writes nothing");
  assert.equal(ro.$("jcAdd").disabled, true);
});

test("PLANTED: without the guard a double tap writes two expenses with different sync_ids", async () => {
  const h = harness({ plant: true });
  assert.notEqual(stripGuard(grab("addJobCost")), grab("addJobCost"), "control: the guard lines were found and stripped");
  h.click(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 2, "the defect: two inserts");
  assert.notEqual(h.pending[0].row.sync_id, h.pending[1].row.sync_id, "two different rows, so a real duplicate");
  for (const p of h.pending) p.resolve({ error: null });
});

test("Add cost exists once and is wired to addJobCost", () => {
  assert.equal([...SRC.matchAll(/id="jcAdd"/g)].length, 1);
  assert.match(SRC, /\$\('jcAdd'\)\.addEventListener\('click', addJobCost\);/);
});
