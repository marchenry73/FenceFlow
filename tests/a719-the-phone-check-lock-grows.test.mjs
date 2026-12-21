// a719: the quote link's phone check locks for longer each time, the office is
// told when someone keeps guessing, and a right guess is never confirmed by a
// refusal that comes after the gate.
//
// Approving (or declining, cancelling, signing a change order) from a quote
// link asks for the last four digits of the phone on the job. Four wrong
// guesses locked the link for 15 minutes and the count began again: all ten
// thousand codes in about 27 days, inside a quote's 30, and nothing told the
// office. And a right guess sent with a wrong total answered "quote_changed"
// while a wrong guess answered "phone_mismatch", so the reply confirmed the
// digits without approving.
//
// supabase_r124 (NOT APPLIED) is read, not run: there is no Postgres on this
// machine. Its schedule is checked as text and as arithmetic on the figures
// written in it. The real quote-view handler runs against a fake database
// whose quote_phone_try answers as r124 says it will. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { generateKeyPairSync } from "node:crypto";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const SQL = read("supabase_r124_quote_phone_lock_grows.sql");
const SOURCE = read("supabase/functions/quote-view/index.ts");
const TOKEN = "b7190000-0000-4000-8000-00000000000c";
const AT = "2026-12-01T15:00:00Z";
const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
const ACCOUNT = JSON.stringify({ client_email: "t@example.test", project_id: "p", private_key: pem });

/** r124's lockout length for lockout number k (1, 2, ...), in minutes, from the figures in the file. */
function lockoutMinutes(k) {
  const m = SQL.match(/interval '(\d+) minutes' \* power\((\d+), least\(lockout - 1, (\d+)\)\)::int,\s*interval '(\d+) hours'\)/);
  assert.ok(m, "r124's schedule is not written as expected");
  const [, base, factor, maxPow, capHours] = m.map(Number);
  return Math.min(base * factor ** Math.min(k - 1, maxPow), capHours * 60);
}

/**
 * quote_phone_try as r124 writes it, on a clock the test moves. `answers`
 * replaces it with a fixed list of answers when a test wants one.
 */
function r124Model() {
  const s = { attempts: 0, lockedUntil: 0, now: 0 };
  return {
    s,
    try() {
      if (s.lockedUntil > s.now) return "LOCKED";
      const tries = s.attempts + 1;
      s.attempts = tries;
      if (tries % 5 !== 0) return "OK";
      const k = tries / 5;
      s.lockedUntil = s.now + lockoutMinutes(k) * 60_000;
      return k === 2 ? "LOCKED_ALERT" : "LOCKED";
    },
    clear() { s.attempts = 0; s.lockedUntil = 0; },
  };
}

function world(job = {}, { answers = null } = {}) {
  const t = {
    jobs: [{ id: "job-1", sync_id: "sync-1", company_id: "co-1", customer_name: "Pat TESTONLY", phone: "(555) 010-4321",
      status: "SENT", deleted_at: null, cancelled_at: null, quote_token: TOKEN, contract_total: 5000, accepted_total: null,
      quote_approved_at: null, quote_approved_name: null, signed_at: null, reapproval_required_at: null, quote_viewed_at: AT,
      quote_phone_attempts: 0, quote_phone_locked_until: null, ...job }],
    companies: [{ id: "co-1", name: "TESTONLY Fence Co" }], quote_declines: [],
  };
  const model = r124Model(), calls = { tries: 0 }, pushed = [];
  class Query {
    constructor(name) { this.name = name; this.filters = []; this.op = "select"; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    upsert(p, o) { this.op = "upsert"; this.payload = p; this.keys = o.onConflict.split(","); return this; }
    insert() { return Promise.resolve({ data: null, error: null }); }
    maybeSingle() { this.one = true; return this.run(); }
    single() { return this.maybeSingle(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      const rows = (t[this.name] ??= []);
      if (this.op === "upsert") {
        const old = rows.find((r) => this.keys.every((k) => r[k] === this.payload[k]));
        if (old) Object.assign(old, this.payload); else rows.push({ ...this.payload });
        return { data: null, error: null };
      }
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") hit.forEach((r) => Object.assign(r, this.payload));
      return { data: this.one ? (hit[0] ? { ...hit[0] } : null) : structuredClone(hit), error: null };
    }
  }
  for (const m of ["select", "or", "order", "limit", "in", "not"]) Query.prototype[m] = function () { return this; };
  const db = {
    from: (n) => new Query(n),
    rpc: async (fn) => {
      if (fn === "quote_phone_try") {
        calls.tries++;
        return { data: answers ? answers.shift() : model.try(), error: null };
      }
      if (fn === "quote_phone_clear") model.clear();
      return { data: true, error: null };
    },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }), upload: async () => ({ error: null }) }) },
  };
  const fetchImpl = async (url, init) => {
    if (String(url).includes("/messages:send")) pushed.push(JSON.parse(init.body).message.data);
    return new Response(JSON.stringify({ access_token: "x" }));
  };
  const shared = { ...quoteDeposit, ...jobPush, ...paymentsReady, moneyDevices: async () => [{ token: "phone-1" }], jobDevices: async () => [] };
  const names = [];
  const js = stripTypeScriptTypes(SOURCE)
    .replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
      if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter(Boolean));
      return "";
    });
  let handler;
  const Deno = { env: { get: (k) => (k === "FIREBASE_SERVICE_ACCOUNT" ? ACCOUNT : undefined) }, serve: (h) => { handler = h; } };
  new Function("Deno", "createClient", "fetch", "console", ...names, js)(Deno, () => db, fetchImpl,
    { ...console, error() {} }, ...names.map((n) => shared[n]));
  const post = async (body) => {
    const r = await handler(new Request(`https://fn.test/quote-view?t=${TOKEN}`, { method: "POST", body: JSON.stringify(body) }));
    return { status: r.status, ...(await r.json()) };
  };
  return {
    t, model, calls, pushed,
    approve: (o = {}) => post({ action: "approve", name: "Pat Testonly", phone4: "4321", ...o }),
    decline: (o = {}) => post({ action: "decline", phone4: "4321", ...o }),
  };
}

