// A payment link the office emailed stops working when its quote runs out.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a531-an-expired-quote-closes-its-payment-links.test.mjs
//
// THE DEFECT. After 30 days the quote page takes no approval and no money, but
// a Stripe or Square link in the email never expires, so the old deposit could
// still be paid at the old price. And when a processor refused to close a link
// on a cancelled or deleted job, nothing ever tried again.
//
// Runs the real edge function against a fake database, Stripe and Square. The
// hourly workflow is checked as text only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import { TOKEN as EDGE_TOKEN, world as edgeWorld } from "./_edge-fn-world.mjs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const CO = "c5310000-0000-4000-8000-000000000001", CO2 = "c5310000-0000-4000-8000-000000000002";
const jobId = (n) => `a5310000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const JOB = jobId(1);
const SECRET = "t".repeat(40);

const job = (o = {}) => ({ sync_id: JOB, company_id: CO, customer_name: "Pat TESTONLY", status: "SENT", cancelled_at: null,
  deleted_at: null, quote_sent_at: ago(60), quote_last_sent_at: ago(40), quote_approved_at: null, reapproval_required_at: null,
  signed_at: null, accepted_total: null, signed_contract_total: null, amount_paid: 0, refunded_amount: 0, contract_total: 5000, ...o });
const link = (o = {}) => ({ company_id: CO, job_sync_id: JOB, status: "pending", kind: "deposit", amount_cents: 100000,
  processor: "stripe", livemode: false, external_id: "", created_at: ago(40), ...o });

/** `failRead(table, cols, n)` answers an error message for the n-th read of a table. */
function world({ jobs = [job()], links = [link()], asks = [], square = false, failRead, processor, env = { ATTENTION_SWEEP_TRIGGER_SECRET: SECRET } } = {}) {
  const t = {
    jobs, job_cancel_requests: asks, companies: [{ id: CO, name: "TESTONLY Fence Co", subscription_plan: "crew" }],
    profiles: [{ id: "user-1", company_id: CO, role: "OWNER" }],
    payment_connections: square ? [{ company_id: CO, processor: "square", access_token: "TESTONLY", external_id: "M1" }] : [],
    job_payments: links.map((l, i) => ({ id: `p${String(i).padStart(5, "0")}`, stripe_id: `plink_${i}`,
      payment_url: `https://pay.example.invalid/${i}`, ...l })),
  };
  const calls = [], reads = {}, keys = [];
  class Query {
    constructor(table) { this.table = table; this.f = []; }
    select(c) { this.cols ??= c; return this; }
    eq(k, v) { this.f.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.f.push((r) => (r[k] ?? null) === v); return this; }
    gt(k, v) { this.f.push((r) => r[k] > v); return this; }
    in(k, v) { assert.ok(v.length <= 100, "the list goes in the URL"); this.f.push((r) => v.includes(r[k])); return this; }
    or() { return this; }
    order(k) { this.by = k; return this; }
    limit(n) { this.n = n; return this; }
    update(p) { this.patch = p; return this; }
    insert(p) {
      const twin = p.external_id && t.job_payments.some((r) => r.external_id === p.external_id);
      if (twin) return Promise.resolve({ error: { message: "duplicate key" } });
      t[this.table].push({ id: `new${t[this.table].length}`, created_at: new Date().toISOString(), ...p });
      return Promise.resolve({ error: null });
    }
    maybeSingle() { this.one = true; return this.run(); }
    single() { return this.maybeSingle(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      if (!this.patch) {
        reads[this.table] = (reads[this.table] ?? 0) + 1;
        const bad = failRead?.(this.table, this.cols, reads[this.table], t);
        if (bad) return { data: null, error: typeof bad === "string" ? { message: bad } : bad };
      }
      let hit = t[this.table].filter((r) => this.f.every((f) => f(r)));
      if (this.by) hit.sort((a, b) => (a[this.by] < b[this.by] ? -1 : 1));
      hit = hit.slice(0, this.n);
      if (this.patch) hit.forEach((r) => Object.assign(r, this.patch));
      // Only the columns asked for, as the real database answers.
      else hit = hit.map((r) => Object.fromEntries(this.cols.split(",").map((c) => [c.trim(), r[c.trim()]])));
      return { data: this.one ? structuredClone(hit[0]) ?? null : structuredClone(hit), error: null };
    }
  }
  const db = { from: (n) => new Query(n), rpc: async () => ({ data: true, error: null }),
    auth: { getUser: async (jwt) => ({ data: { user: jwt === "office" ? { id: "user-1" } : null }, error: null }) } };
  const reply = (s, b) => new Response(JSON.stringify(b), { status: s });
  const deleted = new Set(), made = new Map();
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url), method = init.method ?? "GET", last = u.pathname.split("/").pop();
    calls.push(`${method} ${u.pathname}`);
    const planted = processor?.(u, method);
    if (planted) return reply(...planted);
    if (u.pathname.startsWith("/v1/payment_links/")) return reply(200, { id: last, active: false });
    if (u.pathname === "/v1/checkout/sessions") return reply(200, { data: [], has_more: false });
    if (u.pathname === "/v2/locations") return reply(200, { locations: [{ id: "L", status: "ACTIVE" }] });
    if (method === "DELETE") { deleted.add(last); return reply(200, {}); }
    if (u.pathname.endsWith("/payment-links")) {
      if (method === "GET") return reply(200, { payment_links: t.job_payments.filter((r) => r.external_id && !deleted.has("SQ" + r.external_id))
        .map((r) => ({ id: "SQ" + r.external_id, order_id: r.external_id })) });
      // Square answers a repeated key with the first result, deleted or not.
      const k = JSON.parse(init.body).idempotency_key;
      keys.push(k);
      if (!made.has(k)) made.set(k, { order_id: `order${made.size}`, url: `https://sq.example.invalid/${made.size}` });
      return reply(200, { payment_link: made.get(k) });
    }
    return reply(404, {});
  };
  let js = stripTypeScriptTypes(read("supabase/functions/create-payment-link/index.ts"));
  const importRe = /^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm;
  const given = { createClient: () => db };
  for (const [, list, from] of js.matchAll(importRe)) {
    if (/supabase-js/.test(from)) continue;
    for (const n of list.split(",").map((x) => x.trim()).filter(Boolean)) given[n] = quoteDeposit[n];
  }
  js = js.replace(importRe, "").replace(/^export /gm, "");
  let handler;
  new Function("Deno", "fetch", "console", ...Object.keys(given), js)(
    { env: { get: (k) => ({ STRIPE_SECRET_KEY: "sk_test_placeholder", ...env })[k] }, serve: (h) => { handler = h; } },
    fetchImpl, { log() {}, error() {} }, ...Object.values(given));
  const post = async (body, headers) => {
    const r = await handler(new Request("https://fn.test/create-payment-link", { method: "POST", headers, body: JSON.stringify(body) }));
    return { status: r.status, body: await r.json() };
  };
  return { t, calls, keys, post,
    sweep: (body = { closeStaleLinks: true }, headers = { "x-fenceflow-trigger": SECRET }) => post(body, headers),
    ask: (amountCents) => post({ jobSyncId: JOB, amountCents, kind: "deposit" }, { Authorization: "Bearer office" }),
    status: () => t.job_payments.map((p) => p.status) };
}

