// CANCEL YOUR OWN PLAN.
//
// An owner could change plans from the Billing tab but not leave: the only
// function that could cancel (billing-setup) refuses to on purpose, and the page
// had no button. Leaving meant an email to support, which is the loudest
// complaint about every competitor.
//
// create-checkout-session now takes { action: "cancel" | "resume" | "status" }.
// A paid or trial plan ends when what was paid for ends (a trial is never
// charged); a plan whose payment failed ends at once. This runs the real
// function against an in-memory Stripe and company row.
//
// OFFLINE-BY-DECLARATION: fetch and the database client are stand-ins.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const CO = "c0000000-0000-4000-8000-000000000001";
const SRC = readFileSync(new URL("../supabase/functions/create-checkout-session/index.ts", import.meta.url), "utf8");
const DASH = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const PERIOD_END = 1_800_000_000;

function load(db, fetchImpl) {
  const js = stripTypeScriptTypes(SRC
    .replace("constructor(message: string, readonly status: number, readonly code?: string) {\n    super(message);",
      "status; code; constructor(message, status, code) {\n    super(message); this.status = status; this.code = code;"))
    .replace(/^import\s*\{[^}]*\}\s*from\s*"[^"]+";?[ \t]*$/gm, "").replace(/^export /gm, "");
  let handler;
  new Function("Deno", "fetch", "createClient", js)(
    { env: { get: (k) => (k === "SITE_URL" ? "https://site.test" : "placeholder") }, serve: (h) => { handler = h; } },
    fetchImpl, () => db);
  return handler;
}

function sub(id, status, extra = {}) {
  return { id, status, customer: "cus_1", cancel_at_period_end: false, cancel_at: null,
    items: { data: [{ id: "si_" + id, current_period_end: PERIOD_END, price: { id: "price_crew" } }] }, ...extra };
}

function world({ subscriptions = [], role = "OWNER", stored = null, failList = false } = {}) {
  const w = { calls: [], subscriptions: subscriptions.map((s) => structuredClone(s)),
    company: { id: CO, name: "Co", stripe_customer_id: "cus_1", stripe_subscription_id: stored ?? subscriptions[0]?.id ?? null, pass_card_fee: false } };
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: "U", email: "o@example.test" } }, error: null }) },
    from(table) {
      const q = { op: "read" };
      const run = async () => {
        if (table === "profiles") return q.op === "count" ? { count: 1, error: null } : { data: { company_id: CO, role }, error: null };
        if (q.op === "write") { w.dbWrites = (w.dbWrites ?? 0) + 1; Object.assign(w.company, q.patch); return { data: [{ id: CO }], error: null }; }
        return { data: structuredClone(w.company), error: null };
      };
      return Object.assign(q, {
        select: (_c, o) => { if (o?.head) q.op = "count"; return q; },
        update: (patch) => { q.op = "write"; q.patch = patch; return q; },
        eq: () => q, is: () => q,
        single: run, then: (ok, bad) => run().then(ok, bad),
      });
    },
  };
  const fetchImpl = async (url, init) => {
    const u = new URL(url), path = u.pathname.replace("/v1", ""), form = Object.fromEntries(init.body ?? []);
    w.calls.push({ method: init.method, path, form });
    if (path === "/subscriptions") {
      if (failList) return Response.json({ error: { message: "Stripe is down" } }, { status: 500 });
      return Response.json({ has_more: false, data: w.subscriptions.filter((s) => s.customer === u.searchParams.get("customer")) });
    }
    const one = w.subscriptions.find((s) => path === `/subscriptions/${s.id}`);
    if (one && init.method === "DELETE") { one.status = "canceled"; return Response.json(one); }
    if (one && init.method === "POST") {
      if ("cancel_at_period_end" in form) {
        one.cancel_at_period_end = form.cancel_at_period_end === "true";
        one.cancel_at = one.cancel_at_period_end ? PERIOD_END : null;
      }
      return Response.json(one);
    }
    if (one) return Response.json(one);
    if (path.startsWith("/prices/")) return Response.json({ metadata: { plan: "Crew" }, recurring: { interval: "month" }, unit_amount: 9900 });
    return Response.json({ error: { message: "no such thing", code: "resource_missing" } }, { status: 404 });
  };
  w.send = async (body) => {
    const { error } = console;
    console.error = () => {};
    try {
      const res = await load(db, fetchImpl)(new Request("https://fn.test/x", { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify(body) }));
      // `http`, not `status`: the answer has a `status` of its own (Stripe's).
      return { http: res.status, ...(await res.json()) };
    } finally { console.error = error; }
  };
  w.writes = () => w.calls.filter((c) => c.method !== "GET");
  return w;
}

