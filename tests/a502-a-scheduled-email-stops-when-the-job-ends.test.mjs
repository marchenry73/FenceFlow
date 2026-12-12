/*
 * a502: A SCHEDULED EMAIL DOES NOT GO OUT AFTER ITS JOB IS CANCELLED.
 *
 * THE DEFECT. "Send later" leaves a row in mail_drafts and mail-send's sweep
 * sends it when its time comes. The sweep checked the author and the company
 * again, and never the job, so a quote queued on Monday for Wednesday went out
 * even though the job was cancelled on Tuesday.
 *
 * The real mail-send runs here, through its scheduled door, against an
 * in-memory database and a pretend mail provider. No network, no real keys.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { randomUUID } from "node:crypto";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("https://esm.sh/@supabase/supabase-js")) {
      return { url: "data:text/javascript," + encodeURIComponent(
        "export const createClient = (...a) => globalThis.__a502Client(...a);"), shortCircuit: true };
    }
    return next(specifier, context);
  },
});

const ENV = {
  SUPABASE_URL: "https://project.example.supabase.co", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service",
  MAIL_SCHEDULED_TRIGGER_SECRET: "made-up-trigger", MAIL_API_KEY: "re_made_up_key_for_this_test", MAIL_FROM: "noreply@send.example.com",
};
globalThis.Deno = { env: { get: (k) => ENV[k] } };

const NOW = Date.parse("2026-09-21T18:00:00.000Z");
const at = (hours) => new Date(NOW + hours * 36e5).toISOString();
const COMPANY = randomUUID(), AUTHOR = randomUUID(), JOB = randomUUID();

let db, posted;

globalThis.__a502Client = () => ({
  from(table) {
    const st = { tests: [], patch: null, one: false };
    const run = () => {
      const rows = (db[table] ?? []).filter((r) => st.tests.every((t) => t(r)));
      if (st.patch) rows.forEach((r) => Object.assign(r, st.patch));
      if (st.patch && table === "jobs") db.jobWrites = [...(db.jobWrites ?? []), st.patch];
      const out = rows.map((r) => ({ ...r }));
      return { data: st.one ? out[0] ?? null : out, error: db.broken === table ? { message: "down", code: db.brokenCode } : null };
    };
    const q = {
      select: () => q, order: () => q, limit: () => q,
      update: (p) => { st.patch = p; return q; },
      eq: (c, v) => { st.tests.push((r) => r[c] === v); return q; },
      is: (c, v) => { st.tests.push((r) => (r[c] ?? null) === v); return q; },
      not: (c, _op, v) => { st.tests.push((r) => (r[c] ?? null) !== v); return q; },
      lte: (c, v) => { st.tests.push((r) => r[c] <= v); return q; },
      maybeSingle: async () => { st.one = true; return run(); },
      then: (ok, no) => Promise.resolve().then(run).then(ok, no),
    };
    return q;
  },
  async rpc(name, args) {
    if (name === "company_allowed") return { data: true, error: null };
    if (name === "mail_fenceflow_account") return { data: db.mail_accounts[0].id, error: null };
    if (name === "mail_ingest") {
      const row = { ...args.p_rows[0], id: randomUUID(), thread_id: randomUUID(), company_id: COMPANY };
      db.mail_messages.push(row);
      return { data: [{ message_id: row.id, thread_id: row.thread_id, inserted: true }], error: null };
    }
    return { data: 1, error: null };
  },
  storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
});

const { handleRequest } = await import("../supabase/functions/mail-send/index.ts");

/** One due letter about one job, swept. Says whether it was posted. */
async function sweep({ job = {}, draft = {}, noJob = false, broken = null, brokenCode, asks = [] } = {}) {
  posted = [];
  db = {
    broken, brokenCode, job_cancel_requests: asks,
    mail_drafts: [{ id: randomUUID(), company_id: COMPANY, author_id: AUTHOR, account_id: null, kind: "new",
      to_text: "jane@example.org", cc_text: "", bcc_text: "", subject: "Your fence", body: "Hello Jane",
      job_sync_id: JOB, quote_send_for: null, hide_cta_url: false, client_send_id: randomUUID(),
      send_at: at(-0.1), send_state: null, send_error: null, updated_at: at(-48), ...draft }],
    jobs: noJob ? [] : [{ id: 1, sync_id: JOB, company_id: COMPANY, status: "SENT", quote_sent_at: null,
      cancelled_at: null, deleted_at: null, ...job }],
    profiles: [{ id: AUTHOR, company_id: COMPANY, role: "OWNER" }],
    companies: [{ id: COMPANY, name: "Acme Fence", email: "office@example.com", logo_path: null, is_sandbox: false }],
    mail_accounts: [{ id: randomUUID(), company_id: COMPANY, kind: "fenceflow", inbound_token: null }],
    mail_messages: [], mail_threads: [], mail_platform_settings: [], company_settings: [],
  };
  const res = await handleRequest(new Request("https://project.example.supabase.co/functions/v1/mail-send", {
    method: "POST", headers: { "x-fenceflow-trigger": ENV.MAIL_SCHEDULED_TRIGGER_SECRET }, body: "{}",
  }), {
    connect: async () => { throw new Error("nothing may be dialed"); }, resolver: null,
    fetch: async (url, init) => { posted.push(JSON.parse(init.body)); return new Response(JSON.stringify({ id: randomUUID() }), { status: 200 }); },
    now: () => NOW, sleep: async () => {}, env: (k) => ENV[k], uuid: () => randomUUID(), background: () => null,
  });
  assert.equal(res.status, 200);
  const row = db.mail_drafts[0];
  return { posted: posted.length, state: row.send_state, why: row.send_error, job: db.jobs[0] };
}