const CLOSED = (closed, stillOpen = 0, left = 0) => ({ status: 200, body: { ok: true, closed, stillOpen, left } });

test("the links of a quote that has run out are closed at the processor, whatever they ask for", async () => {
  const w = world({ links: [link(), link({ kind: "balance" }), link({ status: "paid" })] });
  assert.deepEqual(await w.sweep(), CLOSED(2));
  assert.deepEqual(w.status(), ["superseded", "superseded", "paid"]);
  assert.ok(w.calls.includes("POST /v1/payment_links/plink_0") && w.calls.includes("POST /v1/payment_links/plink_1"));
  w.calls.length = 0;
  assert.deepEqual(await w.sweep(), CLOSED(0), "asking again is safe");
  assert.deepEqual(w.calls, []);

  const sq = world({ square: true, links: [link({ processor: "square", external_id: "o1" })] });
  assert.deepEqual(await sq.sweep(), CLOSED(1));
  assert.ok(sq.calls.some((c) => c.startsWith("DELETE")));
});

test("a cancelled or deleted job whose link was never closed is tried again every hour", async () => {
  const live = { quote_last_sent_at: ago(3) };
  let down = true;
  const w = world({ jobs: [job({ ...live, deleted_at: ago(2) })],
    processor: (u) => (down && u.pathname.startsWith("/v1/payment_links/") ? [500, { error: { message: "planted" } }] : null) });
  assert.deepEqual(await w.sweep(), CLOSED(0, 1));
  down = false;
  assert.deepEqual(await w.sweep(), CLOSED(1));

  // For the part that was kept: made after the cancellation, so it stays.
  const c = world({ jobs: [job({ ...live, cancelled_at: ago(2) })], links: [link(), link({ kind: "balance", created_at: ago(1) })] });
  assert.deepEqual(await c.sweep(), CLOSED(1));
  assert.deepEqual(c.status(), ["superseded", "pending"]);

  // Restored between the two reads.
  const back = world({ jobs: [job({ ...live, deleted_at: ago(2) })],
    failRead: (table, _c, n, t) => { if (table === "jobs" && n === 2) t.jobs[0].deleted_at = null; } });
  assert.deepEqual(await back.sweep(), CLOSED(0));
  assert.deepEqual([back.status(), back.calls], [["pending"], []]);
});

