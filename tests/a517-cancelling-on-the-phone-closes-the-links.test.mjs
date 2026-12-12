// A job cancelled or deleted on a phone gets its payment links closed too.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a517-cancelling-on-the-phone-closes-the-links.test.mjs
//
// THE DEFECT. Only the office page asked create-payment-link to close links. A
// phone writes to jobs and stops, so a link it left behind could still be paid.
//
// Runs the real edge function against a fake database, Stripe and Square. The
// SQL (supabase_r85) is checked as text only: there is no Postgres here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const COMPANY = "c5170000-0000-4000-8000-000000000001";
const OTHER_CO = "c5170000-0000-4000-8000-000000000002";
const JOB = "a5170000-0000-4000-8000-00000000000a";
const CANCELLED = "2026-12-05T12:00:00.000Z";
const BEFORE = "2026-12-01T12:00:00.000Z", AFTER = "2026-12-05T12:05:00.000Z";
const SECRET = "s".repeat(64);

function world({ job = { cancelled_at: CANCELLED }, links = [{}], square = false, door, deactivate } = {}) {
  const t = {
    jobs: [{ sync_id: JOB, company_id: COMPANY, cancelled_at: null, deleted_at: null, ...job }],
    payment_connections: square ? [{ company_id: COMPANY, processor: "square", access_token: "TESTONLY" }] : [],
    job_payments: links.map((l, i) => ({ id: `p${i + 1}`, company_id: COMPANY, job_sync_id: JOB, status: "pending",
      kind: "deposit", amount_cents: 100000, processor: "stripe", livemode: false, external_id: "", created_at: BEFORE,
      stripe_id: `plink_${i + 1}`, payment_url: `https://pay.example.invalid/${i + 1}`, ...l })),
  };
  const calls = [], rpcs = [];
  class Query {
    constructor(table) { this.table = table; this.filters = []; }
    select(cols) { this.cols ??= cols; return this; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    update(p) { this.payload = p; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      assert.ok(t[this.table], `this door must not read ${this.table}`);
      const hit = t[this.table].filter((r) => this.filters.every((f) => f(r)));
      if (this.payload) { hit.forEach((r) => Object.assign(r, this.payload)); return { data: hit.map((r) => ({ id: r.id })), error: null }; }
      const cols = this.cols.split(",").map((c) => c.trim());
      const out = hit.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])));
      return { data: this.one ? out[0] ?? null : out, error: null };
    }
  }
  const db = {
    from: (table) => new Query(table),
    rpc: async (name, args) => {
      rpcs.push(name);
      return door ?? { data: name === "close_links_door_ok" && args.p_secret === SECRET, error: null };
    },
    auth: { getUser: async () => ({ data: { user: null }, error: null }) },
  };
  const reply = (status, body) => new Response(JSON.stringify(body), { status });
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url), method = init.method ?? "GET", last = u.pathname.split("/").pop();
    calls.push(`${method} ${u.pathname}`);
    const planted = deactivate?.({ t, u, method, last, n: calls.length });
    if (planted) return reply(...planted);
    if (u.pathname.startsWith("/v1/payment_links/")) return reply(200, { id: last, active: false });
    if (u.pathname === "/v1/checkout/sessions") return reply(200, { data: [], has_more: false });
    return reply(404, {});
  };

  let js = stripTypeScriptTypes(read("supabase/functions/create-payment-link/index.ts"));
  const importRe = /^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm;
  const provided = { createClient: () => db };
  for (const [, list, from] of js.matchAll(importRe)) {
    if (from !== "../_shared/quote-deposit.ts") continue;
    for (const n of list.split(",").map((x) => x.trim()).filter(Boolean)) provided[n] = quoteDeposit[n];
  }
  js = js.replace(importRe, "").replace(/^export /gm, "");
  let handler;
  new Function("Deno", "fetch", "console", ...Object.keys(provided), js)(
    { env: { get: (k) => ({ STRIPE_SECRET_KEY: "sk_test_placeholder" })[k] }, serve: (h) => { handler = h; } },
    fetchImpl, { ...console, error() {} }, ...Object.values(provided));
  const post = async (over = {}, headers = { "x-fenceflow-close-links": SECRET }) => {
    const res = await handler(new Request("https://fn.test/create-payment-link", { method: "POST", headers,
      body: JSON.stringify({ closeOpenLinks: true, companyId: COMPANY, jobSyncId: JOB, openedBefore: CANCELLED, ...over }) }));
    return { status: res.status, body: await res.json() };
  };
  return { t, calls, rpcs, post, status: () => t.job_payments.map((p) => p.status) };
}

test("the database can have the links closed, on a cancelled job and on a deleted one", async () => {
  for (const job of [{ cancelled_at: CANCELLED }, { deleted_at: CANCELLED }]) {
    const w = world({ job, links: [{}, { kind: "final" }, { status: "paid" }] });
    assert.deepEqual(await w.post(), { status: 200, body: { closed: 2, stillOpen: [] } });
    assert.deepEqual(w.status(), ["superseded", "superseded", "paid"]);
    assert.ok(w.calls.includes("POST /v1/payment_links/plink_2"));
  }
});

