// a826: two refunds booked in the same moment could leave the job with one of
// them in its total (review of 1 Jan 2027). r148 (NOT APPLIED) locks the job
// before the ledger is added up.
//
// No Postgres on this PC: this runs r148's own anchor and line on the two
// bodies the repo has of recompute_job_totals, and checks where the lock lands.
// That two writers really wait for each other is for the copy (the file says how).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const R148 = read("supabase_r148_two_ledger_writes_at_once.sql");
const anchor = R148.match(/anchor text := '([^']+)';/)[1], lock = R148.match(/lock_line text := '([^']+)';/)[1];

for (const [file, end] of [["supabase_r19_function_doors.sql", "$function$;"], ["supabase_job_totals_authority_patch.sql", "$$;"]]) {
  test(`the lock lands once, before the sum, in the body of ${file}`, () => {
    const all = read(file), from = all.indexOf("create or replace function public.recompute_job_totals");
    const body = all.slice(from, all.indexOf(end, from));
    assert.equal(body.split(anchor).length, 2, "the anchor is there once");
    const after = body.replace(anchor, anchor + "\n" + lock);
    assert.ok(after.indexOf(lock) < after.indexOf("from payment_records"), "before the ledger is read");
    assert.ok(after.indexOf(lock) < after.indexOf("update jobs"));
    assert.equal(after.replace("\n" + lock, ""), body, "nothing else changes");
  });
}

test("r148 is marked NOT APPLIED, changes nothing it does not recognise, and gives up on a busy table", () => {
  assert.match(R148, /STATUS: NOT APPLIED/);
  assert.match(R148, /if n <> 1 then\s*raise exception/);
  assert.match(R148, /set local lock_timeout = '5s';/);
  assert.match(lock, /^perform 1 from public\.jobs where company_id = co and sync_id = job_sid for no key update;$/);
  assert.doesNotMatch(R148.replace(/--.*$/gm, ""), /\b(delete|insert|drop|truncate)\b/i);
});