test("a quote that is still good, agreed, paid on or never sent keeps its links", async () => {
  for (const o of [{ quote_last_sent_at: ago(5) }, { quote_last_sent_at: ago(30) }, { quote_approved_at: ago(35) }, { signed_at: ago(35) },
    { reapproval_required_at: ago(2) }, { accepted_total: 5000 }, { signed_contract_total: 5000 }, { status: "ACCEPTED" },
    { status: "COMPLETED" }, { amount_paid: 10 }, { quote_sent_at: null }, { quote_last_sent_at: null }]) {
    const w = world({ jobs: [job(o)] });
    assert.deepEqual(await w.sweep(), CLOSED(0), JSON.stringify(o));
    assert.deepEqual([w.status(), w.calls], [["pending"], []], JSON.stringify(o));
  }
});

test("a link the office made after the quote ran out stays open", async () => {
  const w = world({ links: [link(), link({ created_at: ago(1) })] });
  assert.deepEqual(await w.sweep(), CLOSED(1));
  assert.deepEqual(w.status(), ["superseded", "pending"]);
});

test("two companies can hold the same job id, and only the expired one is closed", async () => {
  const w = world({ jobs: [job({ quote_last_sent_at: ago(1) }), job({ company_id: CO2 })], links: [link(), link({ company_id: CO2 })] });
  assert.deepEqual(await w.sweep(), CLOSED(1));
  assert.deepEqual(w.status(), ["pending", "superseded"]);
});

test("a quote sent again or approved between the two reads is left alone", async () => {
  for (const change of [{ quote_last_sent_at: ago(0) }, { quote_approved_at: ago(0) }]) {
    const w = world({ failRead: (table, _c, n, t) => { if (table === "jobs" && n === 2) Object.assign(t.jobs[0], change); } });
    assert.deepEqual(await w.sweep(), CLOSED(0));
    assert.deepEqual([w.status(), w.calls], [["pending"], []]);
  }
});

test("more open links than one page are all looked at, and a bad job id does not stop the rest", async () => {
  const many = Array.from({ length: 620 }, (_, i) => i + 1);
  const w = world({ jobs: many.map((n) => job({ sync_id: jobId(n), quote_last_sent_at: n > 615 ? ago(40) : ago(3) })),
    links: [link({ job_sync_id: "not-a-uuid" }), ...many.map((n) => link({ job_sync_id: jobId(n) }))] });
  assert.deepEqual(await w.sweep(), CLOSED(5));
  assert.deepEqual(w.status().slice(-6), ["pending", ...Array(5).fill("superseded")]);
});

