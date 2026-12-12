// Cancelling a job closes the payment links already sent, and a new link on a
// cancelled job can ask for no more than the amount kept.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a505-cancelling-closes-the-payment-links.test.mjs
//
// THE DEFECT. Stripe and Square links do not expire. One sent before the job
// was cancelled could still be paid in full afterwards, and a new one was
// capped at the whole contract instead of the part that was kept.
//
// Runs the real edge function and the real page code against a fake database,
// fake Stripe and fake Square. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import { load, src } from "./a27-pricelist-lib.mjs";

const COMPANY = "c5050000-0000-4000-8000-000000000001";
const OTHER_CO = "c5050000-0000-4000-8000-000000000002";
const JOB = "a5050000-0000-4000-8000-00000000000a";
const TOKEN = "b5050000-0000-4000-8000-00000000000b";
const CANCELLED = "2026-12-05T12:00:00Z";

// ------------------------------------------------------- the edge function --

function world({ job = {}, links = [], conn = null, role = "OWNER", plan = "crew", allowed = true,
  refuse = [], openSessions = {}, squareLinks = [], onDeactivate, failRead, env = {} } = {}) {
  const t = {
    jobs: [{ sync_id: JOB, company_id: COMPANY, customer_name: "Pat TESTONLY", deleted_at: null, quote_token: TOKEN,
      quote_approved_at: "2026-12-01T12:00:00Z", accepted_total: 5000, signed_at: null, reapproval_required_at: null,
      contract_total: 5000, amount_paid: 0, refunded_amount: 0, deposit_amount: 1000,
      cancelled_at: null, cancellation_retained: null, ...job }],
    companies: [{ id: COMPANY, name: "TESTONLY Fence", stripe_account_id: null, subscription_plan: plan }],
    profiles: [{ id: "user-1", company_id: COMPANY, role }],
    change_orders: [],
    payment_connections: conn ? [{ company_id: COMPANY, ...conn }] : [],
    job_payments: links.map((l, i) => ({ id: `p${i + 1}`, company_id: COMPANY, job_sync_id: JOB, status: "pending",
      kind: "deposit", amount_cents: 100000, processor: "stripe", livemode: false, fee_cents: 0, external_id: "",
      stripe_id: `plink_${i + 1}`, payment_url: `https://pay.example.invalid/${i + 1}`, ...l })),
  };
  const calls = [];
  class Query {
    constructor(table) { this.table = table; this.filters = []; this.op = "select"; }
    select(cols) { if (this.op === "select") this.cols = cols; return this; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    or() { return this; }
    limit() { return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    insert(p) { this.op = "insert"; this.payload = p; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    single() { return this.maybeSingle(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      if (this.op === "select" && failRead === this.table) return { data: null, error: { message: "planted" } };
      const rows = t[this.table];
      if (this.op === "insert") { rows.push({ id: `new${rows.length}`, ...this.payload }); return { data: null, error: null }; }
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") { hit.forEach((r) => Object.assign(r, this.payload)); return { data: hit.map((r) => ({ id: r.id })), error: null }; }
      // Only the columns asked for, so code that forgets to select one cannot see it.
      const cols = String(this.cols).split(",").map((c) => c.trim());
      const out = hit.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])));
      return { data: this.one ? out[0] ?? null : out, error: null };
    }
  }
  const db = {
    from: (table) => new Query(table),
    rpc: async () => ({ data: allowed, error: null }),
    auth: { getUser: async (jwt) => ({ data: { user: jwt === "office" ? { id: "user-1" } : null }, error: null }) },
  };
  const reply = (status, body) => new Response(JSON.stringify(body), { status });
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url), method = init.method ?? "GET";
    calls.push(`${method} ${u.pathname}`);
    const last = u.pathname.split("/").pop();
    if (u.pathname === "/v1/prices") return reply(200, { id: "price_1" });
    if (u.pathname === "/v1/payment_links") return reply(200, { id: "plink_new", url: "https://pay.example.invalid/new", livemode: false });
    if (u.pathname.startsWith("/v1/payment_links/")) {
      onDeactivate?.(t, last);
      return refuse.includes(last) ? reply(500, { error: { message: "planted" } }) : reply(200, { id: last, active: false });
    }
    if (u.pathname === "/v1/checkout/sessions") return reply(200, { data: openSessions[u.searchParams.get("payment_link")] ?? [], has_more: false });
    if (u.pathname.endsWith("/expire")) return reply(200, {});
    if (u.pathname === "/v2/online-checkout/payment-links") return reply(200, { payment_links: squareLinks });
    if (method === "DELETE") return reply(200, {});
    return reply(404, {});
  };

  let js = stripTypeScriptTypes(readFileSync(new URL("../supabase/functions/create-payment-link/index.ts", import.meta.url), "utf8"));
  const importRe = /^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm;
  const provided = { createClient: () => db };
  for (const [, list, from] of js.matchAll(importRe)) {
    if (from !== "../_shared/quote-deposit.ts") continue;
    for (const n of list.split(",").map((x) => x.trim()).filter(Boolean)) provided[n] = quoteDeposit[n];
  }
  js = js.replace(importRe, "").replace(/^export /gm, "");
  let handler;
  const vars = { STRIPE_SECRET_KEY: "sk_test_placeholder", ...env };
  new Function("Deno", "fetch", "console", ...Object.keys(provided), js)(
    { env: { get: (k) => vars[k] }, serve: (h) => { handler = h; } }, fetchImpl, { ...console, error() {} }, ...Object.values(provided));
  const post = async (body, headers = { Authorization: "Bearer office" }) => {
    const res = await handler(new Request("https://fn.test/create-payment-link", { method: "POST", headers, body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
  return { t, calls, post, close: () => post({ jobSyncId: JOB, closeOpenLinks: true }),
    ask: (amountCents, kind = "balance") => post({ jobSyncId: JOB, amountCents, kind }),
    status: () => t.job_payments.map((p) => p.status) };
}
const gone = (kept = 120) => ({ cancelled_at: CANCELLED, cancellation_retained: kept });

test("every link open on a cancelled job is switched off, and a checkout already on screen is expired", async () => {
  const w = world({ job: gone(), links: [{}, { kind: "balance", amount_cents: 400000 }, { status: "paid" }],
    openSessions: { plink_2: [{ id: "cs_1" }] } });
  const r = await w.close();
  assert.deepEqual(r, { status: 200, body: { closed: 2, stillOpen: [] } });
  assert.deepEqual(w.status(), ["superseded", "superseded", "paid"]);
  for (const c of ["POST /v1/payment_links/plink_1", "POST /v1/payment_links/plink_2", "POST /v1/checkout/sessions/cs_1/expire"]) {
    assert.ok(w.calls.includes(c), c);
  }
  assert.ok(!w.calls.includes("POST /v1/payment_links/plink_3"), "a paid link is left alone");
  assert.deepEqual((await w.close()).body, { closed: 0, stillOpen: [] }, "safe to repeat");
});

test("a Square link is deleted at Square", async () => {
  const square = { processor: "square", stripe_id: null, external_id: "order_1" };
  const w = world({ job: gone(), links: [square], conn: { processor: "square", access_token: "TESTONLY" },
    squareLinks: [{ id: "SQ1", order_id: "order_1" }] });
  assert.equal((await w.close()).body.closed, 1);
  assert.ok(w.calls.includes("DELETE /v2/online-checkout/payment-links/SQ1"));

  const off = world({ job: gone(), links: [square] });
  assert.equal((await off.close()).body.stillOpen.length, 1, "Square disconnected: reported, never claimed closed");
  assert.deepEqual(off.status(), ["pending"]);
});

test("one link that will not close is reported and does not stop the others", async () => {
  const w = world({ job: gone(), links: [{}, { kind: "balance", amount_cents: 400000 }], refuse: ["plink_1"] });
  assert.deepEqual((await w.close()).body, { closed: 1, stillOpen: [{ kind: "deposit", amountCents: 100000 }] });
  assert.deepEqual(w.status(), ["pending", "superseded"]);
});

test("a live job, another company's link, a charge under way and a link being paid are all left alone", async () => {
  const live = world({ links: [{}] });
  const r = await live.close();
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "job_not_cancelled");
  assert.deepEqual([live.status(), live.calls], [["pending"], []]);

  const trashed = world({ job: { deleted_at: CANCELLED }, links: [{}] });
  assert.equal((await trashed.close()).body.closed, 1, "a deleted job's link closes too (a507)");

  const w = world({ job: gone(), links: [{ company_id: OTHER_CO }, { payment_url: "", stripe_id: null, external_id: "pi_1" }] });
  assert.deepEqual((await w.close()).body, { closed: 0, stillOpen: [] });
  assert.deepEqual([w.status(), w.calls], [["pending", "pending"], []]);

  const paid = world({ job: gone(), links: [{}], onDeactivate: (t) => { t.job_payments[0].status = "paid"; } });
  assert.deepEqual((await paid.close()).body, { closed: 0, stillOpen: [] });
  assert.deepEqual(paid.status(), ["paid"]);
});

test("who may close: the office of any company, paying or not; never crew or a homeowner", async () => {
  assert.equal((await world({ job: gone(), links: [{}], allowed: false, plan: "solo" }).close()).body.closed, 1);
  const crew = world({ job: gone(), links: [{}], role: "CREW" });
  assert.equal((await crew.close()).status, 403);
  assert.deepEqual(crew.status(), ["pending"]);
  const public_ = world({ job: gone(), links: [{}] });
  assert.equal((await public_.post({ jobSyncId: JOB, closeOpenLinks: true }, {})).status, 401);
  assert.equal((await public_.post({ quoteToken: TOKEN, closeOpenLinks: true }, {})).body.code, "job_cancelled");
  assert.deepEqual(public_.status(), ["pending"]);
});

test("a failed read closes nothing and says so", async () => {
  for (const failRead of ["jobs", "job_payments", "payment_connections"]) {
    const w = world({ job: gone(), links: [{}], failRead });
    assert.equal((await w.close()).status, 500, failRead);
    assert.deepEqual(w.status(), ["pending"], failRead);
  }
});

test("a new link on a cancelled job is capped at the amount kept, less what is paid", async () => {
  assert.equal((await world().ask(500000)).status, 200, "control: a live job can be asked for its price");
  const over = world({ job: gone() });
  const r = await over.ask(500000);
  assert.equal(r.status, 400);
  assert.equal(r.body.code, "over_owed");
  assert.match(r.body.error, /cancelled.*120\.00/);
  assert.deepEqual([over.status(), over.calls], [[], []]);

  assert.equal((await world({ job: gone() }).ask(12000)).status, 200, "the kept amount itself may be asked for");
  assert.equal((await world({ job: { ...gone(), amount_paid: 100 } }).ask(12000)).body.code, "over_owed");
  assert.equal((await world({ job: { ...gone(), amount_paid: 120 } }).ask(5000)).body.code, "paid_in_full");
  assert.equal((await world({ job: gone(0) }).ask(5000)).body.code, "cancelled_nothing_owed");
  assert.equal((await world({ job: { ...gone(), reapproval_required_at: CANCELLED } }).ask(500000)).body.code, "over_owed",
    "a withdrawn approval does not bring the old price back");
  assert.equal((await world({ job: { ...gone(), reapproval_required_at: CANCELLED }, links: [{ amount_cents: 12000 }] }).ask(12000)).body.code,
    "over_owed_with_open_links", "and the refusal is not 'ask them to approve the new price'");
  assert.equal((await world({ job: gone(null) }).ask(500000)).status, 200, "kept amount not recorded: the old cap, as before");
});

// --------------------------------------------------------- the office page --

const DICT = {};
for (const l of ["en", "es", "fr"]) DICT[l] = (await import(`../website/js/i18n/${l}.mjs`)).default;
const trFor = (lang) => (k, ...a) => { let i = 0; return String(DICT[lang][k] ?? k).replace(/%s/g, () => a[i++]); };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const money = (n) => "$" + Number(n || 0).toFixed(2);

function sheet(openJob, { lang = "en", answer = { status: 200, body: { closed: 1, stillOpen: [] } }, rows = [], readError = null,
  editor = true, perms = true } = {}) {
  const el = { className: "", innerHTML: "" };
  const btn = { addEventListener: (_e, f) => { btn.press = f; } };
  const sent = [], reads = [];
  const order = [];
  const query = { select: () => query, eq: (k, v) => { reads.push([k, v]); return query; },
    then: (ok) => ok({ data: readError ? null : rows, error: readError }) };
  const page = load(["paintCancelLinks", "setCancelLinks", "loadCancelledLinks", "closeCancelledLinks", "cancelJob"], {
    $: (id) => id === "cancelLinks" ? el : id === "cancelLinksBtn" ? (el.innerHTML.includes("cancelLinksBtn") ? btn : null) : { value: id === "j_cancel_code" ? "PRICE" : "" }, CANCEL_CODES: ["PRICE"],
    tr: trFor(lang), esc, money, canEdit: () => editor, hasPerm: () => perms, SUPA_URL: "https://fn.test", console: { error() {} },
    ask: async () => true, msg() {}, plainError: (m) => m, showCancellationState() {},
    fetch: async (url, init) => {
      order.push("close"); sent.push([url, JSON.parse(init.body)]);
      if (!answer) throw new Error("offline");
      return new Response(JSON.stringify(answer.body), { status: answer.status });
    },
    db: { auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }), getUser: async () => ({ data: {} }) },
      from: (table) => table === "jobs" ? { update: () => ({ eq: () => ({ is: () => ({ select: async () => {
        order.push("cancel"); return { data: [{ id: 1 }], error: null }; } }) }) }) } : query },
    repaintJobSheetForLang() {},
    state: { openJob },
  }, "let openJob = state.openJob, jobs = [openJob], cancelLinks = null; async function loadAll(){}",
  { open: "(j) => { openJob = j; }" });
  return { page, el, btn, sent, reads, order };
}
const settle = () => new Promise((r) => setTimeout(r, 5));
const cancelled = { id: 1, sync_id: JOB, cancelled_at: CANCELLED };

