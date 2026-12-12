// The senders nobody watches, and one failed database call.
//
// The database client returns an error instead of throwing, and these ignored it:
//  - attention-sweep claimed an alert, then failed to send it: never sent again.
//    Unread quiet hours buzzed phones at night, unread mutes told the muted.
//  - send-follow-ups crashed on the first sandbox company (`FN` was never
//    defined there), so no company after it was followed up.
//  - mail-send ended a scheduled email for good on one failed read, and left it
//    "sending now" for ever when the run died.
//  - admin-special wrote over a company's notes it could not read.
//  - the setup wizard said the standard build was saved when half of it was not.
//
// The real code runs here on fakes. No network, no keys, no mail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import * as followUp from "../supabase/functions/_shared/follow-up-logic.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as fcm from "../supabase/functions/_shared/fcm-result.ts";
import * as sandbox from "../supabase/functions/_shared/sandbox.ts";
import * as customerReply from "../supabase/functions/_shared/mail/customer-reply.ts";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const ago = (days) => new Date(Date.now() - days * 86400_000).toISOString();
const CO = "c0000000-0000-4000-8000-000000000001", CO2 = "c0000000-0000-4000-8000-000000000002";

/** Tables in memory. `fail(table, op, row)` true makes that call answer an error. */
function fakeDb(t, { rpc = {}, fail = () => false } = {}) {
  class Query {
    constructor(n) { this.n = n; this.f = []; this.op = "select"; }
    select() { return this; }
    eq(k, v) { this.f.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.f.push((r) => (r[k] ?? null) === v); return this; }
    in(k, vs) { this.f.push((r) => vs.includes(r[k])); return this; }
    not(k, op, v) { this.f.push((r) => (op === "is" ? (r[k] ?? null) !== v : String(r[k] ?? "") !== String(v))); return this; }
    lte(k, v) { this.f.push((r) => r[k] != null && r[k] <= v); return this; }
    insert(p) { this.op = "insert"; this.p = p; return this; }
    update(p) { this.op = "update"; this.p = p; return this; }
    delete() { this.op = "delete"; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      if (fail(this.n, this.op, this.p)) return { data: null, count: null, error: { code: "57014", message: "planted failure" } };
      const rows = (t[this.n] ??= []);
      if (this.op === "insert") {
        if (this.n === "attention_findings" && rows.some((r) => r.fp === this.p.fp && r.company_id === this.p.company_id)) {
          return { data: null, error: { code: "23505", message: "duplicate" } };
        }
        const row = { id: randomUUID(), ...this.p };
        rows.push(row);
        return { data: { ...row }, error: null };
      }
      const hit = rows.filter((r) => this.f.every((f) => f(r)));
      if (this.op === "update") hit.forEach((r) => Object.assign(r, this.p));
      if (this.op === "delete") t[this.n] = rows.filter((r) => !hit.includes(r));
      const out = hit.map((r) => ({ ...r }));
      return { data: this.one ? out[0] ?? null : out, count: out.length, error: null };
    }
  }
  for (const m of ["gte", "order", "range", "limit"]) Query.prototype[m] = function () { return this; };
  return {
    from: (n) => new Query(n),
    rpc: async (name, args) => (rpc[name] ? rpc[name](args) : { data: true, error: null }),
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
  };
}

/** One edge function's own source, on fakes. */
function load(fn, { db, env, fetchImpl }) {
  const shared = { ...followUp, ...jobPush, ...fcm, ...sandbox, ...customerReply }, names = [];
  const js = stripTypeScriptTypes(read(`supabase/functions/${fn}/index.ts`))
    .replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
      if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter((n) => n in shared));
      return "";
    }).replace(/^export /gm, "");
  let handler;
  new Function("Deno", "createClient", "fetch", "console", ...names, js)(
    { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } }, () => db, fetchImpl,
    { ...console, log() {}, error() {} }, ...names.map((n) => shared[n]));
  return async (body = {}) => {
    const r = await handler(new Request("https://fn.test/", { method: "POST", body: JSON.stringify(body),
      headers: { "x-fenceflow-trigger": "placeholder", Authorization: "Bearer placeholder" } }));
    return { status: r.status, body: await r.json() };
  };
}

