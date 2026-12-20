// a697: a customer signs a change order from their quote link.
//
// Until now only the phone could take the signature. quote-view now lists the
// extra work still to sign (and what was signed on top of the accepted price),
// and takes a drawn signature for one order: same row, same columns and the
// same storage folder a phone writes, so every phone, the office and the bill
// read it as before. The page's own functions run on stub elements.
//
// The real quote-view handler runs against a fake database (as in a516).
// Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { generateKeyPairSync } from "node:crypto";
import vm from "node:vm";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const html = read("website/quote.html");

/** The page's extra-work section on stub elements, with its fetch recorded. */
function page(quote, answer = { status: 200, body: { ok: true, signedAt: "2026-12-09T10:00:00Z" } }) {
  const START = "/* ===================== extra work", END = "/* ===================== reaching the contractor";
  const section = html.slice(html.indexOf(START), html.indexOf(END));
  assert.ok(section.length > 1000, "extra work section not found in quote.html");
  const els = {}, listeners = {}, posted = [], store = {};
  let reloaded = 0;
  const el = (id) => els[id] ??= {
    id, style: {}, value: "", textContent: "", disabled: false, dataset: {},
    _html: "", set innerHTML(v) { this._html = v; }, get innerHTML() { return this._html; },
    addEventListener: (ev, fn) => { (listeners[id] ??= {})[ev] = fn; },
    querySelectorAll: () => [...this_buttons(id)], scrollIntoView() {}, getAttribute: (k) => ({ width: "600", height: "240" })[k],
    getContext: () => ({ setTransform() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} }),
    setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 240 }),
    toDataURL: () => PNG,
  };
  // The list's "Review and sign" buttons, read back from the markup it wrote.
  const this_buttons = (id) => [...els[id]._html.matchAll(/data-co="([^"]+)"/g)].map((m) => {
    const b = { dataset: { co: m[1] }, addEventListener: (ev, fn) => { b[ev] = fn; } };
    (els[id].buttons ??= []).push(b);
    return b;
  });
  const L = { en: {} };
  for (const m of html.slice(html.indexOf("  en: {"), html.indexOf("  es: {")).matchAll(/^\s{4}(\w+):\s*'((?:[^'\\]|\\.)*)'/gm)) L.en[m[1]] = m[2];
  const ctx = vm.createContext({
    quote, token: TOKEN, API: "https://fn.test", LANG: "en", window: { devicePixelRatio: 1 }, document: {},
    SIG_SEND_MAX_CHARS: 1e6, signatureBufferScale: () => 1,
    $: el, esc: (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"),
    money: (n) => "$" + Number(n).toFixed(2), cancelledText: () => "cancelled",
    tr: (k, ...a) => { let i = 0; return (L.en[k] ?? k).replace(/%s/g, () => String(a[i++])); },
    sessionStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } },
    location: { reload: () => { reloaded++; } },
    fetch: async (url, init) => { posted.push({ url, body: JSON.parse(init.body) }); return { ok: answer.status === 200, status: answer.status, json: async () => answer.body }; },
  });
  vm.runInContext(section + "\n;globalThis.__co={renderChangeOrders,signChangeOrder,coPad};", ctx);
  return { $: el, els, listeners, posted, store, reloads: () => reloaded, api: ctx.__co, ink: () => listeners.coSigCanvas };
}
const TOKEN = "b6970000-0000-4000-8000-00000000000b";
const APPROVED = "2026-12-01T15:00:00Z";
const CO1 = "c0000000-0000-4000-8000-000000000001";
const CO2 = "c0000000-0000-4000-8000-000000000002";
const OTHER_JOBS = "c0000000-0000-4000-8000-000000000003";
const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
const ACCOUNT = JSON.stringify({ client_email: "t@example.test", project_id: "p", private_key: pem });
const PNG = "data:image/png;base64," + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString("base64");

const order = (o) => ({
  company_id: "co-1", job_sync_id: "sync-1", description: "Extra gate by the shed", additional_feet: 0,
  additional_cost: 450, material_cost: 120, signed_at: null, in_accepted_total: false, deleted_at: null,
  signature_storage_path: null, created_at: "2026-12-05T10:00:00Z", ...o,
});

