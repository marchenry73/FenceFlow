// a821: a scheduled door that reads its own secret first and the shared
// NOTIFY_TRIGGER_SECRET second fell back only when its own was ABSENT
// (`own ?? shared`). Its own set to a blank value stopped there: "" answered
// 503 "not configured", " " refused every caller 401, and the clock that holds
// the shared secret was shut out, unsaid. Fail closed, so nobody got in; the
// hourly sweep, the follow-up letters or the stale-link closing just stopped.
// Each door is run from its real file; nothing reaches the network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as followUpLogic from "../supabase/functions/_shared/follow-up-logic.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as fcmResult from "../supabase/functions/_shared/fcm-result.ts";
import * as customerReply from "../supabase/functions/_shared/mail/customer-reply.ts";
import * as sandboxGuard from "../supabase/functions/_shared/sandbox.ts";
import { world } from "./_edge-fn-world.mjs";

const SHARED = "clock-secret-1";
const BLANKS = ["", " ", "\n", " \t\r\n "];
const OLD_LINE = {
  "attention-sweep": [/firstSecret\("ATTENTION_SWEEP_TRIGGER_SECRET", "NOTIFY_TRIGGER_SECRET"\)/,
    'Deno.env.get("ATTENTION_SWEEP_TRIGGER_SECRET") ?? Deno.env.get("NOTIFY_TRIGGER_SECRET")'],
  "send-follow-ups": [/firstSecret\("FOLLOWUPS_TRIGGER_SECRET", "NOTIFY_TRIGGER_SECRET"\)/,
    'Deno.env.get("FOLLOWUPS_TRIGGER_SECRET") ?? Deno.env.get("NOTIFY_TRIGGER_SECRET")'],
};
const OWN = { "attention-sweep": "ATTENTION_SWEEP_TRIGGER_SECRET", "send-follow-ups": "FOLLOWUPS_TRIGGER_SECRET" };
// send-follow-ups refuses 503 without a mail sender, after its door; set so the door is what answers.
const MAIL = { MAIL_API_KEY: "placeholder", MAIL_FROM: "office@example.test" };
const INLINE = `function firstSecret(...names: string[]): string {
  for (const name of names) {
    const value = (Deno.env.get(name) ?? "").trim();
    if (value) return value;
  }
  return "";`;

test("firstSecret: the first name holding more than white space, trimmed", () => {
  const env = { A: " ", B: " b \n", C: "c" };
  const firstSecret = new Function("Deno", `${stripTypeScriptTypes(`${INLINE}\n}`)}\nreturn firstSecret;`)(
    { env: { get: (k) => env[k] } });
  assert.equal(firstSecret("A", "B", "C"), "b");
  assert.equal(firstSecret("C", "B"), "c");
  assert.equal(firstSecret("A", "MISSING"), "");
  assert.equal(firstSecret(), "");
});

/** The real handler; past the door, the database throws, so what comes back says whether the door opened. */
function door(fn, env, { old = false } = {}) {
  let src = readFileSync(new URL(`../supabase/functions/${fn}/index.ts`, import.meta.url), "utf8");
  if (old) {
    const [now, was] = OLD_LINE[fn];
    assert.match(src, now, "the line the canary puts back is still there");
    src = src.replace(now, was);
  }
  const shared = { ...followUpLogic, ...jobPush, ...fcmResult, ...customerReply, ...sandboxGuard };
  const js = stripTypeScriptTypes(src).replace(/^import\s[\s\S]*?from\s*"[^"]+";[ \t]*$/gm, "").replace(/^export /gm, "");
  let handler;
  const past = [];
  const db = new Proxy({}, { get: (_, k) => { past.push(String(k)); throw new Error("past the door"); } });
  const names = Object.keys(shared);
  new Function("Deno", "createClient", "fetch", "console", ...names, js)(
    { env: { get: (k) => ({ ...MAIL, ...env })[k] }, serve: (h) => { handler = h; } },
    () => db, async () => { throw new Error("no network"); }, { log() {}, warn() {}, error() {} },
    ...names.map((n) => shared[n]));
  const knock = async (secret) => {
    const res = await handler(new Request(`https://fn.test/${fn}`, { method: "POST",
      headers: { "content-type": "application/json", ...(secret == null ? {} : { "x-fenceflow-trigger": secret }) }, body: "{}" }));
    return { status: res.status, opened: past.length > 0 };
  };
  return { knock };
}

