// THE FREE MONTH IS NEVER CUT SHORT BY PICKING A PLAN.
//
// Signing up gives 30 free days (companies.trial_ends_at, supabase_r75). The
// welcome page offers the plans on the first day and says the price is what it
// costs AFTER that month. create-checkout-session told Stripe 14 days whatever
// was left, so an owner who picked a plan on day 1 was charged on day 15. The
// webhook then wrote Stripe's date over the month's own.
//
// This runs the real function and reads what it asks Stripe for.
//
// OFFLINE-BY-DECLARATION: fetch and the database client are stand-ins.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const CO = "c0000000-0000-4000-8000-000000000001";
const DAY = 86_400_000;
const SRC = readFileSync(new URL("../supabase/functions/create-checkout-session/index.ts", import.meta.url), "utf8");

function load(db, fetchImpl) {
  const js = stripTypeScriptTypes(SRC
    .replace("constructor(message: string, readonly status: number, readonly code?: string) {\n    super(message);",
      "status; code; constructor(message, status, code) {\n    super(message); this.status = status; this.code = code;"))
    .replace(/^import\s*\{[^}]*\}\s*from\s*"[^"]+";?[ \t]*$/gm, "").replace(/^export /gm, "");
  let handler;
  new Function("Deno", "fetch", "createClient", js)(
    { env: { get: (k) => (k === "SITE_URL" ? "https://site.test" : "placeholder") }, serve: (h) => { handler = h; } },
    fetchImpl, () => db);
  return handler;
}

/** Picks a plan for a company and returns the checkout form Stripe was sent. */
async function checkoutFor(company, subscriptions = []) {
  const row = { id: CO, name: "Co", stripe_customer_id: "cus_1", stripe_subscription_id: null, pass_card_fee: false, ...company };
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: "U", email: "o@example.test" } }, error: null }) },
    from(table) {
      let cols = "", count = false;
      const q = {
        select: (c, o) => { cols = c; count = !!o?.head; return q; },
        eq: () => q,
        // Only the columns asked for, as the database answers: a column the
        // function forgets to read must not reach it by accident.
        single: async () => table === "profiles"
          ? { data: { company_id: CO, role: "OWNER" }, error: null }
          : { data: Object.fromEntries(cols.split(",").map((c) => [c.trim(), row[c.trim()] ?? null])), error: null },
        then: (ok, bad) => Promise.resolve(count ? { count: 1, error: null } : { data: [], error: null }).then(ok, bad),
      };
      return q;
    },
  };
  let form = null;
  const fetchImpl = async (url, init) => {
    const path = new URL(url).pathname.replace("/v1", "");
    if (path.startsWith("/prices/")) return Response.json({ metadata: { plan: "Crew" }, recurring: { interval: "month" }, unit_amount: 9900 });
    if (path === "/subscriptions") return Response.json({ data: subscriptions });
    if (path === "/checkout/sessions" && init.method === "POST") {
      form = Object.fromEntries(init.body);
      return Response.json({ id: "cs_1", created: 1, status: "open", mode: "subscription", metadata: { plan: "Crew" }, url: "https://pay.test/cs_1" });
    }
    if (path === "/checkout/sessions") return Response.json({ has_more: false, data: [] });
    throw new Error("unexpected call: " + init.method + " " + path);
  };
  const res = await load(db, fetchImpl)(new Request("https://fn.test/x", {
    method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify({ priceId: "price_crew" }) }));
  const answer = await res.json();
  assert.equal(answer.url, "https://pay.test/cs_1", JSON.stringify(answer));
  return form;
}

const trialDays = async (...a) => (await checkoutFor(...a))["subscription_data[trial_period_days]"];
const inDays = (n) => new Date(Date.now() + n * DAY).toISOString();

test("a plan picked on the first day is first charged when the free month ends", async () => {
  assert.equal(await trialDays({ trial_ends_at: inDays(30) }), "30");
});

test("a part of a day left counts as a whole one, so the charge is never early", async () => {
  assert.equal(await trialDays({ trial_ends_at: inDays(20.2) }), "21");
});

test("a plan picked late in the free month waits only the days left", async () => {
  assert.equal(await trialDays({ trial_ends_at: inDays(5) }), "5");
  assert.equal(await trialDays({ trial_ends_at: inDays(0.3) }), "1");
});

test("a plan picked after the free month is charged at once: no extra 14 days", async () => {
  for (const ends of [inDays(-1), inDays(-40), new Date().toISOString()]) {
    const form = await checkoutFor({ trial_ends_at: ends });
    assert.equal("subscription_data[trial_period_days]" in form, false, String(ends));
  }
});

test("a company with no free month on record still gets the 14 days it always had", async () => {
  for (const ends of [null, "not a date"]) {
    assert.equal(await trialDays({ trial_ends_at: ends }), "14", String(ends));
  }
});

test("longer free time given by staff is kept, up to the most Stripe takes", async () => {
  assert.equal(await trialDays({ trial_ends_at: inDays(90) }), "90");
  assert.equal(await trialDays({ trial_ends_at: inDays(3650) }), "730");
});

test("a company that had a subscription before still gets no second trial", async () => {
  const form = await checkoutFor({ trial_ends_at: inDays(30) }, [{ id: "sub_old", status: "canceled" }]);
  assert.equal("subscription_data[trial_period_days]" in form, false);
});