function world(job = {}, orders = [order({ id: CO1 })], { onUpload, updateFails } = {}) {
  const t = {
    jobs: [{ id: "job-1", sync_id: "sync-1", company_id: "co-1", customer_name: "Pat TESTONLY", phone: "(555) 010-4321",
      status: "ACCEPTED", deleted_at: null, cancelled_at: null, quote_token: TOKEN, contract_total: 5000, accepted_total: 5000,
      quote_approved_at: APPROVED, quote_approved_name: "Pat", signed_at: null, reapproval_required_at: null,
      quote_viewed_at: APPROVED, deposit_amount: 0, amount_paid: 0, refunded_amount: 0, ...job }],
    companies: [{ id: "co-1", name: "TESTONLY Fence Co" }],
    change_orders: orders,
  };
  const tries = { n: 0 }, pushed = [], uploads = [], removed = [];
  class Query {
    constructor(name) { this.name = name; this.filters = []; this.op = "select"; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    // The email ledger: with no trigger secret here, quote-view writes "not set up" on it.
    insert(p) { this.op = "insert"; this.payload = p; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    single() { return this.maybeSingle(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      const rows = (t[this.name] ??= []);
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update" && this.name === "change_orders" && updateFails) {
        // "landed": the write went in and only its reply was lost.
        if (updateFails === "landed") hit.forEach((r) => Object.assign(r, this.payload));
        return { data: null, error: { message: "connection reset" } };
      }
      if (this.op === "insert") { rows.push(structuredClone(this.payload)); return { data: null, error: null }; }
      if (this.op === "update") hit.forEach((r) => Object.assign(r, this.payload));
      return { data: this.one ? structuredClone(hit[0] ?? null) : structuredClone(hit), error: null };
    }
  }
  for (const m of ["select", "order", "limit", "in", "not", "or"]) Query.prototype[m] = function () { return this; };
  const db = {
    from: (n) => new Query(n),
    rpc: async (fn) => {
      if (fn === "quote_phone_try") return { data: ++tries.n > 5 ? "LOCKED" : "OK", error: null };
      if (fn === "quote_phone_clear") tries.n = 0;
      return { data: true, error: null };
    },
    storage: { from: (bucket) => ({
      createSignedUrl: async () => ({ data: null }),
      upload: async (path, bytes, opts) => { uploads.push({ bucket, path, bytes, opts }); onUpload?.(t); return { error: null }; },
      remove: async (paths) => { removed.push(...paths); return { error: null }; },
    }) },
  };
  const fetchImpl = async (url, init) => {
    if (String(url).includes("/messages:send")) pushed.push(JSON.parse(init.body).message.data);
    return new Response(JSON.stringify({ access_token: "x" }));
  };
  const shared = { ...quoteDeposit, ...jobPush, ...paymentsReady, moneyDevices: async () => [{ token: "phone-1" }], jobDevices: async () => [] };
  const names = [];
  const js = stripTypeScriptTypes(read("supabase/functions/quote-view/index.ts"))
    .replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
      if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter(Boolean));
      return "";
    });
  let handler;
  const Deno = { env: { get: (k) => (k === "FIREBASE_SERVICE_ACCOUNT" ? ACCOUNT : undefined) }, serve: (h) => { handler = h; } };
  new Function("Deno", "createClient", "fetch", ...names, js)(Deno, () => db, fetchImpl, ...names.map((n) => shared[n]));
  const call = (init) => handler(new Request(`https://fn.test/quote-view?t=${TOKEN}`, init));
  return {
    t, tries, pushed, uploads, removed,
    view: async () => (await call()).json(),
    sign: async (o = {}) => {
      const r = await call({ method: "POST", body: JSON.stringify({
        action: "sign_change_order", orderId: CO1, description: "Extra gate by the shed", cost: 450, feet: 0,
        phone4: "4321", signatureDataUrl: PNG, ...o }) });
      return { status: r.status, ...(await r.json()) };
    },
  };
}