test("cancelling in the office closes the links, after the cancellation is saved", async () => {
  const s = sheet({ id: 1, sync_id: JOB });
  await s.page.cancelJob();
  await settle();
  assert.deepEqual(s.order, ["cancel", "close"]);
  assert.deepEqual(s.sent, [["https://fn.test/functions/v1/create-payment-link", { jobSyncId: JOB, closeOpenLinks: true }]]);
  assert.equal(s.el.className, "msg ok");
});

test("opening a cancelled job shows what is still open, in every language, with a button that closes it", async () => {
  const rows = [{ amount_cents: 100000, payment_url: "x" }, { amount_cents: 20000, payment_url: "y" }, { amount_cents: 5, payment_url: "" }];
  for (const lang of ["en", "es", "fr"]) {
    const s = sheet(cancelled, { lang, rows });
    await s.page.loadCancelledLinks(cancelled);
    assert.deepEqual(s.reads, [["job_sync_id", JOB], ["status", "pending"]]);
    assert.ok(s.el.innerHTML.includes(esc(trFor(lang)("cancelLinksOpen", 2, "$1200.00"))), s.el.innerHTML);
    assert.deepEqual(s.sent, [], "opening the sheet must not close anything by itself");
    await s.btn.press();
    assert.equal(s.sent.length, 1);
    assert.ok(s.el.innerHTML.includes(esc(trFor(lang)("cancelLinksClosed", 1))));
    assert.ok(!s.el.innerHTML.includes("cancelLinksBtn"));
    for (const k of ["Closing", "Closed", "Open", "Stuck", "Failed", "Unread", "Btn"]) assert.ok(DICT[lang]["cancelLinks" + k], lang + k);
  }
});

