// "PUT THIS DRAWING BACK" COMES BACK AFTER AN OFFLINE FAILURE.
//
// The job sheet's re-approval history (#reapprovalHistoryRows) dims the row's
// button, shows "Putting the drawing back…", then makes up to five awaited
// calls: a fresh read of the withdrawal, the fence_runs write, a
// field_changes record, and loadAll() rereads. A refused call was handled,
// but a THROWN one (offline, a dropped connection) escaped as an unhandled
// rejection: the button stayed dimmed and "Putting the drawing back…" stayed
// up for good. Now:
//   - a thrown read or write is reported like a refusal ("The drawing was not
//     put back: Could not reach FenceFlowApp…") and the button comes back;
//   - once the drawing IS written, a thrown history insert is the existing
//     "tell the crew yourself" line, never "not put back";
//   - a reread that throws no longer leaves the stale, pre-write copy of the
//     job to answer "did the approval come back?". The page says only what it
//     knows: the drawing is back; reload to see the approval.
//
// This lifts the REAL click handler out of the office and runs it against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a378-reapproval-restore-recovers-offline.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("website/dashboard.html", "utf8");
const HEAD = "$('reapprovalHistoryRows').addEventListener('click', async (e) => {";

/** The handler's body, from its opening brace to the matching close. */
const grabHandler = () => {
  const start = SRC.indexOf(HEAD);
  if (start < 0) throw new Error("restore handler not found");
  const i = start + HEAD.length - 1;
  let depth = 0;
  for (let j = i; j < SRC.length; j++) {
    if (SRC[j] === "{") depth++;
    else if (SRC[j] === "}") { depth--; if (!depth) return SRC.slice(i, j + 1); }
  }
  throw new Error("unbalanced restore handler");
};

/** The pre-a378 write, so a planted copy can be checked to fail. */
const plantOld = (body) => body
  .replace(/let wr;\n\s*try \{ (wr = await db\.from\('fence_runs'\)[^\n]*?) \}\n\s*catch \(e\) \{ wr = thrown\(e\); \}/,
    (_, line) => "const " + line);

function harness({ plant = false, reloadThrows = false, approvalBackAfter = false } = {}) {
  const pending = [];
  const msgs = [], warns = [];
  let loads = 0;
  const shown = [];
  const btn = { disabled: false, dataset: { reapprestore: "w-1" } };
  btn.closest = () => btn;
  const els = { jobOverlay: { classList: { contains: (c) => c === "on" } } };
  const job = { id: "job-1", sync_id: "js-1", reapproval_required_at: "2026-12-02" };
  const state = { jobs: [job] };
  const call = (table, op, arg) => new Promise((resolve, reject) =>
    pending.push({ table, op, arg, resolve, reject }));
  const env = {
    $: (id) => els[id],
    openJob: job,
    reapprovalRows: [{ id: "w-1", at: "2026-12-02T10:00:00Z" }],
    reapprovalRestoreState: () => ({
      kind: "ok", run: { id: "run-7", label: "Back line" },
      points: "P", gates: "G", closed: false, full: true, feet: null, corners: 2, teardown: false,
    }),
    REAPPROVAL_RESTORE_WHY_NOT: {},
    ask: async () => true,
    db: {
      from: (table) => ({
        select: () => ({ eq: (c, v) => ({ maybeSingle: () => call(table, "read", v) }) }),
        update: (patch) => ({ eq: () => call(table, "update", patch) }),
        insert: (row) => call(table, "insert", row),
      }),
    },
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    tr: (k, ...a) => (a.length ? k + ":" + a.join("|") : k),
    // The real rewording for the one shape this test throws.
    plainError: (t) => (/failed to fetch/i.test(t) ? "errNetwork" : t),
    showJob: (id) => shown.push(id),
    repriceAfterRunChange: async () => false,   // the re-price is a536's
    profile: { company_id: "co-1", full_name: "Pat", role: "owner" },
    crypto: { randomUUID: () => "uuid-1" },
    console: { warn: (...a) => warns.push(a) },
  };
  const names = Object.keys(env);
  const body = plant ? plantOld(grabHandler()) : grabHandler();
  // jobs is a page-level `let` that loadAll() replaces, so give the lifted
  // body a real binding that the stub reread swaps, as the page does.
  const run = new Function(...names, "state", "__load",
    "return async (e) => { let jobs = state.jobs;\n" +
    "const loadAll = async () => { await __load(); jobs = state.jobs; };\n" +
    "await (async () => " + body + ")(); };"
  )(...names.map((n) => env[n]), state, async () => {
    loads++;
    if (reloadThrows) throw new TypeError("Failed to fetch");
    state.jobs = [{ ...job, reapproval_required_at: approvalBackAfter ? null : job.reapproval_required_at }];
  });
  // A click on a dimmed button does nothing, as in the browser.
  const press = () => (btn.disabled ? undefined : run({ target: btn }));
  const tick = () => new Promise((r) => setImmediate(r));
  return { press, pending, msgs, warns, btn, tick, shown, loads: () => loads };
}

