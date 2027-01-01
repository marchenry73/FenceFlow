// a820: a server setting of only spaces or a line end is not "set".
//
// a817 fixed one gate. The rest asked `!value` of the raw setting, so a blank
// paste counted as a key. What that did:
//   - the two payment webhooks signed with it: anybody who guesses a blank key
//     can write their own "paid" event;
//   - a clock's own secret, left blank, hid the shared one behind it, and every
//     run was refused;
//   - a blank mail key or address was found out only when the provider refused.
// Runs the real functions on a fake database and network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readdirSync } from "node:fs";
import { read, world } from "./_edge-fn-world.mjs";
import { customerReplyTo } from "../supabase/functions/_shared/mail/customer-reply.ts";

const BLANKS = [" ", "\n", " \t\r\n "];
const BASE = { SUPABASE_URL: "https://project.test", SUPABASE_SERVICE_ROLE_KEY: "placeholder", SUPABASE_ANON_KEY: "placeholder" };
const noNetwork = async (u) => { throw new Error("the network was asked: " + u); };

const stripeEvent = (env, key) => {
  const raw = JSON.stringify({ id: "evt_1", type: "nothing.we.handle", data: { object: {} } });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", key).update(`${t}.${raw}`).digest("hex");
  return world("stripe-webhook", { env: { ...BASE, ...env }, fetchImpl: noNetwork })
    .call({ method: "POST", headers: { "stripe-signature": `t=${t},v1=${v1}` }, body: raw });
};

for (const blank of BLANKS) {
  test(`Stripe: an event signed with the blank secret ${JSON.stringify(blank)} is refused`, async () => {
    assert.equal((await stripeEvent({ STRIPE_WEBHOOK_SECRET: blank }, blank)).status, 500);
    assert.equal((await stripeEvent({ STRIPE_WEBHOOK_SECRET: "whsec_x", STRIPE_WEBHOOK_SECRET_TEST: blank }, blank)).status, 400);
  });
}

const squareEvent = (env, key, url) => {
  const raw = JSON.stringify({ type: "nothing.we.handle", data: {} });
  return world("square-webhook", { env: { ...BASE, ...env }, fetchImpl: noNetwork }).call({
    method: "POST", body: raw,
    headers: { "x-square-hmacsha256-signature": createHmac("sha256", key).update(url + raw).digest("base64") },
  });
};

for (const blank of BLANKS) {
  test(`Square: an event signed with the blank key ${JSON.stringify(blank)} is refused`, async () => {
    const url = "https://fn.test/square-webhook";
    assert.equal((await squareEvent({ SQUARE_WEBHOOK_SIGNATURE_KEY: blank, SQUARE_WEBHOOK_URL: url }, blank, url)).status, 400);
  });
}

test("control: both webhooks still believe the real key", async () => {
  const url = "https://fn.test/square-webhook";
  assert.equal((await stripeEvent({ STRIPE_WEBHOOK_SECRET: "whsec_x" }, "whsec_x")).status, 200);
  assert.equal((await squareEvent({ SQUARE_WEBHOOK_SIGNATURE_KEY: "k", SQUARE_WEBHOOK_URL: url + "\n" }, "k", url)).status, 200);
});

// Each clock: its own secret is blank, the shared one is what the caller holds.
const CLOCKS = [
  ["send-follow-ups", "FOLLOWUPS_TRIGGER_SECRET", {}],
  ["attention-sweep", "ATTENTION_SWEEP_TRIGGER_SECRET", {}],
  ["create-payment-link", "ATTENTION_SWEEP_TRIGGER_SECRET", { closeStaleLinks: true }],
];
for (const [fn, own, body] of CLOCKS) {
  const run = (env, held) => world(fn, { env: { ...BASE, ...env }, fetchImpl: noNetwork })
    .call({ method: "POST", headers: { "x-fenceflow-trigger": held }, body: JSON.stringify(body) }, "");
  test(`${fn}: a blank ${own} leaves the shared secret working`, async () => {
    for (const blank of ["", ...BLANKS]) {
      const res = await run({ [own]: blank, NOTIFY_TRIGGER_SECRET: "shared" }, "shared");
      assert.notEqual(res.status, 401, JSON.stringify(blank));
    }
  });
  test(`${fn}: with both blank nobody is let in, and a wrong secret is refused`, async () => {
    assert.equal((await run({ [own]: " ", NOTIFY_TRIGGER_SECRET: "\n" }, "x")).status, 503);
    assert.equal((await run({ [own]: " ", NOTIFY_TRIGGER_SECRET: "shared" }, "guess")).status, 401);
  });
}

