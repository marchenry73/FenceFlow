// After she says yes, the quote page shows where the job stands (plan item A1).
//
// Before: one sentence under "Approved by ..." that said "the contractor will
// be in touch to schedule the work" for ever, even with a date on the
// calendar. Now a five-mark strip: Approved, Deposit (only when one was
// asked), Scheduled <date>, Building, Done -- from facts quote-view already
// has, plus the job's scheduled_date, which it now sends once she agreed.
//
// The page's real functions run on stub elements; quote-view runs against a
// fake database. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";

const PAGE = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");
const grabFn = (name) => {
  const start = PAGE.indexOf("function " + name + "(");
  assert.ok(start > 0, "not found: " + name);
  let depth = 0;
  for (let j = PAGE.indexOf("{", start); j < PAGE.length; j++) {
    if (PAGE[j] === "{") depth++;
    else if (PAGE[j] === "}" && --depth === 0) return PAGE.slice(start, j + 1);
  }
  throw new Error("unbalanced: " + name);
};
const grabLine = (name) => { const s = PAGE.indexOf("const " + name + "="); return PAGE.slice(s, PAGE.indexOf("\n", s)); };
const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);
const L = new Function(TABLE + "; return L;")();

const { progressSteps, nextStepsKey } = new Function(
  [grabFn("progressSteps"), grabFn("nextStepsKey")].join("\n") + "\nreturn { progressSteps, nextStepsKey };")();

const NOW = Date.parse("2026-12-21T15:00:00Z");
const APPROVED = { approvedAt: "2026-12-01T12:00:00Z", total: 5000 };
const LATER = "2027-01-05T13:00:00.000Z";
const EARLIER = "2026-12-18T13:00:00.000Z";
const shape = (steps) => steps.map((s) => `${s.key}:${s.state}`);

// ------------------------------------------------------------------ the rule --

test("nothing is shown before she agreed, on a cancelled job, a declined one or while a cancel waits", () => {
  assert.deepEqual(progressSteps({ total: 5000 }, NOW), []);
  assert.deepEqual(progressSteps(null, NOW), []);
  assert.deepEqual(progressSteps({ ...APPROVED, cancelledAt: "2026-12-10T00:00:00Z" }, NOW), []);
  assert.deepEqual(progressSteps({ ...APPROVED, paymentsStopped: true }, NOW), []);
  assert.deepEqual(progressSteps({ ...APPROVED, cancelRequest: { askedAt: "2026-12-11T00:00:00Z" } }, NOW), []);
  // A cancel she MAY ask for but has not: still shown.
  assert.equal(progressSteps({ ...APPROVED, cancelRequest: { now: false } }, NOW).length, 4);
});

test("approved, deposit owed, no date: the deposit is what is waited on", () => {
  assert.deepEqual(shape(progressSteps({ ...APPROVED, deposit: 500, depositDue: 500 }, NOW)),
    ["stepApproved:done", "stepDeposit:now", "stepScheduled:todo", "stepBuilding:todo", "stepDone:todo"]);
});

test("deposit paid, no date: the date is what is waited on", () => {
  assert.deepEqual(shape(progressSteps({ ...APPROVED, deposit: 500, depositDue: 0 }, NOW)),
    ["stepApproved:done", "stepDeposit:done", "stepScheduled:now", "stepBuilding:todo", "stepDone:todo"]);
  // Under a cent is paid, as nextStepsKey reads it.
  assert.equal(progressSteps({ ...APPROVED, deposit: 500, depositDue: 0.001 }, NOW)[1].state, "done");
});

test("no deposit asked: no deposit mark at all", () => {
  assert.deepEqual(shape(progressSteps({ ...APPROVED, deposit: 0 }, NOW)),
    ["stepApproved:done", "stepScheduled:now", "stepBuilding:todo", "stepDone:todo"]);
});

test("a date on the calendar: Scheduled is ticked and carries the date", () => {
  const steps = progressSteps({ ...APPROVED, deposit: 500, depositDue: 0, scheduledDate: LATER }, NOW);
  // Nothing is "now": what is waited on is the day itself.
  assert.deepEqual(shape(steps), ["stepApproved:done", "stepDeposit:done", "stepScheduled:done", "stepBuilding:todo", "stepDone:todo"]);
  assert.equal(steps[2].date, LATER);
  // Booked with the deposit still owed: the deposit stays the open mark.
  assert.deepEqual(shape(progressSteps({ ...APPROVED, deposit: 500, depositDue: 500, scheduledDate: LATER }, NOW)),
    ["stepApproved:done", "stepDeposit:now", "stepScheduled:done", "stepBuilding:todo", "stepDone:todo"]);
});