test("a link sent after the cancellation, for the part that was kept, stays open", async () => {
  const w = world({ links: [{}, { created_at: AFTER, kind: "balance", amount_cents: 12000 }, { created_at: null }] });
  assert.equal((await w.post()).body.closed, 2);
  assert.deepEqual(w.status(), ["superseded", "pending", "superseded"]);
  assert.ok(!w.calls.includes("POST /v1/payment_links/plink_2"));
});

test("nothing closes without the secret, and a door that cannot be checked stays shut", async () => {
  const shut = async (o, headers) => {
    const w = world(o);
    const r = await w.post({}, headers);
    assert.deepEqual([r.status, w.status(), w.calls], [401, ["pending"], []]);
  };
  await shut({}, { "x-fenceflow-close-links": "0".repeat(64) });
  await shut({}, { "x-fenceflow-close-links": "" });
  await shut({}, {});
  await shut({ door: { data: null, error: { message: "no such function" } } });
  await shut({ door: { data: "true", error: null } });
});

test("the secret cannot close a live job's links, reach another company's job, or skip the time", async () => {
  const live = world({ job: {} });
  assert.equal((await live.post()).body.code, "job_not_cancelled");
  assert.deepEqual([live.status(), live.calls], [["pending"], []]);

  const other = world();
  assert.equal((await other.post({ companyId: OTHER_CO })).status, 404);
  assert.deepEqual(other.status(), ["pending"]);

  for (const bad of [{ openedBefore: undefined }, { openedBefore: "soon" }, { companyId: "" }, { jobSyncId: null }]) {
    const w = world();
    assert.equal((await w.post(bad)).status, 400, JSON.stringify(bad));
    assert.deepEqual(w.status(), ["pending"]);
  }
});

test("the office and the database closing the same link at once is not reported as a failure", async () => {
  // Stripe: the other request marks the row first.
  const stripe = world({ deactivate: ({ t, u }) => {
    if (u.pathname.startsWith("/v1/payment_links/")) t.job_payments[0].status = "superseded";
  } });
  assert.deepEqual((await stripe.post()).body, { closed: 1, stillOpen: [] });

  // Square: the link was listed, then deleted by the other request before ours.
  let deletedElsewhere = false;
  const square = world({ square: true, links: [{ processor: "square", stripe_id: null, external_id: "order_1" }],
    deactivate: ({ u, method }) => {
      if (method === "DELETE") { deletedElsewhere = true; return [404, { errors: [{ detail: "not found" }] }]; }
      if (u.pathname.endsWith("/payment-links")) return [200, { payment_links: deletedElsewhere ? [] : [{ id: "SQ1", order_id: "order_1" }] }];
      if (u.pathname === "/v2/orders/order_1") return [200, { order: { id: "order_1", state: "CANCELED" } }];
    } });
  assert.deepEqual((await square.post()).body, { closed: 1, stillOpen: [] });
  assert.deepEqual(square.status(), ["superseded"]);

  // Paid in that moment: neither open nor closed by us.
  const paid = world({ deactivate: ({ t, u }) => { if (u.pathname.startsWith("/v1/payment_links/")) t.job_payments[0].status = "paid"; } });
  assert.deepEqual([(await paid.post()).body, paid.status()], [{ closed: 0, stillOpen: [] }, ["paid"]]);
});

test("a processor that keeps refusing is still reported open, after one more try", async () => {
  const w = world({ deactivate: ({ u }) => u.pathname.startsWith("/v1/payment_links/") ? [500, { error: { message: "planted" } }] : null });
  assert.deepEqual((await w.post()).body, { closed: 0, stillOpen: [{ kind: "deposit", amountCents: 100000 }] });
  assert.equal(w.calls.length, 2);
  assert.deepEqual(w.status(), ["pending"]);
});

// ------------------------------------------------------------------ the SQL --

const sql = read("supabase_r85_cancelling_anywhere_closes_the_links.sql").replace(/^\s*--.*$/gm, "").replace(/\s+/g, " ");

test("r85 fires only when a job becomes cancelled or deleted, and what it sends is what the function reads", () => {
  assert.match(sql, /after update of cancelled_at, deleted_at on public\.jobs for each row when \(\(old\.cancelled_at is null and new\.cancelled_at is not null\) or \(old\.deleted_at is null and new\.deleted_at is not null\)\)/);
  for (const key of ["closeOpenLinks", "companyId", "jobSyncId", "openedBefore"]) assert.ok(sql.includes(`'${key}',`), key);
  assert.ok(sql.includes("'x-fenceflow-close-links', secret"));
  assert.match(sql, /'openedBefore', now\(\)/, "the server's clock, never the phone's");
});

test("r85 cannot stop a cancellation, writes to no table, and opens no door to a signed-in user", () => {
  const queue = sql.slice(sql.indexOf("function public.queue_close_open_links"), sql.indexOf("revoke all on function public.queue_close_open_links"));
  assert.match(queue, /exception when others then raise warning/);
  assert.doesNotMatch(sql, /\b(insert into|update public\.|delete from)/i);
  for (const fn of ["close_links_door_ok(text)", "queue_close_open_links(uuid, uuid)", "close_links_when_job_is_over()"]) {
    assert.match(sql, new RegExp(`revoke all on function public\\.${fn.replace(/[()]/g, "\\$&")} from public, anon, authenticated;`));
  }
  assert.deepEqual(sql.match(/grant [^;]*;/g), ["grant execute on function public.close_links_door_ok(text) to service_role;"]);
});