test("the page is shown the extra work to sign, and never the material cost", async () => {
  const w = world({}, [
    order({ id: CO1 }),
    order({ id: CO2, description: "Ten more feet", additional_feet: 10, additional_cost: 300, signed_at: "2026-12-06T10:00:00Z" }),
    order({ id: OTHER_JOBS, job_sync_id: "sync-9" }),
    order({ id: "c0000000-0000-4000-8000-000000000004", deleted_at: "2026-12-06T00:00:00Z" }),
    order({ id: "c0000000-0000-4000-8000-000000000005", in_accepted_total: true, signed_at: "2026-11-30T00:00:00Z" }),
  ]);
  const v = await w.view();
  assert.deepEqual(v.changeOrders, {
    open: [{ id: CO1, description: "Extra gate by the shed", feet: 0, cost: 450 }],
    signed: [{ id: CO2, description: "Ten more feet", feet: 10, cost: 300, signedAt: "2026-12-06T10:00:00Z" }],
  });
  assert.equal(v.total, 5300, "the signed one is already in the total");
  assert.ok(!JSON.stringify(v.changeOrders).includes("120"), "material cost stays the contractor's");
});

test("nothing to sign before an accepted price, on a cancelled or declined job, or while a new yes is asked", async () => {
  for (const job of [
    { quote_approved_at: null, accepted_total: null, status: "SENT" },
    { cancelled_at: "2026-12-07T00:00:00Z" },
    { status: "DECLINED" },
    { reapproval_required_at: "2026-12-07T00:00:00Z" },
  ]) {
    const w = world(job);
    assert.equal((await w.view()).changeOrders, undefined, JSON.stringify(job));
    const r = await w.sign();
    assert.equal(r.status, 409, JSON.stringify(job));
    assert.equal(w.t.change_orders[0].signed_at, null);
    assert.equal(w.uploads.length + w.tries.n + w.pushed.length, 0);
  }
});

test("signing writes the order's own columns, under the folder a phone accepts, and tells the office once", async () => {
  const w = world();
  const r = await w.sign();
  assert.equal(r.status, 200);
  const row = w.t.change_orders[0];
  assert.equal(row.signed_at, r.signedAt);
  assert.match(row.signature_storage_path, new RegExp(`^co-1/sync-1/change-order/web-${CO1}-\\d+\\.png$`));
  assert.equal(w.uploads.length, 1);
  assert.equal(w.uploads[0].bucket, "job-files");
  assert.equal(w.uploads[0].path, row.signature_storage_path);
  assert.equal(w.uploads[0].opts.upsert, false);
  assert.equal(row.additional_cost, 450, "terms untouched");
  assert.equal(w.pushed.length, 1);
  assert.match(w.pushed[0].body, /Pat TESTONLY signed "Extra gate by the shed" \(\$450\.00\) from their quote page/);
  const v = await w.view();
  assert.equal(v.total, 5450, "now part of what they owe");
  assert.deepEqual(v.changeOrders.open, []);
  assert.equal(v.changeOrders.signed[0].signedAt, r.signedAt);

  const again = await w.sign();
  assert.equal(again.status, 200);
  assert.equal(again.signedAt, r.signedAt, "the first signature stands");
  assert.equal(w.uploads.length + w.pushed.length, 2, "no second drawing, no second push");
});

test("terms changed since the page opened: refused before a phone try or an upload", async () => {
  for (const seen of [{ cost: 400 }, { description: "Extra gate" }, { feet: 5 }, { cost: "abc" }, { description: undefined }]) {
    const w = world();
    const r = await w.sign(seen);
    assert.equal(r.code, "order_changed", JSON.stringify(seen));
    assert.equal(w.t.change_orders[0].signed_at, null);
    assert.equal(w.uploads.length + w.tries.n + w.pushed.length, 0);
  }
});