test("an offline (thrown) fresh read gives the button back and replaces the working line with the reason", async () => {
  const h = harness();
  const p = h.press(); await h.tick();
  assert.equal(h.pending.length, 1);
  assert.equal(h.pending[0].table, "quote_reapprovals");
  assert.equal(h.btn.disabled, true, "held while the read is out");
  assert.deepEqual(h.msgs.at(-1), { box: "reapprovalHistoryMsg", text: "reapprovalRestoreWorking", kind: "working" });
  h.pending[0].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.btn.disabled, false, "not stuck after a thrown read");
  assert.deepEqual(h.msgs.at(-1),
    { box: "reapprovalHistoryMsg", text: "reapprovalRestoreFailed:errNetwork", kind: "err" });
  assert.equal(h.pending.length, 1, "nothing was written");
  assert.equal(h.loads(), 0);
});

test("an offline (thrown) write gives the button back; a retry goes through to the end", async () => {
  const h = harness({ approvalBackAfter: true });
  const p = h.press(); await h.tick();
  h.pending[0].resolve({ data: { id: "w-1", resolved_at: null }, error: null }); await h.tick();
  assert.equal(h.pending[1].table, "fence_runs");
  assert.deepEqual(h.pending[1].arg, {
    points_encoded: "P", gates_encoded: "G", closed_loop: false,
    manual_linear_feet: null, manual_corner_count: 2, is_teardown: false,
  });
  h.pending[1].reject(new TypeError("Failed to fetch"));
  await p;
  assert.equal(h.btn.disabled, false);
  assert.deepEqual(h.msgs.at(-1),
    { box: "reapprovalHistoryMsg", text: "reapprovalRestoreFailed:errNetwork", kind: "err" });
  assert.equal(h.pending.length, 2, "no history row for a drawing that was not written");

  const retry = h.press(); await h.tick();
  h.pending[2].resolve({ data: { id: "w-1", resolved_at: null }, error: null }); await h.tick();
  h.pending[3].resolve({ error: null }); await h.tick();
  assert.equal(h.pending[4].table, "field_changes");
  h.pending[4].resolve({ error: null });
  await retry;
  assert.equal(h.loads(), 1);
  assert.deepEqual(h.shown, ["job-1"]);
  assert.deepEqual(h.msgs.at(-1),
    { box: "reapprovalHistoryMsg", text: "reapprovalRestoreDoneApproved", kind: "ok" });
});

test("a thrown non-Error value still reads; an empty one falls back to the network line", async () => {
  const h = harness();
  const p = h.press(); await h.tick();
  h.pending[0].reject("network down");
  await p;
  assert.equal(h.msgs.at(-1).text, "reapprovalRestoreFailed:network down");

  for (const empty of ["", undefined, null, new Error(""), new TypeError("")]) {
    const e = harness();
    const q = e.press(); await e.tick();
    e.pending[0].resolve({ data: { id: "w-1", resolved_at: null }, error: null }); await e.tick();
    e.pending[1].reject(empty);
    await q;
    assert.equal(e.msgs.at(-1).text, "reapprovalRestoreFailed:errNetwork",
      "never a bare 'Error' (" + empty + ")");
    assert.equal(e.btn.disabled, false);
  }
});

