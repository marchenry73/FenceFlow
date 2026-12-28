// a779: a catalog row added by a login that cannot see money has no price (r135).
//
// The UPDATE hold on material_items.unit_price never looked at an INSERT, so a
// crew login could plant a $1 panel and the engine (cheapest priced row of the
// nearest width) priced every later quote with it. The obvious fix,
// hold_money_columns('unit_price') on INSERT, would have zeroed the 92-row
// starting catalog of every new company (seeded inside the sign-up call before
// the caller is an owner). This pins the shape that avoids that. Postgres was
// not run here (PGlite is not on this PC).
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const SQL = read("supabase_r135_crew_add_catalog_rows_without_a_price.sql");
const fn = SQL.slice(SQL.indexOf("create or replace function public.zero_untrusted_catalog_price"), SQL.indexOf("comment on function"));

test("r135 is NOT APPLIED, a BEFORE INSERT trigger only, and says how to undo it", () => {
  assert.match(SQL, /NOT APPLIED/);
  assert.match(SQL, /drop trigger if exists "00_zero_new_material_price" on public\.material_items;\s+create trigger "00_zero_new_material_price"\s+before insert on public\.material_items\s+for each row execute function public\.zero_untrusted_catalog_price\(\)/);
  assert.match(SQL, /TO UNDO:[\s\S]*drop function if exists public\.zero_untrusted_catalog_price\(\)/);
});

test("it judges current_user (INVOKER), so the definer seed of a new company keeps its prices", () => {
  assert.match(fn, /security invoker/);
  assert.doesNotMatch(fn, /security definer|request\.jwt\.claims|money_caller_trusted|hold_money_columns/);
  assert.match(fn, /if current_user not in \('authenticated', 'anon'\) then\s+return new;/);
  assert.match(fn, /if coalesce\(public\.has_permission\('SEE_MONEY'\), false\) then\s+return new;/);
  assert.match(fn, /new\.unit_price := 0;/);
  // The seed really is a definer, called from a definer trigger on companies.
  const r20 = read("supabase_r20_seed_new_company_catalog.sql");
  const seed = r20.slice(r20.lastIndexOf("create or replace function public.seed_starting_catalog"));
  assert.match(seed.slice(0, 200), /security definer/);
  const trig = r20.slice(r20.lastIndexOf("create or replace function public.companies_seed_catalog_trigger"));
  assert.match(trig.slice(0, 200), /security definer/);
});

test("a row at 0 never wins over a priced one, in both engines", () => {
  assert.match(read("app/src/main/java/com/fenceestimator/app/estimate/EstimateEngine.kt"), /val priced = candidates\.filter \{ it\.unitPrice > 0\.0 \}\s+val pool = priced\.ifEmpty \{ candidates \}/);
  assert.match(read("supabase/functions/_shared/pricing/line-items.ts"), /const priced = candidates\.filter\(\(c\) => c\.unitPrice > 0\.0\);/);
});

test("the phone uploads its catalog only when it may see money, so no honest upload is zeroed", () => {
  const sync = read("app/src/main/java/com/fenceestimator/app/cloud/EntitySync.kt");
  assert.match(sync, /if \(scope == MoneyScope\.ALLOWED && !skipMoneySensitivePushes\) \{\s+step\("catalog"\)\s+\{ pushCatalog\(repository, companyId\) \}/);
  assert.match(read("app/src/main/java/com/fenceestimator/app/cloud/SyncScope.kt"), /rpc\("can_see_pay"\)/);
});
