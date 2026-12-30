// A761 -- a company that cancelled and subscribes again is let back in,
// whichever order Stripe delivers the events in.
//
// The company still points at its OLD, cancelled subscription when the new
// one is bought. checkout.session.completed only records the new id (it
// deliberately writes no status: a trial is not "active"). The status comes
// from customer.subscription.created / .updated -- and those were dropped when
// they arrived before the checkout event, because "only the subscription the
// company currently points at may speak for it", and it still pointed at the
// old one. Stripe does not promise the order. The company then read
// "canceled" with the new subscription stored, company_allowed refused it,
// and nothing came along to correct it until the next renewal a month later.
//
// Runs the real stripe-webhook (a signed POST through its real signature
// check) against an in-memory database. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { createHmac } from "node:crypto";
import * as recordPayment from "../supabase/functions/_shared/record-payment.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";

const CO = "c0000000-0000-4000-8000-000000000761";
const SECRET = "whsec_placeholder";
const ENV = { STRIPE_WEBHOOK_SECRET: SECRET, STRIPE_SECRET_KEY: "sk_placeholder",
  SUPABASE_URL: "https://project.test", SUPABASE_SERVICE_ROLE_KEY: "service" };
const SRC = readFileSync(new URL("../supabase/functions/stripe-webhook/index.ts", import.meta.url), "utf8");

function load({ db, source = SRC, fetchImpl }) {
  let js = stripTypeScriptTypes(source);
  const given = { createClient: () => db };
  const importRe = /^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm;
  for (const [, list, from] of js.matchAll(importRe)) {
    const module = { "../_shared/record-payment.ts": recordPayment, "../_shared/push-recipients.ts": pushRecipients }[from];
    for (const n of list.split(",").map((s) => s.trim()).filter(Boolean)) {
      if (n !== "createClient") { assert.ok(module && n in module, `${n} from ${from}`); given[n] = module[n]; }
    }
  }
  js = js.replace(importRe, "").replace(/^export /gm, "");
  let handler;
  new Function("Deno", "fetch", ...Object.keys(given), js)(
    { env: { get: (k) => ENV[k] }, serve: (h) => { handler = h; } },
    fetchImpl ?? (async (u) => { throw new Error("unexpected fetch: " + u); }), ...Object.values(given));
  return handler;
}

function fakeDb(company) {
  const db = { tables: { companies: [structuredClone(company)] }, released: [] };
  class Query {
    constructor(table) { Object.assign(this, { table, op: "select", tests: [] }); }
    select() { return this; }
    eq(k, v) { this.tests.push((r) => String(r[k]) === String(v)); return this; }
    is(k) { this.tests.push((r) => r[k] == null); return this; }
    order() { return this; }
    limit() { return this; }
    update(p) { return Object.assign(this, { op: "update", payload: p }); }
    maybeSingle() { this.one = true; return this.run(); }
    single() { this.one = true; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      const hit = (db.tables[this.table] ??= []).filter((r) => this.tests.every((t) => t(r)));
      if (this.op === "update") { hit.forEach((r) => Object.assign(r, this.payload)); return { data: null, error: null }; }
      return { data: this.one ? (hit[0] ? structuredClone(hit[0]) : null) : structuredClone(hit), error: null };
    }
  }
  db.from = (t) => new Query(t);
  db.rpc = async (name, args) => {
    assert.equal(name, "release_for_payment");
    db.released.push(args.cid);
    db.tables.companies.filter((c) => c.id === args.cid).forEach((c) => { c.suspended = false; });
    return { data: true, error: null };
  };
  return db;
}

const nowS = () => Math.floor(Date.now() / 1000);
const event = (type, object, over = {}) => ({ id: "evt_" + Math.random().toString(36).slice(2), type, livemode: true, created: nowS(), data: { object }, ...over });
async function send(db, ev, opts = {}) {
  const raw = JSON.stringify(ev), t = nowS();
  const mac = createHmac("sha256", SECRET).update(`${t}.${raw}`).digest("hex");
  const res = await load({ db, ...opts })(new Request("https://fn.test/stripe-webhook",
    { method: "POST", headers: { "stripe-signature": `t=${t},v1=${mac}` }, body: raw }));
  return { status: res.status, text: await res.text() };
}
const quiet = async (run) => {
  const { error, log } = console;
  console.error = console.log = () => {};
  try { return await run(); } finally { Object.assign(console, { error, log }); }
};

/** Cancelled last month: the deleted event stamped it, and it still points at the old one. */
const cancelled = (over = {}) => ({ id: CO, stripe_subscription_id: "sub_OLD", subscription_status: "canceled",
  subscription_plan: "Crew", suspended: true, trial_ends_at: null, ...over });
const newSub = (over = {}) => ({ id: "sub_NEW", object: "subscription", status: "active",
  metadata: { company_id: CO, plan: "Pro" }, trial_end: null,
  items: { data: [{ id: "si_1", quantity: 1, current_period_end: nowS() + 30 * 86400,
    price: { unit_amount: 14900, recurring: { interval: "month", interval_count: 1 } } }] }, ...over });
const checkout = () => event("checkout.session.completed",
  { id: "cs_1", mode: "subscription", subscription: "sub_NEW", metadata: { company_id: CO, plan: "Pro" } });
const paidInvoice = () => event("invoice.payment_succeeded",
  { id: "in_1", amount_paid: 14900, parent: { type: "subscription_details", subscription_details: { subscription: "sub_NEW" } } });
const row = (db) => db.tables.companies[0];

async function deliver(db, events, opts) {
  for (const ev of events) {
    const r = await quiet(() => send(db, ev, opts));
    assert.equal(r.status, 200, `${ev.type}: ${r.text}`);
  }
}

