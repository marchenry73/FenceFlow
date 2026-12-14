// "Send later" from the company's own mailbox.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a530-send-later-from-your-own-mailbox.test.mjs
//
// THE GAP. A company with a connected mailbox has it as the default From, and
// Send later refused it: the sweep that sends scheduled letters only knew how
// to send as FenceFlowApp. Now it sends from the mailbox in the row, and these
// hold what must stay true about that: never another company's mailbox, never
// another address in its place, never twice.
//
// The real mail-send runs through its scheduled door against an in-memory
// database and a pretend SMTP server. No network, no real password.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { randomUUID } from "node:crypto";
import { MailError } from "../supabase/functions/_shared/mail/errors.ts";
import { StreamTransport } from "../supabase/functions/_shared/mail/tls-transport.ts";
import { load } from "./a27-pricelist-lib.mjs";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("https://esm.sh/@supabase/supabase-js")) {
      return { url: "data:text/javascript," + encodeURIComponent("export const createClient = () => globalThis.__a530db;"), shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const PASSWORD = "made-up-app-password";
const ENV = { SUPABASE_URL: "https://project.example.supabase.co", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service",
  MAIL_SCHEDULED_TRIGGER_SECRET: "placeholder", MAIL_API_KEY: "placeholder-key", MAIL_FROM: "noreply@send.example.com" };
globalThis.Deno = { env: { get: (k) => ENV[k] } };
const { handleRequest, SCHEDULED_RUN_MS, UNCONFIRMED_NOTE } = await import("../supabase/functions/mail-send/index.ts");

const CO = randomUUID(), OTHER = randomUUID(), AUTHOR = randomUUID(), JOB = randomUUID(), BOX = randomUUID();
const DUE = Date.parse("2026-09-21T18:00:00.000Z"), MIN = 60_000;

/** An SMTP server that takes one message a connection. */
class Smtp {
  constructor(w) { this.w = w; this.out = [Buffer.from("220 ready\r\n")]; this.wait = []; this.buf = ""; this.rcpts = []; }
  say(s) { this.out.push(Buffer.from(s + "\r\n")); this.wait.splice(0).forEach((r) => r()); }
  async read(p) {
    while (!this.out.length) { if (this.closed) return null; await new Promise((r) => this.wait.push(r)); }
    const c = this.out.shift(), n = Math.min(p.length, c.length);
    p.set(c.subarray(0, n));
    if (n < c.length) this.out.unshift(c.subarray(n));
    return n;
  }
  async write(p) {
    this.buf += Buffer.from(p).toString("latin1");
    for (;;) {
      const end = this.buf.indexOf(this.data ? "\r\n.\r\n" : "\r\n");
      if (end < 0) return p.length;
      const line = this.buf.slice(0, end);
      this.buf = this.buf.slice(end + (this.data ? 5 : 2));
      if (this.data) {
        this.data = false;
        this.w.mailed.push({ from: this.from, to: this.rcpts, text: line });
        if (this.w.drop) this.close();
        else this.say("250 queued");
      } else if (/^EHLO/i.test(line)) this.say("250-smtp.example.com\r\n250-AUTH PLAIN\r\n250 SIZE 35882577");
      else if (/^AUTH/i.test(line)) { this.w.signIns++; this.say(this.w.badPassword ? "535 5.7.8 no" : "235 ok"); }
      else if (/^MAIL/i.test(line)) { this.from = /<(.*?)>/.exec(line)[1]; this.say("250 ok"); }
      else if (/^RCPT/i.test(line)) { this.rcpts.push(/<(.*?)>/.exec(line)[1]); this.say("250 ok"); }
      else if (/^DATA/i.test(line)) { this.data = true; this.say("354 go"); }
      else this.say("250 ok");
    }
  }
  close() { this.closed = true; this.wait.splice(0).forEach((r) => r()); }
  async handshake() {}
}

/** Letters due now, one per entry of `drafts`. `sweep(minutes)` sweeps that long after. */
function world({ drafts = [{}], box = {}, author = {}, job = {} } = {}) {
  const t = {
    mail_drafts: drafts.map((d) => ({ id: randomUUID(), company_id: CO, author_id: AUTHOR, account_id: BOX, kind: "new",
      to_text: "jane@example.org", cc_text: "", bcc_text: "quiet@example.org", subject: "Your fence", body: "Hello Jane", job_sync_id: JOB,
      quote_send_for: null, client_send_id: randomUUID(), send_at: new Date(DUE).toISOString(), send_state: null, send_error: null,
      send_attempted_at: null, updated_at: new Date(DUE - 864e5).toISOString(), ...d })),
    mail_accounts: [{ id: BOX, company_id: CO, kind: "imap", provider: "gmail", email_address: "office@acme.example.com", display_name: null,
      signature: null, username: "office@acme.example.com", imap_host: "imap.gmail.com", smtp_host: "smtp.gmail.com", imap_port: 993,
      smtp_port: 465, sent_folder: "Sent", smtp_saves_sent: true, status: "connected", ...box }],
    jobs: [{ id: "j", sync_id: JOB, company_id: CO, status: "DRAFT", quote_sent_at: null, cancelled_at: null, deleted_at: null, ...job }],
    profiles: [{ id: AUTHOR, company_id: CO, role: "OWNER", ...author }],
    companies: [{ id: CO, name: "Acme Fence", email: "office@acme.example.com", logo_path: null, is_sandbox: false }],
    mail_messages: [], job_cancel_requests: [], company_settings: [],
  };
  const w = { t, mailed: [], posted: 0, signIns: 0, clock: 0, fail: null, resolver: null, after: 0, busy: false, overlaps: 0,
    draft: (i = 0) => t.mail_drafts[i], state: (i = 0) => [t.mail_drafts[i].send_state, w.mailed.length, w.posted] };
  const query = (n) => {
    const f = []; let patch = null, one = false, max = Infinity;
    const run = () => {
      if (w.fail?.(n, patch)) return { data: null, error: { code: "57014", message: "planted" } };
      const hit = t[n].filter((r) => f.every((x) => x(r))).slice(0, max);
      if (patch) hit.forEach((r) => Object.assign(r, patch));
      const out = hit.map((r) => ({ ...r }));
      return { data: one ? out[0] ?? null : out, error: null };
    };
    const q = { select: () => q, order: () => q, limit: (m) => { max = m; return q; }, update: (p) => { patch = p; return q; },
      eq: (k, v) => { f.push((r) => r[k] === v); return q; }, neq: (k, v) => { f.push((r) => r[k] !== v); return q; },
      is: (k, v) => { f.push((r) => (r[k] ?? null) === v); return q; }, not: (k, _o, v) => { f.push((r) => (r[k] ?? null) !== v); return q; },
      lte: (k, v) => { f.push((r) => r[k] != null && r[k] <= v); return q; },
      maybeSingle: async () => { one = true; return run(); }, then: (a, b) => Promise.resolve().then(run).then(a, b) };
    return q;
  };
  w.sweep = async (minutes = 0) => {
    globalThis.__a530db = { from: query, storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
      rpc: async (name, args) => {
        if (name === "company_allowed") return { data: true, error: null };
        if (name === "mail_secret_get") return { data: args.p_account === BOX ? PASSWORD : null, error: null };
        if (name === "mail_fenceflow_account") return { data: randomUUID(), error: null };
        if (name !== "mail_ingest") return { data: 1, error: null };
        const row = { ...args.p_rows[0], id: randomUUID(), thread_id: randomUUID(), company_id: CO, account_id: args.p_account };
        t.mail_messages.push(row);
        return { data: [{ message_id: row.id, thread_id: row.thread_id, inserted: true }], error: null };
      } };
    const loud = console.error;
    console.error = () => {};
    try {
      const res = await handleRequest(new Request("https://fn.test/", { method: "POST", headers: { "x-fenceflow-trigger": "placeholder" }, body: "{}" }), {
        connect: async (o) => {
          if (o.port !== 465) { // the sign-in after a send: slow, then nobody there
            w.after++;
            w.busy = true;
            await new Promise((r) => setTimeout(r, 20));
            w.busy = false;
            throw new MailError("connect_failed");
          }
          if (w.busy) w.overlaps++;
          w.clock += w.slow ?? 0;
          return new StreamTransport(new Smtp(w), o.limits ?? {});
        },
        resolver: w.resolver, fetch: async () => { w.posted++; return new Response('{"id":"x"}'); },
        now: () => DUE + minutes * MIN + w.clock, sleep: async () => {}, env: (k) => ENV[k], uuid: () => randomUUID(),
        background: () => null });
      return await res.json();
    } finally { console.error = loud; }
  };
  return w;
}

test("a letter scheduled from a mailbox goes from that mailbox, once, and stamps its quote", async () => {
  const w = world({ drafts: [{ quote_send_for: JOB }] });
  assert.equal((await w.sweep()).sent, 1);
  await w.sweep(5);
  assert.deepEqual(w.state(), ["sent", 1, 0]);
  const [m] = w.mailed;
  assert.equal(m.from, "office@acme.example.com");
  assert.deepEqual(m.to, ["jane@example.org", "quiet@example.org"]);
  assert.ok(m.text.includes("Hello Jane") && !m.text.includes("quiet@example.org"), "the blind copy is not named in the letter");
  assert.deepEqual([w.t.mail_messages[0].account_id, w.t.mail_messages[0].sent_by, w.t.jobs[0].status], [BOX, AUTHOR, "SENT"]);
  assert.ok(w.t.jobs[0].quote_sent_at);
});

test("control: a letter with no mailbox still goes as FenceFlowApp", async () => {
  const w = world({ drafts: [{ account_id: null }] });
  await w.sweep();
  assert.deepEqual(w.state(), ["sent", 0, 1]);
});

test("another company's mailbox is never used, and neither is another address in its place", async () => {
  const cases = { "another company's": [{ box: { company_id: OTHER } }, /not found/], "gone": [{ drafts: [{ account_id: randomUUID() }] }, /not found/],
    "disconnected": [{ box: { status: "disconnected" } }, /disconnected/], "stopped password": [{ box: { status: "auth_failed" } }, /enter a new one/],
    "an author who moved": [{ author: { company_id: OTHER } }, /moved/], "an author now crew": [{ author: { role: "CREW" } }, /no longer send/],
    "a cancelled job": [{ job: { cancelled_at: new Date(DUE - MIN).toISOString() } }, /cancelled/],
    "a preset pointed elsewhere": [{ box: { smtp_host: "smtp.evil.example.com" } }, /not allowed/] };
  for (const [what, [over, why]] of Object.entries(cases)) {
    const w = world(over);
    await w.sweep();
    assert.deepEqual([...w.state(), w.signIns], ["failed", 0, 0, 0], what);
    assert.match(w.draft().send_error, why, what);
  }
});

test("a refused password is presented once, not once for every letter waiting", async () => {
  const w = world({ drafts: [{}, {}, {}] });
  w.badPassword = true;
  assert.equal((await w.sweep()).failed, 3);
  assert.deepEqual([w.signIns, w.t.mail_accounts[0].status, w.mailed.length], [1, "auth_failed", 0]);
  assert.ok(!JSON.stringify(w.t).includes(PASSWORD));
});

test("a line that drops after the letter left is 'check Sent', never a second copy", async () => {
  const w = world();
  w.drop = true;
  await w.sweep();
  await w.sweep(5);
  await w.sweep(30);
  assert.deepEqual([...w.state(), w.draft().send_error], ["failed", 1, 0, UNCONFIRMED_NOTE]);
});

test("a mailbox that cannot be read, or a server name that cannot be looked up, waits for the next sweep", async () => {
  const unread = world();
  unread.fail = (n, patch) => n === "mail_accounts" && !patch;
  assert.equal((await unread.sweep()).put_back, 1);
  assert.deepEqual(unread.state(), [null, 0, 0]);
  unread.fail = null;
  await unread.sweep(5);
  assert.deepEqual(unread.state(), ["sent", 1, 0]);

  const dns = world({ box: { provider: "custom", imap_host: "imap.acme-fence.com", smtp_host: "smtp.acme-fence.com" } });
  dns.resolver = async () => { throw new Error("no answer"); };
  assert.equal((await dns.sweep()).put_back, 1);
  dns.resolver = async (_h, type) => (type === "A" ? ["8.8.8.8"] : []);
  await dns.sweep(5);
  assert.deepEqual(dns.state(), ["sent", 1, 0]);
  const inside = world({ box: { provider: "custom", imap_host: "imap.acme-fence.com", smtp_host: "smtp.acme-fence.com" } });
  inside.resolver = async (_h, type) => (type === "A" ? ["10.1.2.3"] : []);
  await inside.sweep();
  assert.deepEqual(inside.state(), ["failed", 0, 0], "a name that now points inside is refused for good");
});

test("a slow mail server cannot run the sweep into the gateway's limit: the rest go next time", async () => {
  const w = world({ drafts: [{}, {}, {}, {}] });
  w.slow = SCHEDULED_RUN_MS / 2 + 1;
  const first = await w.sweep();
  assert.deepEqual([first.sent, first.left_for_next], [2, 2]);
  assert.deepEqual([w.draft(2).send_state, w.draft(3).send_state], [null, null], "not started, so not marked");
  w.slow = 0;
  await w.sweep(5);
  assert.equal(w.mailed.length, 4);
});

test("the step after one mailbox send ends before the next letter starts", async () => {
  const w = world({ drafts: [{}, {}], box: { provider: "custom", imap_host: "imap.acme-fence.com", smtp_host: "smtp.acme-fence.com", smtp_saves_sent: false } });
  w.resolver = async (_h, type) => (type === "A" ? ["8.8.8.8"] : []);
  await w.sweep();
  assert.deepEqual([w.mailed.length, w.after, w.overlaps], [2, 2, 0]);
});

// ---------------------------------------------------------------- the office

/** The composer on a letter from the mailbox, already waiting. */
function office({ draftId = null, armed = false } = {}) {
  const els = {}, writes = [];
  const value = { mc_to: "jane@example.org", mc_subject: "Your fence", mc_body: "Hello Jane", mc_from: BOX, mc_when: "2099-01-05T08:00" };
  const $ = (id) => (els[id] ??= { value: value[id] ?? "" });
  const q = { select: () => q, eq: () => q, is: () => q, update: (p) => { writes.push(p); return q; }, insert: (p) => { writes.push(p); return q; },
    maybeSingle: async () => ({ data: { id: "d1" }, error: null }), then: (a, b) => Promise.resolve({ data: [{ id: "d1" }], error: null }).then(a, b) };
  const timers = [];
  const p = load(["scheduleCompose", "saveComposeDraft", "composeSnapshot", "composeDirty", "composeFromPicked", "composeDraftTouched"], {
    $, db: { from: () => q }, tr: String, msg() {}, plainError: String, cleanLine: String, profile: { company_id: CO, id: AUTHOR },
    parseAddressList: (s) => ({ ok: s ? [s] : [], bad: [] }), dateLocale: () => "en-US", closeCompose() {}, loadMailThreads() {}, refreshFailedMail() {}, updateComposeReplies() {},
    setTimeout: (f) => timers.push(f), clearTimeout() {}, draftId, armed,
  }, `let mailDraftTimer = null;
      let mailCompose = { clientSendId: "x", files: [], done: false, busy: false, draftSaving: false, draftId, armed };`, { c: "() => mailCompose" });
  p.c().initial = p.composeSnapshot();
  return { p, $, writes, timers };
}

test("Send later takes the mailbox in the From box and writes it on the row", async () => {
  const w = office();
  await w.p.scheduleCompose();
  assert.equal(w.writes[0].account_id, BOX);
  assert.ok(w.writes[1].send_at && w.p.c().done);
});

test("changing only the sender of a waiting letter is saved, and takes its time off", async () => {
  const w = office({ draftId: "d1", armed: true });
  assert.equal(await w.p.saveComposeDraft(), false, "control: nothing changed, nothing written");
  w.$("mc_from").value = "fenceflow";
  w.p.composeFromPicked();
  await w.timers[0]();
  assert.deepEqual([w.writes[0].account_id, w.writes[0].send_at], [null, null]);

  const empty = office();
  empty.p.composeFromPicked();
  assert.deepEqual([empty.timers.length, empty.p.composeDirty()], [0, false], "choosing a sender in an empty window is not a draft");
});
