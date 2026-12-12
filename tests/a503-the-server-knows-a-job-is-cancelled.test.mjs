// supabase_r82_cancelled_jobs_are_over.sql, checked without a database server.
//
// The migration edits two live functions in place. This file reads the edits
// out of the migration, makes them to the bodies the repo holds, and RUNS the
// result against rows in SQLite.
//
// What that proves: the edits land where they should, the result parses, and
// it answers correctly. What it does not: that Postgres accepts it, or that
// the live bodies match the repo's. The migration checks the second itself,
// and refuses if a line is missing.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a503-the-server-knows-a-job-is-cancelled.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const between = (s, from, to) => {
  const a = s.indexOf(from);
  assert.ok(a >= 0, `missing: ${from}`);
  const b = s.indexOf(to, a + from.length);
  assert.ok(b >= 0, `missing: ${to}`);
  return s.slice(a + from.length, b);
};
/** Every SQL string literal in a piece of SQL, in order, as its value. */
const literals = (s) => [...s.matchAll(/\$add\$([\s\S]*?)\$add\$|(E?)'((?:[^']|'')*)'/g)].map((m) =>
  m[1] != null ? m[1] : m[2] ? m[3].replace(/''/g, "'").replace(/\\n/g, "\n") : m[3].replace(/''/g, "'"));
const count = (s, x) => s.split(x).length - 1;

const r82 = read("supabase_r82_cancelled_jobs_are_over.sql");
const CREW_ANCHOR = "and j.assigned_employee_id is null";

// ---- the bodies as they stand before r82 ----
const crew = read("supabase_crew_job_scope.sql");
const crewSwap = literals(between(crew, "d := replace(d, anchor,", "execute d;")).join("");
const sweepBefore = (() => {
  const body = between(read("supabase_p4_attention_candidates_fn.sql"), "as $$", "$$;");
  assert.equal(count(body, CREW_ANCHOR), 1);
  return body.replace(CREW_ANCHOR, () => crewSwap);
})();
const agingBefore = between(
  between(read("supabase_r7_reports_accepted_price.sql"), "FUNCTION public.ar_aging()", "$function$;") + "$function$",
  "AS $function$", "$function$");

// ---- r82's edits ----
const sweepBlock = between(r82, "do $sweep$", "end $sweep$;");
const anchors = literals(between(sweepBlock, "anchors text[] := array[", "];"));
const live = literals(between(sweepBlock, "live text :=", ";"))[0];
const addedSrc = between(sweepBlock, "added := array[", "\n    ];");
const added = [...Array(count(between(addedSrc, "", "E'"), "live")).fill(live), ...literals(addedSrc)];
const sweepAfter = anchors.reduce((s, a, i) => s.replace(a, () => a + added[i]), sweepBefore);

const agingBlock = between(r82, "do $aging$", "end $aging$;");
const billed = literals(between(agingBlock, "billed text :=", ";"))[0];
const kept = literals(between(agingBlock, "kept   text :=", ";"))[0];
const agingAfter = agingBefore.replaceAll(billed, () => `(${kept}${billed} end)`);

// ---- running it ----
const DAY = 864e5;
const at = (days) => new Date(Date.now() + days * DAY).toISOString();

const toSqlite = (sql) => sql
  .replace(/now\(\) ([+-]) interval '(\d+) days'/g, (_, sign, n) => `plus_days(${sign}${n})`)
  .replace(/extract\(day from now\(\) - f\.since\)/g, "days_since(f.since)")
  .replace(/public\.job_anchored_total\(j\)/g, "j.accepted_total")
  .replace(/public\./g, "")
  .replace(/::(text|numeric|int)\b/g, "");

