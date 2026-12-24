// a736: a drawing put back restores the approval for a signed-in caller too.
//
// A fence line of an approved quote is changed: the approval is withdrawn.
// The line is put back at the same price: reapp_restore_approval() is meant
// to put the approval back. Its UPDATE runs under app.reapproval_clear, but
// "00_hold_quote_gate" (hold_quote_gate_columns) lets that flag only take an
// approval AWAY: for every signed-in caller (the phone's sync, the office) it
// puts the restored quote_approved_at back to null, with no error, while the
// rest of the restore lands: the wait for a new yes is cleared, the history
// says "the approval stands", and the job is not approved. Only a caller with
// no request claims (psql, every trial script so far) got a real restore.
//
// supabase_r127 (NOT APPLIED) adds one branch to the hold. No Postgres on the
// shift PC, so the SQL is not run: this file turns the hold's own text, as it
// stands in each .sql file, into JavaScript statement by statement and runs
// THAT, so the live text shows the fault and r127's text shows the fix.
// Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const LIVE_FILE = read("supabase_reapproval_on_drawing_change.sql");
const R126 = read("supabase_r126_office_clears_the_phone_lock.sql");
const R127 = read("supabase_r127_a_drawing_put_back_restores_the_approval.sql");
const R8 = read("supabase_r8_restore_proof_whole_job.sql");
const PRINT = read("supabase/dev/fingerprint-prod.txt");

const md5 = (s) => createHash("md5").update(s).digest("hex");
const noComments = (s) => s.replace(/--.*$/gm, "");
const squash = (s) => s.replace(/\s+/g, " ").trim();
/** A function's body: what sits between its dollar quotes (pg_proc.prosrc). */
const body = (sql, name) => {
  const at = sql.indexOf(`create or replace function public.${name}(`);
  assert.ok(at >= 0, `${name} not found`);
  const tag = sql.slice(at).match(/\bas (\$\w*\$)/)[1];
  const from = sql.indexOf(tag, at) + tag.length;
  return sql.slice(from, sql.indexOf(tag, from));
};
const liveMd5 = (name) => PRINT.match(new RegExp(`^FUNC ${name}\\(.*body_md5=([0-9a-f]{32})$`, "m"))[1];

/**
 * The few plpgsql shapes these trigger bodies use, as JavaScript: if / else /
 * end if, "case when a then b else c end", ":=", "is [not] null", "is not
 * true", and / or, "return new". Anything else makes new Function throw, so a
 * body this cannot read fails loudly instead of passing.
 */
function asJs(plpgsql) {
  const operand = String.raw`((?:[\w.]+\((?:[^()]|\([^()]*\))*\))|[\w.]+)`;
  let s = noComments(plpgsql).trim();
  assert.match(s, /^begin\b[\s\S]*\bend;$/, "a begin ... end; body");
  s = s.replace(/^begin\b/, "").replace(/\bend;$/, "");
  s = s.replace(/\bupdate public\.\w+\s[^;]*;/g, "");          // another table's rows are not modelled
  s = s.replace(/\bpublic\./g, "").replace(/\bnew\b/g, "NEW").replace(/\bold\b/g, "OLD");
  s = s.replace(new RegExp(operand + String.raw`\s+is not null\b`, "g"), "($1 ≢ null)");
  s = s.replace(new RegExp(operand + String.raw`\s+is null\b`, "g"), "($1 ≡ null)");
  s = s.replace(new RegExp(operand + String.raw`\s+is not true\b`, "g"), "($1 ≢≢ true)");
  s = s.replace(/\bcase when\b([\s\S]*?)\bthen\b([\s\S]*?)\belse\b([\s\S]*?)\bend\b(?! if)/g, "(($1) ? ($2) : ($3))");
  s = s.replace(/:=/g, "≔").replace(/=/g, "===").replace(/≔/g, "=");
  s = s.replace(/≢≢/g, "!==").replace(/≢/g, "!=").replace(/≡/g, "==");
  s = s.replace(/\band\b/g, "&&").replace(/\bor\b/g, "||");
  s = s.replace(/\bend if;/g, "}").replace(/\bif\b([\s\S]*?)\bthen\b/g, "if ($1) {").replace(/\belse\b/g, "} else {");
  return s;
}

