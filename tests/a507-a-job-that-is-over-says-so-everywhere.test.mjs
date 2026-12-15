// Review of a500-a506: what a cancelled or deleted job still got wrong in the
// office. Runs the page's own code.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a507-a-job-that-is-over-says-so-everywhere.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, grab, src } from "./a27-pricelist-lib.mjs";

const DICT = {};
for (const l of ["en", "es", "fr"]) DICT[l] = (await import(`../website/js/i18n/${l}.mjs`)).default;
const trFor = (lang) => (k, ...a) => { let i = 0; return String(DICT[lang][k] ?? k).replace(/%s/g, () => a[i++]); };
const esc = (s) => String(s ?? "");
const money = (n) => "$" + Number(n || 0).toFixed(2);
const AT = "2026-12-01T12:00:00Z";
const MONEY_FNS = ["netPaid", "balanceOf", "stillOwed", "cancelledKeptOf", "owedAgainstOf"];
const job = (o = {}) => ({ id: 7, sync_id: "J1", customer_name: "Pat", status: "ACCEPTED", amount_paid: 50, refunded_amount: 0, ...o });
const gone = (o = {}) => job({ cancelled_at: AT, cancellation_retained: 120, ...o });
const page = () => {
  const els = {};
  return { els, $: (id) => (els[id] ??= { style: {}, className: "", innerHTML: "", textContent: "",
    querySelectorAll: () => [], classList: { remove: () => { els[id].closed = true; } } }) };
};

/** A jobs table that honours the filters, so a guard that is missing writes. */
function jobsTable(row, { error = null } = {}) {
  const writes = [];
  const from = (table) => {
    if (table !== "jobs") throw new Error("unexpected table " + table);
    return { update: (patch) => {
      const tests = [];
      const run = () => {
        if (error) return { data: null, error };
        const hit = row && tests.every((t) => t(row));
        if (hit) { writes.push(patch); Object.assign(row, patch); }
        return { data: hit ? [{ id: row.id }] : [], error: null };
      };
      const q = { eq: (k, v) => { tests.push((r) => r[k] === v); return q; },
        is: (k, v) => { tests.push((r) => (r[k] ?? null) === v); return q; },
        select: async () => run(), then: (ok) => ok(run()) };
      return q;
    } };
  };
  return { from, writes };
}

function canceller(sheetJob, stored) {
  const { els, $ } = page(), said = [], calls = [];
  const t = jobsTable(stored);
  const p = load(["cancelJob"], {
    $: (id) => id === "j_cancel_reason" ? { value: "second" } : id === "j_cancel_code" ? { value: "PRICE" } : $(id), CANCEL_CODES: ["PRICE"], canEdit: () => true, ask: async () => true,
    tr: trFor("en"), plainError: (m) => m, msg: (_i, text, kind) => said.push([text, kind]),
    db: { auth: { getUser: async () => ({ data: {} }) }, from: t.from }, state: { sheetJob, stored },
    showCancellationState: () => calls.push("state"), repaintJobSheetForLang: () => calls.push("repaint"),
    closeCancelledLinks: async () => calls.push("close"), loadCancelledLinks: async () => calls.push("look"),
  }, "let openJob = state.sheetJob, jobs = []; async function loadAll(){ jobs = state.stored ? [{ ...state.stored }] : []; }");
  return { p, said, calls, writes: t.writes };
}

test("a job already cancelled elsewhere keeps its date and reason when an old tab cancels it again", async () => {
  const stored = gone({ cancellation_reason: "first" });
  const tab = job();
  const c = canceller(tab, stored);
  await c.p.cancelJob();
  assert.deepEqual(c.writes, []);
  assert.deepEqual([stored.cancelled_at, stored.cancellation_reason], [AT, "first"]);
  assert.deepEqual([tab.cancelled_at, tab.cancellation_reason, tab.cancellation_retained], [AT, "first", 120], "the sheet now knows");
  assert.deepEqual(c.calls, ["state", "repaint", "look"], "open links are shown, not closed");
});

