// "Pay the deposit" on a quote page opened before the office changed the
// drawing. The change withdraws her approval (reapp_withdraw_approval clears
// quote_approved_at and sets reapproval_required_at), and the payment door
// answered as for a quote that does not exist: "That quote is no longer
// available". The page's own "approve the new price first" sentence was never
// reached. Now the door says the price is waiting for her yes; nothing is made.
//
// Runs the real edge function on a fake database and a fake Stripe.
//   node --test --import ./scripts/sandbox/register.mjs tests/a786-pay-on-a-page-opened-before-the-drawing-changed.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { TOKEN, read, world } from "./_edge-fn-world.mjs";

const WITHDRAWN = { quote_approved_at: null, reapproval_required_at: "2026-12-20T12:00:00Z", accepted_total: 5000, status: "ACCEPTED" };

function pay(job) {
  const calls = [];
  const w = world("create-payment-link", { job,
    fetchImpl: async (url) => {
      const path = new URL(url).pathname;
      calls.push(path);
      if (path === "/v1/prices") return new Response(JSON.stringify({ id: "price_1" }));
      if (path === "/v1/payment_links") return new Response(JSON.stringify({ id: "plink_new", url: "https://pay.example.invalid/new", livemode: false }));
      return new Response(JSON.stringify({ data: [], has_more: false }));
    } });
  return { ...w, calls };
}
const ask = (w, kind = "deposit") => w.post({ quoteToken: TOKEN, kind });

test("an approval the drawing change withdrew is answered as a new price to approve, and no link is made", async () => {
  const w = pay(WITHDRAWN);
  const r = await ask(w);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, "reapproval_pending");
  assert.match(r.body.error, /approve the new price/);
  assert.deepEqual(w.calls, [], "nothing asked of Stripe");
  assert.equal((await ask(pay(WITHDRAWN), "balance")).body.code, "reapproval_pending", "the balance button too");
});

test("everything else that was never approved still reads as unavailable", async () => {
  for (const [why, job] of [
    ["never approved", { quote_approved_at: null }],
    ["deleted", { ...WITHDRAWN, deleted_at: "2026-12-21T00:00:00Z" }],
    ["declined after the withdrawal", { ...WITHDRAWN, status: "DECLINED" }],
  ]) {
    const r = await ask(pay(job));
    assert.equal(r.body.code, "quote_unavailable", why + JSON.stringify(r.body));
  }
  const cancelled = await ask(pay({ ...WITHDRAWN, cancelled_at: "2026-12-21T00:00:00Z" }));
  assert.deepEqual([cancelled.status, cancelled.body.code], [409, "job_cancelled"], "cancelled is said as cancelled, not as a price to approve");
});

test("control: approved again, the same button opens the payment page", async () => {
  const w = pay({ ...WITHDRAWN, quote_approved_at: "2026-12-22T12:00:00Z", reapproval_required_at: null });
  const r = await ask(w);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.url);
});

test("the quote page says its own sentence for the code, in every language", () => {
  const page = read("website/quote.html");
  assert.match(page, /if\(j\.code==='reapproval_pending'\) throw new Error\(tr\('approveNewPriceFirst'\)\);/);
  assert.equal((page.match(/approveNewPriceFirst: '/g) || []).length, 3, "en, es, fr");
});
