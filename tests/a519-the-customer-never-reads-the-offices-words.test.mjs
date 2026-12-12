// What a homeowner reads when approving or paying is refused.
//
// Two faults. create-payment-link answered her with sentences written for the
// office ("Reconnect Square from the Billing tab"), and its last catch named a
// variable that only exists inside the try, so a crash there threw again and
// she got no answer at all. And quote-view refused wrong phone digits with no
// code, so a Spanish or French page printed the server's English.
//
// The real functions and the page's own code run here, on a fake database and
// fake processors. No network, no keys.
import { test } from "node:test";
import assert from "node:assert/strict";
import { APPROVED, CO, JOB, TOKEN, read, world } from "./_edge-fn-world.mjs";

const SQUARE = { company_id: CO, processor: "square", external_id: "M1", access_token: "sq-placeholder" };
const reply = (status, body) => async () => new Response(JSON.stringify(body), { status });

// What the processors can answer, and the words each one used to put on her page.
const PAY_FAILURES = {
  "Square's connection has expired": { conn: SQUARE, fetchImpl: reply(401, {}) },
  "Square is down": { conn: SQUARE, fetchImpl: reply(503, {}) },
  "Square was never finished": { conn: { ...SQUARE, access_token: null } },
  "the company has its own Stripe account": { conn: { company_id: CO, processor: "stripe", external_id: "acct_1" } },
  "Stripe refuses": { fetchImpl: reply(400, { error: { message: "Your account cannot currently make live charges." } }) },
  "the network is down": { fetchImpl: async () => { throw new TypeError("fetch failed"); } },
};

test("paying: every failure behind the quote page is a code for her and a reason in the log", async () => {
  for (const [why, setup] of Object.entries(PAY_FAILURES)) {
    const w = world("create-payment-link", setup);
    const r = await w.post({ quoteToken: TOKEN, kind: "deposit" });
    assert.ok(r.status >= 400, why);
    assert.equal(r.body.error, undefined, `${why}: she was sent "${r.body.error}"`);
    assert.ok(r.body.code, why);
    assert.ok(w.said.length, `${why}: nobody could find out why`);
  }
});

test("control: the office still gets the reason, word for word", async () => {
  for (const [why, setup] of Object.entries(PAY_FAILURES)) {
    const w = world("create-payment-link", setup);
    const r = await w.post({ jobSyncId: JOB, amountCents: 40000, kind: "deposit" }, { Authorization: "Bearer x" });
    assert.ok(r.status >= 400, why);
    assert.ok(String(r.body.error ?? "").length > 10, why);
  }
});

test("a crash is answered, at both doors", async () => {
  const home = await world("create-payment-link", { crash: "jobs" }).post({ quoteToken: TOKEN, kind: "deposit" });
  assert.equal(home.status, 500);
  assert.ok(home.body.code);
  assert.equal(home.body.error, undefined);
  const office = await world("create-payment-link", { getUser: async () => { throw new Error("planted"); } })
    .post({ jobSyncId: JOB, amountCents: 40000 }, { Authorization: "Bearer x" });
  assert.equal(office.status, 500);
  assert.equal(office.body.error, "planted");
});

// ------------------------------------------------------------------ the page
const PAGE = read("website/quote.html");
const fn = (name) => {
  const at = PAGE.indexOf("function " + name + "("), end = PAGE.indexOf("\n}", at);
  assert.ok(at > 0, name);
  return (PAGE.slice(at - 6, at) === "async " ? "async " : "") + PAGE.slice(at, end + 2);
};
const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);
const L = new Function(TABLE + "; return L;")();

function openPage(lang, w, quote = {}) {
  const els = {};
  const $ = (id) => (els[id] ??= { style: {}, textContent: "", value: "", querySelectorAll: () => [] });
  $("signName").value = "Pat Customer";
  $("phoneLast4").value = quote.digits ?? "4321";
  const q = { company: { name: "Test Fence Co" }, phoneGateRequired: true, total: 1000, ...quote };
  const api = new Function("$", "quote", "LANG", "fetch", "location", `${TABLE}
    const API='https://fn.test', token='${TOKEN}'; let sigMode='type';
    const applyStaticText=()=>{}, render=()=>{}, markApproved=()=>{}, showPayButton=()=>{}, revealWaysToPay=()=>{};
    ${PAGE.match(/const friendly=[\s\S]*?;\n/)[0]}
    ${["tr", "validUntilText", "cancelledText", "expiredText", "renderCancelAsk", "load", "openPaymentPage", "doApprove"].map(fn).join("\n")}
    return { doApprove, openPaymentPage, load: async()=>{ await load(); return $('loading').textContent; } };`)(
    $, q, lang, (url, init) => w.call(init), {});
  return { els, ...api };
}

test("approving: wrong digits, an unpriced job and a fallen price are refused in her language", async () => {
  for (const lang of ["en", "es", "fr"]) {
    for (const [why, job, digits, key] of [
      ["wrong digits", {}, "0000", "phoneLast4Wrong"],
      ["no price yet", { contract_total: 0 }, "4321", "approveNotReady"],
      ["the price fell", { signed_contract_total: 5000 }, "4321", "approveBlocked"],
      ["the job is gone", { deleted_at: APPROVED }, "4321", "quoteUnavailable"],
    ]) {
      const w = world("quote-view", { job: { quote_approved_at: null, ...job } });
      const p = openPage(lang, w, { digits, total: undefined });
      await p.doApprove(false);
      assert.equal(p.els.approveErr.textContent, L[lang][key], `${lang}: ${why}`);
      assert.equal(p.els.approveErr.style.display, "block");
      assert.equal(p.els.approveBtn.disabled, false, "she can try again");
    }
  }
});

test("approving: a refusal with no code is never English on a Spanish or French page", async () => {
  const w = { call: async () => new Response(JSON.stringify({ error: "We could not record your approval just now." }), { status: 500 }) };
  for (const lang of ["es", "fr"]) {
    const p = openPage(lang, w);
    await p.doApprove(false);
    assert.equal(p.els.approveErr.textContent, L[lang].approvalError);
  }
  const en = openPage("en", w);
  await en.doApprove(false);
  assert.equal(en.els.approveErr.textContent, "We could not record your approval just now.", "an English reader keeps the fuller sentence");
});

test("opening and paying: a dead link and a paid deposit are said in her language", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const gone = openPage(lang, world("quote-view", { job: { deleted_at: APPROVED } }));
    assert.equal(await gone.load(), L[lang].quoteUnavailable);
    const down = openPage(lang, { call: async () => new Response("{}", { status: 503 }) });
    assert.equal(await down.load(), L[lang].genericError, "a server fault is not a withdrawn quote");

    const pay = (setup) => openPage(lang, world("create-payment-link", setup)).openPaymentPage();
    await assert.rejects(pay({ job: { deleted_at: APPROVED } }), { message: L[lang].quoteUnavailable });
    await assert.rejects(pay({ job: { amount_paid: 400 } }), { message: L[lang].nothingLeftToPay + "." });
    // Repriced, and waiting for a new yes, while this page was open.
    const repriced = { status: "COMPLETED", deposit_amount: 1500, contract_total: 2000, accepted_total: 1000, reapproval_required_at: APPROVED };
    await assert.rejects(pay({ job: repriced }), { message: L[lang].approveNewPriceFirst });
    assert.ok(L[lang].approveNewPriceFirst);
    for (const setup of Object.values(PAY_FAILURES)) await assert.rejects(pay(setup), { message: L[lang].paymentPageError });
  }
});