/** A trigger function from its SQL text. ctx: { claims, settings }. */
function trigger(plpgsql) {
  const fn = new Function("OLD", "NEW", "tg_op", "coalesce", "nullif", "current_setting", "is_service_role", asJs(plpgsql));
  return (op, oldRow, newRow, ctx) => {
    const settings = { "request.jwt.claims": ctx.claims ?? null, ...(ctx.settings ?? {}) };
    const coalesce = (...a) => a.find((v) => v != null) ?? null;
    const nullif = (a, b) => (a === b ? null : a);
    const current_setting = (k) => settings[k] ?? null;
    const is_service_role = () => !!ctx.claims && JSON.parse(ctx.claims).role === "service_role";
    return fn(oldRow && { ...oldRow }, { ...newRow }, op, coalesce, nullif, current_setting, is_service_role);
  };
}

const holdLive = trigger(body(LIVE_FILE, "hold_quote_gate_columns"));
const holdR126 = trigger(body(R126, "hold_quote_gate_columns"));
const holdR127 = trigger(body(R127, "hold_quote_gate_columns"));
const resolve10 = trigger(body(LIVE_FILE, "reapp_resolve_on_approval"));
/** "11_hold_reapproval_columns": inside a definer function current_user is the owner, so it lets the row through. */
const hold11 = (op, oldRow, newRow, ctx) => (ctx.insideDefiner ? newRow
  : { ...newRow, reapproval_required_at: oldRow.reapproval_required_at, reapproval_reason: oldRow.reapproval_reason });

/** One UPDATE of jobs through the BEFORE triggers in their name order. */
function updateJob(hold, stored, set, ctx) {
  let row = { ...stored, ...set };
  for (const t of [hold, resolve10, hold11]) row = t("UPDATE", stored, row, ctx);
  return row;
}

const SIGNED_IN = JSON.stringify({ role: "authenticated", sub: "u-1" });
const APPROVED_AT = "2026-12-01T15:00:00Z";
/** The job after a fence line was changed: approval withdrawn, waiting for a new yes. */
const WITHDRAWN = Object.freeze({
  quote_approved_at: null, quote_approved_name: "", quote_approved_without_phone_check: false,
  quote_phone_attempts: 3, quote_phone_locked_until: "2026-12-24T09:00:00Z",
  reapproval_required_at: "2026-12-20T10:00:00Z", reapproval_reason: "The drawing changed", reapproval_count: 1,
});
/** reapp_restore_approval's UPDATE, the same in r8, r10 and r93. */
const RESTORE_SET = Object.freeze({
  quote_approved_at: APPROVED_AT, quote_approved_name: "Pat Testonly", quote_approved_without_phone_check: true,
  reapproval_required_at: null, reapproval_reason: "",
});
const inRestore = (claims) => ({ claims, settings: { "app.reapproval_clear": "1" }, insideDefiner: true });

test("the reader of the SQL reads what it claims: known answers of the live hold", () => {
  const row = { ...WITHDRAWN, quote_approved_at: APPROVED_AT, quote_approved_name: "Pat", reapproval_required_at: null };
  // An ordinary signed-in save cannot approve, un-approve or touch the counters.
  const tried = holdLive("UPDATE", row, { ...row, quote_approved_at: null, quote_approved_name: "X", quote_phone_attempts: 0, quote_phone_locked_until: null }, { claims: SIGNED_IN });
  assert.deepEqual(tried, row);
  // The withdrawal (flag set) may take the approval away, and only that.
  const taken = holdLive("UPDATE", row, { ...row, quote_approved_at: null, quote_approved_name: "", quote_phone_attempts: 0 }, inRestore(SIGNED_IN));
  assert.equal(taken.quote_approved_at, null);
  assert.equal(taken.quote_phone_attempts, 3);
  // An INSERT by a signed-in caller starts unapproved; the service role and psql pass.
  assert.equal(holdLive("INSERT", null, { ...row }, { claims: SIGNED_IN }).quote_approved_at, null);
  assert.equal(holdLive("UPDATE", WITHDRAWN, row, { claims: JSON.stringify({ role: "service_role" }) }).quote_approved_at, APPROVED_AT);
  assert.equal(holdLive("UPDATE", WITHDRAWN, row, { claims: null }).quote_approved_at, APPROVED_AT);
  assert.throws(() => trigger("begin\n    perform something_else();\n    return new;\nend;"), SyntaxError, "an unknown statement is not read as nothing");
});