// ---------------------------------------------------------- attention-sweep --

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const NEVER_QUIET = { quiet_hours_start: 0, quiet_hours_end: 0, timezone: "America/New_York" };

/** Two companies with one new alert each. `push(token)` is what FCM answers. */
function alerts({ fail, push = () => new Response("{}"), signIn = () => new Response('{"access_token":"x"}'), phones } = {}) {
  const t = {
    attention_findings: [],
    attention_sweep_settings: [CO, CO2].map((company_id) => ({ company_id, ...NEVER_QUIET })),
    profiles: [CO, CO2].map((company_id) => ({ id: "owner-" + company_id, company_id, role: "OWNER", permission_overrides: "" })),
    notification_prefs: [],
    device_tokens: phones ?? [CO, CO2].map((company_id) => ({ token: "tok-" + company_id, user_id: "owner-" + company_id, company_id })),
  };
  const state = { fail, push, signIn }, pushed = [];
  const db = fakeDb(t, { fail: (...a) => state.fail?.(...a) ?? false, rpc: {
    attention_sweep_candidates: async () => ({ error: null, data: [CO, CO2].map((company_id) => ({
      company_id, job_sync_id: "job-" + company_id, detector: "chargeback", severity: "critical", message: "Chargeback", fp: "fp1" })) }),
  } });
  const run = load("attention-sweep", { db,
    env: { NOTIFY_TRIGGER_SECRET: "placeholder", FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ client_email: "a@example.test", private_key: privateKey, project_id: "p" }) },
    fetchImpl: async (url, init) => {
      if (url.includes("oauth2")) return state.signIn();
      const token = JSON.parse(init.body).message.token;
      pushed.push(token);
      return state.push(token);
    } });
  return { t, state, pushed, run };
}
const BOTH = ["tok-" + CO, "tok-" + CO2];

test("control: an alert is pushed once, and stamped", async () => {
  const w = alerts();
  assert.equal((await w.run()).status, 200);
  assert.deepEqual(w.pushed, BOTH);
  assert.ok(w.t.attention_findings.every((f) => f.notified_at));
  assert.equal((await w.run()).status, 200);
  assert.equal(w.pushed.length, 2, "and not again an hour later");
});

test("whatever fails before a push, nobody is told by mistake and the next run tells everybody", async () => {
  const bad = {
    "quiet hours": { fail: (n) => n === "attention_sweep_settings" },
    "who to tell": { fail: (n, op) => n === "profiles" && op === "select" },
    "what is muted": { fail: (n) => n === "notification_prefs" },
    "whose phone": { fail: (n) => n === "device_tokens" },
    "recording it": { fail: (n, op) => n === "attention_findings" && op === "insert" },
    "Google's sign-in": { signIn: () => new Response("no", { status: 503 }) },
    "the push itself": { push: () => new Response("down", { status: 503 }) },
    "no answer at all": { push: () => { throw new Error("timeout"); } },
  };
  for (const [what, over] of Object.entries(bad)) {
    const w = alerts(over);
    const r = await w.run();
    assert.ok(r.status >= 500 && r.body.error, `${what}: the scheduler must hear of it, got ${r.status}`);
    assert.equal(w.t.attention_findings.length, 0, `${what}: a claim left behind is an alert nobody gets`);
    if (!over.push) assert.deepEqual(w.pushed, [], what);
    w.pushed.length = 0;
    Object.assign(w.state, { fail: null, push: () => new Response("{}"), signIn: () => new Response('{"access_token":"x"}') });
    assert.equal((await w.run()).status, 200, what);
    assert.deepEqual(w.pushed, BOTH, `${what}: the next run tells both`);
  }
});