test("a cancellation that wrote nothing is never announced", async () => {
  const c = canceller(job(), null);
  await c.p.cancelJob();
  assert.deepEqual(c.said, [[DICT.en.jobSaveNothingChangedErr, "err"]]);
  assert.deepEqual(c.calls, []);
});

test("a first cancellation is saved, and the whole sheet is repainted", async () => {
  const c = canceller(job(), job());
  await c.p.cancelJob();
  assert.equal(c.writes.length, 1);
  assert.deepEqual(c.calls, ["close", "state", "repaint"]);
  assert.deepEqual(c.said.at(-1), [DICT.en.cancelDone, "ok"]);
});

function header(openJob, lang = "en") {
  const { els, $ } = page();
  const model = { ready: false, steps: [{ key: "deposit", ok: false, fix: "#x" }], parallel: [], blocked: [{ label: "L", why: "", fix: null }],
    next: { action: "blocked", blockedLabel: "L", ownerName: null } };
  load([...MONEY_FNS, "renderJobHeader", "paintJobHeaderMoney", "askedToCancel"], { cancelAsks: [], openJob, $, esc, money, tr: trFor(lang), runs: [], employees: [],
    canSeeMoney: () => true, uiIcon: () => "", jobHeaderModel: () => model, billableTotalOf: () => 5000, anchorOrdersOf: () => [],
    readyItemView: () => ({ act: "ACT", name: "N", state: "blocked" }),
  }, "const JH_STEP_LABEL_KEY = {}, JH_PARALLEL_LABEL_KEY = {};").renderJobHeader();
  return els;
}

test("a cancelled job's header says Cancelled, has no next step, and its balance is what is left of the amount kept", () => {
  for (const lang of ["en", "es", "fr"]) {
    const h = header(gone(), lang);
    assert.ok(h.jhReady.innerHTML.includes(DICT[lang].jobCancelledBadge));
    assert.equal(h.jhReady.className, "jh-verdict");
    assert.equal(h.jhNext.innerHTML, "");
    assert.equal(h.jobHeaderPanel.className, "panel is-over");
    assert.match(h.jhMoney.innerHTML, /\$5000\.00.*\$50\.00.*\$70\.00/);
  }
  assert.match(header(gone({ amount_paid: 900 })).jhMoney.innerHTML, /\$900\.00.*\$0\.00/, "a refund due is not a negative balance");
  const live = header(job());
  assert.match(live.jhMoney.innerHTML, /\$4950\.00/, "control: a live job owes its contract");
  assert.equal(live.jobHeaderPanel.className, "panel", "and opening one after a cancelled one brings the steps back");
  assert.match(live.jhNext.innerHTML, /ACT/);
  assert.match(src, /\.is-over \.jh-label,\.is-over \.jh-path,\.is-over \.jh-checks,\.is-over \.jh-blockers\{display:none\}/);
});

test("a cancelled job has no readiness checklist, and nobody is told to approve it again", () => {
  const { els, $ } = page();
  load(["renderReadiness"], { openJob: gone(), $, esc, tr: trFor("fr") }).renderReadiness();
  assert.ok(els.readyVerdict.innerHTML.includes(DICT.fr.jobCancelledNoWork));
  assert.equal(els.readyList.innerHTML, "");
  assert.match(grab("renderQuoteBlock"), /needsReapproval = !!j\.reapproval_required_at && !j\.cancelled_at/);
});

test("the estimate panel's balance and the progress list follow the cancellation", () => {
  for (const [j, balance, next] of [[job(), "$4950.00", true], [gone(), "$70.00", false]]) {
    const { els, $ } = page();
    load([...MONEY_FNS, "paintJobLedger"], { openJob: j, $, esc, money, tr: trFor("en"), uiIcon: () => "", canSeeMoney: () => true,
      items: [{ job_sync_id: "J1", quantity: 1, unit_price: 1 }], expenses: [], times: [], jobLedgerMissed: {}, renderJobCosts() {}, paintNoMaterials() {},
      billableTotalOf: () => 5000, anchorOrdersOf: () => [], depositAskedOf: () => 1000 }).paintJobLedger();
    assert.ok(els.jobEstDepositBalance.innerHTML.includes(balance), els.jobEstDepositBalance.innerHTML);
    assert.equal(els.jobProgress.innerHTML.includes("is-next"), next);
  }
});