test("the bodies this file runs are the live ones (by the recorded hash), or r127 once it is in", () => {
  // fingerprint-prod.txt was taken on 28 Sep 2026. No file since restates the
  // hold except r126 and r127 (neither run); r93 (applied 12 Dec) restates the
  // restore with the same UPDATE, which the loop below pins for each version.
  const hold = liveMd5("hold_quote_gate_columns");
  assert.ok([md5(body(LIVE_FILE, "hold_quote_gate_columns")), md5(body(R127, "hold_quote_gate_columns"))].includes(hold),
    "fingerprint-prod.txt holds a hold_quote_gate_columns this repo does not have: read the live body before running r126 or r127");
  // The restore on record is r8's; r10 and r93 restate it with the same UPDATE.
  assert.equal(liveMd5("reapp_restore_approval"), md5(body(R8.slice(R8.lastIndexOf("create or replace function public.reapp_restore_approval(")), "reapp_restore_approval")));
  for (const f of ["supabase_r8_restore_proof_whole_job.sql", "supabase_r10_restore_change_order_latch.sql", "supabase_r93_a_job_with_no_saved_scale_is_measured_too.sql"]) {
    const sql = noComments(read(f));
    const fn = body(sql.slice(sql.lastIndexOf("create or replace function public.reapp_restore_approval(")), "reapp_restore_approval");
    assert.match(squash(fn), /perform set_config\('app\.reapproval_clear', '1', true\); update public\.jobs set quote_approved_at = q\.prior_approved_at, quote_approved_name = coalesce\(q\.prior_approved_name, ''\), quote_approved_without_phone_check = coalesce\(q\.prior_without_phone_check, false\), reapproval_required_at = null, reapproval_reason = '' where id = jid; perform set_config\('app\.reapproval_clear', '0', true\);/, f);
  }
});

test("THE FAULT, on the live text: a signed-in restore clears the wait and leaves the job unapproved", () => {
  const after = updateJob(holdLive, WITHDRAWN, RESTORE_SET, inRestore(SIGNED_IN));
  assert.equal(after.quote_approved_at, null, "the approval did not come back");
  assert.equal(after.quote_approved_name, "");
  assert.equal(after.reapproval_required_at, null, "but nobody is asked for a new yes any more");
  // Why no trial ever saw it: with no request claims the hold steps aside.
  const trial = updateJob(holdLive, WITHDRAWN, RESTORE_SET, inRestore(null));
  assert.equal(trial.quote_approved_at, APPROVED_AT);
});

test("r127: the same restore by a signed-in caller puts the approval back, counters untouched", () => {
  for (const hold of [holdR127, holdR126]) {
    const after = updateJob(hold, WITHDRAWN, { ...RESTORE_SET, quote_phone_attempts: 0, quote_phone_locked_until: null }, inRestore(SIGNED_IN));
    assert.equal(after.quote_approved_at, APPROVED_AT);
    assert.equal(after.quote_approved_name, "Pat Testonly");
    assert.equal(after.quote_approved_without_phone_check, true);
    assert.equal(after.reapproval_required_at, null);
    assert.equal(after.quote_phone_attempts, 3, "a restore is not a reset of the phone check");
    assert.equal(after.quote_phone_locked_until, WITHDRAWN.quote_phone_locked_until);
    // The withdrawal still works, and the service role and psql are as before.
    const approved = { ...WITHDRAWN, quote_approved_at: APPROVED_AT, quote_approved_name: "Pat", reapproval_required_at: null };
    const taken = updateJob(hold, approved, { quote_approved_at: null, quote_approved_name: "", quote_approved_without_phone_check: false, reapproval_required_at: "2026-12-24T01:00:00Z" }, inRestore(SIGNED_IN));
    assert.equal(taken.quote_approved_at, null);
    assert.equal(taken.reapproval_required_at, "2026-12-24T01:00:00Z");
    assert.equal(updateJob(hold, WITHDRAWN, RESTORE_SET, inRestore(null)).quote_approved_at, APPROVED_AT);
  }
});