test("a drawing is required and checked; the phone digits are checked as for approving", async () => {
  const none = world();
  assert.equal((await none.sign({ signatureDataUrl: undefined })).code, "signature_missing");
  assert.equal((await none.sign({ signatureDataUrl: "data:image/png;base64,QUJD" })).code, "signature_invalid");
  assert.equal(none.uploads.length + none.tries.n, 0);

  const w = world();
  for (let i = 0; i < 5; i++) assert.equal((await w.sign({ phone4: "0000" })).code, "phone_mismatch");
  assert.equal((await w.sign()).status, 429, "the lockout is the approval's own");
  assert.equal(w.uploads.length + w.pushed.length, 0);
  assert.equal(w.t.change_orders[0].signed_at, null);

  const noPhone = world({ phone: "" });
  assert.equal((await noPhone.sign({ phone4: "" })).status, 200);
});

test("another job's order, a removed one, or one inside the price cannot be signed here", async () => {
  for (const o of [{ job_sync_id: "sync-9" }, { company_id: "co-2" }, { deleted_at: "2026-12-06T00:00:00Z" }, { in_accepted_total: true }]) {
    const w = world({}, [order({ id: CO1, ...o })]);
    const r = await w.sign();
    assert.equal(r.code, "cannot_sign_order", JSON.stringify(o));
    assert.equal(w.t.change_orders[0].signed_at, null);
    assert.equal(w.uploads.length + w.pushed.length, 0);
  }
  const w = world();
  assert.equal((await w.sign({ orderId: "not-a-uuid" })).code, "cannot_sign_order");
});

test("while her own request to cancel waits, no extra work is offered or signed", async () => {
  const w = world();
  w.t.job_cancel_requests = [{ company_id: "co-1", job_sync_id: "sync-1", asked_at: "2026-12-07T00:00:00Z", resolved_at: null }];
  assert.equal((await w.view()).changeOrders, undefined);
  assert.equal((await w.sign()).code, "cannot_sign_order");
  assert.equal(w.t.change_orders[0].signed_at, null);
  assert.equal(w.uploads.length + w.tries.n, 0);
});

test("changed on a phone while the drawing went up: nothing written over it, the drawing taken back", async () => {
  const w = world({}, [order({ id: CO1 })], {
    onUpload: (t) => { t.change_orders[0].additional_cost = 600; },
  });
  const r = await w.sign();
  assert.equal(r.code, "order_changed");
  assert.equal(w.t.change_orders[0].signed_at, null);
  assert.deepEqual(w.removed, [w.uploads[0].path]);
  assert.equal(w.pushed.length, 0);

  const signedMeanwhile = world({}, [order({ id: CO1 })], {
    onUpload: (t) => { t.change_orders[0].signed_at = "2026-12-08T09:00:00Z"; t.change_orders[0].signature_storage_path = "co-1/sync-1/change-order/phone.png"; },
  });
  const s = await signedMeanwhile.sign();
  assert.equal(s.status, 200);
  assert.equal(s.signedAt, "2026-12-08T09:00:00Z", "the phone's signature stands");
  assert.equal(signedMeanwhile.t.change_orders[0].signature_storage_path, "co-1/sync-1/change-order/phone.png");
  assert.equal(signedMeanwhile.removed.length, 1);
  assert.equal(signedMeanwhile.pushed.length, 0);
});

test("an order with no charge yet (a crew phone's) is neither offered nor signed: signed at $0 it could never be priced", async () => {
  const w = world({}, [order({ id: CO1, additional_cost: 0 }),
    order({ id: CO2, additional_cost: 0, signed_at: "2026-12-06T10:00:00Z" })]);
  const v = await w.view();
  assert.deepEqual(v.changeOrders.open, []);
  assert.equal(v.changeOrders.signed.length, 1, "one signed elsewhere is still shown");
  assert.equal((await w.sign({ cost: 0 })).code, "cannot_sign_order");
  assert.equal(w.t.change_orders[0].signed_at, null);
  assert.equal(w.uploads.length + w.tries.n + w.pushed.length, 0);
});

