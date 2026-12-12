// TRASH'S RESTORE AND DELETE FOREVER COME BACK AFTER AN OFFLINE FAILURE.
//
// restoreTrashRow dimmed its Restore button and awaited restore_deleted with
// no try. A THROWN call (offline, a dropped connection) escaped as an
// unhandled rejection: Restore stayed dimmed and nothing was said until the
// tab reloaded. purgeTrashRow had the same bare await and no hold at all, so
// offline it failed silently, and a second confirm while the first call was
// out sent a second purge_job whose "not deleted" refusal painted red over
// "deleted forever".
//
// This lifts the REAL functions out of the office and runs them against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a371-trash-restore-purge-recover-offline.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("website/dashboard.html", "utf8");

const grab = (name, src = SRC) => {
  let start = src.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  if (src.slice(start - 6, start) === "async ") start -= 6;
  let i = src.indexOf("{", src.indexOf(")", start)), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") { depth--; if (!depth) return src.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};

/** The pre-a371 restore call, so a planted copy can be checked to fail. */
const plantOldRestore = (src) => src.replace(
  /let data, error;\n\s*try \{\n\s*\(\{ data, error \} = await (db\.rpc\('restore_deleted', [^\n]*\))\);\n\s*\} catch \(e\) \{ error = \{ message: plainError\(String\(e\?\.message \|\| e\)\) \}; \}/,
  "const { data, error } = await $1;");

function harness(name, { plant = false, confirm = true } = {}) {
  const pending = [], msgs = [], asks = [];
  let loads = 0;
  const env = {
    trashRows: [
      { table: "jobs", syncId: "job-1", label: "Smith backyard" },
      { table: "material_items", syncId: "mat-1", label: "6ft post" },
    ],
    db: { rpc: (fn, args) => new Promise((resolve, reject) => pending.push({ fn, args, resolve, reject })) },
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    tr: (k, ...a) => (a.length ? k + ":" + a.join("|") : k),
    plainError: (t) => (/failed to fetch/i.test(t) ? "errNetwork" : t),
    loadTrash: async () => { loads++; },
    ask: async (o) => { asks.push(o); return confirm; },
  };
  const names = Object.keys(env);
  const src = plant ? plantOldRestore(grab(name)) : grab(name);
  const fn = new Function(...names, src + "\nreturn " + name + ";")(...names.map((n) => env[n]));
  const btn = { disabled: false };
  const click = (i) => (btn.disabled ? undefined : fn(i, btn));
  const tick = () => new Promise((r) => setImmediate(r));
  return { fn, btn, click, pending, msgs, asks, tick, loads: () => loads };
}

test("Restore: an offline (thrown) call gives the button back with the network message", async () => {
  const h = harness("restoreTrashRow");
  const p = h.click(1); await h.tick();
  assert.equal(h.pending.length, 1);
  assert.equal(h.pending[0].fn, "restore_deleted");
  assert.deepEqual(h.pending[0].args, { p_table: "material_items", p_sync_id: "mat-1" });
  assert.equal(h.btn.disabled, true, "Restore is held while the call is out");
  h.pending[0].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.btn.disabled, false, "not stuck after a thrown call");
  assert.deepEqual(h.msgs.at(-1), { box: "trashMsg", text: "errNetwork", kind: "err" });
  assert.equal(h.loads(), 0, "the list is not reloaded for a restore that never happened");

  // Signal back: the retry restores and reloads once.
  const retry = h.click(1); await h.tick();
  assert.equal(h.pending.length, 2);
  h.pending[1].resolve({ data: { children: 0 }, error: null });
  await retry;
  assert.deepEqual(h.msgs.at(-1), { box: "trashMsg", text: "trashRestored:6ft post", kind: "ok" });
  assert.equal(h.loads(), 1);
});

