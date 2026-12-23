// Good / Better / Best: two options approved in the same moment (owner's
// list, 21 Dec, item 1).
//
// The options of one quote are separate jobs sharing jobs.option_group.
// quote-view refuses an approval once another option is approved, but from a
// read made BEFORE its own write, and the write is guarded only on its own
// row. Two approvals in flight together both read "nothing chosen yet" and
// both landed: two contracts for one fence.
//
// The rule now lives where the write happens: supabase_r125 (NOT APPLIED)
// queues the approvals of one group and refuses the second with SQLSTATE
// FF409 'option_chosen'; quote-view answers that as the 409 option_chosen the
// page already knows.
//
// quote-view runs here against a fake database that holds both requests at
// the approval write until both have arrived (the race, made certain) and
// keeps r125's rule the way the trigger does. No Postgres on the shift PC:
// the SQL itself is read as text, never run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const VIEW = read("supabase/functions/quote-view/index.ts");
const SQL = read("supabase_r125_one_option_approved.sql");
const SQL_CODE = SQL.replace(/--.*$/gm, "");

const COMPANY = "c7230000-0000-4000-8000-000000000001";
const GROUP = "e7230000-0000-4000-8000-0000000000aa";
const tok = (n) => `b7230000-0000-4000-8000-00000000000${n}`;
const SHARED = { ...quoteDeposit, ...jobPush, ...pushRecipients, ...paymentsReady };
// The smallest thing decodeSignaturePng takes: the PNG signature and a few bytes.
const DRAWING = "data:image/png;base64," + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString("base64");

const baseJob = (n, extra = {}) => ({
  id: `job-${n}`, sync_id: `a7230000-0000-4000-8000-00000000000${n}`, company_id: COMPANY,
  customer_name: "Pat TESTONLY", address: "1 Test Lane", phone: "", status: "SENT", deleted_at: null, cancelled_at: null,
  quote_token: tok(n), contract_total: 0, accepted_total: null, signed_at: null, signed_contract_total: null,
  quote_approved_at: null, quote_approved_name: null, quote_approved_signature_path: null,
  reapproval_required_at: null, reapproval_reason: "", amount_paid: 0, refunded_amount: 0, deposit_amount: 0,
  tax_rate_percent: 0, discount_percent: 0, quote_viewed_at: null, calibration_pixels_per_foot: 20,
  quote_phone_attempts: 0, quote_phone_locked_until: null, scheduled_date: null, created_at: new Date().toISOString(),
  payment_link_url: "", payment_link_amount: 0, option_group: GROUP, option_label: "", ...extra,
});
const pair = (over = {}) => [
  baseJob(1, { option_label: "Good", contract_total: 5000, ...(over[1] ?? {}) }),
  baseJob(2, { option_label: "Better", contract_total: 8000, ...(over[2] ?? {}) }),
];

/** r125's trigger, as the fake database keeps it: is another option of `row`'s group the chosen one? */
const anotherOptionChosen = (rows, row) => rows.some((s) =>
  s.company_id === row.company_id && s.option_group === row.option_group && s.id !== row.id &&
  s.deleted_at == null && s.cancelled_at == null && s.status !== "DECLINED" &&
  (s.quote_approved_at != null || s.signed_at != null || s.reapproval_required_at != null));

/**
 * @param r125      the database has supabase_r125's trigger
 * @param together  how many approval writes to hold until all have arrived
 * @param writeFails any other failure of the approval write
 */
