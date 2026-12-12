// Review of the quote page work (r83 expiry, r84 asking to cancel).
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a528-the-quote-page-is-honest-when-things-go-wrong.test.mjs
//
// THE DEFECTS.
//  - One failed database read told a homeowner her quote was "no longer
//    available", or showed it with a piece missing and a total too low.
//  - A job agreed on the phone "expired" after 30 days, and every way to pay
//    went with it, even once the fence was up.
//  - An ordinary edit on the owner's phone restarted the 30 days.
//  - After asking to cancel she was still offered "Approve and pay".
//  - A request nobody closed refused the balance on a finished fence, and made
//    a contract signed later refundable in full for ever.
//
// The real functions run on a fake database. The SQL is not run by Postgres:
// its condition is read out of the file and worked out here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { CO, JOB, TOKEN, read, world } from "./_edge-fn-world.mjs";

const DOWN = { code: "57014", message: "canceling statement due to statement timeout" };
const ago = (days) => new Date(Date.now() - days * 864e5).toISOString();
const view = async (w) => { const r = await w.call(); return { status: r.status, body: await r.json() }; };
const ask = { company_id: CO, job_sync_id: JOB, asked_at: ago(1), resolved_at: null };
const approve = { action: "approve", name: "Pat Customer", phone4: "4321", total: 1000 };

// ============================================================ failed reads ====

test("control: the quote opens", async () => {
  const r = await view(world("quote-view"));
  assert.equal(r.status, 200);
  assert.equal(r.body.total, 1000);
});

for (const what of ["jobs", "company_allowed", "companies", "fence_runs", "estimate_line_items", "payment_connections"]) {
  test(`when ${what} cannot be read she is asked to try again, not told the quote is gone`, async () => {
    const w = world("quote-view", { readErrors: { [what]: DOWN } });
    const r = await view(w);
    assert.deepEqual([r.status, r.body.code], [500, "try_again"]);
    if (what !== "jobs") assert.equal(w.tables.jobs[0].quote_viewed_at, undefined, "not counted as opened");
  });
}

test("extra work that cannot be read does not become a lower price", async () => {
  const r = await view(world("quote-view", { job: { accepted_total: 1000 }, readErrors: { change_orders: DOWN } }));
  assert.equal(r.status, 500);
});

test("a quote that really is gone, or a company switched off, still answers 404", async () => {
  assert.equal((await view(world("quote-view", { job: { deleted_at: ago(1) } }))).status, 404);
  assert.equal((await view(world("quote-view", { job: { quote_token: "other" } }))).status, 404);
});

test("the card page does not call a quote gone because a read failed", async () => {
  const r = await world("create-payment-link", { readErrors: { jobs: DOWN } }).post({ quoteToken: TOKEN, kind: "deposit" });
  assert.deepEqual([r.status, r.body.code], [500, "quote_unreadable"]);
});

// ========================================================== agreed by phone ====

test("a job the office marked accepted or finished never expires", async () => {
  const old = { quote_approved_at: null, quote_sent_at: ago(200), quote_last_sent_at: ago(200) };
  assert.equal((await view(world("quote-view", { job: { ...old, status: "SENT" } }))).body.approvalBlocked, "quote_expired", "control");
  for (const status of ["ACCEPTED", "COMPLETED"]) {
    const { body } = await view(world("quote-view", { job: { ...old, status } }));
    assert.deepEqual(["validUntil" in body, body.approvalBlocked], [false, null], status);
  }
  const DASH = read("website/dashboard.html");
  const at = DASH.indexOf("function quoteExpiryOf("), office = new Function(`${DASH.slice(at, DASH.indexOf("\n}", at) + 2)} return quoteExpiryOf;`)();
  const sent = { quote_sent_at: ago(200), quote_last_sent_at: ago(200) };
  assert.equal(office({ status: "SENT" }, sent, Date.now()).expired, true, "control");
  for (const status of ["ACCEPTED", "COMPLETED"]) assert.equal(office({ status }, sent, Date.now()).validUntil, null, status);
});

// =========================================================== asked to cancel ====

test("an approval is refused while her request to cancel is waiting, and costs no phone try", async () => {
  const again = { quote_approved_at: null, reapproval_required_at: ago(3), accepted_total: 1000 };
  const w = world("quote-view", { job: again, asks: [ask] });
  const r = await w.post(approve);
  assert.deepEqual([r.status, r.body.code, r.body.askedAt], [409, "cancel_requested", ask.asked_at]);
  assert.equal(w.tables.jobs[0].quote_approved_at, null);
  const kept = world("quote-view", { job: again, asks: [{ ...ask, resolved_at: ago(0) }] });
  assert.equal((await kept.post(approve)).status, 200, "control: the office closed the request");
});