const JOB_COLS = ["sync_id", "company_id", "customer_name", "phone", "email", "status", "deleted_at", "is_test_fixture",
  "dispute_opened_at", "dispute_closed_at", "dispute_amount", "updated_at", "created_at", "quote_approved_at",
  "deposit_amount", "amount_paid", "refunded_amount", "scheduled_date", "materials_status", "assigned_employee_sync_id",
  "hoa_approval_status", "permit_status", "locate_called_at", "locate_ticket_no", "final_sign_off_at",
  "accepted_total", "contract_total", "cancelled_at", "cancellation_retained"];

function db({ jobs, attempts = [], ledger = [] }) {
  const s = new DatabaseSync(":memory:");
  s.function("now", () => at(0));
  s.function("plus_days", (n) => at(Number(n)));
  s.function("days_since", (t) => Math.trunc((Date.now() - Date.parse(t)) / DAY));
  s.function("greatest", { varargs: true }, (...a) => {
    const v = a.filter((x) => x != null);
    return v.length ? v.reduce((x, y) => (y > x ? y : x)) : null;
  });
  s.function("to_char", (v, f) => (v == null ? null : f.startsWith("FM") ? Number(v).toFixed(2) : String(v).slice(0, 10)));
  for (const f of ["money_scope_company_id", "advanced_reports_company_id"]) s.function(f, () => "co");
  s.function("company_allowed", (_co) => 1);
  s.exec(`
    create table jobs (${JOB_COLS.join(",")});
    create table attention_sweep_settings (company_id, enabled);
    create table job_payments (id, company_id, job_sync_id, status, amount_cents, created_at);
    create table job_assignments (company_id, job_sync_id, ended_at, kind);
    create table estimate_line_items (company_id, job_sync_id, quantity, unit_price, deleted_at);
    create table change_orders (company_id, job_sync_id, additional_cost, deleted_at);
    create table payment_records (company_id, job_sync_id, amount, deleted_at);
    insert into attention_sweep_settings values ('co', 1);`);
  const put = (table, row) => s.prepare(
    `insert into ${table} (${Object.keys(row)}) values (${Object.keys(row).map(() => "?")})`).run(...Object.values(row));
  jobs.forEach((j) => put("jobs", j));
  attempts.forEach((p, i) => put("job_payments", { id: `p${i}`, company_id: "co", job_sync_id: "a", amount_cents: 5000, ...p }));
  ledger.forEach((amount) => put("payment_records", { company_id: "co", job_sync_id: "a", amount }));
  return s;
}
const sweep = (sql, rows) => db(rows).prepare(toSqlite(sql).replace(/;\s*$/, "")).all();
const detectors = (sql, rows) => sweep(sql, rows).map((r) => Object.values(r)[2]).sort();
const aging = (sql, rows) => db(rows).prepare(toSqlite(sql).replace(/;\s*$/, "")).all();

/** A sold job that is wrong in every way the sweep knows about. */
const troubled = (over = {}) => ({
  sync_id: "a", company_id: "co", customer_name: "Pat", status: "ACCEPTED", is_test_fixture: 0,
  updated_at: at(-1), created_at: at(-40), quote_approved_at: at(-10), deposit_amount: 500, amount_paid: 0,
  scheduled_date: at(3), materials_status: "NOT_ORDERED", hoa_approval_status: "PENDING", permit_status: "PENDING",
  contract_total: 5000, accepted_total: null, ...over,
});
const CANCELLED = { cancelled_at: at(-2), cancellation_retained: 120 };
const ALL_SIX = ["hoa_missing", "locate_never_requested", "materials_missing", "no_deposit", "permit_missing", "unassigned_scheduled"];

test("every edit in r82 has exactly one place to land", () => {
  assert.equal(anchors.length, 8);
  assert.equal(added.length, anchors.length);
  anchors.forEach((a) => assert.equal(count(sweepBefore, a), 1, a));
  assert.equal(count(agingBefore, billed), 2);
});

test("a live job still raises all six alerts, before and after", () => {
  for (const sql of [sweepBefore, sweepAfter]) assert.deepEqual(detectors(sql, { jobs: [troubled()] }), ALL_SIX);
});

