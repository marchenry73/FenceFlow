// Saving a job can end in a question: charge the saved card for the balance,
// write the "your fence is finished" letter, tell the customer the date, or
// take a declined job off the list. The sheet has closed by then, and openJob
// was used for all of them: the row as it was before the save, at the old
// price, or another customer's if the next job had been opened meanwhile.
//
// Runs the page's own code against a fake database and payment function.
//   node --test tests/a538-what-a-save-offers-is-about-the-job-saved.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./a27-pricelist-lib.mjs";

const JOB = { id: 1, sync_id: "J1", customer_name: "Pat TESTONLY", email: "pat@example.org", address: "1 Test Lane",
  status: "ACCEPTED", contract_total: 5000, discount_percent: 0, scheduled_date: null, quote_token: "T1",
  card_consent_at: null, card_last4: null };
const OTHER = { ...JOB, id: 2, sync_id: "J2", customer_name: "Sam TESTONLY", email: "sam@example.org",
  contract_total: 9000, quote_token: "T2", card_consent_at: "2026-10-01T00:00:00Z", card_last4: "1111" };
const CARD = { card_consent_at: "2026-10-01T00:00:00Z", card_last4: "4242" };

/** Saves job 1 with `set` typed into its sheet. `during` runs while the list is
    reloading and `inFlight` while the save itself is out. */
async function save({ job = {}, set = {}, newTotal, say = () => true, during, inFlight, hideRows = [{ id: 1 }] } = {}) {
  const db1 = { ...JOB, ...job }, els = {};
  const seen = { asked: [], fetches: [], composed: [], msgs: [], updates: [], closedLinks: [] };
  const $ = (id) => (els[id] ??= { value: "", disabled: false, style: {}, classes: new Set(), classList: {
    add: (c) => els[id].classes.add(c), remove: (c) => els[id].classes.delete(c), contains: (c) => els[id].classes.has(c) } });
  let page;
  const open = (row) => { page.set(row); $("j_email").value = row.email; $("jobOverlay").classes.add("on"); };
  page = load(["localDayInput", "scheduledDatePatch", "saveJob", "offerBalanceEmail", "offerCardCharge", "offerScheduledEmail",
    "jobLifecycleMailCompose", "jobBalanceMailCompose", "letterPayLink", "offerToHideDeclined", "jobMailTo"], {
    $, tr: (k, ...a) => [k, ...a].join("|"), LANG: "en", canUseMail: true, canEdit: () => true, hasPerm: () => true,
    profile: { role: "OWNER" }, SUPA_URL: "https://fn.test", self: { crypto: { randomUUID: () => "id-1" } },
    num: Number, money: (v) => "$" + v, d: (v) => new Date(v), dateLocale: () => "en-US", plainError: (s) => s,
    J_TEXT: ["email"], J_NUM: ["discount_percent"], J_SEL: ["status"],
    msg: (id, text, kind) => seen.msgs.push({ id, text, kind }), savedNote() {}, showJob() {}, repricedNote: () => "",
    officePricingErrorMessage: () => "",
    callPriceJob: async () => { if (newTotal) db1.contract_total = newTotal; return { status: 200, body: { output: {} } }; },
    db: {
      auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) },
      from: () => ({ update: (patch) => {
        seen.updates.push(patch);
        const hiding = "deleted_at" in patch;
        if (!hiding) { Object.assign(db1, patch); if (inFlight) inFlight(open); }
        const answer = hiding ? { data: hideRows, error: null } : { data: [{ id: 1, sync_id: "J1", updated_at: "x" }], error: null };
        const q = { eq: () => q, select: () => q, then: (ok, no) => Promise.resolve(answer).then(ok, no) };
        return q;
      } }),
    },
    loadAll: async () => { page.list([{ ...db1 }, { ...OTHER }]); if (during) during(open); },
    fetch: async (url, init) => {
      const b = JSON.parse(init.body);
      seen.fetches.push(b);
      return new Response(JSON.stringify(b.chargeSavedCard ? { charged: true } : { url: "https://pay.test/" + b.jobSyncId }), { status: 200 });
    },
    ask: async (q) => { seen.asked.push(q.title + " " + q.body); return say(q); },
    contractTotalOf: (j) => j.contract_total, nextRequestAmountOf: (j, t) => t, nextRequestLabelOf: () => "balance", balanceOf: (j, t) => t,
    cardLabelOf: (j) => "card " + j.card_last4, parseAddressList: (s) => ({ ok: s ? [s] : [] }),
    quoteSendCompanyFacts: async () => ({ companyName: "TESTONLY Fence", companyPhone: "" }), quoteLinkFor: (j) => "https://q.test/" + j.quote_token,
    jobEmailRefusal: (t, f) => (f.recipient ? "" : "no_recipient"), JOB_EMAIL_REFUSAL_REASON: { en: { no_recipient: "NO ADDRESS" } },
    buildJobEmail: (t, f) => ({ subject: t, text: f.customerName + " " + (f.balance ?? f.scheduledOn) }),
    QUOTE_SEND_WORDS: { en: { payHere: (u) => "Pay " + u } },
    openCompose: (o) => seen.composed.push(o), closeLinksOfDeletedJob: async (j) => { seen.closedLinks.push(j.sync_id); },
  }, "let openJob = null, jobs = [];", { set: "(j) => { openJob = j; }", list: "(l) => { jobs = l; }" });
  const row = { ...db1 };
  page.list([row, { ...OTHER }]);
  open(row);
  Object.entries({ status: row.status, discount_percent: row.discount_percent, scheduled_date: "", ...set })
    .forEach(([k, v]) => { $("j_" + k).value = v; });
  await page.saveJob();
  return { ...seen, $ };
}
const openNext = (open) => open({ ...OTHER });