test("an active plan is cancelled at the end of what was paid for, not now", async () => {
  const w = world({ subscriptions: [sub("sub_1", "active")] });
  const r = await w.send({ action: "cancel" });
  assert.equal(r.http, 200);
  assert.deepEqual(w.writes().map((c) => [c.method, c.path, c.form]),
    [["POST", "/subscriptions/sub_1", { cancel_at_period_end: "true" }]]);
  assert.equal(r.status, "active");
  assert.equal(r.ending, true);
  assert.equal(r.endsAt, PERIOD_END);
  assert.equal(w.subscriptions[0].status, "active", "still active until the period ends");
  assert.equal(w.dbWrites, undefined, "the webhook writes the row, not this");
});

test("a trial is cancelled at its end, so it is never charged, and never deleted", async () => {
  const w = world({ subscriptions: [sub("sub_1", "trialing")] });
  const r = await w.send({ action: "cancel" });
  assert.equal(r.ending, true);
  assert.deepEqual(w.writes().map((c) => c.method), ["POST"]);
});

test("cancelling twice changes nothing the second time", async () => {
  const w = world({ subscriptions: [sub("sub_1", "active", { cancel_at_period_end: true, cancel_at: PERIOD_END })] });
  const r = await w.send({ action: "cancel" });
  assert.equal(r.http, 200);
  assert.equal(r.ending, true);
  assert.equal(w.writes().length, 0);
});

for (const status of ["past_due", "unpaid", "incomplete"]) {
  test(`a ${status} plan has nothing paid to keep: it ends at once`, async () => {
    const w = world({ subscriptions: [sub("sub_1", status)] });
    const r = await w.send({ action: "cancel" });
    assert.equal(r.http, 200);
    assert.deepEqual(w.writes().map((c) => [c.method, c.path]), [["DELETE", "/subscriptions/sub_1"]]);
    assert.equal(r.status, "canceled");
    assert.equal(r.ending, false);
  });
}

test("a status nobody has seen before is refused, not cancelled blind", async () => {
  const w = world({ subscriptions: [sub("sub_1", "paused")] });
  const r = await w.send({ action: "cancel" });
  assert.equal(r.http, 409);
  assert.match(r.error, /paused/);
  assert.equal(w.writes().length, 0);
});

test("finished subscriptions are not touched; with none open there is nothing to cancel", async () => {
  const w = world({ subscriptions: [sub("sub_0", "canceled"), sub("sub_9", "incomplete_expired")], stored: "sub_0" });
  const r = await w.send({ action: "cancel" });
  assert.equal(r.http, 409);
  assert.match(r.error, /no subscription/i);
  assert.equal(w.writes().length, 0);
});

test("two open subscriptions: neither is touched, the owner is told", async () => {
  const w = world({ subscriptions: [sub("sub_1", "active"), sub("sub_2", "active")] });
  for (const action of ["cancel", "resume"]) {
    const r = await w.send({ action });
    assert.equal(r.http, 409);
    assert.match(r.error, /more than one/);
  }
  assert.equal(w.writes().length, 0);
});

test("the subscription the row points at is found even when the customer pointer is stale", async () => {
  const w = world({ subscriptions: [{ ...sub("sub_7", "active"), customer: "cus_other" }], stored: "sub_7" });
  const r = await w.send({ action: "cancel" });
  assert.equal(r.http, 200);
  assert.deepEqual(w.writes().map((c) => c.path), ["/subscriptions/sub_7"]);
});

test("taking the cancel back: the plan carries on; a plan not ending is left alone", async () => {
  const w = world({ subscriptions: [sub("sub_1", "active", { cancel_at_period_end: true, cancel_at: PERIOD_END })] });
  const r = await w.send({ action: "resume" });
  assert.equal(r.http, 200);
  assert.equal(r.ending, false);
  assert.equal(r.endsAt, null);
  assert.deepEqual(w.writes().map((c) => c.form), [{ cancel_at_period_end: "false" }]);
  const again = await w.send({ action: "resume" });
  assert.equal(again.ending, false);
  assert.equal(w.writes().length, 1);
});

test("status reports where the plan stands and writes nothing", async () => {
  const ending = world({ subscriptions: [sub("sub_1", "trialing", { cancel_at_period_end: true, cancel_at: PERIOD_END })] });
  assert.deepEqual(await ending.send({ action: "status" }),
    { http: 200, status: "trialing", ending: true, endsAt: PERIOD_END, periodEnd: PERIOD_END });
  assert.equal(ending.writes().length, 0);
  const none = world();
  const r = await none.send({ action: "status" });
  assert.equal(r.ending, false);
  assert.equal(r.endsAt, null);
});

