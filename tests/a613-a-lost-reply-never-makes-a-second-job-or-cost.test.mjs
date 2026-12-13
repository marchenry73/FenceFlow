// A LOST REPLY NEVER MAKES A SECOND JOB, COST OR CATALOG ITEM.
//
// The same fault as a612 in three more places. The save lands, the reply is
// lost, the office presses again: the new client's job was made twice, a
// delivery fee was charged to the job twice, a part was in the catalog twice.
//
// The real functions run here against made-up tables that keep the real rule:
// one row per sync_id. No network.
//
// Run:  node --test tests/a613-a-lost-reply-never-makes-a-second-job-or-cost.test.mjs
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

const INDEX = { jobs: "jobs_company_sync_id_idx", expenses: "expenses_company_sync_idx",
  material_items: "material_items_company_sync_idx" };

/** `forget` plants the old behaviour: every press is a new id. */
function office({ forget = false, thrown = false } = {}) {
  const tables = { jobs: [], expenses: [], material_items: [] }, msgs = [];
  let lose = 0, id = 0, repriced = 0;
  const insert = (table, row) => {
    const dup = tables[table].some((r) => r.sync_id === row.sync_id);
    if (!dup) tables[table].push({ ...row });
    if (lose > 0 && thrown) { lose--; throw new TypeError("Failed to fetch"); }
    if (lose > 0) { lose--; return { data: null, error: { message: "TypeError: Failed to fetch", code: "" } }; }
    if (dup) return { data: null, error: { code: "23505",
      message: `duplicate key value violates unique constraint "${INDEX[table]}"` } };
    return { data: { ...row }, error: null };
  };
  const els = {};
  const $ = (k) => (els[k] ||= { value: "", disabled: false });
  const wiz = { job: null, revisit: false };
  const env = {
    $, wiz, jobs: [], expenses: [], openJob: { sync_id: "job-1" }, profile: { company_id: "co-1" },
    canEdit: () => true, num: (v) => Number(v) || 0, numOr: (v, d) => (v === "" ? d : Number(v)),
    msg: (box, text, kind) => msgs.push({ text, kind }), tr: (k) => k,
    crypto: { randomUUID: () => "uuid-" + ++id },
    companySettingsRow: async () => ({ ok: true, settings: {} }), settingOr: (s, k, d) => d,
    document: { querySelector: () => null },
    renderJobCosts() {}, loadAll: async () => {}, wizRefreshJob() {}, wizRunDryRun: async () => { repriced++; },
    wizPatchJob: async (p) => { Object.assign(tables.jobs.find((j) => j.sync_id === wiz.job.sync_id), p); return { error: null }; },
    db: { from: (table) => ({
      // Sent when awaited, as the library does it.
      insert: (row) => ({
        then: (ok, no) => (async () => insert(table, row))().then(ok, no),
        select: () => ({ maybeSingle: async () => insert(table, row) }),
      }),
      select: () => {
        const want = {};
        const q = { eq: (k, v) => { want[k] = v; return q; },
          maybeSingle: async () => ({ error: null,
            data: tables[table].find((r) => Object.entries(want).every(([k, v]) => r[k] === v)) || null }) };
        return q;
      },
    }) },
  };
  const names = Object.keys(env);
  const fns = new Function(...names, "let wizCatAdding = false;\n"
    + [grab("wizSaveWho"), grab("addJobCost"), grab("wizAddCatalogItem")].join("\n")
    + "\nreturn { who: wizSaveWho, cost: addJobCost, item: wizAddCatalogItem };")(...names.map((n) => env[n]));
  const press = async (f, ...a) => {
    if (forget) { delete wiz.newJobId; fns.cost.unanswered = fns.item.unanswered = null; }
    return f(...a);
  };
  return { tables, msgs, $, wiz, env, loseNext: () => { lose = 1; }, repriced: () => repriced,
    who: () => press(fns.who), cost: () => press(fns.cost), item: () => press(fns.item, 0, "PANEL", "VINYL") };
}

const fill = (o) => {
  Object.assign(o.$("wz_customer_name"), { value: "A. Homeowner" }); o.$("wz_phone").value = "555";
  o.$("jc_amount").value = "85"; o.$("jc_kind").value = "DELIVERY"; o.$("jc_desc").value = "Truck";
  o.$("wz_cat_name_0").value = "Panel"; o.$("wz_cat_price_0").value = "50";
  return o;
};

test("new client: the reply is lost, Next again: one job, and the wizard goes on with it", async () => {
  const o = fill(office()); o.loseNext();
  assert.equal(await o.who(), false);
  assert.equal(o.tables.jobs.length, 1, "control: the first Next did make it");
  o.$("wz_phone").value = "555-0100";
  assert.equal(await o.who(), true);
  assert.equal(o.tables.jobs.length, 1, "not two jobs for one customer");
  assert.equal(o.wiz.job.sync_id, o.tables.jobs[0].sync_id);
  assert.equal(o.tables.jobs[0].phone, "555-0100", "what was put right in between is saved");
  assert.equal(o.tables.jobs[0].status, "DRAFT");
  assert.equal(o.env.jobs.length, 1);
});

test("job cost: the reply is lost, Add again: one cost, shown once", async () => {
  const o = fill(office()); o.loseNext();
  await o.cost();
  assert.equal(o.msgs.at(-1).kind, "err");
  await o.cost();
  assert.equal(o.tables.expenses.length, 1, "not charged to the job twice");
  assert.equal(o.env.expenses.length, 1);
  assert.deepEqual(o.msgs.at(-1), { text: "jobCostAddedMsg", kind: "ok" });
});

test("job cost: a different cost after a lost one is its own row, and the lost one is kept", async () => {
  const o = fill(office()); o.loseNext();
  await o.cost();
  o.$("jc_amount").value = "40"; o.$("jc_desc").value = "Permit run";
  await o.cost();
  assert.deepEqual(o.tables.expenses.map((e) => e.amount), [85, 40]);
});

test("job cost: the same fee twice on purpose is still two costs", async () => {
  const o = fill(office());
  await o.cost(); fill(o); await o.cost();
  assert.equal(o.tables.expenses.length, 2);
});

test("catalog item from the estimate: the reply is lost, Add again: one item, and it re-prices", async () => {
  const o = fill(office()); o.loseNext();
  await o.item();
  assert.equal(o.repriced(), 0);
  await o.item();
  assert.equal(o.tables.material_items.length, 1);
  assert.equal(o.repriced(), 1);
});

test("the same when the lost reply is thrown instead of returned", async () => {
  for (const [what, table] of [["cost", "expenses"], ["item", "material_items"]]) {
    const o = fill(office({ thrown: true })); o.loseNext();
    await o[what]();
    assert.equal(o.msgs.at(-1).kind, "err");
    await o[what]();
    assert.equal(o.tables[table].length, 1, table);
  }
});

test("PLANTED: with a new id on each press all three are doubled", async () => {
  for (const [what, table] of [["who", "jobs"], ["cost", "expenses"], ["item", "material_items"]]) {
    const o = fill(office({ forget: true })); o.loseNext();
    await o[what](); await o[what]();
    assert.equal(o.tables[table].length, 2, table + ": the defect");
  }
});

test("the live tables keep one row per id, under the names the page looks for", () => {
  const live = readFileSync("supabase/dev/fingerprint-prod.txt", "utf8");
  for (const [table, index] of Object.entries(INDEX))
    assert.ok(live.includes(`CREATE UNIQUE INDEX ${index} ON public.${table} USING btree (company_id, sync_id)`), index);
});