function world(jobs, { r125 = true, together = 0, writeFails = null } = {}) {
  let js = stripTypeScriptTypes(VIEW);
  const names = [];
  js = js.replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
    if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter(Boolean));
    return "";
  }).replace(/^export /gm, "");
  const t = {
    jobs,
    companies: [{ id: COMPANY, name: "TESTONLY Fence Co", phone: "", email: "", stripe_account_id: null, subscription_plan: "crew" }],
    company_settings: [{ company_id: COMPANY }],
    job_payments: [],
  };
  const writes = [], uploaded = [], removed = [];
  let arrived = 0, open;
  const allHere = new Promise((r) => { open = r; });
  class Query {
    constructor(table) { this.table = table; this.filters = []; this.op = "select"; }
    select(cols) { if (this.op === "select") this.cols = cols ?? ""; return this; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    neq(k, v) { this.filters.push((r) => String(r[k]) !== String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    in(k, vs) { this.filters.push((r) => vs.includes(r[k])); return this; }
    not(k) { this.filters.push((r) => r[k] != null); return this; }
    or() { return this; }
    order() { return this; }
    limit() { return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    insert(p) { this.op = "insert"; this.payload = p; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    single() { this.one = true; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      const rows = (t[this.table] ??= []);
      if (this.op === "insert") { rows.push({ ...this.payload }); return { data: null, error: null }; }
      const approving = this.op === "update" && this.table === "jobs" && this.payload.quote_approved_at;
      if (approving && together) {
        // Both requests have made every read they will make before this line.
        if (++arrived >= together) open();
        await allHere;
      }
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (approving) {
        if (writeFails) return { data: null, error: writeFails };
        if (r125 && hit.some((r) => r.option_group && r.quote_approved_at == null && r.reapproval_required_at == null && anotherOptionChosen(rows, r))) {
          return { data: null, error: { code: "FF409", message: "option_chosen", details: "Another option of this quote is already approved." } };
        }
      }
      if (this.op === "update") { writes.push([this.table, this.payload, hit.map((r) => r.id)]); hit.forEach((r) => Object.assign(r, this.payload)); }
      return { data: this.one ? hit[0] ?? null : structuredClone(hit), error: null };
    }
  }
  const db = {
    from: (table) => new Query(table),
    rpc: async () => ({ data: true, error: null }),
    storage: { from: () => ({
      createSignedUrl: async () => ({ data: null }),
      upload: async (path) => { uploaded.push(path); return { error: null }; },
      remove: async (paths) => { removed.push(...paths); return { error: null }; },
    }) },
  };
  let handler;
  const Deno = { env: { get: () => undefined }, serve: (h) => { handler = h; } };
  new Function("Deno", "createClient", "fetch", ...names, js)(Deno, () => db,
    async () => new Response("{}"), ...names.map((n) => SHARED[n]));
  const call = async (n, init) => {
    const res = await handler(new Request(`https://fn.test/quote-view?t=${tok(n)}`, init));
    return { status: res.status, body: await res.json() };
  };
  return {
    t, writes, uploaded, removed, arrivedAtTheWrite: () => arrived,
    view: (n) => call(n),
    approve: (n, total, more = {}) => call(n, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "approve", name: `Pat TESTONLY ${n}`, phone4: "", total, lang: "en", ...more }) }),
  };
}

const approvedIds = (w) => w.t.jobs.filter((j) => j.quote_approved_at).map((j) => j.id);

test("two options approved in the same moment: one lands, the other is told an option was already chosen", async () => {
  const w = world(pair(), { together: 2 });
  const [good, better] = await Promise.all([w.approve(1, 5000), w.approve(2, 8000)]);
  assert.equal(w.arrivedAtTheWrite(), 2, "both got past the read that looks for a chosen option: this is the race");

  const answers = [good, better];
  const won = answers.filter((a) => a.status === 200), lost = answers.filter((a) => a.status !== 200);
  assert.equal(won.length, 1, JSON.stringify(answers));
  assert.equal(lost.length, 1);
  assert.equal(lost[0].status, 409);
  assert.equal(lost[0].body.code, "option_chosen", "the answer the page reloads on, not a 'try again'");
  assert.equal(lost[0].body.ok, undefined);

  assert.equal(approvedIds(w).length, 1, "one approved contract for one fence");
  const refused = w.t.jobs.find((j) => !j.quote_approved_at);
  assert.equal(refused.status, "SENT", "the refused option is not accepted, and not declined");
  assert.equal(refused.accepted_total, null, "and no price was recorded on it");
  assert.equal(refused.quote_approved_name, null);
  const approvalWrites = w.writes.filter(([tb, p]) => tb === "jobs" && p.quote_approved_at);
  assert.deepEqual(approvalWrites.map(([, , ids]) => ids), [approvedIds(w)], "the only approval written is the winner's");

  // Afterwards each page reads as it does for any chosen option.
  const loserN = refused.id === "job-1" ? 1 : 2;
  const after = await w.view(loserN);
  assert.equal(after.body.approvalBlocked, "option_chosen");
  assert.equal(after.body.optionChosen.token, tok(loserN === 1 ? 2 : 1));
});

test("the fault itself: without r125 in the database, quote-view alone lets both land", async () => {
  // Why the SQL has to be applied: the function's own check is a read made
  // before the write, and no read can see an approval still in flight.
  const w = world(pair(), { together: 2, r125: false });
  const answers = await Promise.all([w.approve(1, 5000), w.approve(2, 8000)]);
  assert.deepEqual(answers.map((a) => a.status), [200, 200]);
  assert.equal(approvedIds(w).length, 2);
});

test("three options at once: still exactly one", async () => {
  const jobs = [...pair(), baseJob(3, { option_label: "Best", contract_total: 9000 })];
  const w = world(jobs, { together: 3 });
  const answers = await Promise.all([w.approve(1, 5000), w.approve(2, 8000), w.approve(3, 9000)]);
  assert.equal(answers.filter((a) => a.status === 200).length, 1);
  assert.deepEqual(answers.filter((a) => a.status !== 200).map((a) => a.body.code), ["option_chosen", "option_chosen"]);
  assert.equal(approvedIds(w).length, 1);
});

test("a drawn signature sent with the refused approval is not left in storage", async () => {
  const w = world(pair(), { together: 2 });
  const answers = await Promise.all([
    w.approve(1, 5000, { signatureDataUrl: DRAWING }),
    w.approve(2, 8000, { signatureDataUrl: DRAWING }),
  ]);
  assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409]);
  assert.equal(w.uploaded.length, 2, "both drawings were stored before their write, as always");
  const kept = w.t.jobs.find((j) => j.quote_approved_at).quote_approved_signature_path;
  assert.ok(w.uploaded.includes(kept), "the winner's approval points at its drawing");
  assert.deepEqual(w.removed, w.uploaded.filter((p) => p !== kept), "the refused one's drawing is taken out again");
});