for (const fn of ["attention-sweep", "send-follow-ups"]) {
  for (const blank of BLANKS) {
    test(`${fn}: its own secret ${JSON.stringify(blank)} falls back to the shared one`, async () => {
      const d = door(fn, { [OWN[fn]]: blank, NOTIFY_TRIGGER_SECRET: SHARED });
      const r = await d.knock(SHARED);
      assert.ok(r.opened, `the door opened (status ${r.status})`);
      assert.notEqual(r.status, 401);
      assert.notEqual(r.status, 503);
    });
  }

  test(`${fn}: the wrong secret, or none, is still refused`, async () => {
    for (const sent of ["nope", null, ""]) {
      const d = door(fn, { [OWN[fn]]: " ", NOTIFY_TRIGGER_SECRET: SHARED });
      const r = await d.knock(sent);
      assert.equal(r.status, 401, String(sent));
      assert.ok(!r.opened);
    }
  });

  test(`${fn}: both blank is "not configured", never open`, async () => {
    const d = door(fn, { [OWN[fn]]: " ", NOTIFY_TRIGGER_SECRET: "\n" });
    const r = await d.knock("");
    assert.equal(r.status, 503);
    assert.ok(!r.opened);
  });

  test(`${fn}: control, its own secret still wins when it is set`, async () => {
    const d = door(fn, { [OWN[fn]]: " own-1 ", NOTIFY_TRIGGER_SECRET: SHARED });
    assert.ok((await d.knock("own-1")).opened);
    assert.equal((await door(fn, { [OWN[fn]]: "own-1", NOTIFY_TRIGGER_SECRET: SHARED }).knock(SHARED)).status, 401);
  });

  test(`${fn}: CANARY, the old \`own ?? shared\` shuts the clock out on a blank`, async () => {
    const shut = [];
    for (const blank of BLANKS) shut.push((await door(fn, { [OWN[fn]]: blank, NOTIFY_TRIGGER_SECRET: SHARED }, { old: true }).knock(SHARED)).status);
    assert.deepEqual(shut, [503, 401, 401, 401]);
  });
}

test("create-payment-link's clock door: a blank own secret falls back to the shared one", async () => {
  for (const blank of BLANKS) {
    const w = world("create-payment-link", { env: { ATTENTION_SWEEP_TRIGGER_SECRET: blank, NOTIFY_TRIGGER_SECRET: SHARED } });
    const r = await w.post({}, { "x-fenceflow-trigger": SHARED });
    assert.equal(r.status, 400, JSON.stringify(blank));
    assert.match(r.body.error, /closeStaleLinks is required/);
  }
  const wrong = await world("create-payment-link", { env: { ATTENTION_SWEEP_TRIGGER_SECRET: " ", NOTIFY_TRIGGER_SECRET: SHARED } })
    .post({}, { "x-fenceflow-trigger": "nope" });
  assert.equal(wrong.status, 401);
  const none = await world("create-payment-link", { env: { ATTENTION_SWEEP_TRIGGER_SECRET: " ", NOTIFY_TRIGGER_SECRET: "" } })
    .post({}, { "x-fenceflow-trigger": "anything" });
  assert.equal(none.status, 503);
});

test("no two-name door is left on `??`", () => {
  for (const fn of ["attention-sweep", "send-follow-ups", "create-payment-link"]) {
    const src = readFileSync(new URL(`../supabase/functions/${fn}/index.ts`, import.meta.url), "utf8");
    assert.doesNotMatch(src, /TRIGGER_SECRET"\)\s*\?\?\s*Deno\.env\.get\("NOTIFY_TRIGGER_SECRET"\)/, fn);
    // Inline in each file (the other tests load them with fixed import lists): one
    // definition, and nothing of the same name shadows it (create-payment-link's
    // header value once did).
    assert.equal(src.match(/function firstSecret\(/g)?.length, 1, fn);
    assert.doesNotMatch(src, /(const|let|var)\s+firstSecret\b/, fn);
    // The same few lines in all three, so they cannot drift.
    const body = src.slice(src.indexOf("function firstSecret("), src.indexOf("\n}\n", src.indexOf("function firstSecret(")));
    assert.equal(body, INLINE, fn);
  }
});