test("r127 changes nothing else: every other write ends exactly as on the live text", () => {
  const pick = (...v) => v;
  let cases = 0, restores = 0;
  for (const op of pick("INSERT", "UPDATE"))
  for (const role of pick("authenticated", "anon"))
  for (const clear of pick(null, "0", "1"))
  for (const oldAt of pick(null, "A"))
  for (const oldWait of pick(null, "T"))
  for (const newAt of pick(null, "A", "B"))
  for (const newWait of pick(null, "T", "U"))
  for (const newName of pick("", "X"))
  for (const newNoPhone of pick(false, true))
  for (const newTries of pick(0, 3))
  for (const newLock of pick(null, "L", "M")) {
    const stored = { quote_approved_at: oldAt, quote_approved_name: oldAt ? "Pat" : "", quote_approved_without_phone_check: false,
      quote_phone_attempts: 3, quote_phone_locked_until: "L", reapproval_required_at: oldWait };
    const wanted = { quote_approved_at: newAt, quote_approved_name: newName, quote_approved_without_phone_check: newNoPhone,
      quote_phone_attempts: newTries, quote_phone_locked_until: newLock, reapproval_required_at: newWait };
    const ctx = { claims: JSON.stringify({ role }), settings: clear == null ? {} : { "app.reapproval_clear": clear } };
    const was = holdLive(op, op === "UPDATE" ? stored : null, wanted, ctx);
    const now = holdR127(op, op === "UPDATE" ? stored : null, wanted, ctx);
    cases++;
    const isRestore = op === "UPDATE" && clear === "1" && oldAt == null && oldWait != null && newWait == null && newAt != null;
    if (isRestore) {
      restores++;
      assert.deepEqual(now, { ...wanted, quote_phone_attempts: 3, quote_phone_locked_until: "L" });
    } else {
      assert.deepEqual(now, was, JSON.stringify({ op, role, clear, stored, wanted }));
      // Outside the restore no signed-in write ever makes an unapproved job approved.
      if (op === "INSERT" || oldAt == null) assert.equal(now.quote_approved_at, null);
    }
    // In every case the phone check's counters are the stored ones (or a new row's zero).
    assert.equal(now.quote_phone_attempts, op === "UPDATE" ? 3 : 0);
    assert.equal(now.quote_phone_locked_until, op === "UPDATE" ? "L" : null);
  }
  assert.equal(cases, 2 * 2 * 3 * 2 * 2 * 3 * 3 * 2 * 2 * 2 * 3);
  assert.ok(restores > 0 && restores < cases / 20, "the restore is a narrow case");
});

test("without the flag the same row shape is refused: an API caller cannot approve a waiting job", () => {
  // "11_hold_reapproval_columns" pins the wait for an API caller, and without
  // the flag the hold pins the approval, whatever the caller sends.
  for (const settings of [{}, { "app.reapproval_clear": "0" }, { "app.reapproval_clear": "" }, { "app.quote_phone_unlock": "1" }]) {
    const after = updateJob(holdR127, WITHDRAWN, RESTORE_SET, { claims: SIGNED_IN, settings, insideDefiner: false });
    assert.equal(after.quote_approved_at, null, JSON.stringify(settings));
    assert.equal(after.reapproval_required_at, WITHDRAWN.reapproval_required_at);
  }
});

test("r127 is written and not run; r126 and r127 state one and the same hold, so either order is safe", () => {
  assert.match(R127, /NOT APPLIED/);
  const code = noComments(R127);
  const NAMES = ["hold_quote_gate_columns", "mark_change_orders_accepted", "reapp_restore_approval"];
  assert.equal((code.match(/create or replace function/g) ?? []).length, 3);
  // One revoke, r8's own (live), said again: since section 1 the restore really approves (a741).
  const revoke = /revoke all on function public\.reapp_restore_approval\(uuid, uuid, public\.quote_reapprovals\)\s+from public, anon, authenticated;/;
  assert.match(code, revoke);
  assert.match(noComments(R8), revoke);
  const outside = NAMES.reduce((s, n) => s.replace(body(code, n), ""), code).replace(revoke, "");
  assert.doesNotMatch(outside, /\b(drop|alter|delete|truncate|insert|update|grant|revoke)\b/i,
    "three function bodies; outside them no data touched, no repair, no grant given");
  assert.equal(body(R127, "hold_quote_gate_columns"), body(R126, "hold_quote_gate_columns"));

  // The hold, less the two added branches, is the live text.
  const now = noComments(body(R127, "hold_quote_gate_columns"));
  const restoreFrom = now.indexOf("if old.quote_approved_at is null");
  const restore = now.slice(restoreFrom, now.indexOf("end if;", restoreFrom) + 7);
  assert.equal(squash(restore), squash(`if old.quote_approved_at is null
      and old.reapproval_required_at is not null
      and new.reapproval_required_at is null
      and new.quote_approved_at is not null then
        new.quote_phone_attempts := old.quote_phone_attempts;
        new.quote_phone_locked_until := old.quote_phone_locked_until;
        return new;
    end if;`));
  const unlockFrom = now.indexOf("if coalesce(current_setting('app.quote_phone_unlock'");
  const unlock = now.slice(unlockFrom, now.indexOf("end if;", unlockFrom) + 7);
  assert.equal(squash(now.replace(restore, "").replace(unlock, "")), squash(noComments(body(LIVE_FILE, "hold_quote_gate_columns"))));
  // The restore branch sits inside the flag's branch, before anything is pinned.
  const flag = now.indexOf("current_setting('app.reapproval_clear', true)");
  assert.ok(flag > 0 && flag < restoreFrom && restoreFrom < now.indexOf("new.quote_approved_at :="));
  // The file lists the jobs the fault already reached, and only reads them.
  assert.match(code, /fc\.summary = 'Back to the approved drawing'[\s\S]+j\.quote_approved_at is null\s+and j\.reapproval_required_at is null/);
  for (const r of [R8, read("supabase_r10_restore_change_order_latch.sql"), read("supabase_r93_a_job_with_no_saved_scale_is_measured_too.sql")]) {
    assert.match(r, /'Back to the approved drawing'/);
  }
  assert.match(PRINT, /^COLUMN field_changes\.at timestamp with time zone/m, "the list's date column exists");
});

