// a604 -- APPROVING ONLINE STARTS THE THREE DAYS TO CANCEL (owner, 12 December 2026).
//
// scripts/test-cancel-window-sql.mjs runs the real SQL in a throwaway database.
// This holds what can be checked with no database: r92 is r84 plus those two
// changes and nothing else, and it opens nothing. Pure.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const strip = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/--[^\n]*/g, "").replace(/\s+/g, " ");
const r84 = strip("supabase_r84_customer_asks_to_cancel.sql"), r92 = strip("supabase_r92_online_approval_starts_the_right_to_cancel.sql");
const body = (sql, name, end) => { const at = sql.indexOf(`create or replace function public.${name}(`); assert.ok(at >= 0, name); return sql.slice(at, sql.indexOf(end, at)); };

test("r92 is r84 with the start of the days and the feet changed, and nothing else", () => {
  const terms = body(r92, "job_cancellation_terms", "$$;")
    .replace(", lateral (select public.agreement_started_at(j.signed_at, public.online_approval_at(j)) as started) a", "")
    .replaceAll("a.started", "j.signed_at").replace("public.agreed_feet(j)", "coalesce(j.signed_linear_feet, 0)::numeric");
  assert.equal(terms, body(r84, "job_cancellation_terms", "$$;"));
  const freeze = body(r92, "freeze_cancellation_retained", "end $$;")
    .replace(" v_started timestamptz := public.agreement_started_at(new.signed_at, public.online_approval_at(new));", "")
    .replaceAll("v_started", "new.signed_at").replace("public.agreed_feet(new)", "coalesce(new.signed_linear_feet, 0)::numeric");
  assert.equal(freeze, body(r84, "freeze_cancellation_retained", "end $$;"));
});

test("it grants nothing, drops nothing, and commits as one piece", () => {
  assert.doesNotMatch(r92, /\bgrant\b|\bdrop\b|\balter\b|\bdelete from\b/);
  assert.match(r92, /revoke all on function public\.agreed_feet\(public\.jobs\) from public, anon, authenticated;/);
  assert.equal((r92.match(/\bbegin;/g) || []).length, 1);
  assert.equal((r92.match(/\bcommit;/g) || []).length, 1);
});
