// Marking a job Declined closes its payment links, like cancelling does (owner
// decision 6, 2026-12-12). Before, an approved job marked Declined kept its
// deposit button, and a link already sent could still be paid.
//
// Runs the real edge functions and the page's own code on a fake database and a
// fake Stripe. The migration is read, not run: there is no Postgres here.
//   node --test --import ./scripts/sandbox/register.mjs tests/a546-declining-closes-the-payment-links.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { CO, JOB, TOKEN, read, world } from "./_edge-fn-world.mjs";
import { load, loadTL } from "./a27-pricelist-lib.mjs";

const HOUR = 3_600_000;
const ago = (hours) => new Date(Date.now() - hours * HOUR).toISOString();
const SECRET = "t".repeat(40);
const OFFICE = { Authorization: "Bearer office" };

function pay(job, { links = [{}], onCall } = {}) {
  const calls = [];
  const w = world("create-payment-link", { job: { status: "DECLINED", ...job }, env: { ATTENTION_SWEEP_TRIGGER_SECRET: SECRET },
    fetchImpl: async (url, init = {}) => {
      const path = new URL(url).pathname;
      calls.push(path);
      onCall?.(path, w.tables);
      const id = path.split("/").pop();
      if (path === "/v1/prices") return new Response(JSON.stringify({ id: "price_1" }));
      if (path === "/v1/payment_links") return new Response(JSON.stringify({ id: "plink_new", url: "https://pay.example.invalid/new", livemode: false }));
      if (path === "/v1/checkout/sessions") return new Response(JSON.stringify({ data: [], has_more: false }));
      return new Response(JSON.stringify({ id, active: false }));
    } });
  w.tables.job_payments = links.map((l, i) => ({ id: `p${i}`, company_id: CO, job_sync_id: JOB, status: "pending", kind: "deposit",
    amount_cents: 40000, processor: "stripe", livemode: false, external_id: "", stripe_id: `plink_${i}`,
    payment_url: `https://pay.example.invalid/${i}`, created_at: ago(72), ...l }));
  return { ...w, calls, status: () => w.tables.job_payments.map((p) => p.status) };
}
const sweep = (w) => w.post({ closeStaleLinks: true }, { "x-fenceflow-trigger": SECRET });

test("the office, the phone and the customer's own no each close the links of a Declined job", async () => {
  for (const [who, body, headers] of [
    ["office", { jobSyncId: JOB, closeOpenLinks: true }, OFFICE],
    ["database", { companyId: CO, jobSyncId: JOB, closeOpenLinks: true, openedBefore: ago(0) }, { "x-fenceflow-close-links": "s".repeat(64) }],
    ["customer", { quoteToken: TOKEN, closeOpenLinks: true }, {}],
  ]) {
    const w = pay({}, { links: [{}, { status: "paid" }] });
    const r = await w.post(body, headers);
    assert.equal(r.status, 200, who + JSON.stringify(r.body));
    assert.deepEqual(w.status(), ["superseded", "paid"], who);
    assert.ok(w.calls.includes("/v1/payment_links/plink_0"), who);
    const live = pay({ status: "ACCEPTED" });
    assert.equal((await live.post(body, headers)).status, 409, who + ": approved again before the request landed");
    assert.deepEqual([live.status(), live.calls], [["pending"], []], who);
  }
});

test("the hourly step tries again, but leaves a link made today for a fresh quote", async () => {
  const w = pay({ quote_approved_at: null }, { links: [{ created_at: ago(30) }, { created_at: ago(2) }] });
  assert.equal((await sweep(w)).body.closed, 1);
  assert.deepEqual(w.status(), ["superseded", "pending"]);
  const kept = pay({ cancelled_at: ago(60) }, { links: [{ created_at: ago(48) }] });
  assert.equal((await sweep(kept)).body.closed, 0, "cancelled as well: asked for the part that was kept");
});

test("an approved job marked Declined takes no money from its quote page, even one opened before", async () => {
  const w = pay({}, { links: [] });
  assert.deepEqual(await w.post({ quoteToken: TOKEN, kind: "deposit" }), { status: 409, body: { code: "quote_unavailable" } });
  assert.deepEqual(w.calls, []);
  const ok = pay({ status: "ACCEPTED" }, { links: [] });
  assert.equal((await ok.post({ quoteToken: TOKEN, kind: "deposit" })).status, 200, "control: approved again, so Accepted");
});

test("a link made in the moment the job is declined is closed again; one for a fresh quote is not", async () => {
  const ask = (w) => w.post({ jobSyncId: JOB, amountCents: 40000, kind: "deposit" }, OFFICE);
  const raced = pay({ status: "ACCEPTED" }, { links: [], onCall: (p, t) => { if (p === "/v1/payment_links") t.jobs = [{ ...t.jobs[0], status: "DECLINED" }]; } });
  const r = await ask(raced);
  assert.deepEqual([r.status, r.body.code], [409, "job_declined"]);
  assert.deepEqual(raced.status(), ["superseded"]);
  assert.equal((await ask(pay({}, { links: [] }))).status, 200);
});

