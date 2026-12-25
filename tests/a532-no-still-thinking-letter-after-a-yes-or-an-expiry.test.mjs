// "Still thinking it over? You can review and approve it any time below" must
// not reach a customer who has already said yes, or whose quote has run out.
//
// THE DEFECT. The rule asked only whether the quote was approved ONLINE. A
// customer who signed on the phone, or whose fence was already built, was still
// emailed that sentence. And once quotes expire (r83) it would have gone out
// for a quote the page no longer lets anybody approve.
//
// The real rule (both copies), the real sender and the office's own loader run
// on fakes. No network, no mail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as server from "../supabase/functions/_shared/follow-up-logic.ts";
import * as office from "../website/js/lib/follow-ups.mjs";
import * as sandbox from "../supabase/functions/_shared/sandbox.ts";
import * as customerReply from "../supabase/functions/_shared/mail/customer-reply.ts";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const CO = "c5320000-0000-4000-8000-000000000001";
const ago = (days) => new Date(Date.now() - days * 86400_000).toISOString();
const SETTINGS = { ...server.DEFAULT_SETTINGS, company_id: CO, enabled: true, new_lead_not_contacted_enabled: true,
  quote_sent_no_view_enabled: true, quote_viewed_not_approved_enabled: true, approved_no_deposit_enabled: true,
  quiet_hours_start: 0, quiet_hours_end: 0 };
/** Sent and opened 40 days ago, sent again 5 days ago, never answered. */
const job = (id, over = {}) => ({ id, sync_id: id, company_id: CO, status: "SENT", customer_name: "Pat", email: `${id}@example.test`,
  created_at: ago(41), first_contact_at: null, quote_sent_at: ago(40), quote_last_sent_at: ago(5), quote_viewed_at: ago(39),
  quote_approved_at: null, signed_at: null, reapproval_required_at: null, accepted_total: null, signed_contract_total: null,
  deposit_amount: 500, amount_paid: 0, opted_out_at: null, is_test_fixture: false, deleted_at: null, cancelled_at: null,
  completed_at: null, review_email_sent_at: null, quote_token: id, ...over });

/** Every state the two quote letters can meet, and which letter is right. */
const CASES = [
  ["opened, no answer", {}, "quote_viewed_not_approved"],
  ["never opened", { quote_viewed_at: null }, "quote_sent_no_view"],
  ["a lead nobody has answered", { quote_sent_at: null, quote_last_sent_at: null, quote_viewed_at: null }, "new_lead_not_contacted"],
  // Its quote went out today, though nobody pressed "I contacted them".
  ["a new lead who has the quote", { quote_sent_at: ago(0.5), quote_last_sent_at: ago(0.5), quote_viewed_at: null }, null],
  // Opened weeks ago, and a new one went out yesterday: the wait starts again.
  ["opened, then sent again yesterday", { quote_last_sent_at: ago(1) }, null],
  ["never opened, then sent again yesterday", { quote_last_sent_at: ago(1), quote_viewed_at: null }, null],
  ["signed on the phone", { signed_at: ago(30) }, null],
  ["signed, never opened", { signed_at: ago(30), quote_viewed_at: null }, null],
  ["marked accepted by the office", { status: "ACCEPTED" }, null],
  ["the fence is up", { status: "COMPLETED" }, null],
  ["the fence is up, drawing changed since", { status: "COMPLETED", reapproval_required_at: ago(1) }, null],
  // The page is asking for this yes again, so the reminder is still true.
  ["signed, then the drawing changed", { status: "ACCEPTED", signed_at: ago(30), reapproval_required_at: ago(4) }, "quote_viewed_not_approved"],
];

test("both copies of the rule: no quote letter after a yes, however it was given", () => {
  const now = new Date();
  for (const [what, over, want] of CASES) {
    const j = job("x", over);
    assert.equal(server.dueFollowUp(j, SETTINGS, now)?.kind ?? null, want, `server: ${what}`);
    assert.deepEqual(office.dueFollowUp(j, SETTINGS, now), server.dueFollowUp(j, SETTINGS, now), `office: ${what}`);
  }
});

