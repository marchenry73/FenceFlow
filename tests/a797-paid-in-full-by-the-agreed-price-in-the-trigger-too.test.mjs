// a797 -- PAID IN FULL IS MEASURED AGAINST THE AGREED PRICE, IN THE TRIGGER TOO.
//
// a781 made both webhooks rank a payment against what the customer agreed to.
// hold_money_columns(), which ranks it again on every save by a manager or a
// salesperson, still used contract_total, so a deposit could read "Paid in
// full". r139 (NOT APPLIED) changes that one expression in the live body.
//
// No Postgres here: this runs r139's own anchor and replacement on the repo's
// last copy of the body (20 Nov). The live fingerprint is from 28 Sep, before
// that body, so whether they match is for r139's own "once or nothing" check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const R139 = read("supabase_r139_paid_in_full_by_the_agreed_price.sql");
const A4 = read("supabase_a4_record_money_follows_the_ledger.sql");
const LIVE = read("supabase/dev/fingerprint-prod.txt");

const from = A4.indexOf("create or replace function public.hold_money_columns()");
const BODY = A4.slice(A4.indexOf("as $$", from) + 5, A4.indexOf("end $$;", from) + 4);
const anchor = /anchor text := '([^']*)';/.exec(R139)[1];
const replacement = /regexp_replace\(d, anchor, '([^']*)'\)/.exec(R139)[1];

test("production had r7's function to call (fingerprint of 28 Sep)", () => {
  assert.match(LIVE, /FUNC job_anchored_total\(j jobs\) returns=numeric/);
});

test("the anchor is found exactly once, and only that line changes", () => {
  assert.equal((BODY.match(new RegExp(anchor, "g")) || []).length, 1);
  const after = BODY.replace(new RegExp(anchor), replacement);
  const was = BODY.split("\n"), now = after.split("\n");
  const moved = now.filter((l, i) => l !== was[i]);
  assert.equal(was.length, now.length);
  assert.deepEqual(moved.map((l) => l.trim()), ["v_total := coalesce(public.job_anchored_total(old), old.contract_total, 0);"]);
  // The second run's test, and that the first run's body passes it.
  assert.match(R139, /if position\('job_anchored_total\(old\)' in d\) = 0 then/);
  assert.ok(after.includes("job_anchored_total(old)") && !BODY.includes("job_anchored_total(old)"));
});

test("it is reached only for jobs: the tables with their own column list never get there", () => {
  const at = BODY.search(new RegExp(anchor));
  const gate = BODY.lastIndexOf("if guard_received and not public.record_money_trusted() then", at);
  assert.ok(gate > 0 && BODY.includes("guard_received boolean := tg_nargs = 0;"));
  const bare = LIVE.split("\n").filter((l) => /EXECUTE FUNCTION hold_money_columns\(\)/.test(l));
  assert.equal(bare.length, 1);
  assert.match(bare[0], / ON public\.jobs /);
});

test("r139 is marked NOT APPLIED, edits in place, checks what it calls first, and looks for what must stay", () => {
  assert.match(R139, /NOT APPLIED/);
  assert.doesNotMatch(R139, /create (or replace )?function|drop function|^\s*(update|delete|insert)\b/im);
  assert.ok(R139.indexOf("to_regprocedure('public.job_anchored_total(public.jobs)') is null") < R139.indexOf("execute d;"));
  assert.match(R139, /if n <> 1 then\s+raise exception/);
  const kept = [...R139.matchAll(/or position\('([^']+)' in s\) = 0/g)].map((m) => m[1]).filter((k) => k !== "SECURITY DEFINER");
  assert.ok(kept.length >= 3);
  for (const k of kept) assert.ok(BODY.includes(k), k);
});