test("the refusal is read by its SQLSTATE or its message, and no other failed write is mistaken for it", async () => {
  // PostgREST hands a raised exception back as { code, message }.
  for (const error of [{ code: "FF409", message: "x" }, { code: "P0001", message: "option_chosen" }]) {
    const w = world(pair(), { writeFails: error });
    const res = await w.approve(1, 5000);
    assert.equal(res.status, 409, JSON.stringify(error));
    assert.equal(res.body.code, "option_chosen");
  }
  const w = world(pair(), { writeFails: { code: "57014", message: "canceling statement due to statement timeout" } });
  const res = await w.approve(1, 5000);
  assert.equal(res.status, 500, "a write that failed for another reason still says try again");
  assert.notEqual(res.body.code, "option_chosen");
  assert.deepEqual(approvedIds(w), []);
});

test("one at a time, nothing changed: the first approval lands, a later one is refused before any write", async () => {
  const w = world(pair());
  assert.equal((await w.approve(2, 8000)).status, 200);
  const before = w.writes.length;
  const late = await w.approve(1, 5000);
  assert.equal(late.status, 409);
  assert.equal(late.body.code, "option_chosen");
  assert.deepEqual(w.writes.slice(before), [], "refused by the read, as before r125");
  // A job with no option group never meets the rule.
  const alone = world([baseJob(1, { option_group: null, contract_total: 5000 })]);
  assert.equal((await alone.approve(1, 5000)).status, 200);
});

test("a second yes on the chosen option itself is not refused by the rule", async () => {
  // Re-approval after a change: reapproval_required_at is set on THIS job and
  // quote_approved_at is empty again. The rule looks only at the OTHER options.
  const w = world(pair({ 2: { reapproval_required_at: "2026-12-20T12:00:00Z", status: "ACCEPTED" } }));
  const again = await w.approve(2, 8000);
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.deepEqual(approvedIds(w), ["job-2"]);
});

// ------------------------------------------------------------------ the SQL --

