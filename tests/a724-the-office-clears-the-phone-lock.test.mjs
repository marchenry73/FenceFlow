// a724: the office can clear a quote link's phone lock (owner's list, 21 Dec,
// item 2).
//
// Every fifth wrong answer to the link's phone check locks it, longer each
// time, up to a day (r124). Anyone holding the link could keep the real
// customer out a day at a time, and nothing in the office could lift it:
// hold_quote_gate_columns() pins the two columns for every signed-in caller.
//
// supabase_r126 (NOT APPLIED) adds quote_phone_unlock(jid) for the owner and a
// manager of the job's company: it lifts the lock and KEEPS the miss count, so
// a clear is never the guesser's reset. quote_phone_try also answers
// LOCKED_DAY at the first day-long lockout, and quote-view tells the money
// phones then, with the way out.
//
// The SQL is read as text (no Postgres on the shift PC). quote-view runs
// against a fake database whose quote_phone_try and quote_phone_unlock answer
// as r126 says they will. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { generateKeyPairSync } from "node:crypto";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";
import { mayClearQuoteLock, quoteLockShown, readQuoteLock, unlockAvailable, clearQuoteLock } from "../website/js/lib/quote-lock.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const SQL = read("supabase_r126_office_clears_the_phone_lock.sql");
const SQL_CODE = SQL.replace(/--.*$/gm, "");
const R124 = read("supabase_r124_quote_phone_lock_grows.sql").replace(/--.*$/gm, "");
const REAPP = read("supabase_reapproval_on_drawing_change.sql").replace(/--.*$/gm, "");
const SOURCE = read("supabase/functions/quote-view/index.ts");
const DASH = read("website/dashboard.html");
const TOKEN = "b7240000-0000-4000-8000-00000000000c";
const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
const ACCOUNT = JSON.stringify({ client_email: "t@example.test", project_id: "p", private_key: pem });

/** One function's text, from its create line to the end of its body. */
const fnText = (code, name) => {
  const at = code.indexOf(`create or replace function public.${name}(`);
  assert.ok(at >= 0, `${name} not found`);
  return code.slice(at, code.indexOf("$function$;", at) + 11);
};
const squash = (s) => s.replace(/\s+/g, " ").trim();

/** r126's quote_phone_try and quote_phone_unlock, on a clock the test moves. */
function r126Model() {
  const s = { attempts: 0, lockedUntil: 0, now: 0 };
  const minutes = (k) => Math.min(15 * 4 ** Math.min(k - 1, 4), 24 * 60);
  return {
    s,
    try() {
      if (s.lockedUntil > s.now) return "LOCKED";
      const tries = ++s.attempts;
      if (tries % 5 !== 0) return "OK";
      const k = tries / 5;
      s.lockedUntil = s.now + minutes(k) * 60_000;
      return k === 2 ? "LOCKED_ALERT" : k >= 5 ? "LOCKED_DAY" : "LOCKED";
    },
    clear() { s.attempts = 0; s.lockedUntil = 0; },
    unlock() { if (s.lockedUntil <= s.now) return "NOT_LOCKED"; s.lockedUntil = 0; return "CLEARED"; },
  };
}