test("control: checkout first, then the subscription's own event, lets the company back in", async () => {
  const db = fakeDb(cancelled());
  await deliver(db, [checkout(), event("customer.subscription.created", newSub())]);
  assert.deepEqual([row(db).stripe_subscription_id, row(db).subscription_status, row(db).suspended], ["sub_NEW", "active", false]);
});

test("the subscription's event arriving BEFORE the checkout still lets the company back in", async () => {
  for (const type of ["customer.subscription.created", "customer.subscription.updated"]) {
    const db = fakeDb(cancelled());
    await deliver(db, [event(type, newSub()), checkout()]);
    assert.deepEqual([row(db).stripe_subscription_id, row(db).subscription_status, row(db).suspended],
      ["sub_NEW", "active", false], type);
    assert.equal(row(db).subscription_plan, "Pro", type);
    assert.equal(row(db).monthly_price, 149, type);
  }
});

test("the paid invoice and the subscription's event both ahead of the checkout: still active", async () => {
  const db = fakeDb(cancelled());
  await deliver(db, [paidInvoice(), event("customer.subscription.created", newSub()), checkout()]);
  assert.deepEqual([row(db).stripe_subscription_id, row(db).subscription_status, row(db).suspended], ["sub_NEW", "active", false]);
});

// 30 Dec: the metadata on a connected account is the contractor's own to write.
test("a subscription on somebody else's Stripe account gives no company a plan", async () => {
  const db = fakeDb(cancelled()), before = structuredClone(row(db));
  const theirs = { account: "acct_contractor" };
  await deliver(db, [event("customer.subscription.created", newSub(), theirs), { ...checkout(), ...theirs }]);
  assert.deepEqual([row(db), db.released], [before, []]);
});

test("a company whose first payment expired (incomplete_expired) is let back in the same way", async () => {
  const db = fakeDb(cancelled({ subscription_status: "incomplete_expired" }));
  await deliver(db, [event("customer.subscription.created", newSub())]);
  assert.deepEqual([row(db).stripe_subscription_id, row(db).subscription_status], ["sub_NEW", "active"]);
});

test("a company whose subscription is still live is never taken over by another one", async () => {
  for (const status of ["active", "trialing", "past_due", "unpaid", "incomplete"]) {
    const db = fakeDb(cancelled({ subscription_status: status, suspended: false }));
    await deliver(db, [event("customer.subscription.updated", newSub())]);
    assert.deepEqual([row(db).stripe_subscription_id, row(db).subscription_status], ["sub_OLD", status], status);
    assert.deepEqual(db.released, [], status);
  }
});

test("a company with no status on record is not taken over either (only a finished one)", async () => {
  const db = fakeDb(cancelled({ subscription_status: null }));
  await deliver(db, [event("customer.subscription.updated", newSub())]);
  assert.equal(row(db).stripe_subscription_id, "sub_OLD");
});

test("a new subscription that has itself ended takes nothing over", async () => {
  const db = fakeDb(cancelled());
  await deliver(db, [event("customer.subscription.updated", newSub({ status: "canceled" }))]);
  assert.deepEqual([row(db).stripe_subscription_id, row(db).subscription_status, row(db).suspended], ["sub_OLD", "canceled", true]);
  // Retried hours later and ended since: Stripe is asked, and it still takes nothing.
  const late = fakeDb(cancelled());
  const ended = async (u) => { assert.equal(String(u), "https://api.stripe.com/v1/subscriptions/sub_NEW"); return Response.json(newSub({ status: "canceled" })); };
  await deliver(late, [event("customer.subscription.updated", newSub(), { created: nowS() - 7200 })], { fetchImpl: ended });
  assert.equal(row(late).stripe_subscription_id, "sub_OLD");
});

test("a deleted event of a subscription the company does not point at changes nothing", async () => {
  const db = fakeDb(cancelled());
  await deliver(db, [event("customer.subscription.deleted", newSub())]);
  assert.deepEqual([row(db).stripe_subscription_id, row(db).subscription_status], ["sub_OLD", "canceled"]);
});

test("once the new one owns the company, the old one's late events change nothing", async () => {
  const db = fakeDb(cancelled());
  await deliver(db, [event("customer.subscription.created", newSub()), checkout(),
    event("customer.subscription.deleted", newSub({ id: "sub_OLD", status: "canceled" })),
    event("customer.subscription.updated", newSub({ id: "sub_OLD", status: "canceled" }))]);
  assert.deepEqual([row(db).stripe_subscription_id, row(db).subscription_status, row(db).suspended], ["sub_NEW", "active", false]);
});

test("a subscription naming another company takes nothing over, and test mode still changes nothing", async () => {
  const db = fakeDb(cancelled());
  await deliver(db, [event("customer.subscription.created", newSub({ metadata: { company_id: "someone-else", plan: "Pro" } })),
    event("customer.subscription.created", newSub(), { livemode: false })]);
  assert.deepEqual([row(db).stripe_subscription_id, row(db).subscription_status], ["sub_OLD", "canceled"]);
});

test("canary: the old rule (any other stored id blocks the event) leaves the company locked out", async () => {
  const before = SRC.replace(/\} else if \(stored && stored !== sub\.id && !storedHasEnded\) \{/, "} else if (stored && stored !== sub.id) {");
  assert.notEqual(before, SRC, "the takeover rule is where this test expects it");
  const db = fakeDb(cancelled());
  await deliver(db, [event("customer.subscription.created", newSub()), checkout()], { source: before });
  assert.deepEqual([row(db).stripe_subscription_id, row(db).subscription_status], ["sub_NEW", "canceled"],
    "the fault as it was: the new id stored, the status still canceled");
});