const quote = { quote_send_for: JOB };

test("control: a due letter on a live job is sent, and a quote is stamped", async () => {
  const plain = await sweep();
  assert.deepEqual([plain.posted, plain.state, plain.why], [1, "sent", null]);
  const q = await sweep({ draft: quote, job: { status: "DRAFT" } });
  assert.deepEqual([q.posted, q.state, q.job.status], [1, "sent", "SENT"]);
  assert.ok(q.job.quote_sent_at);
});

test("a quote sent again writes its first date back, which restarts its 30 days (r83)", async () => {
  const first = at(-900);
  await sweep({ draft: quote, job: { status: "ACCEPTED", quote_sent_at: first } });
  assert.deepEqual(db.jobWrites, [{ quote_sent_at: first }], "the first date stays, and so does the status");
  await sweep({ job: { quote_sent_at: first } });
  assert.equal(db.jobWrites, undefined, "a letter that is not the quote leaves the clock alone");
});

test("a job cancelled or deleted after the letter was written stops it, and the row says why", async () => {
  for (const draft of [{}, quote]) {
    const c = await sweep({ draft, job: { cancelled_at: at(-24) } });
    assert.deepEqual([c.posted, c.state], [0, "failed"]);
    assert.match(c.why, /cancelled/);
    assert.equal(c.job.quote_sent_at, null, "it was not sent, so it is not stamped");
    const d = await sweep({ draft, job: { deleted_at: at(-24) } });
    assert.deepEqual([d.posted, d.state], [0, "failed"]);
    assert.match(d.why, /deleted/);
  }
});

test("a letter written after the cancellation goes out; a quote never does", async () => {
  const job = { cancelled_at: at(-24) };
  assert.equal((await sweep({ job, draft: { updated_at: at(-2) } })).posted, 1, "a refund note must still go");
  assert.equal((await sweep({ job, draft: { ...quote, updated_at: at(-2) } })).posted, 0);
  assert.equal((await sweep({ job, draft: { updated_at: null } })).posted, 0, "an unknown save time is not proof");
});

test("a declined customer is not sent the quote again, but can still be written to", async () => {
  const q = await sweep({ draft: quote, job: { status: "DECLINED" } });
  assert.deepEqual([q.posted, q.state], [0, "failed"]);
  assert.match(q.why, /declined/);
  assert.equal((await sweep({ job: { status: "DECLINED" } })).posted, 1);
});

test("a job that cannot be read stops the letter; a letter about no job is unaffected", async () => {
  assert.equal((await sweep({ broken: "jobs" })).posted, 0);
  assert.equal((await sweep({ noJob: true, draft: quote })).posted, 0);
  assert.equal((await sweep({ noJob: true, draft: { job_sync_id: null } })).posted, 1);
});

test("a request to cancel that nobody has answered stops letters saved before it (r84)", async () => {
  const ask = (over = {}) => ({ company_id: COMPANY, job_sync_id: JOB, asked_at: at(-24), resolved_at: null, ...over });
  for (const draft of [{}, quote]) {
    const r = await sweep({ draft, asks: [ask()] });
    assert.deepEqual([r.posted, r.state], [0, "failed"]);
    assert.match(r.why, /asked to cancel/);
    assert.equal(r.job.quote_sent_at, null);
    assert.equal((await sweep({ draft: { ...draft, updated_at: at(-2) }, asks: [ask()] })).posted, 1, "saved knowing about it");
    assert.equal((await sweep({ draft, asks: [ask({ resolved_at: at(-3) })] })).posted, 1, "the office kept the job");
    assert.equal((await sweep({ draft, asks: [ask({ job_sync_id: randomUUID() }), ask({ company_id: randomUUID() })] })).posted, 1);
  }
  assert.equal((await sweep({ draft: { updated_at: null }, asks: [ask()] })).posted, 0);
  for (const brokenCode of ["PGRST205", "42P01"]) {
    assert.equal((await sweep({ broken: "job_cancel_requests", brokenCode })).posted, 1, "a database without r84 sends as before");
  }
  assert.equal((await sweep({ broken: "job_cancel_requests", brokenCode: "57014" })).posted, 0);
});

test("another company's job cannot decide anything here", async () => {
  const r = await sweep({ job: { company_id: randomUUID(), cancelled_at: at(-24) } });
  assert.equal(r.posted, 1, "the read is scoped to the letter's own company");
});