function world() {
  const t = {
    jobs: [{ id: "job-1", sync_id: "sync-1", company_id: "co-1", customer_name: "Pat TESTONLY", phone: "(555) 010-4321",
      status: "SENT", deleted_at: null, cancelled_at: null, quote_token: TOKEN, contract_total: 5000, accepted_total: null,
      quote_approved_at: null, quote_approved_name: null, signed_at: null, reapproval_required_at: null,
      quote_viewed_at: "2026-12-01T15:00:00Z", quote_phone_attempts: 0, quote_phone_locked_until: null }],
    companies: [{ id: "co-1", name: "TESTONLY Fence Co" }], quote_declines: [],
  };
  const model = r126Model(), pushed = [];
  class Query {
    constructor(name) { this.name = name; this.filters = []; this.op = "select"; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    upsert() { this.op = "upsert"; return this; }
    insert() { return Promise.resolve({ data: null, error: null }); }
    maybeSingle() { this.one = true; return this.run(); }
    single() { return this.maybeSingle(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      if (this.op === "upsert") return { data: null, error: null };
      const rows = (t[this.name] ??= []);
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") hit.forEach((r) => Object.assign(r, this.payload));
      // The lock as the model holds it, so quote-view's own pre-check reads it too.
      const lockCols = this.name === "jobs" ? {
        quote_phone_attempts: model.s.attempts,
        quote_phone_locked_until: model.s.lockedUntil > model.s.now ? new Date(Date.now() + model.s.lockedUntil - model.s.now).toISOString() : null,
      } : {};
      const out = hit.map((r) => ({ ...r, ...lockCols }));
      return { data: this.one ? out[0] ?? null : out, error: null };
    }
  }
  for (const m of ["select", "or", "order", "limit", "in", "not"]) Query.prototype[m] = function () { return this; };
  const db = {
    from: (n) => new Query(n),
    rpc: async (fn) => {
      if (fn === "quote_phone_try") return { data: model.try(), error: null };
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
  const approve = async (phone4) => {
    const r = await handler(new Request(`https://fn.test/quote-view?t=${TOKEN}`,
      { method: "POST", body: JSON.stringify({ action: "approve", name: "Pat Testonly", phone4 }) }));
    return { status: r.status, ...(await r.json()) };
  };
  return { t, model, pushed, approve };
}

/** Wrong answers until the given lockout starts, waiting out each lockout before it. */
async function guessTo(w, lockouts) {
  const codes = [];
  while (w.model.s.attempts < lockouts * 5) {
    w.model.s.now = Math.max(w.model.s.now, w.model.s.lockedUntil);
    codes.push((await w.approve("0000")).status);
  }
  return codes;
}

// ------------------------------------------------------------ quote-view --

test("the first day-long lockout tells the money phones a second time, with the way out, and is refused", async () => {
  const w = world();
  const codes = await guessTo(w, 5);
  assert.equal(codes.length, 25);
  assert.deepEqual(codes.filter((c) => c === 429).length, 5, "every fifth answer locks");
  assert.equal(w.pushed.length, 2, "one alert at 8 wrong answers, one at the first day-long lockout");
  assert.match(w.pushed[0].body, /8 wrong answers/);
  assert.equal(w.pushed[1].title, "Quote link locked for a day");
  assert.match(w.pushed[1].body, /Pat TESTONLY is now locked for 24 hours/);
  assert.match(w.pushed[1].body, /owner or manager can clear the lock/);
  assert.equal(w.model.s.lockedUntil - w.model.s.now, 24 * 60 * 60_000);
  assert.equal(w.t.jobs[0].quote_approved_at, null);
  assert.doesNotMatch(w.pushed[1].body, /\b25\b/, "no count in the words: a later day-long lockout has more");
  // Inside the day nothing is counted and nobody is told again.
  for (let i = 0; i < 6; i++) assert.equal((await w.approve("0000")).status, 429);
  assert.equal(w.pushed.length, 2);
});

test("locked for a day again after the office cleared it: the office is told again (review, 22 Dec)", async () => {
  // Was: only lockout 5 answered LOCKED_DAY. The count is kept through a
  // clear, so five more requests from the link holder made lockout 6, a
  // whole day, in silence: the customer out again and the office not told.
  const w = world();
  await guessTo(w, 5);
  assert.equal(w.pushed.length, 2);
  assert.equal(w.model.unlock(), "CLEARED");
  const after = [];
  for (let i = 0; i < 5; i++) after.push((await w.approve("0000")).status);
  assert.deepEqual(after, [400, 400, 400, 400, 429]);
  assert.equal(w.model.s.lockedUntil - w.model.s.now, 24 * 60 * 60_000);
  assert.equal(w.pushed.length, 3, "the re-lock wakes the money phones");
  assert.equal(w.pushed[2].title, "Quote link locked for a day");
  assert.match(w.pushed[2].body, /owner or manager can clear the lock/);
  // Left alone, the same holder can cause one push a day at most.
  await guessTo(w, 7);
  assert.equal(w.pushed.length, 4);
});

test("after the office clears the lock the customer gets in; the count was kept, so the guesser is not reset", async () => {
  // The customer rings; the office clears it; the right digits approve.
  const w = world();
  await guessTo(w, 5);
  assert.equal((await w.approve("4321")).status, 429, "inside the day the right digits wait too");
  assert.equal(w.model.unlock(), "CLEARED");
  assert.equal(w.model.s.attempts, 25, "the miss count stays");
  const ok = await w.approve("4321");
  assert.equal(ok.status, 200, JSON.stringify(ok));
  assert.equal(w.model.s.attempts, 0, "a right answer sets it back, as always");

  // A guesser after a clear: four more tries, then a whole day again, not 15 minutes.
  const g = world();
  await guessTo(g, 5);
  g.model.unlock();
  const after = [];
  for (let i = 0; i < 5; i++) after.push((await g.approve("0000")).status);
  assert.deepEqual(after, [400, 400, 400, 400, 429]);
  assert.equal(g.model.s.lockedUntil - g.model.s.now, 24 * 60 * 60_000);
});

test("an unknown answer from an older database, or LOCKED_DAY to an older reading, is still a refusal", async () => {
  // Same rule a719 pins for any answer that is not OK.
  assert.match(SOURCE, /return gate\.data === "LOCKED" \? "locked" : "refused";/);
  assert.equal((SOURCE.match(/rpc\("quote_phone_unlock"/g) ?? []).length, 0, "the link can never reach the office's clear");
  assert.doesNotMatch(read("website/quote.html"), /quote_phone_unlock/);
});

// ------------------------------------------------------------------ the SQL --

test("r126 is written and not run, and adds what it says", () => {
  assert.match(SQL, /NOT APPLIED/);
  assert.match(SQL_CODE, /revoke all on function public\.quote_phone_unlock\(uuid\) from public, anon;/);
  assert.match(SQL_CODE, /grant execute on function public\.quote_phone_unlock\(uuid\) to authenticated;/);
  assert.match(SQL_CODE, /revoke all on function public\.quote_phone_try\(uuid\) from public, anon, authenticated;/);
  assert.doesNotMatch(SQL_CODE, /function public\.quote_phone_clear/, "a right answer's clear is unchanged");
  // Review, 24 Dec: one transaction, so the hold's trigger is never missing between its drop and its create.
  const begin = SQL_CODE.indexOf("\nbegin;\n"), commit = SQL_CODE.indexOf("\ncommit;\n");
  assert.ok(begin >= 0 && begin < SQL_CODE.indexOf('drop trigger if exists "00_hold_quote_gate"'));
  assert.ok(commit > SQL_CODE.lastIndexOf("revoke all on function") && commit < SQL_CODE.indexOf("notify pgrst"));
  assert.doesNotMatch(SQL_CODE, /\b(drop\s+(table|column|index|function)|alter\s+table|delete\s+from|truncate)\b/i);
});

test("quote_phone_unlock: the owner or a manager, the job's own company, the lock only, written down", () => {
  const fn = fnText(SQL_CODE, "quote_phone_unlock");
  assert.match(fn, /security definer/);
  assert.match(fn, /set search_path to 'public'/);
  assert.match(fn, /if jid is null then return 'NOT_FOUND'; end if;/, "the page's probe reads nothing");
  assert.ok(fn.indexOf("jid is null") < fn.indexOf("from public.jobs"));
  assert.match(fn, /if who is null then\s+raise exception/);
  assert.match(fn, /j\.company_id is distinct from public\.current_company_id\(\)/);
  assert.match(fn, /j\.deleted_at is not null/);
  assert.match(fn, /not in \('OWNER', 'MANAGER'\) then\s+raise exception '[^']+' using errcode = '42501'/);
  assert.ok(fn.indexOf("current_company_id()") < fn.indexOf("'OWNER', 'MANAGER'"),
    "another company's job reads as none, not as 'not allowed'");
  // The one write sets the lock to null and nothing else.
  const writes = fn.match(/update public\.jobs set [^;]+;/g);
  assert.deepEqual(writes, ["update public.jobs set quote_phone_locked_until = null where id = jid;"]);
  assert.doesNotMatch(fn, /quote_phone_attempts\s*=/, "the count is kept");
  assert.ok(fn.indexOf("insert into public.audit_log") < fn.indexOf("update public.jobs"), "history first");
  const on = fn.indexOf("set_config('app.quote_phone_unlock', '1', true)");
  assert.ok(on > 0 && on < fn.indexOf("update public.jobs"));
  assert.ok(fn.indexOf("set_config('app.quote_phone_unlock', '0', true)", on) > fn.indexOf("update public.jobs"));
  assert.match(fn, /exception when others then\s+perform set_config\('app\.quote_phone_unlock', '0', true\);\s+raise;/);
  // Review, 22 Dec: CLEARED is said only after reading the row back. An older
  // hold (its file run again later) pins the lock without any error, and the
  // office would read "Lock cleared" over a link still locked.
  const back = fn.indexOf("select quote_phone_locked_until into still_locked from public.jobs where id = jid;");
  assert.ok(back > fn.indexOf("update public.jobs") && back < fn.indexOf("return 'CLEARED';"));
  assert.match(fn.slice(back), /^[^;]+;\s+if still_locked is not null then\s+raise exception '[^']+' using errcode = 'P0001';\s+end if;\s+return 'CLEARED';/);
});

test("the hold: one branch added, the count pinned before it, and only 'lifted' gets through", () => {
  // 24 Dec: the body also carries r127's branch (a drawing put back restores
  // the approval; a736 pins and runs it). Taken out here, so this test still
  // says: apart from the two named branches, the hold is the live text.
  const both = fnText(SQL_CODE, "hold_quote_gate_columns");
  const r127From = both.indexOf("if old.quote_approved_at is null");
  const r127 = both.slice(r127From, both.indexOf("end if;", r127From) + 7);
  assert.match(r127, /^if old\.quote_approved_at is null\s+and old\.reapproval_required_at is not null\s+and new\.reapproval_required_at is null\s+and new\.quote_approved_at is not null then\s+new\.quote_phone_attempts\s+:= old\.quote_phone_attempts;\s+new\.quote_phone_locked_until := old\.quote_phone_locked_until;\s+return new;\s+end if;$/);
  const now = both.replace(r127, "");
  const was = fnText(REAPP, "hold_quote_gate_columns");
  const added = now.slice(now.indexOf("if coalesce(current_setting('app.quote_phone_unlock'"), now.indexOf("end if;", now.indexOf("app.quote_phone_unlock")) + 7);
  assert.match(added, /= '1'\s+and new\.quote_phone_locked_until is null then\s+return new;/);
  assert.equal(squash(now.replace(added, "")), squash(was), "everything else is the live text, unchanged");
  const pinCount = now.indexOf("new.quote_phone_attempts              := old.quote_phone_attempts;");
  assert.ok(pinCount > 0 && pinCount < now.indexOf(added), "the count is pinned before the branch can return");
  for (const c of ["quote_approved_at", "quote_approved_name", "quote_approved_without_phone_check"]) {
    const pin = now.indexOf(`new.${c}`, now.indexOf("app.reapproval_clear"));
    const plain = now.indexOf(`new.${c}`, now.indexOf("return new;", pin));
    assert.ok(plain > 0 && plain < now.indexOf(added), `${c} is pinned before the branch can return`);
  }
  assert.match(SQL_CODE, /drop trigger if exists "00_hold_quote_gate" on public\.jobs;\s+create trigger "00_hold_quote_gate"\s+before insert or update on public\.jobs\s+for each row execute function public\.hold_quote_gate_columns\(\);/);
});

test("quote_phone_try is r124's, plus LOCKED_DAY from lockout 5 on, which is the first lockout of a full day", () => {
  const now = fnText(SQL_CODE, "quote_phone_try");
  const day = "if lockout >= 5 then return 'LOCKED_DAY'; end if;";
  assert.ok(now.includes(day));
  assert.equal(squash(now.replace(day, "")), squash(fnText(R124, "quote_phone_try")));
  const m = now.match(/interval '(\d+) minutes' \* power\((\d+), least\(lockout - 1, (\d+)\)\)::int,\s*interval '(\d+) hours'\)/);
  const len = (k) => Math.min(+m[1] * (+m[2]) ** Math.min(k - 1, +m[3]), +m[4] * 60);
  assert.ok(len(4) < 24 * 60 && len(5) === 24 * 60, "lockout 5 is the first of a day");
});

// ------------------------------------------------------------ the office --

test("quote-lock.mjs: who may, what is shown, and the probe", async () => {
  assert.equal(mayClearQuoteLock("OWNER"), true);
  assert.equal(mayClearQuoteLock("MANAGER"), true);
  for (const r of ["CREW", "FOREMAN", "SALES", "ACCOUNTANT", undefined, ""]) assert.equal(mayClearQuoteLock(r), false, String(r));

  const now = Date.parse("2026-12-22T12:00:00Z");
  assert.equal(quoteLockShown(null, now), null);
  assert.equal(quoteLockShown({ quote_phone_locked_until: null, quote_phone_attempts: 4 }, now), null);
  assert.equal(quoteLockShown({ quote_phone_locked_until: "2026-12-22T11:59:00Z", quote_phone_attempts: 5 }, now), null, "a lock that has run out");
  assert.equal(quoteLockShown({ quote_phone_locked_until: "garbage", quote_phone_attempts: 5 }, now), null);
  const shown = quoteLockShown({ quote_phone_locked_until: "2026-12-23T12:00:00Z", quote_phone_attempts: 25 }, now);
  assert.equal(shown.until.toISOString(), "2026-12-23T12:00:00.000Z");
  assert.equal(shown.misses, 25);
  assert.equal(quoteLockShown({ quote_phone_locked_until: "2026-12-23T12:00:00Z", quote_phone_attempts: null }, now).misses, 0);

  const asked = [];
  const db = (answer) => ({ rpc: async (fn, args) => { asked.push([fn, args]); if (answer instanceof Error) throw answer; return answer; } });
  assert.equal(await unlockAvailable(db({ data: "NOT_FOUND", error: null })), true);
  assert.deepEqual(asked.at(-1), ["quote_phone_unlock", { jid: null }]);
  assert.equal(await unlockAvailable(db({ data: null, error: { code: "PGRST202", message: "not found" } })), false, "before r126");
  assert.equal(await unlockAvailable(db({ data: null, error: { code: "42883", message: "function does not exist" } })), false);
  // Review, 22 Dec: "not known" is not "not there". A failed first probe used
  // to be kept as false, hiding the button until the page was reloaded.
  assert.equal(await unlockAvailable(db(new Error("offline"))), null);
  assert.equal(await unlockAvailable(db({ data: null, error: { code: "PGRST301", message: "JWT expired" } })), null);
  assert.equal(await unlockAvailable(db({ data: null, error: { message: "Failed to fetch" } })), null);

  assert.equal(await clearQuoteLock(db({ data: "CLEARED", error: null }), "job-1"), "CLEARED");
  assert.deepEqual(asked.at(-1), ["quote_phone_unlock", { jid: "job-1" }]);
  assert.equal(await clearQuoteLock(db({ data: "NOT_LOCKED", error: null }), "job-1"), "NOT_LOCKED");
  assert.deepEqual(await clearQuoteLock(db({ data: null, error: { message: "Only the owner or a manager can clear the lock." } }), "job-1"),
    { error: "Only the owner or a manager can clear the lock." });
  assert.deepEqual(await clearQuoteLock(db(new Error("offline")), "job-1"), { error: "offline" });

  const reads = { from: (tb) => ({ select: (c) => ({ eq: (k, v) => ({ maybeSingle: async () => ({ data: { tb, c, k, v }, error: null }) }) }) }) };
  assert.deepEqual(await readQuoteLock(reads, "job-1"),
    { tb: "jobs", c: "quote_phone_attempts, quote_phone_locked_until", k: "id", v: "job-1" });
  const bad = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: "x" } }) }) }) }) };
  await assert.rejects(readQuoteLock(bad, "job-1"));
});