test("a close that failed never reads as done, and offers another try", async () => {
  for (const answer of [null, { status: 500, body: { error: "x" } }, { status: 400, body: {} },
    { status: 200, body: { closed: 1, stillOpen: [{ kind: "deposit", amountCents: 100000 }] } }]) {
    const s = sheet(cancelled, { answer });
    await s.page.closeCancelledLinks(cancelled);
    assert.equal(s.el.className, "msg err");
    assert.ok(s.el.innerHTML.includes("cancelLinksBtn"));
  }
});

test("nothing is asked on a live job or by crew, an unread list is not an empty one, and another sheet is not written over", async () => {
  for (const [job, o] of [[{ id: 1, sync_id: JOB }, {}], [cancelled, { editor: false }], [cancelled, { perms: false }]]) {
    const s = sheet(job, o);
    await s.page.loadCancelledLinks(job);
    assert.deepEqual([s.reads, s.el.innerHTML], [[], ""]);
  }
  const bad = sheet(cancelled, { readError: { message: "x" } });
  await bad.page.loadCancelledLinks(cancelled);
  assert.equal(bad.el.className, "msg err");

  const moved = sheet(cancelled);
  const closing = moved.page.closeCancelledLinks(cancelled);
  moved.page.open({ id: 2, sync_id: "other" });
  moved.page.paintCancelLinks();
  await closing;
  assert.equal(moved.el.innerHTML, "", "job 1's result was drawn on job 2's sheet");
  assert.equal(moved.sent.length, 1, "the links still close");
});

