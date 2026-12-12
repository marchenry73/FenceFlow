// a601 -- WHAT CANCELLING A JOB DOES, and bringing one back (12 December 2026).
//
// His choices: the crew are told and the job leaves their list; the day is
// freed and the old date is remembered; the office gets a to-do list; a reason
// is picked from a list and the customer is emailed only when he ticks the box.
// Pure: no database, no network, nothing sent.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { jobPushAudience, jobPushEvent, jobPushMessage } from "../supabase/functions/_shared/job-push.ts";
import { buildCancelEmail } from "../website/js/lib/cancel-email.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const page = read("website/dashboard.html");
const sql = read("supabase_r89_what_a_cancelled_job_does.sql");
const DICT = { en, es, fr };
const AT = "2026-12-12T15:00:00Z";

const LEAD = "11111111-aaaa-4aaa-8aaa-000000000001", HELPER = "11111111-aaaa-4aaa-8aaa-000000000002";
const job = (over = {}) => ({ id: 4, sync_id: "22222222-bbbb-4bbb-8bbb-000000000001", customer_name: "Dana Smith",
  status: "ACCEPTED", assigned_employee_sync_id: LEAD, cancelled_at: null, ...over });
const change = (now, was) => jobPushEvent({ type: "UPDATE", record: now, old_record: was });

test("cancelling tells the people on the job, and only them", () => {
  const off = change(job({ cancelled_at: AT }), job());
  assert.equal(off.kind, "CANCELLED");
  const who = jobPushAudience({ event: off, crewSyncIds: [HELPER],
    profiles: [{ id: "owner", role: "OWNER" }, { id: "lead", role: "CREW" }, { id: "helper", role: "CREW" }, { id: "other", role: "CREW" }],
    employees: [["lead", LEAD], ["helper", HELPER], ["other", "11111111-aaaa-4aaa-8aaa-000000000003"]]
      .map(([profile_id, sync_id]) => ({ profile_id, sync_id, is_active: true, deleted_at: null })) });
  assert.deepEqual([...who.keys()], ["lead", "helper"]);
  assert.deepEqual(jobPushMessage(off, false), { title: "Job cancelled", body: "Dana Smith is cancelled. Don't go." });
  assert.doesNotMatch(jobPushMessage(change(job({ cancelled_at: AT, assigned_employee_sync_id: HELPER }), job()), true).title, /assigned/);
});

test("bringing it back tells them too, and nothing else about a cancelled job does", () => {
  assert.equal(change(job(), job({ cancelled_at: AT })).kind, "RESTORED");
  assert.equal(change(job({ cancelled_at: AT }), job({ cancelled_at: AT, status: "SENT" })), null);
  assert.equal(change(job(), job({ status: "SENT" })).kind, "ACCEPTED", "control: a live job still says accepted");
});