test("the job sheet: a strip shown only while locked, a 44px button for the owner and a manager once r126 answers", () => {
  const strip = DASH.slice(DASH.indexOf('<div id="q_phone_lock"'), DASH.indexOf('<div class="msg err" id="q_block"'));
  assert.match(strip, /style="display:none;[^"]*background:var\(--warn-bg\);color:var\(--warn-fg\)"/, "theme tokens, hidden at first");
  assert.match(strip, /<button class="btn btn-sm" id="q_phone_unlock" style="display:none;[^"]*min-height:44px" data-t="qLockClearBtn">/);
  assert.match(strip, /role="status"/);

  const paint = DASH.slice(DASH.indexOf("async function paintQuotePhoneLock("), DASH.indexOf("async function clearQuotePhoneLock("));
  assert.match(paint, /readQuoteLock\(db, j\.id\)/);
  assert.match(paint, /if \(openJob !== j\) return;/, "a sheet closed or switched meanwhile is left alone");
  assert.match(paint, /quoteLockShown\(row, Date\.now\(\)\)/);
  assert.match(paint, /!j\.cancelled_at/);
  assert.match(paint, /const canClear = may && quoteUnlockLive === true;/, "only a real yes from the probe");
  assert.match(paint, /btn\.style\.display = canClear \? '' : 'none';/);
  assert.ok(paint.indexOf("mayClearQuoteLock(") < paint.indexOf("unlockAvailable(db)"), "the probe only for who may press");
  // Review, 22 Dec: the words "clear the lock" only beside the button (a sales
  // login, and everyone before r126, read an instruction they could not follow).
  assert.match(paint, /tr\(canClear \? 'qLockText' : 'qLockTextNoBtn', lock\.misses, until\)/);
  // ... a probe that did not answer is asked again (null is kept as null) ...
  assert.match(paint, /if \(may && quoteUnlockLive === null\) quoteUnlockLive = await unlockAvailable\(db\);/);
  // ... and the strip of the job opened before is hidden before this job's read.
  const hide = paint.indexOf("box.style.display = 'none'");
  assert.ok(hide > 0 && hide < paint.indexOf("await readQuoteLock("), "hidden before the read");

  const click = DASH.slice(DASH.indexOf("async function clearQuotePhoneLock("), DASH.indexOf("/** The customer's own no (r87)"));
  assert.match(click, /if \(!j \|\| !mayClearQuoteLock\(profile && profile\.role\)\) return;/);
  assert.match(click, /confirm\(tr\('qLockClearAsk'\)\)/);
  assert.match(click, /clearQuoteLock\(db, j\.id\)/);
  assert.ok(click.indexOf("paintQuotePhoneLock(j, true)") > click.indexOf("clearQuoteLock("), "read back after the write");
  assert.match(DASH, /\$\('q_phone_unlock'\)\.addEventListener\('click', clearQuotePhoneLock\);/);
  assert.match(DASH, /paintQuoteDecline\(j\);\n\s*paintQuotePhoneLock\(j\);/);
  assert.doesNotMatch(DASH, /rpc\('quote_phone_unlock'/, "one caller, in quote-lock.mjs");
});

test("every new office text in en, es and fr", async () => {
  const keys = ["qLockText", "qLockClearBtn", "qLockClearAsk", "qLockCleared", "qLockWasNotLocked", "qLockClearFailed"];
  for (const lang of ["en", "es", "fr"]) {
    const src = read(`website/js/i18n/${lang}.mjs`);
    for (const k of keys) assert.match(src, new RegExp(`\\b${k}:'[^']+'`), `${lang} ${k}`);
    assert.equal((src.match(/qLockText:'[^']*%s[^']*%s/g) ?? []).length, 1, `${lang}: misses and the time`);
    // The same sentence without its last one, for where there is no button.
    const full = src.match(/qLockText:'([^']+)'/)[1], bare = src.match(/qLockTextNoBtn:'([^']+)'/)[1];
    assert.ok(full.startsWith(bare) && full.length > bare.length + 10, `${lang}: qLockTextNoBtn is qLockText's first two sentences`);
  }
});