test("finished and discounted in one save: the card and the letter ask for the NEW price", async () => {
  const charge = await save({ job: CARD, set: { status: "COMPLETED", discount_percent: 20 }, newTotal: 4000 });
  assert.equal(charge.fetches.length, 1);
  assert.deepEqual([charge.fetches[0].amountCents, charge.fetches[0].jobSyncId], [400000, "J1"]);
  const letter = await save({ set: { status: "COMPLETED", discount_percent: 20 }, newTotal: 4000 });
  assert.equal(letter.fetches[0].amountCents, 400000);
  assert.match(letter.composed[0].body, /^Pat TESTONLY 4000/);
});

test("the next job opened while the list reloads: nobody else's card is charged", async () => {
  const w = await save({ job: CARD, set: { status: "COMPLETED" }, during: openNext });
  assert.match(w.asked[0], /Pat TESTONLY/);
  assert.match(w.asked[0], /card 4242/);
  assert.deepEqual(w.fetches.map((f) => [f.jobSyncId, f.amountCents]), [["J1", 500000]]);
  assert.ok(w.msgs.every((m) => m.id !== "jobMsg"), "the answer is not written on the other customer's sheet");
});

test("the next job opened meanwhile: the letters go to the job that was saved, at its own address", async () => {
  const done = await save({ set: { status: "COMPLETED" }, during: openNext });
  assert.deepEqual([done.composed.length, done.composed[0].to, done.composed[0].jobSyncId], [1, "pat@example.org", "J1"]);
  assert.match(done.composed[0].body, /^Pat TESTONLY 5000[^]*pay\.test\/J1$/);
  const date = await save({ set: { scheduled_date: "2027-01-12" }, during: openNext });
  assert.deepEqual([date.composed.length, date.composed[0].to, date.composed[0].jobSyncId], [1, "pat@example.org", "J1"]);
  assert.match(date.asked[0], /Pat TESTONLY/);
});

test("the next job opened while the save itself is out: its sheet stays open, and the offer is still job 1's", async () => {
  const w = await save({ set: { status: "COMPLETED" }, inFlight: openNext });
  assert.equal(w.$("jobOverlay").classes.has("on"), true);
  assert.equal(w.composed[0].to, "pat@example.org");
});

test("nobody is told 'we are coming' about a declined or finished job", async () => {
  for (const status of ["DECLINED", "COMPLETED"]) {
    const w = await save({ set: { status, scheduled_date: "2027-01-12" }, say: (q) => /jobSched/.test(q.title) });
    assert.ok(!w.asked.some((a) => /jobSched/.test(a)), status);
  }
  const live = await save({ set: { scheduled_date: "2027-01-12" } });
  assert.equal(live.composed[0].subject, "scheduled", "control: an ordinary job is");
});

// Owner decision, 2026-12-12: Declined closes the links by itself, whatever he
// answers about the list. Before it, only taking the job off the list did.
test("declining a job closes its payment links, and taking it off the list tries once more", async () => {
  const w = await save({ set: { status: "DECLINED" } });
  assert.ok(w.updates[1].deleted_at);
  assert.deepEqual(w.closedLinks, ["J1", "J1"]);
  const no = await save({ set: { status: "DECLINED" }, say: () => false, inFlight: openNext });
  assert.deepEqual([no.updates.length, no.closedLinks], [1, ["J1"]], "the job that was saved, not the one on screen");
  assert.deepEqual((await save({ job: { status: "DECLINED" }, set: { discount_percent: 5 } })).closedLinks, [], "declined before this save");
  assert.deepEqual((await save({ job: { cancelled_at: "2026-12-01T00:00:00Z" }, set: { status: "DECLINED" }, say: () => false })).closedLinks,
    [], "cancelled: the link may be for the part that was kept");
});

test("a declined job that could not be taken off the list says so", async () => {
  const w = await save({ set: { status: "DECLINED" }, hideRows: [] });
  assert.deepEqual(w.msgs.at(-1), { id: "jobsMsg", text: "jobSaveNothingChangedErr", kind: "err" });
  assert.deepEqual(w.closedLinks, ["J1"], "once, for the no itself");
});

test("a letter opened from the sheet still uses the address typed there", () => {
  const job = { email: "saved@example.org" };
  const p = load(["jobMailTo"], { $: () => ({ value: "typed@example.org" }), openJob: job, parseAddressList: (s) => ({ ok: [s] }) });
  assert.deepEqual([p.jobMailTo(), p.jobMailTo(job), p.jobMailTo({ email: "b@example.org" })],
    [["typed@example.org"], ["typed@example.org"], ["b@example.org"]]);
});