test("Restore: a thrown non-Error still gives a readable message; a refusal and a job's parts are unchanged", async () => {
  const h = harness("restoreTrashRow");
  let p = h.click(1); await h.tick();
  h.pending[0].reject("network down");
  await p;
  assert.deepEqual(h.msgs.at(-1), { box: "trashMsg", text: "network down", kind: "err" });
  assert.equal(h.btn.disabled, false);

  p = h.click(0); await h.tick();
  h.pending[1].resolve({ data: null, error: { message: "permission denied for table jobs" } });
  await p;
  assert.deepEqual(h.msgs.at(-1), { box: "trashMsg", text: "permission denied for table jobs", kind: "err" },
    "a refusal is still shown in the server's own words");
  assert.equal(h.btn.disabled, false);

  p = h.click(0); await h.tick();
  h.pending[2].resolve({ data: { children: 4 }, error: null });
  await p;
  assert.deepEqual(h.msgs.at(-1), { box: "trashMsg", text: "trashRestoredWithParts:Smith backyard|4", kind: "ok" });
});

test("Restore: a double tap sends one call; a missing row sends none", async () => {
  const h = harness("restoreTrashRow");
  const p = h.click(1); h.click(1); await h.tick();
  assert.equal(h.pending.length, 1, "one restore, not two");
  h.pending[0].resolve({ data: {}, error: null }); await p;

  const none = harness("restoreTrashRow");
  await none.fn(9, none.btn);
  assert.equal(none.pending.length, 0);
  assert.equal(none.btn.disabled, false);
});

test("Delete forever: held while out, an offline throw gives it back with the network message", async () => {
  const h = harness("purgeTrashRow");
  const p = h.click(0); await h.tick();
  assert.equal(h.asks.length, 1, "it still asks first");
  assert.equal(h.pending.length, 1);
  assert.equal(h.pending[0].fn, "purge_job");
  assert.deepEqual(h.pending[0].args, { p_job_sync_id: "job-1" });
  assert.equal(h.btn.disabled, true, "Delete forever is held while the call is out");
  assert.equal(h.click(0), undefined, "a second tap while it's out does nothing");
  h.pending[0].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.btn.disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "trashMsg", text: "errNetwork", kind: "err" });
  assert.equal(h.loads(), 0);

  const retry = h.click(0); await h.tick();
  h.pending[1].resolve({ error: null });
  await retry;
  assert.deepEqual(h.msgs.at(-1), { box: "trashMsg", text: "trashPurged:Smith backyard", kind: "ok" });
  assert.equal(h.loads(), 1);
});

test("Delete forever: a refusal is shown in the server's words; cancel and non-jobs send nothing", async () => {
  const h = harness("purgeTrashRow");
  const p = h.click(0); await h.tick();
  h.pending[0].resolve({ error: { message: "That job has 1 payment record(s) against it" } });
  await p;
  assert.deepEqual(h.msgs.at(-1), { box: "trashMsg", text: "That job has 1 payment record(s) against it", kind: "err" });
  assert.equal(h.btn.disabled, false);

  const no = harness("purgeTrashRow", { confirm: false });
  await no.click(0);
  assert.equal(no.pending.length, 0);
  assert.equal(no.btn.disabled, false, "cancelling the confirm leaves the button alone");

  const mat = harness("purgeTrashRow");
  await mat.click(1);
  assert.equal(mat.asks.length, 0);
  assert.equal(mat.pending.length, 0);
});

test("the list passes each Delete forever button to purgeTrashRow, like Restore", () => {
  const render = grab("renderTrash");
  assert.match(render, /purgeTrashRow\(Number\(b\.dataset\.purge\), b\)/);
  assert.match(render, /restoreTrashRow\(Number\(b\.dataset\.restore\), b\)/);
});

test("PLANTED: the old bare restore await leaves Restore dimmed and the promise rejected", async () => {
  const old = plantOldRestore(grab("restoreTrashRow"));
  assert.notEqual(old, grab("restoreTrashRow"), "control: the a371 lines were found and replaced");
  const h = harness("restoreTrashRow", { plant: true });
  const p = h.click(1); await h.tick();
  h.pending[0].reject(new TypeError("Failed to fetch"));
  await assert.rejects(p, /Failed to fetch/);
  assert.equal(h.btn.disabled, true, "the defect: Restore stuck dimmed");
  assert.equal(h.msgs.length, 0, "the defect: nothing said");
});