test("an older Stripe shape (period end on the subscription) still gives the date", async () => {
  const old = sub("sub_1", "active");
  delete old.items.data[0].current_period_end;
  old.current_period_end = PERIOD_END - 5;
  const w = world({ subscriptions: [old] });
  const r = await w.send({ action: "cancel" });
  assert.equal(r.ending, true);
  assert.equal(r.endsAt, PERIOD_END, "cancel_at, as Stripe sets it, wins");
  assert.equal(r.periodEnd, PERIOD_END - 5);
});

for (const role of ["MANAGER", "SALES", "CREW"]) {
  test(`a ${role} cannot cancel the company's plan`, async () => {
    const w = world({ subscriptions: [sub("sub_1", "active")], role });
    const r = await w.send({ action: "cancel" });
    assert.equal(r.http, 403);
    assert.equal(w.calls.length, 0);
  });
}

test("Stripe not answering: nothing is cancelled, and the page gets an error", async () => {
  const w = world({ subscriptions: [sub("sub_1", "active")], failList: true });
  const r = await w.send({ action: "cancel" });
  assert.ok(r.http >= 400);
  assert.ok(r.error);
  assert.equal(w.writes().length, 0);
});

test("control: a plan change without an action still goes to the price swap", async () => {
  const w = world({ subscriptions: [sub("sub_1", "active")] });
  const r = await w.send({ priceId: "price_pro" });
  assert.equal(r.upgraded, true);
  assert.deepEqual(w.writes().map((c) => c.form["items[0][price]"]), ["price_pro"]);
});

// Picking a plan after "Cancel my plan" is staying. The swap used to change the
// price and leave the cancel on, so the plan still ended on the date while the
// page said "You're on Pro now".
test("a plan set to end, then a different plan picked: the price changes and the cancel is taken back", async () => {
  const w = world({ subscriptions: [sub("sub_1", "active", { cancel_at_period_end: true, cancel_at: PERIOD_END })] });
  const r = await w.send({ priceId: "price_pro" });
  assert.equal(r.upgraded, true);
  assert.deepEqual(w.writes().map((c) => [c.form["items[0][price]"], c.form.cancel_at_period_end]), [["price_pro", "false"]]);
  assert.equal(w.subscriptions[0].cancel_at_period_end, false);
});

test("a plan set to end, then the same plan picked: the cancel is taken back, nothing else", async () => {
  const w = world({ subscriptions: [sub("sub_1", "trialing", { cancel_at_period_end: true, cancel_at: PERIOD_END })] });
  const r = await w.send({ priceId: "price_crew" });
  assert.equal(r.unchanged, true);
  assert.deepEqual(w.writes().map((c) => [c.path, c.form]), [["/subscriptions/sub_1", { cancel_at_period_end: "false" }]]);
  assert.equal(w.subscriptions[0].cancel_at_period_end, false);
});

test("control: a plan not set to end is swapped, or left, exactly as before", async () => {
  const swap = world({ subscriptions: [sub("sub_1", "active")] });
  await swap.send({ priceId: "price_pro" });
  assert.equal("cancel_at_period_end" in swap.writes()[0].form, false);
  const same = world({ subscriptions: [sub("sub_1", "active")] });
  const r = await same.send({ priceId: "price_crew" });
  assert.equal(r.unchanged, true);
  assert.equal(same.writes().length, 0);
});

// ---- The Billing tab ----

test("the Billing tab has the cancel and keep buttons, asks first, and is in every language", () => {
  for (const piece of ['id="billCancelRow"', "billingAction('cancel')", "billingAction('resume')",
    "billingAction('status')", "JSON.stringify({ action })"]) {
    assert.ok(DASH.includes(piece), `dashboard.html has ${piece}`);
  }
  // Asked in the product's own dialog before anything is sent.
  const fn = DASH.slice(DASH.indexOf("async function cancelMyPlan"), DASH.indexOf("async function keepMyPlan"));
  assert.ok(fn.indexOf("await ask(") > -1 && fn.indexOf("await ask(") < fn.indexOf("billingAction("), "asks before cancelling");
  const keys = ["billCancelBtn", "billKeepBtn", "billCancelAskTitle", "billCancelAskBody", "billCancelAskYes",
    "billEndingLine", "billCancelledNowMsg", "billKeptMsg", "billEndingSetMsg", "billCancelFailedMsg"];
  for (const lang of ["en", "es", "fr"]) {
    const text = readFileSync(new URL(`../website/js/i18n/${lang}.mjs`, import.meta.url), "utf8");
    for (const k of keys) assert.match(text, new RegExp(`\\b${k}\\s*:`), `${lang} has ${k}`);
  }
});
