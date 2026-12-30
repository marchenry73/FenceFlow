// Three access gaps inside one company, found by reading on 28 Dec:
//   r141: a mail note could be written under a colleague's name, and any login
//         on the job, crew included, could mark a customer "told";
//   r142: crew could read the price agreed before a drawing changed.
// Neither file is applied, and Postgres is not run here: the SQL is read. The
// office's half is run: it asks the new function, and reads the column as
// before while the function is not there, so either can go out first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SRC = read("website/dashboard.html");
const R141 = read("supabase_r141_a_note_keeps_its_author_and_the_office_marks_told.sql");
const R142 = read("supabase_r142_the_earlier_agreed_price_is_money.sql");
const grab = (name) => {
  const at = SRC.indexOf("\nasync function " + name + "(");
  assert.ok(at > 0, name);
  return SRC.slice(at, SRC.indexOf("\n}\n", at) + 3);
};

function totals({ rpc, table, seesMoney = true }) {
  const asked = [];
  const db = {
    rpc: async (name, args) => { asked.push([name, args]); return rpc(); },
    from: (t) => ({ select: (c) => ({ eq: async (k, v) => { asked.push([t, c, k, v]); return table(); } }) }),
  };
  const fn = new Function("db", "canSeeMoney", "console", grab("reapprovalPriorTotals") + "\nreturn reapprovalPriorTotals;")(
    db, () => seesMoney, { warn() {} });
  return { fn, asked };
}
const rows = { data: [{ id: "a", prior_contract_total: 4200 }], error: null };

test("the office asks the function, once r142 is there", async () => {
  const r = totals({ rpc: () => rows, table: () => assert.fail("no column read") });
  assert.equal((await r.fn("j1")).get("a"), 4200);
  assert.deepEqual(r.asked, [["reapproval_prior_totals", { p_job_id: "j1" }]]);
});

test("before r142 it reads the column, as it does today", async () => {
  const r = totals({ rpc: () => ({ data: null, error: { code: "PGRST202" } }), table: () => rows });
  assert.equal((await r.fn("j1")).get("a"), 4200);
  assert.deepEqual(r.asked[1], ["quote_reapprovals", "id,prior_contract_total", "job_id", "j1"]);
});

test("somebody who may not see money asks for nothing; a failure leaves the rows without a price, never throws", async () => {
  const crew = totals({ seesMoney: false });
  assert.equal((await crew.fn("j1")).size, 0);
  assert.deepEqual(crew.asked, []);
  assert.equal((await totals({ rpc: () => ({ data: null, error: { code: "42501" } }) }).fn("j1")).size, 0);
  assert.equal((await totals({ rpc: () => { throw new Error("offline"); } }).fn("j1")).size, 0);
});

test("the history itself no longer names the column, or r142 would empty the whole list", () => {
  const load = grab("loadReapprovalHistory");
  const select = load.slice(load.indexOf(".select("), load.indexOf(".eq('job_id'"));
  assert.doesNotMatch(select, /prior_contract_total/);
  assert.match(load, /r\.prior_contract_total = totals\.get\(r\.id\) \?\? null/);
  const restore = SRC.slice(SRC.indexOf("check = await db.from('quote_reapprovals')")).slice(0, 200);
  assert.match(restore, /\.select\('id,resolved_at'\)/);
});

test("nothing else signed in reads the whole row: the phone names its columns", () => {
  const phone = read("app/src/main/java/com/fenceestimator/app/ui/jobs/JobDetailViewModel.kt")
    + read("app/src/main/java/com/fenceestimator/app/ui/jobs/JobDetailScreen.kt");
  const reads = phone.split('from("quote_reapprovals")').slice(1).map((s) => s.slice(0, 260));
  assert.equal(reads.length, 2);
  for (const r of reads) {
    assert.match(r, /select\(\s*(io\.github\.jan\.supabase\.postgrest\.query\.)?Columns\.(raw|list)\(/);
    assert.doesNotMatch(r, /prior_contract_total/);
  }
});

test("r142: by permission, own company, visible jobs; the column is taken from signed-in callers and checked", () => {
  assert.match(R142, /NOT APPLIED/);
  assert.match(R142, /has_permission\('SEE_MONEY'\)/);
  assert.match(R142, /q\.company_id = public\.current_company_id\(\)/);
  assert.match(R142, /my_visible_job_sync_ids\(\)/);
  assert.match(R142, /revoke select on public\.quote_reapprovals from anon, authenticated/);
  assert.match(R142, /attname <> 'prior_contract_total'/);
  assert.match(R142, /revoke all\s+on function public\.reapproval_prior_totals\(uuid\) from public, anon/);
});

test("r141: the writer is the caller, the backend is exempt, and told needs company email", () => {
  assert.match(R141, /NOT APPLIED/);
  assert.match(R141, /if claims is null or public\.is_service_role\(\) then\s+return new;/);
  assert.match(R141, /new\.author_id := auth\.uid\(\)/);
  // Held, but for the "on delete set null" of a person who was removed.
  assert.match(R141, /if new\.author_id is not null\s+or exists \(select 1 from public\.profiles p where p\.id = old\.author_id\) then\s+new\.author_id := old\.author_id;/);
  assert.match(R141, /before insert or update on public\.mail_thread_notes/);
  assert.match(R141, /as restrictive for update to authenticated\s+using \(coalesce\(\(select public\.can_use_company_mail\(\)\), false\)\)/);
  // The office writes the mark in one place, after an email was sent.
  assert.equal(SRC.split("from('quote_reapprovals').update(").length - 1, 1);
  assert.match(grab("markReapprovalToldAfterEmail"), /from\('quote_reapprovals'\)\.update\(patch\)/);
});
