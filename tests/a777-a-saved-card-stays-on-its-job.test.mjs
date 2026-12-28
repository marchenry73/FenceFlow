// a777: a saved card stays on the job whose customer saved it (r133).
//
// r40's five card columns on jobs were held by nothing, so a sales or manager
// login could copy customer X's Stripe ids onto job Y and "Charge card on file"
// took X's money. r133 holds them for every caller but the backend. Postgres
// was not run here (PGlite is not on this PC): the SQL is read for the rule's
// shape, and the clients are read to prove the hold can never swallow a write
// a screen of ours makes.
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const SQL = read("supabase_r133_saved_card_stays_on_its_job.sql");
const CARD = ["stripe_customer_id", "stripe_payment_method_id", "card_consent_at", "card_brand", "card_last4"];
const fnBody = SQL.slice(SQL.indexOf("create or replace function public.hold_saved_card_columns"), SQL.indexOf("comment on function"));

test("r133 is marked NOT APPLIED, re-runnable, and says how to undo it", () => {
  assert.match(SQL, /NOT APPLIED/);
  assert.match(SQL, /drop trigger if exists jobs_saved_card_held on public\.jobs;\s+create trigger jobs_saved_card_held\s+before insert or update on public\.jobs\s+for each row execute function public\.hold_saved_card_columns\(\)/);
  assert.match(SQL, /TO UNDO:[\s\S]*drop function if exists public\.hold_saved_card_columns\(\)/);
});

test("only the backend is let through: no claims, or the service role; never EDIT_JOBS or the owner", () => {
  assert.match(fnBody, /claims text := nullif\(current_setting\('request\.jwt\.claims', true\), ''\)/);
  assert.match(fnBody, /if claims is null or public\.is_service_role\(\) then\s+return new;/);
  assert.doesNotMatch(fnBody, /has_permission|OWNER|current_user|auth\.uid/);
  // Definer: is_service_role() is revoked from anon, and the claims do not change.
  assert.match(fnBody, /security definer/);
});

test("every one of the five is held at OLD on UPDATE and set to null on INSERT", () => {
  const ins = fnBody.slice(fnBody.indexOf("if tg_op = 'INSERT' then"), fnBody.indexOf("end if;", fnBody.indexOf("if tg_op = 'INSERT' then")));
  const upd = fnBody.slice(fnBody.indexOf("end if;", fnBody.indexOf("if tg_op = 'INSERT' then")));
  for (const c of CARD) {
    assert.match(ins, new RegExp(`new\\.${c}\\s+:= null;`), `${c} not nulled on insert`);
    assert.match(upd, new RegExp(`new\\.${c}\\s+:= old\\.${c};`), `${c} not held on update`);
  }
  // r40 added exactly these card columns to jobs; a sixth would need adding here.
  const r40 = read("supabase_r40_auto_charge_balance.sql");
  const added = [...r40.matchAll(/add column if not exists (\w+)/g)].map(m => m[1]).filter(c => c !== "auto_charge_balance");
  assert.deepEqual(added.sort(), [...CARD].sort());
});

test("the one writer is stripe-webhook, through the service-role client", () => {
  const hook = read("supabase/functions/stripe-webhook/index.ts");
  const at = hook.indexOf("stripe_payment_method_id: pmId");
  assert.ok(at > 0);
  assert.match(hook.slice(hook.lastIndexOf("await", at), at), /admin\.from\("jobs"\)\.update\(/);
  assert.match(hook, /const admin = createClient\(\s*Deno\.env\.get\("SUPABASE_URL"\)!,\s*Deno\.env\.get\("SUPABASE_SERVICE_ROLE_KEY"\)!/);
});

test("no page, phone file or other function writes a card column (the hold would swallow it)", () => {
  const files = [];
  const walk = dir => {
    for (const e of readdirSync(new URL("../" + dir, import.meta.url), { withFileTypes: true })) {
      const p = dir + "/" + e.name;
      if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== "build") walk(p); }
      else if (/\.(html|mjs|js|ts|kt)$/.test(e.name)) files.push(p);
    }
  };
  walk("website"); walk("supabase/functions"); walk("app/src/main");
  const writers = files.filter(p => p !== "supabase/functions/stripe-webhook/index.ts")
    .filter(p => /\b(stripe_payment_method_id|stripe_customer_id|card_consent_at)\s*:/.test(read(p)))
    // the companies table has its own stripe_customer_id (the subscription), not a card on a job
    .filter(p => p !== "supabase/functions/create-checkout-session/index.ts");
  assert.deepEqual(writers, []);
});