test("before r83 is run no quote runs out, and any other failed read is an error", async () => {
  const missing = (t, cols) => (t === "jobs" && cols.includes("quote_last_sent_at") ? "column jobs.quote_last_sent_at does not exist" : null);
  const before = world({ failRead: missing });
  assert.deepEqual(await before.sweep(), CLOSED(0));
  assert.deepEqual([before.status(), before.calls], [["pending"], []]);
  assert.deepEqual(await world({ failRead: missing, jobs: [job({ deleted_at: ago(1) })] }).sweep(), CLOSED(1), "a deleted job does not need r83");

  for (const [table, n] of [["job_payments", 1], ["jobs", 1], ["jobs", 2], ["job_payments", 2], ["payment_connections", 1]]) {
    const w = world({ failRead: (t, _c, at) => (t === table && at === n ? "connection reset" : null) });
    assert.equal((await w.sweep()).status, 500, `${table} ${n}`);
    assert.deepEqual([w.status(), w.calls], [["pending"], []], `${table} ${n}`);
  }
});

test("a link the processor will not close is counted, stays open, and does not stop the others", async () => {
  const w = world({ jobs: [job(), job({ sync_id: jobId(2) })], links: [link(), link({ job_sync_id: jobId(2) })],
    processor: (u) => (u.pathname === "/v1/payment_links/plink_0" ? [500, { error: { message: "planted" } }] : null) });
  assert.deepEqual(await w.sweep(), CLOSED(1, 1));
  assert.deepEqual(w.status(), ["pending", "superseded"]);
});

test("the clock's door needs the secret, and opens nothing else", async () => {
  const shut = async (code, o, body, headers) => {
    const w = world(o);
    assert.equal((await w.sweep(body, headers)).status, code);
    assert.deepEqual([w.status(), w.calls], [["pending"], []]);
  };
  await shut(401, {}, undefined, { "x-fenceflow-trigger": "x".repeat(40) });
  await shut(401, {}, undefined, { "x-fenceflow-trigger": "" });
  await shut(401, {}, undefined, {});
  await shut(503, { env: {} });
  await shut(400, {}, { closeOpenLinks: true, jobSyncId: JOB });
  const shared = world({ env: { NOTIFY_TRIGGER_SECRET: SECRET } });
  assert.deepEqual(await shared.sweep(), CLOSED(1), "the shared secret, as attention-sweep takes it");
});

test("Square: after a quote's link was closed, the office can ask for the same deposit again", async () => {
  const w = world({ square: true, links: [], jobs: [job({ quote_last_sent_at: ago(3) })] });
  assert.equal((await w.ask(100000)).status, 200);
  w.t.job_payments[0].created_at = ago(40);
  w.t.jobs[0].quote_last_sent_at = ago(40);
  assert.deepEqual(await w.sweep(), CLOSED(1));
  const again = await w.ask(100000);
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(again.body.url, "https://sq.example.invalid/1", "a new link, not the closed one");
  assert.notEqual(w.keys[0], w.keys[1]);
  assert.deepEqual(w.status(), ["superseded", "pending"]);
});

// --------------------------------------- the customer asked to cancel (r84)
const TOKEN = "b5310000-0000-4000-8000-00000000000b";
const agreed = (o = {}) => job({ status: "ACCEPTED", quote_approved_at: ago(20), quote_token: TOKEN, ...o });
const asking = (o = {}) => ({ company_id: CO, job_sync_id: JOB, asked_at: ago(2), resolved_at: null, ...o });
const closeNow = (w) => w.post({ quoteToken: TOKEN, closeOpenLinks: true }, {});

