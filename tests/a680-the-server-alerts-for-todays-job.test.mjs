// supabase_r114_todays_job_still_alerts.sql, checked without a database server,
// the way a503 checks r82: its edits are read out of the file, made to the body
// the repo holds (with crew scope and r82 on it), and the result is RUN in
// SQLite. That does not prove Postgres accepts it, or what the live body is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const between = (s, from, to) => {
  const a = s.indexOf(from), b = s.indexOf(to, a + from.length);
  assert.ok(a >= 0 && b >= 0, `missing: ${from} .. ${to}`);
  return s.slice(a + from.length, b);
};
const literals = (s) => [...s.matchAll(/\$add\$([\s\S]*?)\$add\$|(E?)'((?:[^']|'')*)'/g)].map((m) =>
  m[1] != null ? m[1] : m[2] ? m[3].replace(/''/g, "'").replace(/\\n/g, "\n") : m[3].replace(/''/g, "'"));
const count = (s, x) => s.split(x).length - 1;

const r114 = read("supabase_r114_todays_job_still_alerts.sql");
const r82 = read("supabase_r82_cancelled_jobs_are_over.sql");

const before = (() => {
  const swap = literals(between(read("supabase_crew_job_scope.sql"), "d := replace(d, anchor,", "execute d;")).join("");
  let body = between(read("supabase_p4_attention_candidates_fn.sql"), "as $$", "$$;")
    .replace("and j.assigned_employee_id is null", () => swap);
  // The six plain "and j.cancelled_at is null" edits of r82 are all this needs.
  for (const a of literals(between(r82, "anchors text[] := array[", "];")).slice(0, 6))
    body = body.replace(a, () => a + "\n     and j.cancelled_at is null");
  return body;
})();
const find = literals(between(r114, "find text[] := array[", "];"));
const put = literals(between(r114, "put text[] := array[", "];"));
const times = between(r114, "times int[] := array[", "]").split(",").map(Number);
const after = find.reduce((s, f, i) => s.replaceAll(f, () => put[i]), before);

const HOUR = 36e5, NOW = Date.parse("2026-12-15T12:00:00Z"); // 7 in the morning in New York
const at = (hours) => new Date(NOW + hours * HOUR).toISOString();
const TODAY = "2026-12-15T05:00:00.000Z", YESTERDAY = "2026-12-14T05:00:00.000Z", FRIDAY = "2026-12-18T05:00:00.000Z";
const COLS = ["sync_id", "company_id", "customer_name", "status", "deleted_at", "is_test_fixture", "dispute_opened_at",
  "dispute_closed_at", "dispute_amount", "updated_at", "quote_approved_at", "deposit_amount", "amount_paid", "refunded_amount",
  "scheduled_date", "materials_status", "assigned_employee_sync_id", "hoa_approval_status", "permit_status",
  "locate_called_at", "locate_ticket_no", "locate_not_required", "cancelled_at"];

function alerts(sql, over) {
  const s = new DatabaseSync(":memory:");
  s.function("now", () => at(0));
  s.function("plus_hours", (n) => at(Number(n)));
  s.function("greatest", { varargs: true }, (...a) => Math.max(...a.filter((x) => x != null)));
  s.function("to_char", (v, _format) => (v == null ? null : String(v).slice(0, 10)));
  s.function("company_allowed", (_co) => 1);
  s.exec(`create table jobs (${COLS.join(",")});
    create table attention_sweep_settings (company_id, enabled);
    create table job_payments (id, company_id, job_sync_id, status, amount_cents, created_at);
    create table job_assignments (company_id, job_sync_id, ended_at, kind);
    insert into attention_sweep_settings values ('co', 1);`);
  const job = { sync_id: "a", company_id: "co", customer_name: "Pat", status: "ACCEPTED", is_test_fixture: 0, ...over };
  s.prepare(`insert into jobs (${Object.keys(job)}) values (${Object.keys(job).map(() => "?")})`).run(...Object.values(job));
  const lite = sql
    .replace(/now\(\) ([+-]) interval '(\d+) (days|hours)'/g, (_, sign, n, unit) => `plus_hours(${sign}${unit === "days" ? n * 24 : n})`)
    .replace(/public\./g, "").replace(/::(text|numeric|int)\b/g, "").replace(/;\s*$/, "");
  return s.prepare(lite).all().map((r) => Object.values(r)[2]).sort();
}
const THREE = ["locate_never_requested", "materials_missing", "unassigned_scheduled"];

test("every edit finds exactly the lines it expects", () => {
  assert.deepEqual(find.map((f) => count(before, f)), times);
  assert.equal(put.length, find.length);
});

test("a job that is today raised nothing in the morning, and now raises all three", () => {
  assert.deepEqual(alerts(before, { scheduled_date: TODAY }), [], "the bug");
  assert.deepEqual(alerts(after, { scheduled_date: TODAY }), THREE);
});

test("later this week is as it was, and yesterday raises nothing", () => {
  for (const sql of [before, after]) {
    assert.deepEqual(alerts(sql, { scheduled_date: FRIDAY }), THREE);
    assert.deepEqual(alerts(sql, { scheduled_date: YESTERDAY }), []);
  }
});

test("finished, declined and cancelled work raises none of them", () => {
  for (const over of [{ status: "COMPLETED" }, { status: "DECLINED" }, { cancelled_at: at(-1) }])
    assert.deepEqual(alerts(after, { scheduled_date: TODAY, ...over }), [], JSON.stringify(over));
});

test("a job marked as needing no locate is not called unlocated", () => {
  const job = { scheduled_date: FRIDAY, locate_not_required: 1 };
  assert.ok(alerts(before, job).includes("locate_never_requested"), "the bug");
  assert.deepEqual(alerts(after, job), ["materials_missing", "unassigned_scheduled"]);
});

test("r114 writes no rows, opens no doors, and says when it was applied", () => {
  const code = r114.replace(/^\s*--.*$/gm, "");
  assert.ok(!/\b(insert into|update public|delete from|drop |grant |alter )/i.test(code));
  assert.match(r114, /APPLIED live 2026-12-15/);
});