test("a refusal is still shown in the server's own words", async () => {
  const h = harness();
  const p = h.press(); await h.tick();
  h.pending[0].resolve({ data: { id: "w-1", resolved_at: null }, error: null }); await h.tick();
  h.pending[1].resolve({ error: { message: "new row violates row-level security" } });
  await p;
  assert.equal(h.btn.disabled, false);
  assert.equal(h.msgs.at(-1).text, "reapprovalRestoreFailed:new row violates row-level security");
});

test("a written drawing whose history insert throws says 'tell the crew yourself', not 'not put back'", async () => {
  const h = harness();
  const p = h.press(); await h.tick();
  h.pending[0].resolve({ data: { id: "w-1", resolved_at: null }, error: null }); await h.tick();
  h.pending[1].resolve({ error: null }); await h.tick();
  h.pending[2].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.loads(), 1, "the job is still reread");
  assert.deepEqual(h.msgs.at(-1), {
    box: "reapprovalHistoryMsg",
    text: "reapprovalRestoreDoneWaiting reapprovalRestoreNotLogged",
    kind: "info",
  });
  assert.equal(h.warns.length, 1);
});

test("a written drawing whose reread throws claims nothing about the approval, and still redraws", async () => {
  const h = harness({ reloadThrows: true });
  const p = h.press(); await h.tick();
  h.pending[0].resolve({ data: { id: "w-1", resolved_at: null }, error: null }); await h.tick();
  h.pending[1].resolve({ error: null }); await h.tick();
  h.pending[2].resolve({ error: null });
  await p;   // must not reject
  assert.deepEqual(h.shown, ["job-1"], "the sheet is still redrawn");
  assert.deepEqual(h.msgs.at(-1),
    { box: "reapprovalHistoryMsg", text: "reapprovalRestoreDoneUnchecked", kind: "info" },
    "the pre-write copy must not answer 'did the approval come back?'");
  assert.equal(h.warns.length, 1, "the reread failure is logged");
});

test("a withdrawal settled meanwhile still says so when its reread throws", async () => {
  const h = harness({ reloadThrows: true });
  const p = h.press(); await h.tick();
  h.pending[0].resolve({ data: { id: "w-1", resolved_at: "2026-12-03" }, error: null });
  await p;   // must not reject
  assert.equal(h.pending.length, 1, "nothing was written");
  assert.deepEqual(h.shown, ["job-1"]);
  assert.deepEqual(h.msgs.at(-1),
    { box: "reapprovalHistoryMsg", text: "reapprovalRestoreResolvedMeanwhile", kind: "info" });
});

test("a second press while the restore is out sends nothing", async () => {
  const h = harness();
  const p = h.press(); await h.tick(); h.press(); await h.tick();
  assert.equal(h.pending.length, 1, "one read, not two");
  h.pending[0].resolve({ data: null, error: null }); await p;
});

test("PLANTED: the old bare write leaves the button dimmed under the working line", async () => {
  const old = plantOld(grabHandler());
  assert.notEqual(old, grabHandler(), "control: the a378 lines were found and replaced");
  assert.ok(old.includes("const wr = await db.from('fence_runs')"), "control: the write was restored");
  const h = harness({ plant: true });
  const p = h.press(); await h.tick();
  h.pending[0].resolve({ data: { id: "w-1", resolved_at: null }, error: null }); await h.tick();
  h.pending[1].reject(new TypeError("Failed to fetch"));
  await assert.rejects(p, /Failed to fetch/);
  assert.equal(h.btn.disabled, true, "the defect: the button stuck dimmed");
  assert.equal(h.msgs.at(-1).text, "reapprovalRestoreWorking", "the defect: the working line never replaced");
});

test("errNetwork, reapprovalRestoreFailed and the new reapprovalRestoreDoneUnchecked exist in en/es/fr", () => {
  for (const lang of ["en", "es", "fr"]) {
    const dict = readFileSync(`website/js/i18n/${lang}.mjs`, "utf8");
    assert.match(dict, /\berrNetwork:/, lang + " has errNetwork");
    assert.match(dict, /\breapprovalRestoreFailed:'[^']*%s/, lang + " has reapprovalRestoreFailed with a slot");
    assert.match(dict, /\breapprovalRestoreDoneUnchecked:'[^']{40,}'/, lang + " has reapprovalRestoreDoneUnchecked");
  }
});
