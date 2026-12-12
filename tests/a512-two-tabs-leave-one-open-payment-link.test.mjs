// Two tabs (or the office and the customer) asking for the same deposit at the
// same moment must not leave two links that both take money.
//
// create-payment-link reads the job's open links, finds none, and makes one.
// Two requests in flight together both found none, so both made one, and the
// customer could pay the same deposit twice.
//
// Runs the REAL function file: TypeScript stripped, a fake database and a fake
// Stripe and Square. The requests are held at a gate until both are past the
// "is anything open?" check, which is the race itself. No network, no keys.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";

const FN = new URL("../supabase/functions/create-payment-link/index.ts", import.meta.url);
const COMPANY = "c0000000-0000-4000-8000-000000000001";
const JOB = "a0000000-0000-4000-8000-00000000000a";
const TOKEN = "b0000000-0000-4000-8000-00000000000b";

/** Opens once `n` callers have arrived. */
function gate(n) {
  let open;
  const ready = new Promise((r) => { open = r; });
  let here = 0;
  return () => { if (++here >= n) open(); return ready; };
}

function world({ job = {}, square = false, together = 1, o = {} } = {}) {
  const tables = {
    companies: [{ id: COMPANY, name: "Test Fence Co", stripe_account_id: null, subscription_plan: "crew" }],
    profiles: [{ id: "user-1", company_id: COMPANY, role: "OWNER" }],
    jobs: [{
      sync_id: JOB, company_id: COMPANY, customer_name: "Pat", deleted_at: null, cancelled_at: null,
      quote_token: TOKEN, quote_approved_at: "2026-09-20T12:00:00Z",
      contract_total: 1000, amount_paid: 0, refunded_amount: 0, deposit_amount: 400, ...job,
    }],
    job_payments: [],
    payment_connections: square ? [{ company_id: COMPANY, processor: "square", external_id: "M1", access_token: "sq-placeholder" }] : [],
  };
  let seq = 0;
  const state = { tables, selectsAfterInsertFail: false };

  class Query {
    constructor(table) { this.table = table; this.op = "select"; this.filters = []; this.lim = Infinity; }
    select() { return this; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (r[k] ?? null) === v); return this; }
    or() { return this; }
    order() { return this; }
    limit(n) { this.lim = n; return this; }
    insert(row) { this.op = "insert"; this.payload = row; return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    maybeSingle() { this.mode = "maybe"; return this.run(); }
    single() { this.mode = "one"; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      const rows = tables[this.table] ??= [];
      if (this.op === "insert") {
        const n = ++seq;
        // created_at is stamped when the statement starts; a commit can be later.
        const row = { id: `row-${n}`, created_at: `2026-12-12T10:00:00.00000${n}+00:00`, external_id: "", stripe_id: null, ...this.payload };
        await o.beforeCommit?.(n, row);
        // job_payments_processor_external_uidx
        if (row.external_id && rows.some((r) => r.processor === row.processor && r.external_id === row.external_id)) {
          return { data: null, error: { message: "duplicate key value violates unique constraint" } };
        }
        rows.push(row);
        await o.afterCommit?.(n, row, tables);
        return { data: null, error: null };
      }
      if (this.op === "select" && this.table === "job_payments" && rows.length && state.selectsAfterInsertFail) {
        return { data: null, error: { message: "planted: read failed" } };
      }
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") {
        hit.forEach((r) => Object.assign(r, this.payload));
        return { data: hit.map((r) => ({ id: r.id })), error: null };
      }
      const out = structuredClone(hit.slice(0, this.lim));
      if (this.mode) return { data: out[0] ?? null, error: out[0] || this.mode === "maybe" ? null : { message: "no row" } };
      return { data: out, error: null };
    }
  }
  const db = {
    from: (t) => new Query(t),
    rpc: async () => ({ data: true, error: null }),
    auth: { getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }) },
  };

  // What the processor would still take money on, keyed by url.
  const links = new Map();
  const byKey = new Map();
  let n = 0;
  const arrive = gate(together);
  const reply = (status, body) => new Response(JSON.stringify(body), { status });
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? "GET";
    const u = new URL(url);
    let m;
    if (u.host === "api.stripe.com") {
      const form = Object.fromEntries(new URLSearchParams(init.body ?? ""));
      if (u.pathname === "/v1/prices") { await arrive(); return reply(200, { id: "price_" + (++n), amount: form.unit_amount }); }
      if (method === "POST" && u.pathname === "/v1/payment_links") {
        const id = `plink_${++n}`;
        links.set(id, { url: `https://buy.stripe.com/test_${id}`, active: true });
        return reply(200, { id, url: links.get(id).url, livemode: false, active: true });
      }
      if ((m = u.pathname.match(/^\/v1\/payment_links\/([^/]+)$/))) {
        const l = links.get(m[1]);
        if (method === "POST") {
          if (o.deactivateFails?.(m[1])) return reply(500, { error: { message: "planted" } });
          l.active = form.active !== "false";
        }
        return reply(200, { id: m[1], active: l.active, livemode: false });
      }
      if (u.pathname === "/v1/checkout/sessions") return reply(200, { data: [], has_more: false });
    }
    if (u.pathname === "/v2/locations") { await arrive(); return reply(200, { locations: [{ id: "L1", status: "ACTIVE" }] }); }
    if (method === "POST" && u.pathname === "/v2/online-checkout/payment-links") {
      // Square answers a repeated key with the first link, not a second one.
      const key = JSON.parse(init.body).idempotency_key;
      if (!byKey.has(key)) {
        const id = `SQ${++n}`;
        byKey.set(key, { id, order_id: `order_${id}`, url: `https://sandbox.square.link/u/${id}` });
        links.set(id, { url: byKey.get(key).url, active: true });
      }
      return reply(200, { payment_link: byKey.get(key) });
    }
    if (method === "GET" && u.pathname === "/v2/online-checkout/payment-links") {
      return reply(200, { payment_links: [...byKey.values()].filter((l) => links.get(l.id).active) });
    }
    if (method === "DELETE" && (m = u.pathname.match(/payment-links\/([^/]+)$/))) {
      links.get(m[1]).active = false;
      return reply(200, { id: m[1] });
    }
    return reply(404, { error: { message: `unrouted ${method} ${url}` } });
  };

  let js = stripTypeScriptTypes(readFileSync(FN, "utf8"));
  const names = [];
  js = js.replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
    if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter(Boolean));
    return "";
  }).replace(/^export /gm, "");
  let handler;
  const Deno = { env: { get: (k) => (k === "STRIPE_SECRET_KEY" ? "sk_test_placeholder" : undefined) }, serve: (h) => { handler = h; } };
  new Function("Deno", "createClient", "fetch", "console", ...names, js)(
    Deno, () => db, fetchImpl, { ...console, error() {}, log() {} }, ...names.map((k) => quoteDeposit[k]));

  const call = async (body, headers = {}) => {
    const res = await handler(new Request("https://fn.test/", {
      method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
    }));
    return { status: res.status, body: await res.json() };
  };
  return {
    state, tables,
    homeowner: (kind = "deposit") => call({ quoteToken: TOKEN, kind }),
    office: (amountCents, kind = "deposit") => call({ jobSyncId: JOB, amountCents, kind }, { Authorization: "Bearer x" }),
    payable: () => [...links.values()].filter((l) => l.active).map((l) => l.url),
    pending: () => tables.job_payments.filter((r) => r.status === "pending").map((r) => r.payment_url),
  };
}