test("the database hides a cancelled job from crew, frees its day on the way back, and keeps the old date", () => {
  const body = sql.slice(sql.indexOf("function public.my_visible_job_sync_ids"), sql.indexOf("-- Appended to the live view"));
  assert.match(body, /and j\.cancelled_at is null/);
  assert.match(body, /c\.cancelled_at is not null/);
  assert.match(sql, /scheduled_date = null/);
  assert.match(sql, /'was booked for ' \|\| j\.scheduled_date::text/);
  for (const perm of ["EDIT_JOBS", "SEE_MONEY"]) assert.ok(sql.includes(`has_permission('${perm}') is not true`));
  assert.doesNotMatch(sql, /x-fenceflow-trigger|https:\/\//, "the trigger's secret and address are never written here");
});

// The office's own functions, run on made-up jobs.
const grab = (name) => {
  const m = page.match(new RegExp(`\\nfunction ${name}\\([\\s\\S]*?\\n}\\n`));
  assert.ok(m, name + " not found");
  return m[0];
};
const codes = page.match(/const CANCEL_CODES = \[[\s\S]*?\];/)[0];
const todosOf = new Function("tr", "money", "d", "contractTotalOf",
  ["netPaid", "balanceOf", "stillOwed", "cancelledKeptOf", "owedAgainstOf", "cancelledRefundDueOf", "cancelTodosOf"].map(grab).join("") + "return cancelTodosOf;")(
  (k, ...a) => [k, ...a].join("|"), (n) => "$" + n, (v) => new Date(v), () => 5000);
const DAY = 864e5, soon = Date.parse(AT) + DAY, later = Date.parse(AT) + 31 * DAY;
const keys = (over, now = soon) => todosOf(job({ cancelled_at: AT, cancellation_retained: 100, ...over }), now).map((x) => x.key);

test("each to-do shows only when it applies, and goes when it is done", () => {
  assert.deepEqual(todosOf(job(), later), [], "a live job has none");
  assert.deepEqual(keys({ amount_paid: 100 }), []);
  assert.deepEqual(todosOf(job({ cancelled_at: AT, cancellation_retained: 100, amount_paid: 400 }), soon)[0].text, "cancelTodoRefund|$300");
  assert.deepEqual(todosOf(job({ cancelled_at: AT, cancellation_retained: 100 }), soon)[0].text, "cancelTodoCollect|$100");
  assert.deepEqual(keys({ amount_paid: 400, refunded_amount: 300 }), [], "a recorded refund settles it");
  assert.deepEqual(keys({ amount_paid: 100, materials_status: "ORDERED" }), ["materials"]);
  assert.deepEqual(keys({ amount_paid: 100, permit_status: "NOT_REQUIRED", hoa_approval_status: "NOT_REQUIRED" }), []);
  assert.deepEqual(keys({ amount_paid: 100, permit_status: "PENDING", locate_ticket_no: "9" }), ["papers"]);
  assert.deepEqual(keys({ amount_paid: 100 }, later), ["winback"]);
  assert.deepEqual(keys({ amount_paid: 100, cancellation_code: "DUPLICATE" }, later), []);
  assert.deepEqual(keys({ amount_paid: 100, materials_status: "ORDERED", cancel_todos: { materials: AT } }), []);
});

test("the office, the phone and the database agree on the reasons, and every one has words", () => {
  const office = [...codes.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
  const checked = [...sql.match(/check \(cancellation_code in \(([\s\S]*?)\)\)/)[1].matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
  const phone = [...read("app/src/main/java/com/fenceestimator/app/cloud/CancellationApi.kt").matchAll(/"([A-Z_]+)" to R\.string/g)].map((m) => m[1]);
  assert.ok(office.length >= 8);
  assert.deepEqual(phone, office);
  assert.deepEqual(checked, [...office, "CUSTOMER_ONLINE"]);
  for (const [lang, dict] of Object.entries(DICT)) for (const c of [...checked, "NONE"]) assert.ok(dict["cancelWhy_" + c], `${lang} ${c}`);
  assert.match(read("supabase/functions/quote-view/index.ts"), /cancellation_code: "CUSTOMER_ONLINE"/);
});

test("the letter prints only the figures it was given, and takes links out of what a stranger typed", () => {
  const facts = { companyName: "Best Fence", companyPhone: "813 555 0100", customerName: "Dana https://bad.example", address: "1 Oak St", cancelledOn: "Dec 12, 2026" };
  for (const lang of ["en", "es", "fr"]) {
    const bare = buildCancelEmail(facts, lang).text;
    assert.doesNotMatch(bare, /\$|bad\.example|undefined|null|NaN/, lang);
    const full = buildCancelEmail({ ...facts, paid: 400, kept: 100, refund: 300, owed: 0 }, lang).text;
    assert.deepEqual(full.match(/\$[\d.,]+/g), ["$400.00", "$100.00", "$300.00"], lang);
  }
});

test("the customer is written to only when the box is ticked, and the letter opens to be read", () => {
  const body = page.slice(page.indexOf("async function cancelJob(){"), page.indexOf("async function cancelMailCompose"));
  assert.match(body, /if\(tell\) await cancelMailCompose\(job\);/);
  assert.match(page.slice(page.indexOf("async function cancelMailCompose")).slice(0, 1200), /openCompose\(/);
  const phone = read("app/src/main/java/com/fenceestimator/app/ui/jobs/JobDetailScreen.kt");
  assert.match(phone, /takeIf \{ cancelTell && currentJob\.email\.isNotBlank\(\) \}/);
});