test("the page takes the approve box away and says why, in her language", async () => {
  const PAGE = read("website/quote.html");
  const fn = (name) => {
    const at = PAGE.indexOf("function " + name + "(");
    return (PAGE.slice(at - 6, at) === "async " ? "async " : "") + PAGE.slice(at, PAGE.indexOf("\n}", at) + 2);
  };
  const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);
  for (const [lang, said] of [["en", /^You asked to cancel/], ["es", /^Usted pidió cancelar/], ["fr", /^Vous avez demandé l’annulation/]]) {
    const els = {}, $ = (id) => (els[id] ??= { style: {}, textContent: "", value: "" });
    $("signName").value = "Pat Customer";
    const w = world("quote-view", { job: { quote_approved_at: null, reapproval_required_at: ago(3), accepted_total: 1000, phone: "" }, asks: [ask] });
    const api = new Function("$", "quote", "LANG", "fetch", `${TABLE}
      const API='https://fn.test', token='${TOKEN}'; let sigMode='type', approved=false;
      const markApproved=()=>{ approved=true; };
      ${PAGE.match(/const friendly=[\s\S]*?;\n/)[0]}
      ${["tr", "cancelledText", "expiredText", "renderCancelAsk", "doApprove"].map(fn).join("\n")}
      return { doApprove, approved: () => approved };`)($, { total: 1000, company: { name: "Test Fence Co" }, cancelRequest: { askedAt: null } }, lang, (_u, init) => w.call(init));
    await api.doApprove(false);
    assert.equal(api.approved(), false);
    assert.equal(els.approveBox.style.display, "none");
    assert.equal(els.cancelAskDone.style.display, "");
    assert.match(els.cancelAskDone.textContent, said);
  }
});

test("once the fence is up, an unanswered request does not refuse the balance her page asks for", async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ id: "plink_1", active: true, livemode: false, url: "https://pay.test/1", data: [] }));
  const pay = (status) => world("create-payment-link", { fetchImpl, job: { status }, asks: [ask] }).post({ quoteToken: TOKEN, kind: "balance" });
  assert.equal((await pay("COMPLETED")).status, 200);
  assert.equal((await pay("ACCEPTED")).body.code, "cancel_requested", "control: before it is built, still refused");
});

// ============================================================ the migrations ====

test("r83: a send restarts the 30 days, an ordinary edit on a phone does not", () => {
  const sql = read("supabase_r83_quotes_expire.sql").replace(/\r\n/g, "\n").replace(/--.*$/gm, "");
  const body = sql.slice(sql.indexOf("function public.stamp_quote_last_sent()"));
  const ofASend = [...body.match(/of_a_send constant text\[\] := array\[([^\]]*)\]/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  // The condition as written, so a change to it has to come back to this test.
  const flat = body.replace(/\s+/g, " ");
  for (const part of ["first_send boolean := new.quote_sent_at is distinct from old.quote_sent_at;",
    "nothing_else boolean := (to_jsonb(new) - of_a_send) = (to_jsonb(old) - of_a_send) and (new.status is not distinct from old.status or (old.status::text = 'DRAFT' and new.status::text = 'SENT'));",
    "elsif (first_send or nothing_else) and public.money_caller_trusted() then new.quote_last_sent_at := now();"])
    assert.ok(flat.includes(part), part);

  const rest = (r) => JSON.stringify(Object.entries(r).filter(([k]) => !ofASend.includes(k)).sort());
  const stamps = (old, patch) => {
    const now = { ...old, ...patch };
    return now.quote_sent_at !== old.quote_sent_at ||
      (rest(now) === rest(old) && (now.status === old.status || (old.status === "DRAFT" && now.status === "SENT")));
  };
  const row = { id: 1, status: "SENT", email: "a@example.org", notes: "", phone: "1", contract_total: 5, quote_sent_at: "2026-11-01T10:00:00+00:00", quote_last_sent_at: "x", updated_at: "1", edit_version: 3 };
  const back = { quote_sent_at: row.quote_sent_at };
  assert.ok(stamps({ ...row, quote_sent_at: null, status: "DRAFT" }, { ...back, status: "SENT" }), "the first send");
  assert.ok(stamps(row, back), "sent again");
  assert.ok(stamps(row, { ...back, email: "b@example.org" }), "sent again, to a corrected address");
  for (const edit of [{ notes: "gate code 12" }, { phone: "2" }, { contract_total: 6 }, { status: "ACCEPTED" }])
    assert.ok(!stamps(row, { ...row, ...edit, updated_at: "2", edit_version: 4 }), "a phone saving the whole row: " + JSON.stringify(edit));
});

test("r84: a request from before the contract was signed is not a notice to cancel it", () => {
  const sql = read("supabase_r84_customer_asks_to_cancel.sql").replace(/\r\n/g, "\n");
  const at = sql.indexOf("function public.cancellation_notice_at(");
  const query = sql.slice(sql.indexOf("as $$", at) + 5, sql.indexOf("$$;", at))
    .replace(/public\./g, "").replace(/p_company/g, ":c").replace(/p_job_sync/g, ":j").replace(/p_signed_at/g, ":s");
  const noticeAt = (asks, signed) => {
    const s = new DatabaseSync(":memory:");
    s.function("now", () => "NOW");
    s.exec("create table job_cancel_requests (company_id, job_sync_id, asked_at, resolved_at)");
    for (const a of asks) s.prepare("insert into job_cancel_requests values ('c','j',?,?)").run(a, null);
    return Object.values(s.prepare(query).get({ c: "c", j: "j", s: signed }))[0];
  };
  assert.equal(noticeAt(["2026-12-03"], "2026-12-01"), "2026-12-03", "asked on day two: that day counts");
  assert.equal(noticeAt(["2026-11-20"], "2026-12-01"), "NOW", "asked, talked round, then signed");
  assert.equal(noticeAt([], "2026-12-01"), "NOW");
  assert.equal(sql.split(/cancellation_notice_at\((?:j|new)\.company_id, (?:j|new)\.sync_id, (?:j|new)\.signed_at\)/).length, 3, "both callers pass it");
  assert.match(sql, /create policy job_cancel_requests_not_suspended on public\.job_cancel_requests\s+as restrictive for all\s+using \(not public\.company_is_suspended\(\)\)/);
});
