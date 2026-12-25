/*
 * a501: THE OFFICE TREATS A CANCELLED JOB AS OVER.
 *
 * THE DEFECT. Cancelling sets jobs.cancelled_at and leaves the status alone
 * (r45). The office only ever looked at the status, so a cancelled job went on
 * raising "no deposit", "permit missing" and the rest, kept its day on the
 * calendar, stayed on the materials shopping list, and counted its full
 * contract as money owed.
 *
 * renderDash is RUN here, whole, against a fake page. Each job is put through
 * it twice, live and cancelled: the live run is the control that proves the
 * alert fires at all, so the cancelled run cannot pass by testing nothing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { grab, load, loadTL, src } from "./a27-pricelist-lib.mjs";

const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString();
const ago = (n) => iso(Date.now() - n * DAY);
const ahead = (n) => iso(Date.now() + n * DAY);
const CANCELLED = ago(1);

/** The text of a `const NAME = [...]` / `{...}` / `new Set([...])` block. */
function constBlock(name) {
  const at = src.indexOf(`const ${name} = `);
  assert.ok(at > 0, `${name} is not on the page`);
  const end = /\n(?:\]|\}|[^\n]*\]\));|\]\);\n/.exec(src.slice(at));
  assert.ok(end, `${name} has no end`);
  return src.slice(at, at + end.index + end[0].length);
}

const MONEY_FNS = ["netPaid", "balanceOf", "stillOwed", "cancelledKeptOf", "owedAgainstOf",
  "cancelledRefundDueOf", "cancelTodosOf", "dropCancelledJobAlerts"];
const ALLOW = constBlock("ALERTS_KEPT_WHEN_CANCELLED");

/** Anything the page reaches for that a test does not care about: callable,
    indexable, and empty when it is iterated or printed. */
function blank() {
  const f = function () { return blank(); };
  return new Proxy(f, {
    get(t, k) {
      if (k === Symbol.toPrimitive) return () => "";
      if (k === Symbol.iterator) return [][Symbol.iterator].bind([]);
      if (k === "forEach") return () => {};
      if (k === "then") return undefined;
      if (k in t && k === "prototype") return t[k];
      return blank();
    },
    set: () => true,
  });
}