test("r124 is a file written and not run, and keeps counting through a lockout", () => {
  assert.match(SQL, /NOT APPLIED/);
  assert.match(SQL, /create or replace function public\.quote_phone_try\(jid uuid\)/);
  assert.match(SQL, /for update/i, "the row lock must queue concurrent guesses");
  assert.doesNotMatch(SQL, /then 0\b/, "a lockout must not set the count back to 0 (the old rule)");
  assert.match(SQL, /if was_locked then return 'LOCKED'; end if;/, "a try inside a lockout is not counted");
  assert.match(SQL, /if lockout = 2 then return 'LOCKED_ALERT'; end if;/);
  assert.match(SQL, /revoke all on function public\.quote_phone_try\(uuid\) from public, anon, authenticated;/);
  assert.doesNotMatch(SQL, /function public\.quote_phone_clear/,
    "quote_phone_clear is unchanged: a right answer still sets the count back to 0");
});

test("the lockouts grow: 15 min, 1 h, 4 h, 16 h, then a day; a mistyping customer still waits 15 minutes", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 40].map(lockoutMinutes), [15, 60, 240, 960, 1440, 1440, 1440]);
  // Guesses an attacker gets in 30 days, trying the moment each lockout ends.
  const m = r124Model();
  let guesses = 0;
  while (m.s.now < 30 * 24 * 60 * 60_000) {
    const a = m.try();
    if (a === "OK") guesses++;
    else m.s.now = Math.max(m.s.now + 1, m.s.lockedUntil);
  }
  // 16 in the first day, then 4 a day: about 1.4% of the codes.
  assert.ok(guesses <= 150, `${guesses} guesses in 30 days`);
  // The old rule: 4 every 15 minutes.
  assert.ok(4 * (30 * 24 * 4) >= 10_000, "the old rule reached every code inside 30 days");
});

test("the try that starts the second lockout tells the money phones, once, and is refused", async () => {
  const w = world();
  const codes = [];
  for (let i = 0; i < 10; i++) {
    const r = await w.approve({ phone4: "0000" });
    codes.push(r.status);
    w.model.s.now = w.model.s.lockedUntil; // wait out each lockout
  }
  assert.deepEqual(codes, [400, 400, 400, 400, 429, 400, 400, 400, 400, 429]);
  assert.equal(w.pushed.length, 1, "one alert, on the 10th try");
  assert.match(w.pushed[0].body, /Pat TESTONLY has had 8 wrong answers/);
  assert.equal(w.t.jobs[0].quote_approved_at, null);
  w.model.s.now = w.model.s.lockedUntil - 60_000;
  // Inside the hour's lockout: the right digits do not get through, and no second alert.
  const locked = await w.approve();
  assert.equal(locked.status, 429);
  assert.equal(w.pushed.length, 1);
});

test("decline, cancel and change-order signing share the same gate and the same alert", async () => {
  const w = world({}, { answers: ["LOCKED_ALERT"] });
  const r = await w.decline();
  assert.equal(r.status, 429);
  assert.equal(w.t.jobs[0].status, "SENT");
  assert.equal(w.pushed.length, 1);
  assert.match(w.pushed[0].body, /8 wrong answers/);
  const gate = SOURCE.slice(SOURCE.indexOf("async function refusedByPhone("));
  assert.match(gate.slice(0, gate.indexOf("\n}\n")), /spendPhoneTry\(admin, job\)/);
  assert.equal((SOURCE.match(/rpc\("quote_phone_try"/g) ?? []).length, 1, "one place spends a try");
});

test("an ordinary LOCKED, an error, or an unknown answer: refused, nobody is woken", async () => {
  for (const [answer, status] of [["LOCKED", 429], ["NOT_FOUND", 400], [undefined, 400]]) {
    const w = world({}, { answers: [answer] });
    const r = await w.approve();
    assert.equal(r.status, status, String(answer));
    assert.equal(w.pushed.length, 0, String(answer));
    assert.equal(w.t.jobs[0].quote_approved_at, null, String(answer));
  }
});

test("a stale total is answered before the gate: same reply for right and wrong digits, no try spent", async () => {
  const replies = [];
  for (const phone4 of ["4321", "0000"]) {
    const w = world();
    const r = await w.approve({ phone4, total: 4000 });
    replies.push(r);
    assert.equal(w.calls.tries, 0, `${phone4}: a try was spent on a stale page`);
    assert.equal(w.t.jobs[0].quote_approved_at, null);
  }
  assert.deepEqual(replies[0], replies[1], "the reply tells right digits from wrong ones");
  assert.equal(replies[0].code, "quote_changed");
});

test("with the right total the gate still decides, and the right digits approve", async () => {
  const w = world();
  assert.equal((await w.approve({ phone4: "0000", total: 5000 })).code, "phone_mismatch");
  const ok = await w.approve({ total: 5000 });
  assert.equal(ok.status, 200, JSON.stringify(ok));
  assert.ok(w.t.jobs[0].quote_approved_at);
  assert.equal(w.model.s.attempts, 0, "a right answer clears the count");
});
