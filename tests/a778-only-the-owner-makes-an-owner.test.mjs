// a778: only the owner makes an owner, or changes the owner (r134).
//
// profiles_manage lets a MANAGE_ACCESS holder update any colleague's profile
// with no column guard: set role OWNER on a second login, or strip the owner
// with '-MANAGE_ACCESS' overrides (has_permission reads overrides before the
// role). Postgres was not run here (PGlite is not on this PC): the rule is
// rewritten below as a JS twin of guard_owner_role's branches and checked
// against the SQL text, and the definer doors that make an owner are checked
// to stay outside it.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const SQL = read("supabase_r134_only_the_owner_makes_an_owner.sql");
const fn = SQL.slice(SQL.indexOf("create or replace function public.guard_owner_role"), SQL.indexOf("comment on function"));

// The SQL's branches, in order, as a JS twin. Returns true when the write passes.
function passes({ currentUser, oldRow, newRow, callerIsOwnerOfCompany }) {
  if (!["authenticated", "anon"].includes(currentUser)) return true;
  if (newRow.role === oldRow.role && (oldRow.role !== "OWNER" || newRow.overrides === oldRow.overrides)) return true;
  if (newRow.role !== "OWNER" && oldRow.role !== "OWNER") return true;
  return callerIsOwnerOfCompany;
}

const crew = { role: "CREW", overrides: "" };
const owner = { role: "OWNER", overrides: "" };
const rest = { currentUser: "authenticated", callerIsOwnerOfCompany: false };

test("a manager with MANAGE_ACCESS cannot make an owner, demote the owner, or strip the owner's access", () => {
  assert.equal(passes({ ...rest, oldRow: crew, newRow: { ...crew, role: "OWNER" } }), false);
  assert.equal(passes({ ...rest, oldRow: owner, newRow: { ...owner, role: "CREW" } }), false);
  assert.equal(passes({ ...rest, oldRow: owner, newRow: { ...owner, overrides: "-MANAGE_ACCESS,-SEE_MONEY" } }), false);
});

test("what profiles_manage is for still works: non-owners' roles and overrides, and the owner's row echoed back", () => {
  assert.equal(passes({ ...rest, oldRow: crew, newRow: { role: "FOREMAN", overrides: "+SEE_MONEY" } }), true);
  assert.equal(passes({ ...rest, oldRow: { role: "MANAGER", overrides: "" }, newRow: crew }), true);
  assert.equal(passes({ ...rest, oldRow: owner, newRow: { ...owner } }), true);
});

test("the owner, and every definer door, are not stopped", () => {
  assert.equal(passes({ ...rest, callerIsOwnerOfCompany: true, oldRow: crew, newRow: { ...crew, role: "OWNER" } }), true);
  assert.equal(passes({ ...rest, currentUser: "postgres", oldRow: { role: "CREW", overrides: "" }, newRow: owner }), true);
});

test("the SQL holds the same branches, as INVOKER (current_user means the caller only there)", () => {
  assert.match(SQL, /NOT APPLIED/);
  assert.match(fn, /security invoker/);
  assert.doesNotMatch(fn, /security definer/);
  assert.match(fn, /if current_user not in \('authenticated', 'anon'\) then\s+return new;/);
  assert.match(fn, /new\.role is not distinct from old\.role\s+and \(old\.role::text <> 'OWNER'\s+or new\.permission_overrides is not distinct from old\.permission_overrides\) then\s+return new;/);
  assert.match(fn, /if new\.role::text <> 'OWNER' and old\.role::text <> 'OWNER' then\s+return new;/);
  assert.match(fn, /p\.id = auth\.uid\(\)\s+and p\.role::text = 'OWNER'\s+and p\.company_id = old\.company_id/);
  assert.match(fn, /errcode = '42501', hint = 'owner_role_is_the_owners'/);
  assert.match(SQL, /drop trigger if exists profiles_owner_stays_the_owners on public\.profiles;\s+create trigger profiles_owner_stays_the_owners\s+before update on public\.profiles/);
});

test("the doors that make the CALLER an owner are SECURITY DEFINER, so the direct-path test leaves them alone", () => {
  for (const f of ["supabase_company_setup_patch.sql", "supabase_setup_code_patch.sql"]) {
    const s = read(f);
    const at = s.lastIndexOf("role = 'OWNER'");
    assert.ok(at > 0, f);
    const head = s.slice(s.lastIndexOf("create or replace function", at), at);
    assert.match(head, /security definer/i, `${f}: the function that sets OWNER is not a definer`);
  }
});

test("the phone's Access screen never offers OWNER, so an honest save is never refused", () => {
  const screen = read("app/src/main/java/com/fenceestimator/app/ui/account/AccountScreen.kt");
  assert.match(screen, /\.filter \{ it != com\.fenceestimator\.app\.cloud\.UserRole\.OWNER \}/);
});