test("the start has come and the work is not finished: Building is the open mark", () => {
  assert.deepEqual(shape(progressSteps({ ...APPROVED, deposit: 0, scheduledDate: EARLIER }, NOW)),
    ["stepApproved:done", "stepScheduled:done", "stepBuilding:now", "stepDone:todo"]);
});

test("finished: every mark ticked, deposit or not, date or not", () => {
  for (const q of [{ ...APPROVED, deposit: 500, depositDue: 500, workFinished: true },
    { ...APPROVED, workFinished: true, scheduledDate: EARLIER },
    { signedAt: "2026-12-01T12:00:00Z", workFinished: true }]) {
    const steps = progressSteps(q, NOW);
    assert.ok(steps.length >= 4, JSON.stringify(q));
    assert.ok(steps.every((s) => s.state === "done"), JSON.stringify(shape(steps)));
  }
});

test("a date the page cannot read counts as no date", () => {
  const steps = progressSteps({ ...APPROVED, scheduledDate: "not a date" }, NOW);
  assert.equal(steps.find((s) => s.key === "stepScheduled").state, "now");
  assert.equal(steps.find((s) => s.key === "stepScheduled").date, null);
});

test("the sentence above the strip no longer promises a call to schedule a booked job", () => {
  assert.equal(nextStepsKey({ deposit: 500, depositDue: 0, scheduledDate: LATER }), "nextStepsBooked");
  assert.equal(nextStepsKey({ deposit: 0, scheduledDate: LATER }), "nextStepsBooked");
  // The old answers where there is no date, or the work is done.
  assert.equal(nextStepsKey({ deposit: 500, depositDue: 500 }), "nextStepsPending");
  assert.equal(nextStepsKey({ deposit: 500, depositDue: 500, scheduledDate: "junk" }), "nextStepsPending");
  assert.equal(nextStepsKey({ deposit: 500, depositDue: 0 }), "nextStepsPaid");
  assert.equal(nextStepsKey({ workFinished: true, scheduledDate: LATER }), "nextStepsFinished");
});

// ------------------------------------------------------------------ the page --

function draw(q, lang) {
  const els = {};
  const $ = (id) => (els[id] ??= { style: { display: "none" }, textContent: "", innerHTML: "", setAttribute(k, v) { this[k] = v; } });
  new Function("$", "quote", "LANG", `${TABLE}
    ${grabLine("esc")}
    ${["tr", "progressSteps", "renderProgress"].map(grabFn).join("\n")}
    renderProgress();`)($, q, lang);
  return els.progressSteps;
}

test("every word of the strip is there in en, es and fr", () => {
  for (const lang of ["en", "es", "fr"]) {
    for (const k of ["stepsLabel", "stepApproved", "stepDepositDue", "stepDepositPaid", "stepScheduled", "stepDateToCome",
      "stepBuilding", "stepDone", "stepIsDone", "nextStepsBooked"]) {
      assert.ok(L[lang][k], `${lang}.${k} missing`);
    }
  }
});

test("the strip is drawn in her language, says which mark is open, and hides when there is nothing to show", () => {
  // renderProgress reads the real clock, so the booked day is far off.
  const FAR = "2099-01-05T13:00:00.000Z";
  for (const lang of ["en", "es", "fr"]) {
    const el = draw({ ...APPROVED, deposit: 500, depositDue: 0, scheduledDate: FAR }, lang);
    assert.equal(el.style.display, "", lang);
    assert.equal(el["aria-label"], L[lang].stepsLabel, lang);
    assert.ok(el.innerHTML.includes(L[lang].stepApproved), lang);
    assert.ok(el.innerHTML.includes(L[lang].stepDepositPaid), lang);
    assert.ok(el.innerHTML.includes(new Date(FAR).toLocaleDateString(lang)), lang + ": the date");
    assert.equal((el.innerHTML.match(/aria-current="step"/g) || []).length, 0, "nothing open when the next mark is a date to come");
    const owed = draw({ ...APPROVED, deposit: 500, depositDue: 500 }, lang);
    assert.ok(owed.innerHTML.includes(L[lang].stepDepositDue), lang);
    assert.ok(owed.innerHTML.includes(L[lang].stepDateToCome), lang);
    assert.equal((owed.innerHTML.match(/aria-current="step"/g) || []).length, 1, lang);
  }
  const none = draw({ total: 5000 }, "en");
  assert.equal(none.style.display, "none");
  assert.equal(none.innerHTML, "");
});

