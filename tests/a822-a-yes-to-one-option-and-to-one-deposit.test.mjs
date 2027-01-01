// a822: four things a customer could meet on the quote page (review of 31 Dec).
//
// 1. Good / Better / Best: every option's letter has its own pay link. She
//    chose Better, went back to the Good letter and paid there: the money was
//    on a job nobody is building and Better still asked for its deposit.
// 2. The deposit raised while her page sat open: she pressed "Approve & pay
//    $1,000" and the card page asked for $2,000.
// 3. A new yes by typed name kept the drawing made for the old price.
// 4. Somebody else approved first: her own drawing stood under their name.
//
// The real functions on a fake database and a fake Stripe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { APPROVED, CO, JOB, TOKEN, read, world } from "./_edge-fn-world.mjs";

const HOUR = 3_600_000;
const ago = (hours) => new Date(Date.now() - hours * HOUR).toISOString();
const GROUP = "e0000000-0000-4000-8000-0000000000aa";
const JOB2 = "a0000000-0000-4000-8000-00000000000b", TOKEN2 = "b0000000-0000-4000-8000-00000000000c";
const SECRET = "t".repeat(40);

/** `job` is Good, with a link in its letter; `other` is Better. */
function pay({ job = {}, other = {}, links = [{}] } = {}) {
  const calls = [];
  const w = world("create-payment-link", { env: { ATTENTION_SWEEP_TRIGGER_SECRET: SECRET },
    job: { status: "SENT", quote_approved_at: null, option_group: GROUP, ...job },
    fetchImpl: async (url) => {
      const path = new URL(url).pathname;
      calls.push(path);
      return Response.json(path === "/v1/checkout/sessions" ? { data: [], has_more: false } : { id: path.split("/").pop(), active: false });
    } });
  w.tables.jobs.push({ ...w.tables.jobs[0], id: "job-2", sync_id: JOB2, quote_token: TOKEN2, status: "ACCEPTED", quote_approved_at: ago(1), ...other });
  w.tables.job_payments = links.map((l, i) => ({ id: `p${i}`, company_id: CO, job_sync_id: JOB, status: "pending", kind: "deposit",
    amount_cents: 40000, processor: "stripe", livemode: false, external_id: "", stripe_id: `plink_${i}`,
    payment_url: `https://pay.example.invalid/${i}`, created_at: ago(72), ...l }));
  return { ...w, calls, status: () => w.tables.job_payments.map((p) => p.status) };
}
const ask = (w) => w.post({ quoteToken: TOKEN, closeOpenLinks: true });
const sweep = (w) => w.post({ closeStaleLinks: true }, { "x-fenceflow-trigger": SECRET });

test("a yes to another option closes this one's link, at once and by the hourly step", async () => {
  for (const [who, go] of [["at once", ask], ["hourly", sweep]]) {
    const w = pay({ links: [{}, { status: "paid" }, { created_at: ago(0) }] });
    const r = await go(w);
    assert.equal(r.status, 200, who + JSON.stringify(r.body));
    assert.deepEqual(w.status(), ["superseded", "paid", "pending"], who + ": one made after her yes is the office's own");
    assert.ok(w.calls.includes("/v1/payment_links/plink_0"), who);
  }
});

test("signed in person, or waiting for a new yes, counts as chosen too", async () => {
  for (const other of [{ quote_approved_at: null, signed_at: ago(1) }, { quote_approved_at: null, reapproval_required_at: ago(1) }]) {
    const w = pay({ other });
    await sweep(w);
    assert.deepEqual(w.status(), ["superseded"], JSON.stringify(other));
  }
});

test("with no other option chosen nothing is closed, whoever asks", async () => {
  for (const [what, set] of Object.entries({
    "nothing chosen": { other: { quote_approved_at: null, status: "SENT" } },
    "the other was declined since": { other: { status: "DECLINED" } },
    "the other was cancelled": { other: { cancelled_at: ago(0) } },
    "the other was deleted": { other: { deleted_at: ago(0) } },
    "another quote": { other: { option_group: "e0000000-0000-4000-8000-0000000000bb" } },
    "no options": { job: { option_group: null }, other: { option_group: null } },
    "this one is the chosen one": { job: { quote_approved_at: APPROVED, status: "ACCEPTED" }, other: { quote_approved_at: null } },
  })) {
    for (const go of [ask, sweep]) {
      const w = pay(set);
      const r = await go(w);
      assert.equal(r.status, go === ask ? 409 : 200, what);
      assert.deepEqual([w.status(), w.calls], [["pending"], []], what);
    }
  }
});

/** quote-view for one unapproved quote; `sent` is what it asked of other functions. */
function view(job = {}) {
  const sent = [];
  const w = world("quote-view", { env: { SUPABASE_URL: "https://db.test" },
    job: { status: "SENT", quote_approved_at: null, accepted_total: null, signed_at: null, quote_approved_signature_path: null, ...job },
    fetchImpl: async (url, init) => { sent.push([String(url).split("/").pop(), JSON.parse(init.body)]); return Response.json({}); } });
  return { ...w, sent, approve: (over = {}) => w.post({ action: "approve", name: "Pat Buyer", phone4: "4321", total: 1000, ...over }) };
}

test("quote-view asks for the other options' links to be closed once her yes is written", async () => {
  const w = view({ option_group: GROUP });
  w.tables.jobs.push({ ...w.tables.jobs[0], id: "job-2", sync_id: JOB2, quote_token: TOKEN2 });
  const r = await w.approve();
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(w.sent.filter(([fn]) => fn === "create-payment-link"), [["create-payment-link", { quoteToken: TOKEN2, closeOpenLinks: true }]]);
  const alone = view();
  assert.equal((await alone.approve()).status, 200);
  assert.deepEqual(alone.sent.filter(([fn]) => fn === "create-payment-link"), [], "a quote with no options asks nothing");
});

test("a deposit raised while her page sat open is not agreed to", async () => {
  const w = view({ deposit_amount: 800 });
  const r = await w.approve({ deposit: 400 });
  assert.deepEqual([r.status, r.body.code], [409, "quote_changed"]);
  assert.equal(w.tables.jobs[0].quote_approved_at, null);
  assert.equal((await view({ deposit_amount: 800 }).approve({ deposit: 800 })).status, 200);
  assert.equal((await view({ deposit_amount: 800 }).approve()).status, 200, "a page opened before this sends none");
  // The page sends what it prints.
  assert.match(read("website/quote.html"), /action:'approve',name,phone4,total:quote\?quote\.total:undefined,\s*deposit:quote\?quote\.deposit:undefined,/);
  assert.match(read("supabase/functions/quote-view/index.ts"), /const deposit = money\.asked;/);
});

test("a yes by typed name does not stand over the drawing made for the old price", async () => {
  const w = view({ quote_approved_signature_path: "old/drawing.png", reapproval_required_at: ago(1) });
  assert.equal((await w.approve()).status, 200);
  assert.equal(w.tables.jobs[0].quote_approved_signature_path, null);
});

test("her own drawing is kept on the page only when the yes is hers", () => {
  const line = read("website/quote.html").match(/if\(signatureDataUrl && [^\n]*lastDrawnSignatureDataUrl=signatureDataUrl;/)?.[0];
  assert.ok(line);
  const kept = (approvedBy) => new Function("signatureDataUrl", "j", "name", `let lastDrawnSignatureDataUrl=''; ${line} return lastDrawnSignatureDataUrl;`)("png", { approvedBy }, "Ben");
  assert.deepEqual([kept("Ben"), kept(undefined), kept("Ana")], ["png", "png", ""]);
});
