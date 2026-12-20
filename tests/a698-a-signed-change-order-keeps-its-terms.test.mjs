// a698: supabase_r121 (NOT APPLIED) -- a signed change order keeps the terms
// it was signed for when a stale phone pushes it.
//
// There is no Postgres on this machine, so the trigger is read, not run: this
// pins its shape and the two facts about the phone it relies on. The real test
// is the list of checks at the bottom of the SQL file, on a local copy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const sql = read("supabase_r121_signed_change_order_keeps_its_terms.sql");
const body = sql.slice(sql.indexOf("$function$"), sql.lastIndexOf("$function$"));

test("r121 says it is not applied, and how to undo it", () => {
  assert.match(sql.split("\n").slice(0, 6).join("\n"), /NOT APPLIED/);
  assert.match(sql, /UNDO:[\s\S]*drop trigger if exists "01_hold_signed_change_order_terms"/);
  assert.match(sql, /^begin;$/m);
  assert.match(sql, /^commit;$/m);
});

test("only a row that stays signed with the same signature is held, and never for the service role", () => {
  assert.match(body, /old\.signed_at is not null/);
  assert.match(body, /new\.signed_at is not null/);
  // Same signature, to the millisecond (review 20 Dec): the phone sends back a
  // microsecond date cut to milliseconds, and a plain comparison read that as
  // a new signature and let its terms through.
  assert.match(body, /date_trunc\('milliseconds', new\.signed_at\) = date_trunc\('milliseconds', old\.signed_at\)/);
  assert.ok(!/new\.signed_at is not distinct from old\.signed_at/.test(body), "an exact comparison misses the phone's copy");
  assert.match(body, /not public\.is_service_role\(\)/);
  for (const c of ["description", "additional_feet", "additional_cost", "material_cost"]) {
    assert.match(body, new RegExp(`new\\.${c}\\s*:= old\\.${c};`), c);
  }
  assert.ok(!/raise exception/i.test(body), "held quietly: a refusal would stop the phone's whole batch");
  assert.ok(!/signed_at\s*:=/.test(body), "the signature itself is never touched");
});

test("it fires on update only, after the money hold", () => {
  assert.match(sql, /create trigger "01_hold_signed_change_order_terms"\s+before update on public\.change_orders/);
  assert.ok("01_hold_signed_change_order_terms" > "00_hold_change_order_costs", "Postgres fires same-event triggers by name");
});

test("the phone clears the signature when it sends new terms, which r121 lets through", () => {
  const edits = read("app/src/main/java/com/fenceestimator/app/data/ChangeOrderEdits.kt");
  const withTerms = edits.slice(edits.indexOf("fun ChangeOrder.withTerms"), edits.indexOf("fun ChangeOrder.signedFor"));
  assert.match(withTerms, /signedAt = null/);
  assert.match(withTerms, /signatureClearedAt = /);
  // And a phone holding the order unsigned leaves signed_at out of its push,
  // which is the write r121 holds.
  const sync = read("app/src/main/java/com/fenceestimator/app/cloud/EntitySync.kt");
  assert.match(sync, /fun changeOrdersInSameColumnBatches/);
});

test("the phone keeps a signing date to the millisecond, the precision r121 compares at", () => {
  const time = read("app/src/main/java/com/fenceestimator/app/cloud/CloudTime.kt");
  assert.match(time, /toEpochMilli\(\)/);
  assert.match(time, /fun format\(millis: Long\): String = Instant\.ofEpochMilli\(millis\)\.toString\(\)/);
});