const settleMs = () => new Promise((r) => setTimeout(r, 30));

test("two tabs pressing Pay deposit together: one payable link, and both tabs get it", async () => {
  const w = world({ together: 2 });
  const [a, b] = await Promise.all([w.homeowner(), w.homeowner()]);
  assert.equal(w.payable().length, 1, "two links that both take the deposit is a customer charged twice");
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(b.status, 200, JSON.stringify(b.body));
  assert.deepEqual([a.body.url, b.body.url], [w.payable()[0], w.payable()[0]], "neither tab is handed a dead link");
  assert.deepEqual(w.pending(), w.payable(), "our record says what the processor says");
});

test("the slower tab finishes after the faster one already has its link: the faster one's stays good", async () => {
  const w = world({ together: 2, o: { beforeCommit: (n) => (n === 2 ? settleMs() : null) } });
  const [a, b] = await Promise.all([w.homeowner(), w.homeowner()]);
  assert.equal(w.payable().length, 1);
  assert.deepEqual([a.body.url, b.body.url], [w.payable()[0], w.payable()[0]]);
});

test("stamped first but saved last: still one payable link", async () => {
  // The database stamps created_at when the write starts, not when it lands, so
  // the tab that checks first can see only itself.
  const w = world({ together: 2, o: { beforeCommit: (n) => (n === 1 ? settleMs() : null) } });
  await Promise.all([w.homeowner(), w.homeowner()]);
  assert.equal(w.payable().length, 1);
  assert.deepEqual(w.pending(), w.payable());
});