test("the receipt says it is not set up instead of claiming a letter it cannot send", async () => {
  for (const bad of [{ MAIL_API_KEY: " " }, { MAIL_FROM: "\n" }]) {
    const w = world("payment-receipt", { fetchImpl: noNetwork,
      env: { ...BASE, NOTIFY_TRIGGER_SECRET: "shared", MAIL_API_KEY: "k", MAIL_FROM: "a@b.test", ...bad } });
    const res = await w.call({ method: "POST", headers: { "x-fenceflow-trigger": "shared" },
      body: JSON.stringify({ payment_id: "d0000000-0000-4000-8000-00000000000d" }) }, "");
    assert.equal(res.status, 503);
  }
});

test("the demo needs a pepper that is not blank, and a real one is never changed", async () => {
  const w = world("guest-trial", { env: { ...BASE, GUEST_TRIAL_PEPPER: " \n" }, fetchImpl: noNetwork });
  assert.equal((await w.post({ device_id: "0123456789abcdef" })).status, 503);
  // Trimming the value itself would forget every device already on file.
  assert.match(read("supabase/functions/guest-trial/index.ts"), /const pepper = env\("GUEST_TRIAL_PEPPER"\);/);
  assert.match(read("supabase/functions/guest-trial/index.ts"), /const env = \(k: string\) => Deno\.env\.get\(k\) \?\? "";/);
});

test("a customer's reply does not go to the office mail on blank receiving keys", async () => {
  const db = { from: () => { throw new Error("the database was asked"); } };
  const said = await customerReplyTo(db, { companyId: "c", companyEmail: "office@b.test",
    env: (n) => ({ MAIL_INBOUND_DOMAIN: "in.test", RESEND_WEBHOOK_SECRET: " ", RESEND_RECEIVING_KEY: "\n" })[n] });
  assert.equal(said.replyTo, "office@b.test");
});

test("no function reads a secret, a mail setting or the site address without trimming it", () => {
  // The Stripe signing secret is read on its own line (a128 holds it there) and
  // refused when blank on the next lines; the events above prove it.
  const excused = new Set(["stripe-webhook STRIPE_WEBHOOK_SECRET"]);
  const names = /Deno\.env\.get\("([A-Z_]*(?:TRIGGER_SECRET|WEBHOOK_SECRET(?:_TEST)?|SIGNATURE_KEY|WEBHOOK_URL|SETUP_TOKEN)|MAIL_[A-Z_]+|SITE_URL|SUPPORT_EMAIL)"\)([^\n]{0,14})/g;
  let seen = 0;
  const raw = [];
  for (const fn of readdirSync(new URL("../supabase/functions/", import.meta.url))) {
    if (fn.startsWith("_") || fn.includes(".")) continue;
    for (const [, name, after] of read(`supabase/functions/${fn}/index.ts`).matchAll(names)) {
      seen++;
      if (!after.startsWith(' ?? "").trim()') && !excused.has(`${fn} ${name}`)) raw.push(`${fn} ${name}`);
    }
  }
  assert.ok(seen > 30, `only ${seen} reads found; the pattern has gone blind`);
  // cleanDisplayName trims the sender's name itself.
  assert.deepEqual(raw.filter((r) => r !== "invite-crew MAIL_FROM_NAME" && r !== "invite-crew MAIL_FROM"), []);
});
