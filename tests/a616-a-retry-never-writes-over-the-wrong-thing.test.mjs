// WHAT THE LOST-REPLY FIXES (a612 to a615) GOT WRONG.
//
// 1. The wizard looks for a template whose reply was lost by its name. It
//    compared with the list from page load, not its own newer one, so another
//    template with the same default name could be written over.
// 2. The template saved, then the write to the job failed: pressing Next again
//    saved the template a second time.
// 3. A cost or punch item whose reply was lost, then removed or resolved, kept
//    its id. The same one added again on purpose was dropped, and "Added" said.
// 4. "Saved.Phones pick this up": the space went missing in all three languages.
//
// No network.  node --test tests/a616-a-retry-never-writes-over-the-wrong-thing.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, loadTL } from "./a27-pricelist-lib.mjs";

const LOST = { data: null, error: { message: "TypeError: Failed to fetch", code: "" } };

function wizard({ stored = [], known = [] }) {
  const table = stored.map((t) => ({ ...t })), els = {};
  const net = { dropRequest: false, patchFails: false };
  let n = 0;
  const $ = (id) => (els[id] ??= { value: "", checked: false });
  const wiz = { spec: { fence_type: "VINYL", color_or_finish: "Tan" }, templateSyncId: "shipped-1",
    templates: [{ sync_id: "shipped-1", is_shipped: true }, ...table.map((t) => ({ ...t }))] };
  const page = load(["tplNoAnswer", "tplFindLost", "wizSaveBuild"], {
    $, wiz, buildTemplates: known, tr: (k) => k, msg() {}, wizSyncSpecFromDom() {}, wizFenceTypeLabel: (t) => t, wizRenderStep() {},
    wizPatchJob: async () => (net.patchFails ? { error: { message: "down" } } : { data: {} }),
    db: { rpc: async (fn, args) => {
      if (fn === "my_build_templates") return { data: table.map((t) => ({ ...t })), error: null };
      if (net.dropRequest) { net.dropRequest = false; return LOST; }
      const p = { ...args.p, sync_id: args.p.sync_id || "srv-" + ++n, is_shipped: false };
      const at = table.find((t) => t.sync_id === p.sync_id);
      if (at) Object.assign(at, p); else table.push(p);
      return { data: p.sync_id, error: null };
    } },
  });
  $("wz_save_tpl").checked = true;
  return { next: () => page.wizSaveBuild(), table, net, wiz };
}

test("a template made on another computer since this page loaded is not written over", async () => {
  const theirs = { sync_id: "theirs", name: "wizBuildTplMine", fence_type: "VINYL", color_or_finish: "White", is_shipped: false };
  const w = wizard({ stored: [theirs], known: [] });
  w.net.dropRequest = true;
  assert.equal(await w.next(), false);
  assert.equal(await w.next(), true);
  assert.deepEqual(w.table.find((t) => t.sync_id === "theirs"), theirs);
  assert.equal(w.table.length, 2);
});

test("the template saved and the job did not: Next again keeps one template, with the latest build", async () => {
  const w = wizard({});
  w.net.patchFails = true;
  assert.equal(await w.next(), false);
  assert.equal(w.table.length, 1, "control: the template is in");
  w.net.patchFails = false; w.wiz.spec.color_or_finish = "Grey";
  assert.equal(await w.next(), true);
  assert.deepEqual(w.table.map((t) => t.color_or_finish), ["Grey"]);
});

test("once the step is through, another template is its own", async () => {
  const w = wizard({});
  assert.equal(await w.next(), true);
  assert.equal(await w.next(), true);
  assert.equal(w.table.length, 2);
});

/** One table, the real add and remove, and one reply to lose. */
function sheet() {
  const rows = [], els = {}, net = { lose: false };
  let n = 0;
  const $ = (id) => (els[id] ??= { value: "", disabled: false });
  const insert = (index) => (row) => {
    const run = () => {
      if (rows.some((r) => r.sync_id === row.sync_id)) return { data: null, error: { code: "23505", message: `duplicate key value violates unique constraint "${index}"` } };
      rows.push({ ...row });
      if (net.lose) { net.lose = false; return LOST; }
      return { data: [row], error: null };
    };
    return { select: async () => run(), then: (ok, no) => Promise.resolve(run()).then(ok, no) };
  };
  const update = (patch) => {
    const want = {}, q = { eq: (k, v) => { want[k] = v; return q; }, is: () => q,
      select: async () => { const hit = rows.filter((r) => Object.entries(want).every(([k, v]) => r[k] === v)); hit.forEach((r) => Object.assign(r, patch)); return { data: hit, error: null }; } };
    return q;
  };
  const page = load(["addJobCost", "retireJobCost", "addPunchItem", "setPunchResolved"], {
    $, canEdit: () => true, openJob: { sync_id: "J1", id: 1 }, profile: { company_id: "C1" }, expenses: [],
    num: (v) => Number(v) || 0, tr: (k) => k, msg() {}, plainError: (m) => m, renderJobCosts() {}, loadJobExtras: async () => {},
    crypto: { randomUUID: () => "page-" + ++n },
    db: { from: (t) => ({ insert: insert(t + "_company_sync_idx"), update }) },
  });
  return { ...page, $, rows, net };
}

test("a cost whose reply was lost, removed, then logged again on purpose is logged", async () => {
  const s = sheet();
  const add = async () => { s.$("jc_amount").value = "85"; s.$("jc_desc").value = "Yard"; await s.addJobCost(); };
  s.net.lose = true;
  await add();
  await s.retireJobCost(s.rows[0].sync_id);
  await add();
  assert.deepEqual(s.rows.map((r) => !!r.deleted_at), [true, false]);
});

test("a punch item whose reply was lost, resolved, then found again is a new open item", async () => {
  const s = sheet();
  const add = async () => { s.$("punchNew").value = "Fix gate"; await s.addPunchItem(); };
  s.net.lose = true;
  await add();
  await s.setPunchResolved(s.rows[0].sync_id, true);
  await add();
  assert.deepEqual(s.rows.map((r) => r.resolved), [true, false]);
});

test("removing or resolving another one still remembers the lost one", async () => {
  const s = sheet();
  s.$("jc_amount").value = "10"; await s.addJobCost();
  s.$("jc_amount").value = "85"; s.net.lose = true; await s.addJobCost();
  await s.retireJobCost(s.rows[0].sync_id);
  s.$("jc_amount").value = "85"; await s.addJobCost();
  assert.equal(s.rows.length, 2);
});

test("no sentence in any language runs into the next one", () => {
  const TL = loadTL();
  for (const lang of ["en", "es", "fr"]) {
    const text = Object.entries(TL[lang]).filter(([, v]) => typeof v === "string");
    assert.ok(text.length > 1000, lang);
    const bad = text.filter(([, v]) => /\p{Ll}[.!?][\p{Lu}¿¡]\p{Ll}* /u.test(v)).map(([k, v]) => k + ": " + v.slice(0, 60));
    assert.deepEqual(bad, [], lang);
  }
});