test("one phone that gets no answer does not silence the company after it, and one that got it is not told twice", async () => {
  const w = alerts({ push: (tok) => { if (tok === BOTH[0]) throw new Error("timeout"); return new Response("{}"); } });
  await w.run();
  assert.deepEqual(w.pushed, BOTH);
  assert.deepEqual(w.t.attention_findings.map((f) => f.company_id), [CO2], "only the one nobody got is given back");
  w.state.push = () => new Response("{}");
  await w.run();
  assert.deepEqual(w.pushed, [...BOTH, BOTH[0]]);
});

test("a silent push service is given up on, and a refused message is not repeated for ever", async () => {
  const phones = Array.from({ length: 30 }, (_, i) => ({ token: "t" + i, user_id: "owner-" + CO, company_id: CO }));
  const down = alerts({ phones, push: () => { throw new Error("timeout"); } });
  await down.run();
  assert.ok(down.pushed.length < 8, `thirty waits would outlast the function, it made ${down.pushed.length}`);
  assert.deepEqual(down.t.attention_findings.map((f) => f.company_id), [CO2], "CO2 has no phone to tell");

  const refused = alerts({ push: () => new Response("INVALID_ARGUMENT", { status: 400 }) });
  assert.equal((await refused.run()).status, 200);
  assert.ok(refused.t.attention_findings.every((f) => !f.notified_at), "tried is not notified");
  await refused.run();
  assert.equal(refused.pushed.length, 2);
});

test("a claim that cannot be given back is said out loud", async () => {
  const w = alerts({ fail: (n, op) => n === "notification_prefs" || (n === "attention_findings" && op === "delete") });
  assert.match((await w.run()).body.error, /nobody will be told/);
});

// ---------------------------------------------------------- send-follow-ups --

function followUps({ fail, first = {}, mailStatus = 200 } = {}) {
  const settings = (company_id) => ({ ...followUp.DEFAULT_SETTINGS, company_id, enabled: true, approved_no_deposit_enabled: true,
    quiet_hours_start: 0, quiet_hours_end: 0 });
  const job = (id, company_id) => ({ id, sync_id: id, company_id, status: "ACCEPTED", customer_name: "Pat", email: `${id}@example.test`,
    created_at: ago(9), first_contact_at: ago(9), quote_sent_at: ago(8), quote_viewed_at: ago(7), quote_approved_at: ago(6),
    deposit_amount: 500, amount_paid: 0, is_test_fixture: false, quote_token: id });
  const company = (id) => ({ id, name: "Test Fence Co", email: "office@example.test", logo_path: null, is_sandbox: false });
  const t = { follow_up_settings: [settings(CO), settings(CO2)], follow_up_log: [], jobs: [job("a", CO), job("b", CO2)],
    job_cancel_requests: [], companies: [{ ...company(CO), ...first }, company(CO2)] };
  const mail = [];
  const run = load("send-follow-ups", { db: fakeDb(t, { fail }),
    env: { FOLLOWUPS_TRIGGER_SECRET: "placeholder", MAIL_API_KEY: "placeholder", MAIL_FROM: "a@example.test", MAIL_API_URL: "https://mail.test/" },
    fetchImpl: async (_u, init) => { if (mailStatus === 200) mail.push(JSON.parse(init.body).to[0]); return new Response('{"id":"m"}', { status: mailStatus }); } });
  return { t, mail, run };
}

test("a sandbox company is passed over, and the companies after it are still followed up", async () => {
  const w = followUps({ first: { is_sandbox: true } });
  const r = await w.run();
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(w.mail, ["b@example.test"]);
});

test("a company that cannot be read is not written to: it may be a sandbox", async () => {
  const w = followUps({ first: { is_sandbox: true }, fail: (n) => n === "companies" });
  await w.run();
  assert.deepEqual([w.mail.length, w.t.follow_up_log.length], [0, 0]);
});

