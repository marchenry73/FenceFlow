// "CREATE MY COMPANY" IN TWO TABS MAKES ONE COMPANY (r94).
//
// No Postgres here, so this holds what the text can prove: r94 is r75's function
// plus a lock and the "you already made it" answer, in an order that works, and
// nothing else. The waiting itself has NOT been run anywhere.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const strip = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/--[^\n]*/g, "").replace(/\s+/g, " ");
const r94 = strip("supabase_r94_one_person_makes_one_company.sql"), r75 = strip("supabase_r75_first_month_free.sql");
const fn = (sql) => { const at = sql.indexOf("create or replace function public.create_company_with_owner("); assert.ok(at >= 0); return sql.slice(at, sql.indexOf("end $function$;", at)); };
const LOCK = "perform pg_advisory_xact_lock(hashtextextended('create_company:' || auth.uid()::text, 0)); ";

test("r94 is r75 with the lock and the second answer, and nothing else", () => {
  const at = fn(r94).indexOf("select c.id into"), end = fn(r94).indexOf("if exists (select 1 from profiles", at);
  assert.ok(at > 0 && end > at);
  assert.equal((fn(r94).slice(0, at) + fn(r94).slice(end)).replace(LOCK, ""), fn(r75));
});

test("the lock comes after the sign-in check and before anything is read", () => {
  const body = fn(r94), lock = body.indexOf(LOCK);
  assert.ok(lock > body.indexOf("You must be signed in"));
  assert.ok(lock < body.indexOf(" from profiles"));
  // A function marked stable would not see what the first call saved.
  assert.doesNotMatch(body, /\b(stable|immutable)\b/);
});

test("only the owner's own, just-made company of the same name is handed back", () => {
  const ask = fn(r94).slice(fn(r94).indexOf("select c.id into"), fn(r94).indexOf("return new_company_id"));
  for (const must of ["p.id = auth.uid()", "p.role = 'OWNER'", "trim(c.name) = trim(company_name)", "c.created_at > now() - interval '10 minutes'"]) assert.ok(ask.includes(must), must);
  assert.match(fn(r94), /raise exception 'You already belong to a business\.'/);
});

test("it changes no grant, drops nothing, and commits as one piece", () => {
  assert.doesNotMatch(r94, /\bgrant\b|\brevoke\b|\bdrop\b|\balter\b|\bdelete\b/);
  assert.equal((r94.match(/\bbegin;/g) || []).length, 1);
  assert.equal((r94.match(/\bcommit;/g) || []).length, 1);
});
