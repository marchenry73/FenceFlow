// a805: "Connect my Stripe account" cannot switch a company's cards off.
//
// create-payment-link answers 501 for a company with its own Stripe account
// (nothing would record the payment), and paymentsReadyFrom takes the card
// button off the quote page. stripe-connect wrote exactly that account id when
// the round trip finished. Runs the real function on a fake database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CO, world } from "./_edge-fn-world.mjs";
import { paymentsReadyFrom } from "../supabase/functions/_shared/payments-ready.ts";

const ENV = { STRIPE_CONNECT_CLIENT_ID: "ca_test", STRIPE_SECRET_KEY: "placeholder", STRIPE_CONNECT_REDIRECT_URI: "https://fn.test/cb" };
const working = () => ({ company_id: CO, processor: "stripe", external_id: "", access_token: null, refresh_token: null });
const asOwner = { headers: { Authorization: "Bearer t" } };

test("starting it is refused before anything is written, and says cards are untouched", async () => {
  const w = world("stripe-connect", { conn: working(), env: ENV });
  const res = await w.call(asOwner, "action=start");
  assert.equal(res.status, 501);
  assert.match((await res.json()).error, /not ready yet.*Nothing was changed/);
  assert.deepEqual(w.tables.payment_connections[0], working());
});

test("a round trip begun before this rule changes nothing either", async () => {
  const parked = { ...working(), refresh_token: "pending:s1" };
  const w = world("stripe-connect", { conn: { ...parked }, env: ENV,
    fetchImpl: async () => { throw new Error("Stripe was asked"); } });
  const res = await w.call({}, "action=callback&code=c&state=s1");
  assert.equal(new URL(res.headers.get("location")).searchParams.get("stripe"), "failed");
  const row = w.tables.payment_connections[0];
  assert.deepEqual(row, parked);
  assert.equal(paymentsReadyFrom(row, "crew"), true, "the card button is still there");
});

test("control: with the connected-account webhook in place it starts", async () => {
  const w = world("stripe-connect", { conn: working(), env: { ...ENV, STRIPE_CONNECT_WEBHOOK_SECRET: "placeholder" } });
  const res = await w.call(asOwner, "action=start");
  assert.equal(res.status, 200);
  assert.match((await res.json()).url, /^https:\/\/connect\.stripe\.com\/oauth\/authorize/);
});

test("why: an account of its own is what takes the card button away", () => {
  assert.equal(paymentsReadyFrom({ ...working(), external_id: "acct_1" }, "crew"), false);
});