async function send(jobs, { missing = false, broken = false } = {}) {
  const t = { follow_up_settings: [SETTINGS], follow_up_log: [], jobs, job_cancel_requests: [],
    companies: [{ id: CO, name: "TESTONLY Fence Co", email: "office@example.test", logo_path: null, is_sandbox: false }] };
  class Query {
    constructor(n) { this.n = n; this.f = []; }
    select(c) { this.cols ??= c; return this; }
    eq(k, v) { this.f.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.f.push((r) => (r[k] ?? null) === v); return this; }
    insert(p) { this.add = p; return this; }
    update(p) { this.patch = p; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      if (this.add) { const row = { id: "log-" + t[this.n].length, ...this.add }; t[this.n].push(row); return { data: row, error: null }; }
      if (this.n === "jobs" && !this.patch) {
        if (broken) return { data: null, error: { code: "57014", message: "timeout" } };
        if (missing && this.cols.includes("quote_last_sent_at")) {
          return { data: null, error: { code: "42703", message: "column jobs.quote_last_sent_at does not exist" } };
        }
      }
      let hit = (t[this.n] ?? []).filter((r) => this.f.every((f) => f(r)));
      if (this.patch) hit.forEach((r) => Object.assign(r, this.patch));
      // Only what was asked for, so a column left off the read shows.
      else if (this.n === "jobs") hit = hit.map((r) => Object.fromEntries(this.cols.split(",").map((c) => [c.trim(), r[c.trim()]])));
      return { data: this.one ? hit[0] ?? null : hit, count: hit.length, error: null };
    }
  }
  for (const m of ["not", "gte", "order", "range", "limit"]) Query.prototype[m] = function () { return this; };
  const db = { from: (n) => new Query(n), rpc: async () => ({ data: true, error: null }) };
  const shared = { ...server, ...sandbox, ...customerReply }, names = [];
  const js = stripTypeScriptTypes(read("supabase/functions/send-follow-ups/index.ts"))
    .replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
      if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter((n) => n in shared));
      return "";
    }).replace(/^export /gm, "");
  const env = { FOLLOWUPS_TRIGGER_SECRET: "placeholder", MAIL_API_KEY: "placeholder", MAIL_FROM: "a@example.test", MAIL_API_URL: "https://mail.test/" };
  const mail = [];
  let handler;
  new Function("Deno", "createClient", "fetch", "setTimeout", "console", ...names, js)(
    { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } }, () => db,
    async (_url, init) => { mail.push(JSON.parse(init.body).to[0].split("@")[0]); return new Response('{"id":"m"}'); },
    (fn) => setImmediate(fn), { ...console, error() {}, log() {} }, ...names.map((n) => shared[n]));
  const r = await handler(new Request("https://fn.test/", { method: "POST", headers: { "x-fenceflow-trigger": "placeholder" } }));
  return { mail, log: t.follow_up_log.map((l) => l.job_sync_id), body: await r.json() };
}

const MIX = () => [job("good"), job("ranout", { quote_last_sent_at: ago(40) }), job("signed", { signed_at: ago(30) }),
  job("unseen", { quote_viewed_at: null, quote_last_sent_at: ago(40) }), job("built", { status: "COMPLETED" }),
  // The deposit on an approved job is a debt, however long ago it was sent.
  job("owes", { status: "ACCEPTED", quote_approved_at: ago(9), quote_last_sent_at: ago(40) }), job("changed", { status: "ACCEPTED", signed_at: ago(30), reapproval_required_at: ago(4), quote_last_sent_at: ago(40) })];

test("the sender writes only to people whose quote is still open, and claims nothing for the rest", async () => {
  const r = await send(MIX());
  assert.deepEqual(r.mail, ["good", "owes", "changed"]);
  assert.deepEqual(r.log, ["good", "owes", "changed"],"sent again later, the others can still be written to");
});

test("before r83 no quote has run out; a read that fails for any other reason sends nothing", async () => {
  assert.deepEqual((await send(MIX(), { missing: true })).mail, ["good", "ranout", "unseen", "owes", "changed"]);
  const r = await send(MIX(), { broken: true });
  assert.deepEqual([r.mail, r.log], [[], []]);
  assert.equal(r.body.results[0].skipped, "could not read this company's jobs");
});

test("the office finds the same quotes run out, none when it cannot tell, and leaves them off its list", async () => {
  const page = read("website/dashboard.html");
  const fn = (name) => { const at = page.indexOf(`function ${name}(`); return page.slice(at, page.indexOf("\n}", at) + 2); };
  const find = async (answer) => {
    const jobs = MIX(), asked = [], els = {};
    const q = new Proxy({}, { get: (_t, m) => (...a) => { asked.push([m, ...a]); return q; } });
    const scope = { jobs, db: { from: () => q }, pagedRows: async (build) => { build(); return answer(jobs); }, console: { warn() {} },
      $: (id) => (els[id] ??= { style: {}, options: { length: 1 }, innerHTML: "" }), cancelAsks: [], followUpSettings: SETTINGS,
      followUpSettingsReadFailed: false, followUpLog: [], FOLLOW_UP_DEFAULT_SETTINGS: SETTINGS, FOLLOW_UP_KIND_DEFS: [], canEdit: () => true,
      untoldDrawingChanges: () => null, owedOnFinishedJobs: () => null, esc: String, tr: (k) => k, setT() {}, jobBySync: (id) => ({ customer_name: `<${id}>` }), fuKindLabel: (k) => k, dateLocale: () => "en-US",
      dueFollowUp: office.dueFollowUp, previewDueFollowUps: office.previewDueFollowUps, countSentToday: office.countSentToday,
      installReminderKeys: office.installReminderKeys };
    const out = await new Function(...Object.keys(scope), `let runOutQuotes = new Set(["left from before"]), quoteLastDays = new Map();
      ${fn("quoteExpiryOf")}\nasync ${fn("loadRunOutQuotes")}\n${fn("renderFollowUps")}
      return loadRunOutQuotes().then(() => { renderFollowUps(); return [...runOutQuotes]; });`)(...Object.values(scope));
    return { out, asked, listed: [...els.fuPreviewRows.innerHTML.matchAll(/<(\w+)><\/td>/g)].map((m) => m[1]) };
  };
  const { out, asked, listed } = await find((jobs) => ({ data: jobs, error: null }));
  assert.deepEqual(out, ["ranout", "unseen"]);
  assert.deepEqual(listed, (await send(MIX())).mail, "the list names exactly the people the sender writes to");
  assert.ok(asked.some(([m, cols]) => m === "select" && /quote_last_sent_at/.test(cols)));
  assert.deepEqual((await find(() => ({ data: [], error: { code: "42703", message: "no column" } }))).out, []);
  assert.deepEqual((await find(() => { throw new Error("offline"); })).out, []);
  assert.match(page, /await loadRunOutQuotes\(\);\s*renderFollowUps\(\);/, "found before the list is drawn");
});