test("a letter that cannot be recorded is not sent, and the run is not green", async () => {
  const w = followUps({ fail: (n, op) => n === "follow_up_log" && op === "insert" });
  const r = await w.run();
  assert.equal(r.status, 502);
  assert.match(r.body.error, /could not be recorded/);
  assert.equal(w.mail.length, 0);
});

test("a refused letter is put back; when it can't be, the run says it will not be retried", async () => {
  const ok = followUps({ mailStatus: 401 });
  assert.match((await ok.run()).body.error, /retried next run/);
  assert.equal(ok.t.follow_up_log.length, 0);
  let tries = 0;
  const once = followUps({ mailStatus: 401, fail: (n, op) => n === "follow_up_log" && op === "delete" && ++tries === 1 });
  assert.match((await once.run()).body.error, /retried next run/, "one bad moment is tried again");
  const never = followUps({ mailStatus: 401, fail: (n, op) => n === "follow_up_log" && op === "delete" });
  assert.match((await never.run()).body.error, /NOT be retried/);
});

test("no edge function prints a name it never defines, as `FN` was", () => {
  const onlyPrinted = (src) => {
    const code = src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|\s)\/\/.*$/gm, " ");
    const elsewhere = code.replace(/\$\{[\w$]+\}/g, " ");
    return [...new Set([...code.matchAll(/\$\{([A-Za-z_$][\w$]*)\}/g)].map((m) => m[1]))]
      .filter((n) => !new RegExp(`(?<![\\w$])${n.replaceAll("$", "\\$")}(?![\\w$])`).test(elsewhere));
  };
  assert.deepEqual(onlyPrinted("console.log(`${FN}: ${id}`, id);"), ["FN"], "the check sees the fault it is for");
  const root = new URL("../supabase/functions/", import.meta.url);
  const files = readdirSync(root, { recursive: true }).filter((f) => f.endsWith(".ts"));
  assert.ok(files.length > 30, `only ${files.length} files found`);
  for (const f of files) assert.deepEqual(onlyPrinted(readFileSync(new URL(f.replaceAll("\\", "/"), root), "utf8")), [], f);
});