test("quote-view: no button, no other way to pay and no next step after a yes; a plain no can still become a yes", async () => {
  const conn = { company_id: CO, processor: "square", external_id: "M1", access_token: "TESTONLY" };
  const view = async (job) => (await world("quote-view", { conn, job }).call({})).json();
  const live = await view({ status: "ACCEPTED" });
  assert.equal(live.paymentsReady, true, "control");
  assert.equal("paymentsStopped" in live, false);
  const over = await view({ status: "DECLINED" });
  assert.deepEqual([over.paymentsReady, over.paymentsStopped, "payLink" in over], [false, true, false]);
  assert.ok(over.approvedAt, "what she agreed to still shows");
  const no = await view({ status: "DECLINED", quote_approved_at: null });
  assert.deepEqual([no.paymentsReady, "paymentsStopped" in no], [true, false], "approving makes it Accepted, and then she may pay");
  assert.match(read("website/quote.html"), /textContent=q\.paymentsStopped \? '' : tr\(nextStepsKey\(q\)\)/);
});

test("quote-view asks for it once her no is written, and only then", async () => {
  const sent = [];
  const w = world("quote-view", { env: { SUPABASE_URL: "https://db.test" }, job: { status: "SENT", quote_approved_at: null },
    fetchImpl: async (url, init) => { sent.push([String(url), JSON.parse(init.body), w.tables.jobs[0].status]); return new Response("{}"); } });
  assert.equal((await w.post({ action: "decline", phone4: "0000" })).status, 400);
  assert.equal(sent.length, 0);
  assert.equal((await w.post({ action: "decline", phone4: "4321" })).status, 200);
  assert.deepEqual(sent, [["https://db.test/functions/v1/create-payment-link", { quoteToken: TOKEN, closeOpenLinks: true }, "DECLINED"]]);
});

test("the office: a Declined job's sheet shows links still open, and a failed close says what to do", async () => {
  const notes = [], states = [];
  const page = (job, end) => load(["loadCancelledLinks", "closeLinksOfDeletedJob"], {
    paintCancelLinks() {}, canEdit: () => true, hasPerm: () => true, tr: (k, ...a) => [k, ...a].join("|"), savedNote: (t) => notes.push(t),
    setCancelLinks: (j, state, n, total) => states.push([state, n, total]), closeCancelledLinks: async () => end,
    db: { from: () => { const q = { select: () => q, eq: () => q, then: (ok) => ok({ data: [{ amount_cents: 40000, payment_url: "x" }], error: null }) }; return q; } },
  }, "let cancelLinks = null;");
  await page().loadCancelledLinks({ sync_id: JOB, status: "DECLINED" });
  await page().loadCancelledLinks({ sync_id: JOB, status: "ACCEPTED" });
  assert.deepEqual(states, [["open", 1, 400]]);
  await page(null, "closed").closeLinksOfDeletedJob({ sync_id: JOB, customer_name: "Pat" }, "jobDeclinedLinksOpen");
  await page(null, "failed").closeLinksOfDeletedJob({ sync_id: JOB, customer_name: "Pat" }, "jobDeclinedLinksOpen");
  assert.deepEqual(notes, ["jobDeclinedLinksOpen|Pat"]);
  const TL = loadTL();
  for (const lang of ["en", "es", "fr"]) {
    assert.equal(TL[lang].jobDeclinedLinksOpen.split("%s").length, 2, lang);
    assert.ok(TL[lang].jobDeclinedLinksOpen.includes(TL[lang].cancelLinksBtn), lang + ": it names the button as the button is named");
  }
});

test("r88: the database asks only when a job becomes Declined, through r85's own request", () => {
  const sql = read("supabase_r88_declining_closes_the_links.sql").replace(/--[^\n]*/g, "").replace(/\s+/g, " ");
  assert.match(sql, /after update of status on public\.jobs for each row when \(old\.status is distinct from 'DECLINED' and new\.status = 'DECLINED' and new\.cancelled_at is null\) execute function public\.close_links_when_job_is_over\(\);/);
  assert.match(sql, /to_regprocedure\('public\.close_links_when_job_is_over\(\)'\) is null then raise exception/);
  assert.doesNotMatch(sql, /jobs_close_payment_links\b/, "r85's trigger is left alone");
  assert.doesNotMatch(sql, /\b(update|insert into|delete from) public\./i, "it changes no rows");
  assert.match(read("supabase_r85_cancelling_anywhere_closes_the_links.sql"), /create or replace function public\.close_links_when_job_is_over\(\)/);
});