test("the page draws the strip on load and on approving, and takes it down when a cancel is asked", () => {
  const load = grabFn("load");
  assert.ok(load.indexOf("renderProgress()") > load.indexOf("render()"), "load draws it after render");
  assert.match(grabFn("markApproved"), /renderProgress\(\)/);
  assert.match(grabFn("renderCancelAsk"), /\$\('progressSteps'\)\.style\.display='none'/);
  assert.match(PAGE, /<ol id="progressSteps"[^>]*>/);
  const box = PAGE.slice(PAGE.indexOf('<div id="approvedBox"'), PAGE.indexOf('<div class="panel">', PAGE.indexOf('<div id="approvedBox"')));
  assert.ok(box.indexOf('id="progressSteps"') > box.indexOf('id="nextSteps"'), "inside the thank-you strip, under the sentence");
});

// --------------------------------------------------------------- quote-view --

const COMPANY = "c7140000-0000-4000-8000-000000000001";
const JOB = "a7140000-0000-4000-8000-00000000000a";
const TOKEN = "b7140000-0000-4000-8000-00000000000b";
const SHARED = { ...quoteDeposit, ...jobPush, ...pushRecipients, ...paymentsReady };

function view(job) {
  let js = stripTypeScriptTypes(readFileSync(new URL("../supabase/functions/quote-view/index.ts", import.meta.url), "utf8"));
  const names = [];
  js = js.replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
    if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter(Boolean));
    return "";
  }).replace(/^export /gm, "");
  const t = {
    jobs: [{
      id: "job-1", sync_id: JOB, company_id: COMPANY, customer_name: "Pat TESTONLY", address: "1 Test Lane", phone: "",
      status: "ACCEPTED", deleted_at: null, cancelled_at: null, quote_token: TOKEN,
      contract_total: 5000, accepted_total: 5000, signed_at: null, signed_contract_total: null,
      quote_approved_at: "2026-12-01T12:00:00Z", quote_approved_name: "Pat TESTONLY", quote_approved_signature_path: null,
      reapproval_required_at: null, reapproval_reason: "", amount_paid: 0, refunded_amount: 0, deposit_amount: 1000,
      tax_rate_percent: 0, discount_percent: 0, quote_viewed_at: "2026-12-01T12:00:00Z", calibration_pixels_per_foot: 20,
      quote_phone_attempts: 0, quote_phone_locked_until: null, scheduled_date: LATER,
      payment_link_url: "", payment_link_amount: 0, ...job,
    }],
    companies: [{ id: COMPANY, name: "TESTONLY Fence Co", phone: "", email: "", stripe_account_id: null, subscription_plan: "crew" }],
    company_settings: [{ company_id: COMPANY }],
    job_payments: [],
  };
  class Query {
    constructor(table) { this.table = table; this.filters = []; }
    select() { return this; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    in(k, vs) { this.filters.push((r) => vs.includes(r[k])); return this; }
    not(k) { this.filters.push((r) => r[k] != null); return this; }
    or() { return this; }
    order() { return this; }
    limit() { return this; }
    update() { return this; }
    insert() { return this; }
    maybeSingle() { this.one = true; return this.run(); }
    single() { this.one = true; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      const hit = (t[this.table] ?? []).filter((r) => this.filters.every((f) => f(r)));
      return { data: this.one ? hit[0] ?? null : structuredClone(hit), error: null };
    }
  }
  const db = {
    from: (table) => new Query(table),
    rpc: async () => ({ data: true, error: null }),
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
  };
  let handler;
  const Deno = { env: { get: () => undefined }, serve: (h) => { handler = h; } };
  new Function("Deno", "createClient", "fetch", ...names, js)(Deno, () => db,
    async () => new Response("{}"), ...names.map((n) => SHARED[n]));
  return handler(new Request(`https://fn.test/quote-view?t=${TOKEN}`)).then((r) => r.json());
}

test("quote-view selects the scheduled date and sends it only once she agreed", async () => {
  const src = readFileSync(new URL("../supabase/functions/quote-view/index.ts", import.meta.url), "utf8");
  const cols = src.slice(src.indexOf("const JOB_COLUMNS ="), src.indexOf(";", src.indexOf("const JOB_COLUMNS =")));
  assert.match(cols, /scheduled_date/);

  assert.equal((await view({})).scheduledDate, LATER, "approved and booked");
  assert.equal((await view({ quote_approved_at: null, quote_approved_name: null, status: "SENT" })).scheduledDate,
    undefined, "a date is not told to somebody who has not agreed");
  assert.equal((await view({ cancelled_at: "2026-12-10T00:00:00Z" })).scheduledDate, undefined, "cancelled");
  assert.equal((await view({ status: "DECLINED" })).scheduledDate, undefined, "declined after yes");
  assert.equal((await view({ scheduled_date: null })).scheduledDate, undefined, "no date: no key");
  assert.equal((await view({ quote_approved_at: null, quote_approved_name: null, status: "COMPLETED",
    signed_at: "2026-12-01T12:00:00Z", signed_contract_total: 5000 })).scheduledDate, LATER, "signed in person");
});