test("r125 keeps the rule at the write: a lock on the group, then a look at the other options", () => {
  assert.match(SQL, /NOT APPLIED/);
  const fn = SQL_CODE.slice(SQL_CODE.indexOf("create or replace function public.one_option_approved()"), SQL_CODE.indexOf("$function$;"));
  assert.ok(fn.length > 0);
  const lock = fn.indexOf("pg_advisory_xact_lock("), look = fn.indexOf("if exists");
  assert.ok(lock > 0 && look > lock, "the lock is taken before the look, so the second approval sees the first");
  assert.match(fn, /pg_advisory_xact_lock\(\s*hashtextextended\('quote_option_group:' \|\| new\.option_group::text, 0\)\)/,
    "a transaction lock keyed by the group: released by the commit, never left behind");
  assert.match(fn, /s\.company_id = new\.company_id/);
  assert.match(fn, /s\.option_group = new\.option_group/);
  assert.match(fn, /s\.id <> new\.id/, "never refused by itself");
  assert.match(fn, /raise exception 'option_chosen'\s+using errcode = 'FF409'/);
  assert.match(fn, /set search_path to 'public'/);
});

test("'chosen' in r125 is quote-view's own optionAgreed and readOptions, column for column", () => {
  const agreed = VIEW.slice(VIEW.indexOf("function optionAgreed("), VIEW.indexOf("function optionOffered("));
  assert.match(agreed, /r\.quote_approved_at \|\| r\.signed_at \|\| r\.reapproval_required_at\) && r\.status !== "DECLINED"/,
    "optionAgreed changed: change r125's trigger with it");
  assert.match(SQL_CODE, /s\.quote_approved_at is not null\s+or s\.signed_at is not null\s+or s\.reapproval_required_at is not null/);
  assert.match(SQL_CODE, /s\.status is distinct from 'DECLINED'/);
  const group = VIEW.slice(VIEW.indexOf("async function readOptions("), VIEW.indexOf("const all = rows as OptionRow[]"));
  assert.match(group, /\.is\("deleted_at", null\)\.is\("cancelled_at", null\)/, "readOptions changed: change r125's trigger with it");
  assert.match(SQL_CODE, /s\.deleted_at is null\s+and s\.cancelled_at is null/);
});

test("the trigger fires only on the approval write of a job in a group, after the gate-column hold", () => {
  const trig = SQL_CODE.slice(SQL_CODE.indexOf("create trigger jobs_one_option_approved"));
  assert.match(trig, /before update on public\.jobs\s+for each row\s+when \(old\.quote_approved_at is null\s+and new\.quote_approved_at is not null\s+and old\.reapproval_required_at is null\s+and new\.option_group is not null\)/);
  // Review of 23 Dec: an option that was waiting for a new yes already counted
  // as the chosen one. Its approval coming back (the drawing put back, which
  // runs inside a fence_runs write) is not a second choice and must not be
  // refused: that refusal failed the phone's run save on every retry.
  assert.match(read("supabase_r93_a_job_with_no_saved_scale_is_measured_too.sql"), /reapp_restore_approval/,
    "the put-back that writes quote_approved_at from a trigger is still where r125 was read against");
  // BEFORE triggers run in name order; "00_hold_quote_gate" puts the column
  // back for every caller that is not quote-view, and WHEN reads the row after it.
  assert.ok("jobs_one_option_approved" > "00_hold_quote_gate");
  assert.match(read("supabase_sec_quote_gate_columns.sql"), /create trigger "00_hold_quote_gate"\s+before insert or update on public\.jobs/);
  assert.match(SQL_CODE, /drop trigger if exists jobs_one_option_approved on public\.jobs;/, "safe to run twice");
  assert.match(SQL_CODE, /revoke all on function public\.one_option_approved\(\) from public, anon, authenticated;/);
  assert.doesNotMatch(SQL_CODE, /\b(drop\s+(table|column|index)|alter\s+table|delete\s+from|update\s+public\.jobs|truncate)\b/i,
    "no column, no index, no row changed");
});

test("quote-view answers the database's refusal before its 'could not record' and never as a landed approval", () => {
  const write = VIEW.indexOf("let written = await write(");
  const refused = VIEW.indexOf("refusedAsOptionChosen(written.error)", write);
  const generic = VIEW.indexOf('console.error("quote-view approve"', write);
  const landed = VIEW.indexOf("landed = (written.data ?? []).length > 0", write);
  assert.ok(write > 0 && refused > write && generic > refused && landed > generic);
});