test("asking to cancel closes the links already sent, at once and again every hour", async () => {
  for (const close of [closeNow, (w) => w.sweep()]) {
    const w = world({ jobs: [agreed()], asks: [asking()],
      links: [link(), link({ kind: "balance" }), link({ status: "paid" }), link({ created_at: ago(1) }), link({ payment_url: "" })] });
    assert.equal((await close(w)).status, 200);
    assert.deepEqual(w.status(), ["superseded", "superseded", "paid", "pending", "pending"],
      "the office's later link and a saved-card charge stay");
  }
  const w = world({ jobs: [agreed()], asks: [asking()] });
  assert.deepEqual(await closeNow(w), { status: 200, body: { ok: true } }, "no amounts on the public door");
  const inPerson = world({ jobs: [agreed({ quote_approved_at: null, signed_at: ago(20) })], asks: [asking()] });
  await closeNow(inPerson);
  assert.deepEqual(inPerson.status(), ["superseded"], "a contract signed in person");
});

test("no request, one that was answered, another job's, or a finished fence closes nothing", async () => {
  for (const [o, asks] of [[{}, []], [{}, [asking({ resolved_at: ago(1) })]], [{}, [asking({ company_id: CO2 })]],
    [{}, [asking({ job_sync_id: jobId(9) })]], [{ status: "COMPLETED" }, [asking()]]]) {
    const w = world({ jobs: [agreed(o)], asks });
    assert.deepEqual(await closeNow(w), { status: 409, body: { code: "no_cancel_request" } });
    assert.deepEqual(await w.sweep(), CLOSED(0));
    assert.deepEqual([w.status(), w.calls], [["pending"], []]);
  }
  const answered = world({ jobs: [agreed()], asks: [asking()],
    failRead: (table, _c, n, t) => { if (table === "job_cancel_requests" && n === 2) t.job_cancel_requests[0].resolved_at = ago(0); } });
  assert.deepEqual(await answered.sweep(), CLOSED(0), "answered between the two reads");
  assert.deepEqual(answered.status(), ["pending"]);
});

test("before r84 the other links still close; requests that can't be read are an error", async () => {
  const gone = (code) => (t) => (t === "job_cancel_requests" ? { code, message: "planted" } : null);
  for (const code of ["PGRST205", "42P01"]) {
    assert.deepEqual(await world({ failRead: gone(code) }).sweep(), CLOSED(1), code);
    assert.equal((await closeNow(world({ jobs: [agreed()], failRead: gone(code) }))).status, 409, code);
  }
  for (const close of [closeNow, (w) => w.sweep()]) {
    const w = world({ jobs: [agreed()], asks: [asking()], failRead: gone("57014") });
    assert.equal((await close(w)).status, 500);
    assert.deepEqual([w.status(), w.calls], [["pending"], []]);
  }
});

test("quote-view asks for it once the request is recorded, and her answer never waits or fails for it", async () => {
  for (const answer of [() => new Promise(() => {}), async () => { throw new Error("planted"); }, async () => new Response("{}", { status: 502 })]) {
    const sent = [];
    const w = edgeWorld("quote-view", { env: { SUPABASE_URL: "https://db.test" }, job: { status: "ACCEPTED" },
      fetchImpl: (url, init) => { sent.push([String(url), JSON.parse(init.body), w.tables.job_cancel_requests.length]); return answer(); } });
    const ask = (phone4) => w.post({ action: "ask_to_cancel", phone4 });
    assert.equal((await ask("0000")).status, 400);
    assert.equal(sent.length, 0, "a refused request closes nothing");
    assert.equal((await ask("4321")).status, 200);
    assert.deepEqual(sent, [["https://db.test/functions/v1/create-payment-link", { quoteToken: EDGE_TOKEN, closeOpenLinks: true }, 1]]);
  }
});

test("the hourly workflow asks for it, in a step of its own", () => {
  const yml = read(".github/workflows/attention-sweep.yml");
  const step = yml.slice(yml.indexOf("- name: Close payment links nobody should pay"));
  assert.match(step, /if: always\(\)/);
  assert.match(step, /functions\/v1\/create-payment-link'/);
  assert.match(step, /--data '\{"closeStaleLinks":true\}'/);
  assert.match(step, /x-fenceflow-trigger: \$\{TRIGGER_SECRET\}/);
});