test("a restore that lands must not cover a change order the first yes did not: the mark steps aside, on r93's restore", () => {
  // r10 (UNAPPLIED since 28 Sep) wrote the hole up; while no signed-in restore
  // landed nobody could reach it. The 24 Dec review found r10's own rule still
  // loses money (a741 runs it), so r127 carries r6's live mark with one early
  // return and r93's restore with the lines below.
  const R93 = read("supabase_r93_a_job_with_no_saved_scale_is_measured_too.sql");
  const R6 = read("supabase_r6_price_stability.sql");
  const lastDef = (sql, n) => body(sql.slice(sql.lastIndexOf(`\ncreate or replace function public.${n}(`)), n);

  const mark = squash(noComments(lastDef(R127, "mark_change_orders_accepted")));
  const aside = "if coalesce(current_setting('app.reapproval_restore', true), '') = '1' then return null; end if; ";
  assert.equal(mark.split(aside).length, 2, "one early return");
  assert.ok(mark.startsWith("begin " + aside), "before anything is marked");
  assert.equal(mark.replace(aside, ""), squash(noComments(lastDef(R6, "mark_change_orders_accepted"))), "everything else is r6's mark");
  assert.equal(liveMd5("mark_change_orders_accepted"), md5(lastDef(R6, "mark_change_orders_accepted")), "what the mark replaces is r6's");

  const restore = squash(noComments(lastDef(R127, "reapp_restore_approval")));
  const on = "perform set_config('app.reapproval_restore', '1', true);";
  const off = "perform set_config('app.reapproval_restore', '0', true);";
  assert.equal(restore.split(on).length, 2, "set once");
  assert.equal(restore.split(off).length, 4, "cleared after the write and in both exception handlers");
  assert.ok(restore.indexOf(on) < restore.indexOf("update public.jobs set"));
  assert.ok(restore.indexOf(off) > restore.indexOf("update public.jobs set"));
  // The look after the write, and the handler that undoes a restore that did not land.
  const look = "select quote_approved_at into landed_at from public.jobs where id = jid; if landed_at is distinct from q.prior_approved_at then raise exception 'restore_not_landed' using errcode = 'FF127'; end if;";
  const handlers = "exception when sqlstate 'FF127' or sqlstate 'FF409' then perform set_config('app.reapproval_clear', '0', true); return false; when others then perform set_config('app.reapproval_clear', '0', true); raise; end;";
  const less = squash(restore.replace(on, "").replaceAll(off, "").replace("landed_at timestamptz;", ""));
  assert.ok(less.includes(look) && less.endsWith(handlers), "the look and the two handlers");
  assert.ok(less.indexOf(look) > less.indexOf("update public.jobs set") && less.indexOf(look) < less.indexOf("insert into public.audit_log"),
    "after the write, before anything is put on record");
  assert.equal(squash(less.replace(look, "").replace(handlers, "exception when others then perform set_config('app.reapproval_clear', '0', true); raise; end;")),
    squash(noComments(lastDef(R93, "reapp_restore_approval"))), "everything else is r93's restore");
  assert.match(restore, /public\.drawing_scale\(j\)/, "r93's scale, not r10's older measure");

  // The header's three hashes are the files' own, so "compare before running" compares the right thing.
  for (const h of [md5(body(LIVE_FILE, "hold_quote_gate_columns")), md5(lastDef(R6, "mark_change_orders_accepted")), md5(lastDef(R93, "reapp_restore_approval"))]) {
    assert.ok(R127.includes(h), `the header names ${h}`);
  }
});