test("a cancelled job does not make its crew look busy", () => {
  const free = (j) => {
    const { els, $ } = page();
    load(["jobSiteDays", "openAssignmentsFor", "renderCrewAvailability"], { $, esc, jobAssignments: [], tr: trFor("en"), d: (v) => new Date(v), dateLocale: () => "en-US",
      employees: [{ name: "Sam", sync_id: "E1" }], jobs: [j] }).renderCrewAvailability();
    return els.crewFreeRows.innerHTML.includes(DICT.en.crewFreeAllWeek);
  };
  const booked = { assigned_employee_sync_id: "E1", scheduled_date: new Date().toISOString(), estimated_duration_hours: 8 };
  assert.equal(free(job(booked)), false, "control: a live job today");
  assert.equal(free(gone(booked)), true);
});

function deleter({ stored = job(), lang = "en", links = [], end = "closed", readError = null } = {}) {
  const { els, $ } = page(), asked = [], said = [], notes = [], closes = [];
  const t = jobsTable(stored);
  const rows = { select: () => rows, eq: () => rows, then: (ok) => ok({ data: readError ? null : links, error: readError }) };
  const p = load(["deleteJob", "closeLinksOfDeletedJob"], {
    $, openJob: job(), canEdit: () => true, hasPerm: () => true, tr: trFor(lang), plainError: (m) => m, ask: async (q) => { asked.push(q); return true; },
    msg: (_i, text) => said.push(text), loadAll: async () => {}, savedNote: (text, kind) => notes.push([text, kind]),
    closeCancelledLinks: async (j) => { closes.push(j.sync_id); return end; },
    db: { from: (table) => table === "job_payments" ? rows : t.from(table) },
  });
  return { p, els, asked, said, notes, closes, writes: t.writes };
}
const settle = () => new Promise((r) => setTimeout(r, 5));

test("deleting asks in the office's language, and a delete that matched no row is not announced", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const x = deleter({ lang });
    await x.p.deleteJob();
    assert.deepEqual(x.asked[0], { title: trFor(lang)("jobDeleteAskTitle", "Pat"), body: DICT[lang].jobDeleteAskBody,
      confirmLabel: DICT[lang].jobDeleteAskConfirm, danger: true });
    assert.equal(x.writes.length, 1);
    assert.ok(x.els.jobOverlay.closed);
  }
  assert.notEqual(DICT.es.jobDeleteAskBody, DICT.en.jobDeleteAskBody);
  const none = deleter({ stored: null });
  await none.p.deleteJob();
  assert.deepEqual(none.said, [DICT.en.jobSaveNothingChangedErr]);
  assert.equal(none.els.jobOverlay, undefined, "the sheet stays open");
  assert.deepEqual(none.closes, []);
});

test("deleting a job closes its open payment links, and only a failure is mentioned", async () => {
  const link = [{ payment_url: "https://pay.example.invalid/1" }];
  const run = async (o) => { const x = deleter(o); await x.p.deleteJob(); await settle(); return [x.closes.length, x.notes.length]; };
  assert.deepEqual(await run({ links: link }), [1, 0]);
  assert.deepEqual(await run({ links: link, end: "stuck" }), [1, 1]);
  assert.deepEqual(await run({ links: link, end: "failed" }), [1, 1]);
  assert.deepEqual(await run({ links: [] }), [0, 0], "no link, nothing asked");
  assert.deepEqual(await run({ links: [{ payment_url: "" }] }), [0, 0], "a saved-card charge is not a link");
  assert.deepEqual(await run({ readError: { message: "x" }, end: "failed" }), [1, 1], "an unread list is not an empty one");
});