// ------------------------------------------------- mail-send's scheduled door --

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("https://esm.sh/@supabase/supabase-js")) {
      return { url: "data:text/javascript," + encodeURIComponent("export const createClient = () => globalThis.__a527db;"), shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const ENV = { SUPABASE_URL: "https://project.example.supabase.co", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service",
  MAIL_SCHEDULED_TRIGGER_SECRET: "placeholder", MAIL_API_KEY: "placeholder-key", MAIL_FROM: "noreply@send.example.com" };
globalThis.Deno = { env: { get: (k) => ENV[k] } };
const { handleRequest, UNCONFIRMED_NOTE } = await import("../supabase/functions/mail-send/index.ts");

const AUTHOR = randomUUID(), JOB = randomUUID(), MIN = 60_000;

/** One due quote. `sweep(minutes)` runs the sweep that long after it was due. */
function scheduled({ draft = {}, job = {}, messages = [] } = {}) {
  const due = Date.parse("2026-09-21T18:00:00.000Z");
  const t = {
    mail_drafts: [{ id: randomUUID(), company_id: CO, author_id: AUTHOR, account_id: null, kind: "new", to_text: "jane@example.org",
      subject: "Your fence", body: "Hello Jane", job_sync_id: JOB, quote_send_for: JOB, client_send_id: randomUUID(),
      send_at: new Date(due).toISOString(), send_state: null, send_error: null, send_attempted_at: null,
      updated_at: new Date(due - 864e5).toISOString(), ...draft }],
    jobs: [{ id: "j", sync_id: JOB, company_id: CO, status: "DRAFT", quote_sent_at: null, cancelled_at: null, deleted_at: null, ...job }],
    profiles: [{ id: AUTHOR, company_id: CO, role: "OWNER" }],
    companies: [{ id: CO, name: "Test Fence Co", email: "office@example.test", logo_path: null, is_sandbox: false }],
    mail_messages: messages.map((m) => ({ company_id: CO, ...m })), job_cancel_requests: [],
  };
  const w = { t, posted: 0, fail: null, draft: () => t.mail_drafts[0], job: () => t.jobs[0] };
  w.sweep = async (minutes = 0) => {
    globalThis.__a527db = fakeDb(t, { fail: (...a) => w.fail?.(...a) ?? false, rpc: {
      company_allowed: async () => (w.fail?.("company_allowed", "rpc") ? { data: null, error: { message: "planted" } } : { data: true, error: null }),
      mail_fenceflow_account: async () => ({ data: CO2, error: null }),
      note_mail_event: async () => ({ data: 1, error: null }), mail_event_count: async () => ({ data: 1, error: null }),
      mail_ingest: async ({ p_rows: [row] }) => {
        const made = { ...row, id: randomUUID(), thread_id: randomUUID(), company_id: CO };
        t.mail_messages.push(made);
        return { data: [{ message_id: made.id, thread_id: made.thread_id, inserted: true }], error: null };
      } } });
    const loud = console.error;
    console.error = () => {};
    try {
      const res = await handleRequest(new Request("https://fn.test/", { method: "POST", headers: { "x-fenceflow-trigger": "placeholder" }, body: "{}" }), {
        connect: async () => { throw new Error("nothing may be dialed"); }, resolver: null,
        fetch: async () => { w.posted++; return new Response(JSON.stringify({ id: randomUUID() })); },
        now: () => due + minutes * MIN, sleep: async () => {}, env: (k) => ENV[k], uuid: () => randomUUID(), background: () => null });
      return { status: res.status, body: await res.json() };
    } finally { console.error = loud; }
  };
  return w;
}

test("control: a due quote goes once, the job is stamped and the draft is done", async () => {
  const w = scheduled();
  assert.equal((await w.sweep()).body.sent, 1);
  await w.sweep(5);
  await w.sweep(60);
  assert.deepEqual([w.posted, w.draft().send_state, w.job().status], [1, "sent", "SENT"]);
});

test("one failed read puts a scheduled email back, and the next sweep sends it", async () => {
  for (const table of ["profiles", "company_allowed", "companies", "jobs", "job_cancel_requests", "mail_messages"]) {
    const w = scheduled();
    w.fail = (n, op) => n === table && op !== "update";
    const r = await w.sweep();
    assert.deepEqual([r.status, r.body.put_back, w.posted, w.draft().send_state], [200, 1, 0, null], table);
    w.fail = null;
    await w.sweep(5);
    assert.deepEqual([w.posted, w.draft().send_state], [1, "sent"], table);
  }
});

test("a database that stays broken stops the retries, and the draft says why", async () => {
  const w = scheduled();
  w.fail = (n) => n === "profiles";
  await w.sweep();
  await w.sweep(4 * 60);
  assert.deepEqual([w.posted, w.draft().send_state], [0, "failed"]);
  assert.ok(w.draft().send_error);
});

test("a claim the database refused is reported, not counted as another run's", async () => {
  const w = scheduled();
  w.fail = (n, op, p) => n === "mail_drafts" && op === "update" && p.send_state === "sending";
  const r = await w.sweep();
  assert.deepEqual([r.status, r.body.error_code, r.body.claimed_by_another, w.posted], [500, "server_error", 0, 0]);
});

const dead = (over = {}) => ({ send_state: "sending", send_attempted_at: new Date(Date.parse("2026-09-21T18:00:00.000Z")).toISOString(), ...over });

test("a sweep that died before sending: the email still goes, once, and never hours late", async () => {
  const w = scheduled({ draft: dead() });
  await w.sweep(5);
  assert.deepEqual([w.posted, w.draft().send_state], [0, "sending"], "the other run may still be at work");
  await w.sweep(20);
  assert.deepEqual([w.posted, w.draft().send_state], [1, "sent"]);

  const late = scheduled({ draft: dead() });
  await late.sweep(5 * 60);
  assert.deepEqual([late.posted, late.draft().send_state], [0, "failed"]);
  assert.match(late.draft().send_error, /too late/);

  const first = scheduled();
  await first.sweep(5 * 60);
  assert.equal(first.posted, 1, "a letter no sweep has tried yet goes whenever sweeping starts, as before");
});

test("a sweep that died after sending: nothing goes twice, and the draft tells the truth", async () => {
  const id = randomUUID();
  const sent = scheduled({ draft: dead({ client_send_id: id }), messages: [{ client_send_id: id, send_state: "sent" }],
    job: { cancelled_at: new Date(Date.parse("2026-09-21T18:05:00.000Z")).toISOString() } });
  await sent.sweep(300);
  assert.deepEqual([sent.posted, sent.draft().send_state], [0, "sent"], "cancelled since, but the customer has the email");
  assert.ok(sent.job().quote_sent_at);

  const maybe = scheduled({ draft: dead({ client_send_id: id }), messages: [{ client_send_id: id, send_state: "sending" }] });
  await maybe.sweep(20);
  assert.deepEqual([maybe.posted, maybe.draft().send_state, maybe.draft().send_error], [0, "failed", UNCONFIRMED_NOTE]);

  const unread = scheduled({ draft: dead({ client_send_id: id }), messages: [{ client_send_id: id, send_state: "sent" }] });
  unread.fail = (n) => n === "mail_messages";
  await unread.sweep(20);
  assert.deepEqual([unread.posted, unread.draft().send_state], [0, "sending"], "unknown is not failed: he would send it again");
});

test("an email that went but could not be written down is finished later, not sent again", async () => {
  for (const bad of [(n, op) => n === "jobs" && op === "update", (n, op, p) => n === "mail_drafts" && p?.send_state === "sent"]) {
    const w = scheduled();
    w.fail = bad;
    assert.equal((await w.sweep()).body.unfinished, 1);
    assert.equal(w.draft().send_state, "sending");
    w.fail = null;
    await w.sweep(20);
    assert.deepEqual([w.posted, w.draft().send_state, w.job().status], [1, "sent", "SENT"]);
    assert.ok(w.job().quote_sent_at);
  }
});

// ------------------------------------------------------------ admin-special --

function special({ fail, stripeDown = false } = {}) {
  const t = { companies: [{ id: CO, name: "Test Fence Co", stripe_subscription_id: "sub_placeholder", admin_notes: "Owner company." }] };
  const run = load("admin-special", { db: fakeDb(t, { fail }),
    env: { SUPABASE_URL: "https://x.test", SUPABASE_SERVICE_ROLE_KEY: "placeholder", STRIPE_SECRET_KEY: "sk_test_placeholder" },
    fetchImpl: async (url) => {
      if (stripeDown) throw new Error("connection reset");
      return new Response(JSON.stringify(url.includes("/coupons") ? { id: "c" }
        : { items: { data: [{ quantity: 1, price: { unit_amount: 19900, recurring: { interval: "month" } } }] } }));
    } });
  return { t, run: () => run({ company_id: CO, special_price: 50, months: 1 }) };
}

test("notes that cannot be read are not written over, and the console is told", async () => {
  const good = special();
  assert.equal((await good.run()).body.noted, true);
  assert.match(good.t.companies[0].admin_notes, /^Owner company\.\n.*special \$50\.00/);
  let reads = 0;
  for (const fail of [(n, op) => op === "select" && ++reads === 2, (n, op) => op === "update"]) {
    const w = special({ fail });
    const r = await w.run();
    assert.deepEqual([r.status, r.body.state, r.body.noted], [200, "applied", false], "the discount itself is real");
    assert.equal(w.t.companies[0].admin_notes, "Owner company.");
  }
});

test("no answer from Stripe is an answer the console can show", async () => {
  const r = await special({ stripeDown: true }).run();
  assert.equal(r.status, 502);
  assert.match(r.body.message, /Stripe did not answer/);
});

// ---------------------------------------------------------------- the pages --

/** One named function out of a page, by its closing brace at the margin. */
const grab = (src, head) => { const at = src.indexOf(head); assert.ok(at > 0, head); return src.slice(at, src.indexOf("\n}", at) + 2); };
const tr = (k, ...a) => [k, ...a].join("|");

test("the admin page says what the function said, in place of the client's own line", async () => {
  const page = read("website/admin.html");
  const src = grab(page, "async function refusalSaid(") + grab(page, "async function openSpecial(");
  const press = async (answer) => {
    const said = [];
    const scope = { clients: [{ id: CO, name: "Test Fence Co" }], ask: async () => ({ sp_price: "50", sp_months: "1" }), tr,
      money: String, msg: (_el, text, kind) => said.push([text, kind]), loadAll() {}, db: { functions: { invoke: async () => answer } } };
    await new Function(...Object.keys(scope), src + "\nreturn openSpecial;")(...Object.values(scope))(CO);
    return said[0];
  };
  const refused = (body) => ({ data: null, error: { message: "Edge Function returned a non-2xx status code", context: new Response(body, { status: 409 }) } });
  assert.deepEqual(await press(refused('{"message":"They pay $40.00 a month now."}')), ["They pay $40.00 a month now.", "err"]);
  assert.deepEqual(await press(refused("<html>")), ["specialFailed", "err"]);
  assert.deepEqual(await press({ data: null, error: { message: "Failed", context: new TypeError("x") } }), ["specialFailed", "err"]);
  const done = { now: 50, months: 1, reverts_to: 199 };
  assert.equal((await press({ data: done, error: null }))[1], "ok", "a server from before this says nothing about the note");
  const [text, kind] = await press({ data: { ...done, noted: false }, error: null });
  assert.equal(kind, "info");
  assert.match(text, /specialNoNote/);
  assert.equal(page.match(/specialNoNote:/g).length, 3, "en, es and fr");
  assert.match(grab(page, "async function sendClientEmail("), /error \? await refusalSaid\(error\)/);
});

test("the setup wizard does not move on when the standard build was only half saved, and a second press adds no copy", async () => {
  const src = grab(read("website/dashboard.html"), "async function swSaveBuild(");
  const templates = [{ sync_id: "shipped", is_shipped: true, fence_type: "WOOD", name: "Wood" }];
  const said = [], calls = [];
  let broken = true;
  const scope = { sw: { templateSyncId: "shipped", spec: { fence_type: "WOOD" } }, buildTemplates: templates, swSyncSpecFromDom() {}, tr,
    wizFenceTypeLabel: String, msg: (_el, text) => said.push(text),
    reloadTemplates: async () => { if (templates.length < 2) templates.push({ sync_id: "mine", is_shipped: false, fence_type: "WOOD", name: "Wood, mine" }); },
    db: { rpc: async (name, args) => {
      calls.push([name, args.p?.sync_id]);
      return name === "save_build_template" ? { data: "mine", error: null } : { error: broken ? { message: "down" } : null };
    } } };
  const save = new Function(...Object.keys(scope), src + "\nreturn swSaveBuild;")(...Object.values(scope));
  assert.equal(await save(), false);
  assert.deepEqual(said, ["swStdBuildSaveFailed|down"]);
  broken = false;
  assert.equal(await save(), true);
  assert.deepEqual(calls.filter(([n]) => n === "save_build_template").map(([, id]) => id), [undefined, "mine"], "the second press edits the first one's row");
});
