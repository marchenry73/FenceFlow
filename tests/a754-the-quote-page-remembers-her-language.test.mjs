// The automatic follow-ups before any approval (quote not opened, still
// thinking) went out in English even to a customer reading her quote page in
// Spanish or French: the only language known was the contract email's, which
// exists only after she approved (a753's limit). Now the page sends the
// language it is read in, quote-view keeps the last one per job
// (quote_view_langs, r130, NOT APPLIED), and send-follow-ups uses it when there
// is no approval language. Before r130 both sides carry on as before.
//
// The real function files run on fakes. No network, no mail, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";
import * as server from "../supabase/functions/_shared/follow-up-logic.ts";
import * as sandbox from "../supabase/functions/_shared/sandbox.ts";
import * as customerReply from "../supabase/functions/_shared/mail/customer-reply.ts";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const PAGE = read("website/quote.html");
const VIEW = read("supabase/functions/quote-view/index.ts");
const SENDER = read("supabase/functions/send-follow-ups/index.ts");
const SQL = read("supabase_r130_quote_page_language.sql");

const strip = (src, names) => stripTypeScriptTypes(src)
  .replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
    if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter(Boolean));
    return "";
  }).replace(/^export /gm, "");

/** A small PostgREST fake. `fail` maps a table to the error its calls answer. */
function fakeDb(t, fail = {}) {
  const writes = [];
  class Query {
    constructor(n) { this.n = n; this.f = []; }
    select(c) { this.cols ??= c; return this; }
    eq(k, v) { this.f.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.f.push((r) => (r[k] ?? null) === v); return this; }
    in(k, vs) { this.f.push((r) => vs.includes(r[k])); return this; }
    not(k) { this.f.push((r) => r[k] != null); return this; }
    insert(p) { this.add = p; return this; }
    update(p) { this.patch = p; return this; }
    upsert(p, o) { this.up = p; writes.push([this.n, p, o]); return this; }
    maybeSingle() { this.one = true; return this.run(); }
    single() { this.one = true; return this.run(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      if (fail[this.n]) return { data: null, error: fail[this.n] };
      if (this.up) {
        t[this.n] ??= [];
        const i = t[this.n].findIndex((r) => r.company_id === this.up.company_id && r.job_sync_id === this.up.job_sync_id);
        if (i >= 0) t[this.n][i] = { ...this.up }; else t[this.n].push({ ...this.up });
        return { data: null, error: null };
      }
      if (this.add) { const row = { id: "log-" + (t[this.n] ??= []).length, ...this.add }; t[this.n].push(row); return { data: row, error: null }; }
      let hit = (t[this.n] ?? []).filter((r) => this.f.every((f) => f(r)));
      if (this.patch) hit.forEach((r) => Object.assign(r, this.patch));
      else if (this.n === "jobs" && this.cols) hit = hit.map((r) => Object.fromEntries(this.cols.split(",").map((c) => [c.trim(), r[c.trim()]])));
      return { data: this.one ? hit[0] ?? null : structuredClone(hit), count: hit.length, error: null };
    }
  }
  for (const m of ["or", "gte", "order", "range", "limit"]) Query.prototype[m] = function () { return this; };
  return {
    writes,
    from: (n) => new Query(n),
    rpc: async () => ({ data: true, error: null }),
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
  };
}

// ------------------------------------------------------------- quote-view --
const CO = "c7540000-0000-4000-8000-000000000001";
const JOB = "a7540000-0000-4000-8000-00000000000a";
const TOKEN = "b7540000-0000-4000-8000-00000000000b";
const VIEW_SHARED = { ...quoteDeposit, ...jobPush, ...pushRecipients, ...paymentsReady };

async function open(query, { t = {}, fail = {} } = {}) {
  const names = [];
  const js = strip(VIEW, names);
  Object.assign(t, {
    jobs: [{
      id: "job-1", sync_id: JOB, company_id: CO, customer_name: "Pat TESTONLY", address: "1 Test Lane", phone: "",
      status: "SENT", deleted_at: null, cancelled_at: null, quote_token: TOKEN,
      contract_total: 5000, accepted_total: null, signed_at: null, signed_contract_total: null,
      quote_approved_at: null, quote_approved_name: null, quote_approved_signature_path: null,
      reapproval_required_at: null, reapproval_reason: "", amount_paid: 0, refunded_amount: 0, deposit_amount: 0,
      tax_rate_percent: 0, discount_percent: 0, quote_viewed_at: "2026-12-20T12:00:00Z", calibration_pixels_per_foot: 20,
      quote_phone_attempts: 0, quote_phone_locked_until: null, scheduled_date: null, created_at: "2026-12-20T12:00:00Z",
      payment_link_url: "", payment_link_amount: 0,
    }],
    companies: [{ id: CO, name: "TESTONLY Fence Co", phone: "", email: "", stripe_account_id: null, subscription_plan: "crew" }],
    company_settings: [{ company_id: CO }], follow_up_settings: [], job_payments: [],
  });
  const db = fakeDb(t, fail);
  let handler;
  new Function("Deno", "createClient", "fetch", "console", ...names, js)(
    { env: { get: () => undefined }, serve: (h) => { handler = h; } }, () => db,
    async () => new Response("{}"), { ...console, error() {}, log() {} }, ...names.map((n) => VIEW_SHARED[n]));
  const res = await handler(new Request(`https://fn.test/quote-view?t=${TOKEN}${query}`));
  return { status: res.status, body: await res.json(), writes: db.writes, t };
}

test("the page asks for its quote in the language it is shown in", () => {
  // READER_LANG is '&lang='+LANG, except on the office's own opens (a755).
  assert.match(PAGE, /const READER_LANG = office \? '' : '&lang='\+LANG;/);
  // (+OFFICE_MARK since a784: '' on a customer's page, so her GET is as before.)
  assert.match(PAGE, /fetch\(API\+'\/quote-view\?t='\+encodeURIComponent\(token\)\+READER_LANG\+OFFICE_MARK\)/);
});

test("quote-view keeps the last language the page was read in, one row per job", async () => {
  const t = {};
  const first = await open("&lang=es", { t });
  assert.equal(first.status, 200);
  assert.deepEqual(first.writes.map(([n, p, o]) => [n, p.company_id, p.job_sync_id, p.lang, o.onConflict]),
    [["quote_view_langs", CO, JOB, "es", "company_id,job_sync_id"]]);
  await open("&lang=fr-CA", { t });
  assert.deepEqual(t.quote_view_langs.map((r) => r.lang), ["fr"], "read again in French: French, still one row");
});

test("no language, or one the page does not have, writes nothing; the answer is the same", async () => {
  const plain = await open("");
  for (const q of ["", "&lang=de", "&lang=", "&lang=<script>"]) {
    const r = await open(q);
    assert.equal(r.writes.length, 0, q);
    assert.deepEqual(r.body, plain.body, q);
  }
});

test("before r130, or when the write fails, the customer still gets her quote, unchanged", async () => {
  const plain = await open("");
  for (const err of [{ code: "PGRST205", message: "Could not find the table" }, { code: "500", message: "boom" }]) {
    const r = await open("&lang=es", { fail: { quote_view_langs: err } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, plain.body);
  }
});

// --------------------------------------------------------- send-follow-ups --
const ago = (days) => new Date(Date.now() - days * 86400_000).toISOString();
const SETTINGS = { ...server.DEFAULT_SETTINGS, company_id: CO, enabled: true, quote_viewed_not_approved_enabled: true,
  approved_no_deposit_enabled: true, quiet_hours_start: 0, quiet_hours_end: 0 };
const job = (id, over = {}) => ({ id, sync_id: id, company_id: CO, status: "SENT", customer_name: "Pat", email: `${id}@example.test`,
  created_at: ago(41), first_contact_at: null, quote_sent_at: ago(40), quote_last_sent_at: ago(5), quote_viewed_at: ago(39),
  quote_approved_at: null, signed_at: null, reapproval_required_at: null, accepted_total: null, signed_contract_total: null,
  deposit_amount: 500, amount_paid: 0, opted_out_at: null, is_test_fixture: false, deleted_at: null, cancelled_at: null,
  completed_at: null, review_email_sent_at: null, quote_token: id, ...over });

async function send(jobs, { approvalLangs = [], pageLangs = [], fail = {} } = {}) {
  const t = { follow_up_settings: [SETTINGS], follow_up_log: [], jobs, job_cancel_requests: [],
    quote_approval_emails: approvalLangs.map(([job_sync_id, lang]) => ({ company_id: CO, job_sync_id, lang })),
    quote_view_langs: pageLangs.map(([job_sync_id, lang]) => ({ company_id: CO, job_sync_id, lang })),
    companies: [{ id: CO, name: "TESTONLY Fence Co", email: "office@example.test", logo_path: null, is_sandbox: false }] };
  const db = fakeDb(t, fail);
  const shared = { ...server, ...sandbox, ...customerReply }, names = [];
  const js = strip(SENDER, names);
  const used = names.filter((n) => n in shared);
  const env = { FOLLOWUPS_TRIGGER_SECRET: "placeholder", MAIL_API_KEY: "placeholder", MAIL_FROM: "a@example.test", MAIL_API_URL: "https://mail.test/" };
  const mail = {}, errors = [];
  let handler;
  new Function("Deno", "createClient", "fetch", "setTimeout", "console", ...used, js)(
    { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } }, () => db,
    async (_url, init) => { const b = JSON.parse(init.body); mail[b.to[0].split("@")[0]] = b; return new Response('{"id":"m"}'); },
    (fn) => setImmediate(fn), { ...console, error: (...a) => errors.push(a.join(" ")), log() {} }, ...used.map((n) => shared[n]));
  await handler(new Request("https://fn.test/", { method: "POST", headers: { "x-fenceflow-trigger": "placeholder" } }));
  return { mail, errors };
}

test("before any approval, the nudge is in the language she read her quote in", async () => {
  const { mail } = await send([job("es1"), job("fr1"), job("none"), job("odd")],
    { pageLangs: [["es1", "es"], ["fr1", "fr"], ["odd", "de"]] });
  assert.equal(mail.es1.subject, "¿Todavía lo está pensando?");
  assert.match(mail.fr1.text, /^Bonjour Pat, /);
  assert.equal(mail.none.subject, "Still thinking it over?");
  assert.equal(mail.odd.subject, "Still thinking it over?", "a stored language the letters do not have is English");
});

test("the language she approved in still wins over the one she last read in", async () => {
  const { mail } = await send([job("owes", { status: "ACCEPTED", quote_approved_at: ago(9) })],
    { approvalLangs: [["owes", "fr"]], pageLangs: [["owes", "es"]] });
  assert.equal(mail.owes.subject, "Plus qu’une étape pour planifier votre clôture");
});

test("before r130 the letters are English as before, and nothing is logged for the missing table", async () => {
  const missing = await send([job("es1")], { fail: { quote_view_langs: { code: "PGRST205", message: "Could not find the table" } } });
  assert.equal(missing.mail.es1.subject, "Still thinking it over?");
  assert.deepEqual(missing.errors.filter((e) => /language/.test(e)), []);
  const broken = await send([job("es1")], { fail: { quote_view_langs: { code: "500", message: "boom" } } });
  assert.equal(broken.mail.es1.subject, "Still thinking it over?", "a failed read still sends, in English");
  assert.ok(broken.errors.some((e) => /quote page's language/.test(e)), "and says why");
});

test("r130: a closed table only the service role reaches, three languages, one row per job", () => {
  assert.match(SQL, /NOT APPLIED/);
  assert.match(SQL, /create table if not exists public\.quote_view_langs/);
  assert.match(SQL, /check \(lang in \('en', 'es', 'fr'\)\)/);
  assert.match(SQL, /primary key \(company_id, job_sync_id\)/);
  assert.match(SQL, /enable row level security/);
  assert.match(SQL, /revoke all on public\.quote_view_langs from public, anon, authenticated;/);
  assert.doesNotMatch(SQL, /create policy/, "no policy: nobody signed in reads or writes it");
  assert.doesNotMatch(SQL, /grant [a-z, ]+ on public\.quote_view_langs to (anon|authenticated)/);
});