/** Runs the page's own renderDash and hands back what it decided. */
function dash(jobs, over = {}) {
  const page = {
    jobs, times: [], payments: [], fieldChanges: [], companyMembers: [], employees: [], punch: [],
    accessRequests: [], jobCosting: [], failedJobPayments: [], stageEvents: [], runs: [],
    jobAssignments: [], reapprovalsOutstanding: null, profile: { role: "OWNER" },
    acCounts: {}, acTab: "all", SEV_DOT: {}, attentionItems: null, dashSnapshot: null,
    d: (x) => new Date(x), tr: (k, ...a) => [k, ...a].join("|"), esc: String, money: (n) => "$" + Number(n).toFixed(2),
    dateLocale: () => "en-US", hasPerm: () => true, alertOn: () => true,
    jobBySync: (s) => jobs.find((j) => j.sync_id === s),
    contractTotalOf: (j) => Number(j.contract_total || 0),
    jobHasCrew: () => false, unverifiedPricesOn: () => [], quotedLaborOf: () => 100,
    accessRequestAttention: () => [], stageEventsByJob: () => new Map(),
    prodStageLabel: String, approvalStatusWord: String, jobStatusLabel: String,
    jobReadiness: () => ({ ready: false, items: [{ ok: false, label: "Permit" }] }),
    readyItemView: () => ({ name: "Permit" }), billableTotalOf: () => 0, anchorOrdersOf: () => [],
    sortAttentionItems: (l) => l, isAlertSeen: () => false, acBucketOf: () => "money",
    acCut: (l) => ({ shown: l, more: "" }), sevMeta: () => ({ labelKey: "x", icon: "x" }),
    uiIcon: () => "", document: { querySelector: () => null, querySelectorAll: () => [] },
    $: () => ({ style: {}, innerHTML: "", textContent: "", addEventListener() {} }),
    ...over,
  };
  const scope = new Proxy(page, {
    has: (t, k) => typeof k === "string" && (k in t || !(k in globalThis)),
    get: (t, k) => (k === Symbol.unscopables ? undefined : k in t ? t[k] : blank()),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  const own = MONEY_FNS.concat("renderDash").map((n) => grab(n)).join("\n");
  new Function("scope", `with (scope) { ${ALLOW}\n${own}\nrenderDash(); }`)(scope);
  return {
    keys: [...new Set(page.attentionItems.map((i) => i.key.split(":")[0]))].sort(),
    items: page.attentionItems, snap: page.dashSnapshot,
  };
}

const job = (o = {}) => ({ id: 7, sync_id: "job-7", customer_name: "Test", address: "1 Test St",
  status: "ACCEPTED", created_at: ago(40), updated_at: ago(40), contract_total: 5000,
  amount_paid: 0, refunded_amount: 0, cancelled_at: null, cancellation_retained: null, ...o });

// A job with everything wrong with it that an accepted job can have.
const troubled = { quote_approved_at: ago(20), quote_sent_at: ago(25), deposit_amount: 1500,
  scheduled_date: ahead(3), permit_status: "PENDING", hoa_approval_status: "PENDING",
  quote_approved_without_phone_check: true, locate_expires_at: ago(2), reapproval_required_at: ago(2) };

test("an accepted job with problems raises them; the same job cancelled keeps only its own to-do list", () => {
  const live = dash([job(troubled)]).keys;
  for (const k of ["no_deposit", "permit_missing", "hoa_missing", "locate_never_requested", "locate_expired",
    "materials_missing", "unassigned_scheduled", "scheduled_but_blocked", "unsigned_approved",
    "approved_unverified", "needs_reapproval"]) assert.ok(live.includes(k), `control: ${k} never fired`);
  // The fee still owed, and the permit and HOA to close out (a601).
  assert.deepEqual(dash([job({ ...troubled, cancelled_at: CANCELLED })]).keys, ["cancel_todos"]);
});

test("leads, sent quotes and finished jobs go quiet too, and so do lists held beside the job", () => {
  const cases = [
    [{ status: "DRAFT" }, "draft_stale"],
    [{ status: "DRAFT", created_at: ago(1) }, "uncontacted_lead"],
    [{ status: "SENT", quote_sent_at: ago(20) }, "stale_quote"],
    [{ status: "COMPLETED", payment_status: "DEPOSIT_PAID" }, "unpaid"],
    [{ quote_approved_at: ago(9) }, "approved_unscheduled"],
  ];
  for (const [state, key] of cases) {
    assert.ok(dash([job(state)]).keys.includes(key), `control: ${key} never fired`);
    assert.deepEqual(dash([job({ ...state, cancelled_at: CANCELLED, cancellation_code: "DUPLICATE" })]).keys, [], key);
  }
  const beside = { punch: [{ job_sync_id: "job-7" }], jobCosting: [{ job_sync_id: "job-7", labour_cost: 900 }],
    fieldChanges: [{ job_sync_id: "job-7", is_request: true }] };
  assert.deepEqual(dash([job()], beside).keys, ["field_change", "labour_over", "punch"]);
  assert.deepEqual(dash([job({ cancelled_at: CANCELLED, cancellation_code: "DUPLICATE" })], beside).keys, []);
});

test("another job's alerts are untouched by a cancelled one", () => {
  const both = dash([job({ ...troubled, cancelled_at: CANCELLED }), job({ ...troubled, id: 8, sync_id: "job-8" })]);
  assert.ok(both.items.length > 5);
  assert.ok(both.items.every((i) => i.id === 8 || i.key === "cancel_todos:7"));
});

test("a chargeback, and somebody still clocked in, are raised on a cancelled job", () => {
  const over = { times: [{ id: 1, job_sync_id: "job-7", started_at: ago(0.1) }] };
  const r = dash([job({ cancelled_at: CANCELLED, dispute_opened_at: ago(3) })], over);
  assert.deepEqual(r.keys, ["clocked_in_finished", "dispute_open"]);
  assert.ok(r.items.some((i) => i.text.startsWith("alertTxtClockedInCancelled")), "it must not say 'finished'");
  assert.deepEqual(dash([job()], over).keys, [], "control: a live job being worked on is not an alert");
});

test("a failed card matters on a cancelled job only if it failed after the cancellation", () => {
  const failed = (at) => ({ failedJobPayments: [{ id: 1, job_sync_id: "job-7", amount_cents: 100, created_at: at }] });
  assert.deepEqual(dash([job({ cancelled_at: CANCELLED })], failed(ago(5))).keys, []);
  assert.deepEqual(dash([job({ cancelled_at: CANCELLED })], failed(ago(0.5))).keys, ["payment_failed"]);
  assert.deepEqual(dash([job()], failed(ago(5))).keys, ["payment_failed"], "control");
});

test("money to give back is raised, for the exact amount, until the refund is recorded", () => {
  const gone = { cancelled_at: CANCELLED, cancellation_retained: 200, amount_paid: 1500 };
  const r = dash([job(gone)]);
  assert.deepEqual(r.keys, ["paid_then_cancelled"]);
  assert.match(r.items[0].text, /\$1300\.00/);
  assert.deepEqual(dash([job({ ...gone, refunded_amount: 1300 })]).keys, []);
  assert.deepEqual(dash([job({ ...gone, status: "DECLINED" })]).keys, ["paid_then_cancelled"], "not raised twice");
  // No figure was ever frozen: say nothing about a refund, and keep the older
  // alert for a declined job, which makes no claim about an amount to return.
  assert.deepEqual(dash([job({ ...gone, cancellation_retained: null })]).keys, []);
  assert.deepEqual(dash([job({ ...gone, cancellation_retained: null, status: "DECLINED" })]).keys, ["paid_then_declined"]);
});

test("still owed counts only what was kept, and the week loses the job", () => {
  const at = iso(Date.now() + 60e3);
  const live = dash([job({ scheduled_date: at })]).snap;
  assert.equal(live.owedTotal, 5000);
  assert.equal(live.soon.length, 1);
  const gone = dash([job({ scheduled_date: at, cancelled_at: CANCELLED, cancellation_retained: 300, amount_paid: 100 })]).snap;
  assert.equal(gone.owedTotal, 200);
  assert.equal(gone.soon.length + gone.todaysJobs.length, 0);
  assert.equal(dash([job({ cancelled_at: CANCELLED })]).snap.owedTotal, 0, "an unknown kept amount asks for nothing");
});

test("the money-owed table bills a cancelled job for the kept part only", () => {
  const P = load(MONEY_FNS.concat("anchorArRows"), { stampMs: (v) => Date.parse(v), contractTotalOf: (j) => j.contract_total,
    anchoredTotalOf: (j) => j.accepted_total }, ALLOW);
  const row = { job_sync_id: "job-7", contract_total: 5000, paid: 100, owed: 4900, since: ago(9) };
  assert.deepEqual(P.anchorArRows([row], [job()], [], 0), [row], "control: a live job passes through");
  const kept = P.anchorArRows([row], [job({ cancelled_at: CANCELLED, cancellation_retained: 300, accepted_total: 5000 })], [], 0);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].contract_total, 300);
  assert.equal(kept[0].owed, 200);
  assert.deepEqual(P.anchorArRows([row], [job({ cancelled_at: CANCELLED, cancellation_retained: 50 })], [], 0), []);
});

