// a817: a Connect webhook secret of only spaces or a line end is not "set".
//
// a805 keeps stripe-connect shut until the connected-account webhook exists,
// because finishing the round trip takes the card button off the quote page.
// A secret pasted as a blank line passed `!value` and opened the door.
// Runs the real function on a fake database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CO, world } from "./_edge-fn-world.mjs";

const ENV = { STRIPE_CONNECT_CLIENT_ID: "ca_test", STRIPE_SECRET_KEY: "placeholder", STRIPE_CONNECT_REDIRECT_URI: "https://fn.test/cb" };
const working = () => ({ company_id: CO, processor: "stripe", external_id: "", access_token: null, refresh_token: null });
const asOwner = { headers: { Authorization: "Bearer t" } };

for (const blank of [" ", "\n", " \t\r\n "]) {
  test(`a secret of ${JSON.stringify(blank)} still refuses to start, and writes nothing`, async () => {
    const w = world("stripe-connect", { conn: working(), env: { ...ENV, STRIPE_CONNECT_WEBHOOK_SECRET: blank } });
    const res = await w.call(asOwner, "action=start");
    assert.equal(res.status, 501);
    assert.match((await res.json()).error, /not ready yet.*Nothing was changed/);
    assert.deepEqual(w.tables.payment_connections[0], working());
  });
}

test("a blank secret sends a returning round trip back as failed, Stripe never asked", async () => {
  const parked = { ...working(), refresh_token: "pending:s1" };
  const w = world("stripe-connect", { conn: { ...parked }, env: { ...ENV, STRIPE_CONNECT_WEBHOOK_SECRET: "  " },
    fetchImpl: async () => { throw new Error("Stripe was asked"); } });
  const res = await w.call({}, "action=callback&code=c&state=s1");
  assert.equal(new URL(res.headers.get("location")).searchParams.get("stripe"), "failed");
  assert.deepEqual(w.tables.payment_connections[0], parked);
});

test("control: a real secret with spaces around it still starts", async () => {
  const w = world("stripe-connect", { conn: working(), env: { ...ENV, STRIPE_CONNECT_WEBHOOK_SECRET: " whsec_x\n" } });
  const res = await w.call(asOwner, "action=start");
  assert.equal(res.status, 200);
});
