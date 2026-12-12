// A customer who asked to cancel (r84) cannot be sent to a card page until the
// office answers. Her page hides the button, but a page opened before she asked
// still showed it, and create-payment-link knew nothing about the request.
//
// The real function and the page's own code run on fakes. No network, no keys.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CO, JOB, TOKEN, read, world } from "./_edge-fn-world.mjs";

const ASKED = "2026-12-10T15:00:00Z";
const ask = (over = {}) => ({ company_id: CO, job_sync_id: JOB, asked_at: ASKED, resolved_at: null, ...over });

/** A Stripe that says yes to everything, and counts what it was asked. */
function stripe() {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ id: "plink_1", object: "x", active: true, livemode: false, url: "https://pay.test/1", data: [] }));
  };
  return { calls, fetchImpl };
}
const pay = (w, kind = "deposit") => w.post({ quoteToken: TOKEN, kind });

test("control: with nothing waiting, the card page opens", async () => {
  const s = stripe(), r = await pay(world("create-payment-link", s));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.url);
});

test("a waiting request refuses the deposit and the balance, and no processor is called", async () => {
  for (const kind of ["deposit", "balance"]) {
    const s = stripe(), r = await pay(world("create-payment-link", { ...s, asks: [ask()] }), kind);
    assert.deepEqual([r.status, r.body], [409, { code: "cancel_requested", askedAt: ASKED }]);
    assert.equal(s.calls.length, 0);
  }
});

test("a request the office answered, or one on another job or company, changes nothing", async () => {
  for (const over of [{ resolved_at: ASKED }, { job_sync_id: "other" }, { company_id: "other" }]) {
    const r = await pay(world("create-payment-link", { ...stripe(), asks: [ask(over)] }));
    assert.equal(r.status, 200, JSON.stringify(over));
  }
});

test("a database without r84 takes payment as before; any other failed read does not", async () => {
  for (const code of ["PGRST205", "42P01"]) {
    const r = await pay(world("create-payment-link", { ...stripe(), readErrors: { job_cancel_requests: { code, message: "no table" } } }));
    assert.equal(r.status, 200, code);
  }
  const s = stripe();
  const r = await pay(world("create-payment-link", { ...s, readErrors: { job_cancel_requests: { code: "57014", message: "timeout" } } }));
  assert.deepEqual([r.status, r.body, s.calls.length], [500, { code: "cancel_request_unreadable" }, 0]);
});

test("the office, which can see the request, may still ask for what is owed", async () => {
  const r = await world("create-payment-link", { ...stripe(), asks: [ask()] })
    .post({ jobSyncId: JOB, amountCents: 40000, kind: "deposit" }, { Authorization: "Bearer x" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

// She presses Pay in one tab and asks to cancel in another. Asking closes the
// links that are already there; this one is recorded a moment later.
const askedMeanwhile = (over = {}, readErrors = {}) => {
  const asks = [], closed = [];
  const w = world("create-payment-link", { asks, readErrors, ...over, fetchImpl: async (url, init = {}) => {
    const u = String(url);
    if (/active=false/.test(String(init.body ?? ""))) closed.push(u);
    if (/\/payment_links$/.test(u)) { asks.push(ask()); over.meanwhile?.(readErrors); }
    return new Response(JSON.stringify({ id: "plink_1", active: !closed.length, livemode: false, url: "https://pay.test/1", data: [] }));
  } });
  return { w, closed };
};

test("asked while the card page was being made: it is closed, not handed out", async () => {
  const { w, closed } = askedMeanwhile();
  const r = await pay(w);
  assert.deepEqual([r.status, r.body], [409, { code: "cancel_requested", askedAt: ASKED }]);
  assert.equal(closed.length, 1, "switched off at the processor");
  assert.deepEqual(w.tables.job_payments.map((p) => p.status), ["superseded"]);
});

test("that second look failing closes it too; a database without r84 does not", async () => {
  const fail = (code) => askedMeanwhile({ meanwhile: (errors) => { errors.job_cancel_requests = { code, message: "planted" }; } });
  const bad = fail("57014"), r = await pay(bad.w);
  assert.deepEqual([r.status, r.body, bad.closed.length], [500, { code: "cancel_request_unreadable" }, 1]);
  const old = fail("PGRST205");
  assert.equal((await pay(old.w)).status, 200);
});

test("a finished job's balance, and a link the office makes, are not closed by it", async () => {
  const done = askedMeanwhile({ job: { status: "COMPLETED" } });
  assert.equal((await pay(done.w, "balance")).status, 200);
  const office = askedMeanwhile();
  const r = await office.w.post({ jobSyncId: JOB, amountCents: 40000, kind: "deposit" }, { Authorization: "Bearer x" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(done.closed.length + office.closed.length, 0);
});

// ------------------------------------------------------------------ the page
const PAGE = read("website/quote.html");
const fn = (name) => {
  const at = PAGE.indexOf("function " + name + "("), end = PAGE.indexOf("\n}", at);
  assert.ok(at > 0, name);
  return (PAGE.slice(at - 6, at) === "async " ? "async " : "") + PAGE.slice(at, end + 2);
};
const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);

function openPage(lang, w) {
  const els = {}, shown = [];
  const $ = (id) => (els[id] ??= { style: {}, textContent: "", value: "" });
  $("signName").value = "Pat Customer";
  const quote = { company: { name: "Test Fence Co" }, cancelRequest: { askedAt: null } };
  const api = new Function("$", "quote", "LANG", "fetch", "location", "shown", `${TABLE}
    const API='https://fn.test', token='${TOKEN}'; let sigMode='type';
    const markApproved=()=>{}, showPayButton=()=>shown.push('button'), revealWaysToPay=()=>shown.push('ways');
    ${PAGE.match(/const friendly=[\s\S]*?;\n/)[0]}
    ${["tr", "cancelledText", "expiredText", "renderCancelAsk", "openPaymentPage", "doApprove"].map(fn).join("\n")}
    return { openPaymentPage, doApprove };`)($, quote, lang, (url, init) => w.call(url, init), {}, shown);
  return { els, shown, ...api };
}

test("a page left open says when she asked, in her language, and takes the button away", async () => {
  for (const [lang, said] of [["en", /^You asked to cancel/], ["es", /^Usted pidió cancelar/], ["fr", /^Vous avez demandé l’annulation/]]) {
    const w = world("create-payment-link", { ...stripe(), asks: [ask()] });
    const p = openPage(lang, { call: (_url, init) => w.call(init) });
    await assert.rejects(p.openPaymentPage(), (e) => said.test(e.message) && /Test Fence Co/.test(e.message));
    assert.equal(p.els.payBtn.style.display, "none");
    assert.equal(p.els.cancelAskDone.style.display, "");
  }
});

test("approving and paying in one press does not bring the button back or say to try again", async () => {
  const w = world("create-payment-link", { ...stripe(), asks: [ask()] });
  const p = openPage("en", { call: (url, init) => /quote-view/.test(url) ? Response.json({ ok: true }) : w.call(init) });
  await p.doApprove(true);
  assert.match(p.els.payErr.textContent, /^You asked to cancel/);
  assert.deepEqual(p.shown, []);
});