test("a cancelled job raised all six, and now raises none", () => {
  const rows = { jobs: [troubled(CANCELLED)] };
  assert.deepEqual(detectors(sweepBefore, rows), ALL_SIX, "the bug");
  assert.deepEqual(detectors(sweepAfter, rows), []);
});

test("a chargeback still alerts on a cancelled job", () => {
  assert.deepEqual(detectors(sweepAfter, { jobs: [troubled({ ...CANCELLED, dispute_opened_at: at(-1) })] }), ["dispute_open"]);
});

test("a failed payment counts only if it was tried after the cancellation", () => {
  const go = (job, when) => detectors(sweepAfter, { jobs: [troubled(job)], attempts: [{ status: "failed", created_at: at(when) }] });
  assert.deepEqual(go(CANCELLED, -5), []);
  assert.deepEqual(go(CANCELLED, -1), ["payment_failed"]);
  assert.ok(go({}, -5).includes("payment_failed"), "control: a live job");
});

test("money to give back is reported once, with the amount", () => {
  const paid = (o) => ({ jobs: [troubled({ ...CANCELLED, amount_paid: 500, ...o })] });
  const [row, ...rest] = sweep(sweepAfter, paid({}));
  assert.equal(rest.length, 0);
  assert.equal(Object.values(row)[2], "paid_then_cancelled");
  assert.equal(Object.values(row)[4], "Refund due on a cancelled job (380.00): Pat");
  assert.deepEqual(detectors(sweepAfter, paid({ status: "DECLINED" })), ["paid_then_cancelled"], "not raised twice");
  assert.deepEqual(detectors(sweepAfter, paid({ refunded_amount: 380 })), [], "clears once refunded");
  assert.deepEqual(detectors(sweepAfter, paid({ amount_paid: 120 })), [], "paid exactly what is kept");
});

test("with no kept amount on record, only the declined alert speaks", () => {
  const job = (o) => ({ jobs: [troubled({ ...CANCELLED, cancellation_retained: null, amount_paid: 500, ...o })] });
  assert.deepEqual(detectors(sweepAfter, job({ status: "DECLINED" })), ["paid_then_declined"]);
  assert.deepEqual(detectors(sweepAfter, job({})), [], "no refund figure is invented");
});

test("a cancelled job is billed for what was kept, not its contract", () => {
  const owed = (sql, o, ledger = []) => aging(sql, { jobs: [troubled(o)], ledger })
    .map((r) => Object.values(r).slice(5, 8));
  assert.deepEqual(owed(agingBefore, CANCELLED), [[5000, 0, 5000]], "the bug");
  assert.deepEqual(owed(agingAfter, CANCELLED), [[120, 0, 120]]);
  assert.deepEqual(owed(agingAfter, CANCELLED, [50]), [[120, 50, 70]]);
  assert.deepEqual(owed(agingAfter, CANCELLED, [500]), [], "a refund due is not a debt");
  assert.deepEqual(owed(agingAfter, { ...CANCELLED, cancellation_retained: null }), [], "nothing on record, nothing owed");
  assert.deepEqual(owed(agingAfter, { ...CANCELLED, accepted_total: 4800 }), [[120, 0, 120]], "the accepted price does not win");
});

test("a live job is billed exactly as before", () => {
  for (const o of [{}, { accepted_total: 4800 }, { contract_total: null }]) {
    const rows = { jobs: [troubled(o)], ledger: [1000] };
    const strip = (list) => list.map((r) => ({ ...r }));
    assert.deepEqual(strip(aging(agingAfter, rows)).map((r) => Object.values(r).slice(5, 8)),
      strip(aging(agingBefore, rows)).map((r) => Object.values(r).slice(5, 8)));
  }
});

test("r82 writes no rows and opens no doors", () => {
  const code = r82.replace(/^\s*--.*$/gm, "");
  assert.ok(!/\b(insert into|update public|delete from|drop |grant |alter )/i.test(code));
});
