// a818: send-follow-ups' customerLang had no time limit, as the receipt's had
// none before a815. It is asked AFTER the letter's follow_up_log row is
// claimed, so a read of quote_approval_emails or quote_view_langs that never
// answered held the whole run until the platform ended the function: that
// letter was claimed and never sent (never tried again), and every letter
// after it in the run waited for the next run. Now the lookup gives up after
// LANG_LOOKUP_MS and the letter goes in English, as for a read that fails.
//
// The real function file; customerLang is taken out of it with its own
// timer swapped for the test's, so nothing waits. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as followUpLogic from "../supabase/functions/_shared/follow-up-logic.ts";
import * as customerReply from "../supabase/functions/_shared/mail/customer-reply.ts";
import * as sandboxGuard from "../supabase/functions/_shared/sandbox.ts";

const SRC = readFileSync(new URL("../supabase/functions/send-follow-ups/index.ts", import.meta.url), "utf8");

/** `fire`: the limit runs out at once (a hung read), or never (answers race nothing). */
function load({ fire = true } = {}) {
  const timers = [];
  const shared = { ...followUpLogic, ...customerReply, ...sandboxGuard };
  const js = stripTypeScriptTypes(SRC)
    .replace(/^import\s[\s\S]*?from\s*"[^"]+";[ \t]*$/gm, "").replace(/^export /gm, "");
  const names = Object.keys(shared);
  const deps = {
    Deno: { env: { get: () => undefined }, serve: () => {} },
    createClient: () => ({}),
    console: { error() {}, log() {}, warn() {} },
    // Runs at once; records what the function asked for.
    setTimeout: (fn, ms) => { timers.push(ms); if (fire) queueMicrotask(fn); return timers.length; },
    clearTimeout: () => {},
  };
  const out = new Function(...Object.keys(deps), ...names, js + "\nreturn { customerLang };")(
    ...Object.values(deps), ...names.map((n) => shared[n]));
  return { customerLang: out.customerLang, timers };
}

/** `hang` names the table whose read never answers; `rows` what each answers. */
function db({ hang = null, rows = {} } = {}) {
  return {
    from: (t) => ({
      select() { return this; }, eq() { return this; }, not() { return this; }, order() { return this; },
      limit: () => t === hang ? new Promise(() => {}) : Promise.resolve({ data: rows[t] ?? [], error: null }),
    }),
  };
}

const within = (p) => Promise.race([p,
  new Promise((_, no) => globalThis.setTimeout(() => no(new Error("the run waited on the hung lookup")), 2000))]);

test("an approval-language read that never answers: English, at once, with a short limit", async () => {
  const { customerLang, timers } = load();
  assert.equal(await within(customerLang(db({ hang: "quote_approval_emails" }), "C", "J")), "en");
  assert.ok(timers.length >= 1 && timers.every((ms) => ms > 0 && ms <= 5000), `a short limit: ${timers}`);
});

test("a quote-page-language read that never answers: the same", async () => {
  const { customerLang } = load();
  assert.equal(await within(customerLang(db({ hang: "quote_view_langs" }), "C", "J")), "en");
});

test("a read that throws: English, the run goes on", async () => {
  const { customerLang } = load();
  const broken = { from: () => { throw new Error("network down"); } };
  assert.equal(await within(customerLang(broken, "C", "J")), "en");
});

test("control: answers still give her language, the approval's first", async () => {
  const { customerLang } = load({ fire: false });
  assert.equal(await customerLang(db({ rows: { quote_approval_emails: [{ lang: "fr" }], quote_view_langs: [{ lang: "es" }] } }), "C", "J"), "fr");
  assert.equal(await customerLang(db({ rows: { quote_view_langs: [{ lang: "es" }] } }), "C", "J"), "es");
  assert.equal(await customerLang(db(), "C", "J"), "en");
});