test("the sheet asks on opening, and a language change repaints the line", () => {
  assert.match(src, /loadCancelledLinks\(openJob\);\s*showCancellationState\(\);/);
  assert.match(src.slice(src.indexOf("function repaintJobSheetForLang")), /^[\s\S]{0,700}paintCancelLinks/);
});

test("Billing calls a switched-off link closed, not waiting", () => {
  const els = { payEmpty: { style: {} }, payRows: {} };
  const page = load(["paintJobPayments"], { $: (id) => els[id], tr: trFor("en"), esc, money, jobBySync: () => null,
    d: (v) => new Date(v), dateLocale: () => "en-US", stateChip: (s, l) => `[${s}:${l}]` },
  `let jobPaymentsShown = { rows: ["pending", "superseded", "paid"].map(status => ({ status, created_at: "${CANCELLED}" })), error: false };`);
  page.paintJobPayments();
  assert.deepEqual(els.payRows.innerHTML.match(/\[[^\]]+\]/g), ["[waiting:Waiting]", "[na:Closed]", "[ready:Paid]"]);
});

test("a cancelled job gets no 'your fence is finished' letter and no pay link in a re-sent quote", async () => {
  let asked = 0;
  const run = (job) => load(["offerBalanceEmail"], { openJob: job, contractTotalOf: () => 5000, nextRequestAmountOf: () => 5000,
    offerCardCharge: async () => { asked++; return true; }, canUseMail: true }).offerBalanceEmail();
  await run({ id: 1 });
  assert.equal(asked, 1, "control: a live job is asked for");
  await run(cancelled);
  assert.equal(asked, 1);
  assert.match(src, /payAmount >= 0\.50 && !j\.cancelled_at/);
});