test("a cancelled job is Lost, whatever its status and payments say", () => {
  const P = load(["stageOf", "netPaid"]);
  for (const o of [{}, { status: "SENT" }, { status: "COMPLETED" }, { payment_status: "PAID_IN_FULL" }, { scheduled_date: ahead(1) }]) {
    assert.notEqual(P.stageOf(job(o)), "Lost", "control");
    assert.equal(P.stageOf(job({ ...o, cancelled_at: CANCELLED })), "Lost");
  }
});

test("backlog, materials waiting, the undated list and the work views leave it out", () => {
  const live = job(), gone = job({ id: 8, sync_id: "job-8", cancelled_at: CANCELLED });
  const R = load(["backlogBuckets", "materialsWaiting", "bizMs"], { medianDays: () => null, inWindow: () => true });
  assert.equal(R.backlogBuckets([live, gone], Date.now(), null).reduce((s, b) => s + b.n, 0), 1);
  assert.deepEqual(R.materialsWaiting([live, gone], {}).notOrdered.map((j) => j.id), [7]);

  const els = {};
  const $ = (id) => (els[id] ||= { style: {}, innerHTML: "", textContent: "", querySelectorAll: () => [] });
  load(["renderUnscheduled"], { $, jobs: [live, gone], d: (x) => new Date(x), esc: String, tr: (k) => k, showJob() {}, askedToCancel: () => false,
    openDayBooked: () => new Map(), storedOpenDay: () => null, storedOpenDayWords: () => "" }).renderUnscheduled();
  assert.equal(els.calUnschedN.textContent.trim(), "1");

  for (const [view, when] of [["UNSCHEDULED", null], ["WEEK", iso(Date.now() + 60e3)]]) {
    const V = load(["jobMatchesView"], { jobView: { view }, d: (x) => new Date(x) });
    assert.equal(V.jobMatchesView({ ...live, scheduled_date: when }), true, "control " + view);
    assert.equal(V.jobMatchesView({ ...gone, scheduled_date: when }), false, view);
  }
  const all = load(["jobMatchesView"], { jobView: { view: "ALL" } });
  assert.equal(all.jobMatchesView(gone), true, "it is still findable in the full list");
});

test("calendar, production board, shopping list and automation skip it; the list names it", () => {
  // These four only run against a live page, so the guard is read off their source.
  assert.match(grab("renderCal"), /if\(!j\.scheduled_date \|\| j\.cancelled_at\) return;/);
  assert.match(grab("renderCal"), /booked = jobs\.filter\(j=>!j\.cancelled_at/);
  assert.match(grab("renderProduction"), /j\.status==='COMPLETED'\)&&!j\.cancelled_at/);
  assert.match(src, /const candidates = jobs\.filter\(j => j\.status === 'ACCEPTED' && !j\.cancelled_at/);
  assert.match(grab("evaluateAutomationRules"), /!j\.cancelled_at && def\.test\(j\)/);
  assert.match(grab("renderJobs"), /j\.cancelled_at \? '<span class="pill no"[^\n]*jobCancelledBadge/);
  const TL = loadTL();
  for (const lang of ["en", "es", "fr"]) {
    for (const k of ["jobCancelledBadge", "alertPaidThenCancelled"]) assert.ok(TL[lang][k], `${lang}.${k}`);
    for (const k of ["alertTxtPaidThenCancelled", "alertTxtClockedInCancelled"]) {
      assert.equal(TL[lang][k].split("%s").length - 1, 2, `${lang}.${k} takes two values`);
    }
  }
});
