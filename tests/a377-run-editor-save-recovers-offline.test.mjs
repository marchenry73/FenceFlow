// THE RUN EDITOR'S "SAVE THE CORRECTION" COMES BACK AFTER AN OFFLINE FAILURE.
//
// The job sheet's run editor (#runEditOverlay) dims #re_save, shows
// "Saving…", then awaits a fence_runs update. A refused write gave the
// button back with the reason, but a THROWN one (offline, a dropped
// connection) escaped as an unhandled rejection: Save stayed dimmed and
// "Saving…" stayed up for good. On an approved quote this is the edit that
// withdraws the customer's approval, so the owner was left not knowing
// whether it had happened. Now a throw is treated like a refusal: the
// translated network line inside "Could not save the correction: …", Save
// live again, and the sheet left open with the edit in it.
//
// Also: once the correction IS saved, a loadAll() reread that throws no
// longer swallows the job sheet's redraw.
//
// This lifts the REAL click handler out of the office and runs it against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a377-run-editor-save-recovers-offline.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("website/dashboard.html", "utf8");
const HEAD = "$('re_save').addEventListener('click', async () => {";

/** The handler's body, from its opening brace to the matching close. */
const grabHandler = () => {
  const start = SRC.indexOf(HEAD);
  if (start < 0) throw new Error("re_save handler not found");
  const i = start + HEAD.length - 1;
  let depth = 0;
  for (let j = i; j < SRC.length; j++) {
    if (SRC[j] === "{") depth++;
    else if (SRC[j] === "}") { depth--; if (!depth) return SRC.slice(i, j + 1); }
  }
  throw new Error("unbalanced re_save handler");
};

/** The pre-a377 lines, so a planted copy can be checked to fail. */
const plantOld = (body) => body
  .replace(/let wr;\n\s*try \{\n\s*(wr = await db\.from\('fence_runs'\)[^\n]*)\n\s*\} catch \(e\) \{\n[^\n]*\n[^\n]*\n\s*\}/,
    (_, line) => "const " + line)
  .replace(/try \{ await loadAll\(\); \}\n\s*catch \(e\) \{[^\n]*\}/, "await loadAll();");

function harness({ plant = false, approved = false, reloadThrows = false, confirm = true } = {}) {
  const pending = [];
  const msgs = [], warns = [], asks = [];
  let closes = 0, loads = 0;
  const shown = [];
  const els = {
    re_save: { disabled: false },
    jobOverlay: { classList: { contains: (c) => c === "on" } },
  };
  const state = {
    runEdit: {
      dirty: true,
      run: { id: "run-7" },
      points: [[0, 0], [10, 0]],
      gates: [],
      teardown: false,
      startJoint: "",
      endJoint: "END",
    },
  };
  const env = {
    $: (id) => els[id],
    db: {
      from: (table) => ({
        update: (patch) => ({
          eq: (col, val) => new Promise((resolve, reject) =>
            pending.push({ table, patch, col, val, resolve, reject })),
        }),
      }),
    },
    canEdit: () => true,
    openJob: { id: "job-1", quote_approved_at: approved ? "2026-12-01" : null },
    ask: async (o) => { asks.push(o); return confirm; },
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    tr: (k, ...a) => (a.length ? k + ":" + a.join("|") : k),
    // The real rewording for the one shape this test throws.
    plainError: (t) => (/failed to fetch/i.test(t) ? "errNetwork" : t),
    encodePointsList: (p) => "P" + p.length,
    encodeGateMarkers: (g) => "G" + g.length,
    runEditClose: () => { closes++; state.runEdit = null; },
    loadAll: async () => { loads++; if (reloadThrows) throw new TypeError("Failed to fetch"); },
    showJob: (id) => shown.push(id),
    repriceAfterRunChange: async () => false,   // the re-price is a536's
    runChangedElsewhere: async () => "",        // the check before it is a544's
    console: { warn: (...a) => warns.push(a) },
  };
  const names = Object.keys(env);
  const body = plant ? plantOld(grabHandler()) : grabHandler();
  // runEdit is a page-level `let` the handler reads and runEditClose clears,
  // so give the lifted body a real binding and a close that clears it.
  const run = new Function(...names, "state", "__close",
    "return async () => { let runEdit = state.runEdit;\n" +
    "const runEditClose = () => { __close(); runEdit = null; };\n" +
    "await (async () => " + body + ")(); };"
  )(...names.map((n) => env[n]), state, env.runEditClose);
  // A click on a dimmed button does nothing, as in the browser.
  const press = () => (els.re_save.disabled ? undefined : run());
  const tick = () => new Promise((r) => setImmediate(r));
  return { press, pending, msgs, warns, asks, els, tick, shown,
    closes: () => closes, loads: () => loads };
}