test("a write whose reply was lost keeps the drawing when the signature landed, and drops it when it did not", async () => {
  const landed = world({}, [order({ id: CO1 })], { updateFails: "landed" });
  const r = await landed.sign();
  assert.equal(r.status, 200);
  assert.equal(r.signedAt, landed.t.change_orders[0].signed_at);
  assert.deepEqual(landed.removed, [], "the signed row's drawing stays");
  assert.equal(landed.pushed.length, 1, "the office is still told");

  const lost = world({}, [order({ id: CO1 })], { updateFails: "lost" });
  assert.equal((await lost.sign()).status, 500);
  assert.equal(lost.t.change_orders[0].signed_at, null);
  assert.deepEqual(lost.removed, [lost.uploads[0].path]);
  assert.equal(lost.pushed.length, 0);
});

// ---------------------------------------------------------------- the page ---
const CO_QUOTE = () => ({
  company: { name: "TESTONLY Fence Co" }, phoneGateRequired: true,
  changeOrders: {
    open: [{ id: CO1, description: "Extra <gate>", feet: 12, cost: 450 }],
    signed: [{ id: CO2, description: "Ten more feet", feet: 10, cost: 300, signedAt: "2026-12-06T10:00:00Z" }],
  },
});
const draw = (p) => {
  const on = p.listeners.coSigCanvas;
  on.pointerdown({ pointerId: 1, isPrimary: true, clientX: 10, clientY: 10, preventDefault() {} });
  on.pointermove({ pointerId: 1, isPrimary: true, clientX: 90, clientY: 40, preventDefault() {} });
  on.pointerup({ pointerId: 1 });
};

test("the page lists the work to sign and the work signed, escaped, and hides with nothing to show", () => {
  const p = page(CO_QUOTE());
  p.api.renderChangeOrders();
  assert.equal(p.els.coSign.style.display, "");
  assert.match(p.els.coLead.textContent, /TESTONLY Fence Co added work to your job\. Nothing is charged/);
  const list = p.els.coList.innerHTML;
  assert.ok(list.includes("Extra &lt;gate>") && !list.includes("<gate>"), "the contractor's words are escaped");
  assert.match(list, /\+12 ft of fence/);
  assert.match(list, /\$450\.00/);
  assert.match(list, new RegExp(`data-co="${CO1}"`));
  assert.ok(!list.includes(`data-co="${CO2}"`), "a signed one has no button");
  assert.match(list, /Signed on /);

  for (const q of [{}, { ...CO_QUOTE(), cancelledAt: "2026-12-07T00:00:00Z" }]) {
    const none = page(q);
    none.api.renderChangeOrders();
    assert.equal(none.els.coSign.style.display, "none");
  }
});

test("signing from the page sends the terms shown, the digits and the drawing, then loads again", async () => {
  const p = page(CO_QUOTE());
  p.api.renderChangeOrders();
  p.els.coList.buttons[0].click();
  assert.equal(p.els.coForm.style.display, "");
  assert.match(p.els.coFormLead.textContent, /“Extra <gate>” for \$450\.00/);
  assert.equal(p.els.coPhoneRow.style.display, "");

  await p.api.signChangeOrder();
  assert.equal(p.els.coErr.textContent, "Draw your signature first.");
  draw(p);
  await p.api.signChangeOrder();
  assert.match(p.els.coErr.textContent, /last 4 digits|phone/i);
  assert.equal(p.posted.length, 0, "nothing sent without a drawing and the digits");

  p.els.coPhone.value = "4321";
  await p.api.signChangeOrder();
  assert.deepEqual(p.posted[0].body, { action: "sign_change_order", orderId: CO1, description: "Extra <gate>",
    cost: 450, feet: 12, phone4: "4321", signatureDataUrl: PNG, lang: "en" });
  assert.equal(p.reloads(), 1);
  assert.equal(p.store.ff_co_signed, TOKEN, "the thank-you waits for the reload");

  const after = page(CO_QUOTE());
  after.store.ff_co_signed = TOKEN;
  after.api.renderChangeOrders();
  assert.equal(after.els.coDone.style.display, "");
});

