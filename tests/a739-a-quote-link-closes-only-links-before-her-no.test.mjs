// The quote link's "close my links" on a Declined job (create-payment-link, door
// two) closed every open link, though the hourly step gives a link made for a
// fresh quote a day of grace. Anyone holding the old link could send it and
// switch off the deposit link the office had just sent with the new quote.
// Now: the links made before the customer's own no (quote_declines.declined_at);
// with no such date (the office declined it) the hourly step's day of grace.
//
// Runs the real edge function on a fake database and a fake Stripe.
//   node --test --import ./scripts/sandbox/register.mjs tests/a739-a-quote-link-closes-only-links-before-her-no.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { CO, JOB, TOKEN, read, world } from "./_edge-fn-world.mjs";

const HOUR = 3_600_000;
const ago = (hours) => new Date(Date.now() - hours * HOUR).toISOString();

function pay(createdHoursAgo, { declinedHoursAgo, declineReadError } = {}) {
  const calls = [];
  const w = world("create-payment-link", {
    job: { status: "DECLINED" },
    readErrors: declineReadError ? { quote_declines: declineReadError } : undefined,
    fetchImpl: async (url) => {
      const path = new URL(url).pathname;
      calls.push(path);
      return new Response(JSON.stringify({ id: path.split("/").pop(), active: false }));
    },
  });
  w.tables.job_payments = createdHoursAgo.map((h, i) => ({ id: `p${i}`, company_id: CO, job_sync_id: JOB, status: "pending",
    kind: "deposit", amount_cents: 40000, processor: "stripe", livemode: false, external_id: "", stripe_id: `plink_${i}`,
    payment_url: `https://pay.example.invalid/${i}`, created_at: ago(h) }));
  w.tables.quote_declines = declinedHoursAgo == null ? []
    : [{ company_id: CO, job_sync_id: JOB, declined_at: ago(declinedHoursAgo), reason: null, phone_checked: true }];
  const close = () => w.post({ quoteToken: TOKEN, closeOpenLinks: true }, {});
  return { w, calls, close, status: () => w.tables.job_payments.map((p) => p.status) };
}

test("her no closes the links sent before it, and leaves the one the office sent since with a fresh quote", async () => {
  const p = pay([30, 3, 1], { declinedHoursAgo: 2 });
  const r = await p.close();
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(p.status(), ["superseded", "superseded", "pending"]);
  assert.equal(p.calls.includes("/v1/payment_links/plink_2"), false, "the new link was never touched at Stripe");
});

test("right after her no (quote-view's own call), a link sent minutes before is closed", async () => {
  const p = pay([0.1], { declinedHoursAgo: 0 });
  assert.equal((await p.close()).status, 200);
  assert.deepEqual(p.status(), ["superseded"]);
});

test("declined by the office (no date of hers): a day of grace, as the hourly step", async () => {
  const p = pay([30, 2]);
  assert.equal((await p.close()).status, 200);
  assert.deepEqual(p.status(), ["superseded", "pending"]);
});

test("a failed read of her no closes fewer, never more", async () => {
  const p = pay([30, 2], { declineReadError: { code: "XX000", message: "planted" } });
  assert.equal((await p.close()).status, 200);
  assert.deepEqual(p.status(), ["superseded", "pending"]);
});

test("the office's own close is unchanged: every open link on a Declined job", async () => {
  const p = pay([30, 2, 0.1], { declinedHoursAgo: 5 });
  const r = await p.w.post({ jobSyncId: JOB, closeOpenLinks: true }, { Authorization: "Bearer office" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(p.status(), ["superseded", "superseded", "superseded"]);
});

test("the source: door two passes the cutoff only for a Declined job; a request to cancel keeps its own date", () => {
  const src = read("supabase/functions/create-payment-link/index.ts");
  assert.match(src, /declined \? await linksOpenedBeforeHerNo\(admin, qjob\) : Infinity, declined \? "over" : "asked"/);
  assert.match(src, /from\("quote_declines"\)\.select\("declined_at"\)/);
});