test("an offline (thrown) write gives Save back, replaces Saving… with the reason, keeps the sheet open", async () => {
  const h = harness();
  const p = h.press(); await h.tick();
  assert.equal(h.pending.length, 1);
  assert.equal(h.pending[0].table, "fence_runs");
  assert.deepEqual(h.pending[0].patch, {
    points_encoded: "P2", gates_encoded: "G0", is_teardown: false, start_joint: "", end_joint: "END",
  });
  assert.equal(h.pending[0].val, "run-7");
  assert.equal(h.els.re_save.disabled, true, "held while the write is out");
  assert.deepEqual(h.msgs.at(-1), { box: "re_msg", text: "reSaving", kind: "working" });
  h.pending[0].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.els.re_save.disabled, false, "not stuck after a thrown write");
  assert.deepEqual(h.msgs.at(-1), { box: "re_msg", text: "reSaveFailed:errNetwork", kind: "err" });
  assert.equal(h.closes(), 0, "the sheet stays open with the edit in it");
  assert.equal(h.loads(), 0);

  // Signal back: the retry saves, closes, says Saved and redraws the job.
  const retry = h.press(); await h.tick();
  assert.equal(h.pending.length, 2, "the edit was kept, so the retry sends it again");
  h.pending[1].resolve({ error: null });
  await retry;
  assert.equal(h.closes(), 1);
  assert.deepEqual(h.msgs.at(-1), { box: "jobRunsMsg", text: "reSaved", kind: "ok" });
  assert.equal(h.loads(), 1);
  assert.deepEqual(h.shown, ["job-1"]);
});

test("a thrown non-Error value still reads; an empty one falls back to the network line", async () => {
  const h = harness();
  const p = h.press(); await h.tick();
  h.pending[0].reject("network down");
  await p;
  assert.equal(h.msgs.at(-1).text, "reSaveFailed:network down");
  assert.equal(h.els.re_save.disabled, false);

  for (const empty of ["", undefined, null, new Error(""), new TypeError("")]) {
    const e = harness();
    const q = e.press(); await e.tick();
    e.pending[0].reject(empty);
    await q;
    assert.equal(e.msgs.at(-1).text, "reSaveFailed:errNetwork", "never a bare 'Error' (" + empty + ")");
    assert.equal(e.els.re_save.disabled, false);
  }
});

test("a refusal is shown in the server's own words, as before", async () => {
  const h = harness();
  const p = h.press(); await h.tick();
  h.pending[0].resolve({ error: { message: "new row violates row-level security" } });
  await p;
  assert.equal(h.els.re_save.disabled, false);
  assert.deepEqual(h.msgs.at(-1),
    { box: "re_msg", text: "reSaveFailed:new row violates row-level security", kind: "err" });
  assert.equal(h.closes(), 0);
});

test("a saved correction whose reread throws still closes, says Saved and redraws the job", async () => {
  const h = harness({ reloadThrows: true, approved: true });
  const p = h.press(); await h.tick();
  assert.equal(h.asks[0].danger, true, "the approved-quote warning is unchanged");
  h.pending[0].resolve({ error: null });
  await p;   // must not reject
  assert.equal(h.closes(), 1);
  assert.deepEqual(h.msgs.at(-1), { box: "jobRunsMsg", text: "reSaved", kind: "ok" });
  assert.deepEqual(h.shown, ["job-1"], "the sheet is still redrawn");
  assert.equal(h.warns.length, 1, "the reread failure is logged, not swallowed silently");
});

test("a second press while the write is out sends nothing; Cancel on the confirm sends nothing", async () => {
  const h = harness();
  const p = h.press(); await h.tick(); h.press(); await h.tick();
  assert.equal(h.pending.length, 1, "one write, not two");
  h.pending[0].resolve({ error: null }); await p;

  const c = harness({ confirm: false });
  await c.press();
  assert.equal(c.pending.length, 0);
  assert.equal(c.els.re_save.disabled, false);
});

test("PLANTED: the old bare await leaves Save dimmed under Saving…", async () => {
  const old = plantOld(grabHandler());
  assert.notEqual(old, grabHandler(), "control: the a377 lines were found and replaced");
  assert.ok(old.includes("const wr = await db.from('fence_runs')"), "control: the write was restored");
  const h = harness({ plant: true });
  const p = h.press(); await h.tick();
  h.pending[0].reject(new TypeError("Failed to fetch"));
  await assert.rejects(p, /Failed to fetch/);
  assert.equal(h.els.re_save.disabled, true, "the defect: Save stuck dimmed");
  assert.deepEqual(h.msgs.at(-1), { box: "re_msg", text: "reSaving", kind: "working" },
    "the defect: Saving… never replaced");
});

test("errNetwork and reSaveFailed exist in en/es/fr", () => {
  for (const lang of ["en", "es", "fr"]) {
    const dict = readFileSync(`website/js/i18n/${lang}.mjs`, "utf8");
    assert.match(dict, /\berrNetwork:/, lang + " has errNetwork");
    assert.match(dict, /\breSaveFailed:'[^']*%s/, lang + " has reSaveFailed with a slot for the reason");
  }
});