test("the office corrects the deposit in the same moment: the newer request stands, as it does when they are apart", async () => {
  const w = world({ together: 2 });
  const [home, office] = await Promise.all([w.homeowner(), w.office(50000)]);
  assert.equal(w.payable().length, 1);
  const open = w.tables.job_payments.filter((r) => r.status === "pending");
  assert.equal(open.length, 1);
  const answers = [[home, 40000], [office, 50000]];
  for (const [r, cents] of answers) {
    if (r.status === 200) assert.equal(open[0].amount_cents, cents, "nobody is handed a link for another amount");
    else assert.equal(r.body.code, "open_link_changed");
  }
  assert.equal(answers.filter(([r]) => r.status === 200).length, 1);
  assert.equal(home.body.error, undefined, "a homeowner gets a code, never the office's English");
});

test("a deposit and a full-balance link made together cannot ask for more than the job owes", async () => {
  const w = world({ together: 2 });
  const out = await Promise.all([w.homeowner("deposit"), w.office(100000, "final")]);
  const asked = w.tables.job_payments.filter((r) => r.status === "pending").reduce((s, r) => s + r.amount_cents, 0);
  assert.ok(asked <= 100000, `open links ask for ${asked} on a job that owes 100000`);
  assert.ok(out.some((r) => r.status !== 200));
  assert.equal(w.payable().length, w.pending().length);
});

test("the job is cancelled while the link is being made: the link is closed, not handed out", async () => {
  for (const column of ["cancelled_at", "deleted_at"]) {
    const w = world({ o: { afterCommit: (_, __, t) => { t.jobs[0][column] = "2026-12-12T10:00:00Z"; } } });
    const r = await w.homeowner();
    assert.equal(r.status, 409, column);
    assert.equal(r.body.code, "job_cancelled");
    assert.equal(r.body.url, undefined);
    assert.deepEqual(w.payable(), []);
    assert.deepEqual(w.pending(), []);
  }
});

test("the other tab's link is paid in that moment: ours is closed and nothing is handed out", async () => {
  const w = world({ o: { afterCommit: (_, __, t) => {
    if (t.job_payments.length === 1) {
      t.job_payments.push({ id: "row-0", company_id: COMPANY, job_sync_id: JOB, kind: "deposit", amount_cents: 40000,
        status: "pending", processor: "stripe", livemode: false, payment_url: "", external_id: "pi_1", stripe_id: null,
        created_at: "2026-12-12T09:59:59.000000+00:00" });
    }
  } } });
  const r = await w.homeowner();
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "open_link_changed");
  assert.deepEqual(w.payable(), [], "a card charge is already under way, so no link stays open beside it");
});

test("the check itself fails: no link is handed out, none is left open", async () => {
  const w = world({ o: { afterCommit: () => { w.state.selectsAfterInsertFail = true; } } });
  const r = await w.homeowner();
  assert.equal(r.status, 500);
  assert.equal(r.body.code, "open_links_unreadable");
  assert.deepEqual(w.payable(), []);
});

test("the losing link cannot be switched off: no tab is handed a second way to pay", async () => {
  // Tab two's own link refuses to close. Tab one closes its own instead, so at
  // most one is open whichever way they land.
  const w = world({ together: 2, o: { deactivateFails: (id) => id === w.tables.job_payments.at(-1)?.stripe_id } });
  await Promise.all([w.homeowner(), w.homeowner()]);
  assert.ok(w.payable().length <= 1, `payable: ${w.payable()}`);
});

test("Square, two tabs: both get the one link Square made, not an error", async () => {
  const w = world({ square: true, together: 2 });
  const [a, b] = await Promise.all([w.homeowner(), w.homeowner()]);
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(b.status, 200, JSON.stringify(b.body));
  assert.equal(a.body.url, b.body.url);
  assert.deepEqual(w.payable(), [a.body.url]);
});

test("Square, two amounts together: one payable link", async () => {
  const w = world({ square: true, together: 2 });
  await Promise.all([w.homeowner(), w.office(50000)]);
  assert.equal(w.payable().length, 1);
  assert.deepEqual(w.pending(), w.payable());
});

test("control: one request on its own is untouched", async () => {
  for (const square of [false, true]) {
    const w = world({ square });
    const r = await w.homeowner();
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(w.payable(), [r.body.url]);
    assert.deepEqual(w.pending(), [r.body.url]);
  }
});