test("a refusal is said in the page's words and nothing reloads", async () => {
  for (const [body, status, want] of [
    [{ code: "order_changed" }, 409, /updated after you opened the page/],
    [{ code: "cannot_sign_order" }, 409, /can no longer be signed here/],
    [{ code: "phone_mismatch" }, 400, null],
    [{}, 429, null],
    [{}, 500, /could not save your signature/],
  ]) {
    const p = page(CO_QUOTE(), { status, body });
    p.api.renderChangeOrders();
    p.els.coList.buttons[0].click();
    draw(p);
    p.$("coPhone").value = "4321";
    await p.api.signChangeOrder();
    assert.equal(p.els.coErr.style.display, "block");
    if (want) assert.match(p.els.coErr.textContent, want);
    else assert.ok(p.els.coErr.textContent.length > 0);
    assert.equal(p.reloads(), 0);
    assert.equal(p.els.coSignBtn.disabled, false);
  }
});

test("the saved copy lists the extra work signed, escaped, and nothing unsigned", () => {
  const fn = (name) => {
    const start = html.indexOf(`function ${name}(`);
    let depth = 0;
    for (let i = html.indexOf("{", start); i < html.length; i++) {
      if (html[i] === "{") depth++;
      else if (html[i] === "}" && !--depth) return html.slice(start, i + 1);
    }
    throw new Error(name);
  };
  const L = { en: {} };
  for (const m of html.slice(html.indexOf("  en: {"), html.indexOf("  es: {")).matchAll(/^\s{4}(\w+):\s*'((?:[^'\\]|\\.)*)'/gm)) L.en[m[1]] = m[2];
  const ctx = vm.createContext({
    LANG: "en", money: (n) => "$" + Number(n).toFixed(2),
    esc: (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"),
    tr: (k, ...a) => { let i = 0; return (L.en[k] ?? k).replace(/%s/g, () => String(a[i++])); },
  });
  vm.runInContext(fn("extraWorkDocModel") + "\n" + fn("buildQuoteDocument") + "\n;globalThis.__d={extraWorkDocModel,buildQuoteDocument};", ctx);
  const { extraWorkDocModel, buildQuoteDocument } = ctx.__d;
  const base = { lang: "en", title: "t", companyName: "c", customerHeading: "h", customerName: "n", scopeHeading: "s",
    scopeHtml: "", totalsHeading: "T", totalsHtml: "" };
  const q = CO_QUOTE();
  q.changeOrders.signed[0].description = "Ten <b>more</b> feet";
  const doc = buildQuoteDocument({ ...base, extraWork: extraWorkDocModel(q) });
  assert.match(doc, />Extra work</);
  assert.ok(doc.includes("Ten &lt;b>more&lt;/b> feet") && !doc.includes("<b>more"), "escaped");
  assert.match(doc, /\$300\.00/);
  assert.match(doc, /Signed on /);
  assert.ok(!doc.includes("Extra &lt;gate>"), "the unsigned order is not in the file");
  assert.equal(extraWorkDocModel({ ...q, cancelledAt: "2026-12-07T00:00:00Z" }), null);
  assert.equal(extraWorkDocModel({}), null);
  assert.ok(!buildQuoteDocument({ ...base, extraWork: null }).includes("Extra work"));
});

test("every new page word exists in English, Spanish and French", () => {
  const block = (from, to) => html.slice(html.indexOf(from), html.indexOf(to));
  const keys = (b) => new Set([...b.matchAll(/^\s{4}(co\w+):/gm)].map((m) => m[1]));
  const en = keys(block("  en: {", "  es: {")), es = keys(block("  es: {", "  fr: {")), fr = keys(block("  fr: {", "\n};"));
  assert.ok(en.size >= 15);
  assert.deepEqual([...es].sort(), [...en].sort());
  assert.deepEqual([...fr].sort(), [...en].sort());
  // Every key the section asks for is one of them (or an older one).
  const section = html.slice(html.indexOf("/* ===================== extra work"), html.indexOf("/* ===================== reaching the contractor"));
  for (const m of section.matchAll(/tr\('(co\w+)'/g)) assert.ok(en.has(m[1]), m[1]);
});
