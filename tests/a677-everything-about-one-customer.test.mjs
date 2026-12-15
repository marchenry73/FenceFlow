// The office's customer page: every job of one customer, the money, the emails.
//
// What can go wrong: two people's money added together, a quote nobody accepted
// shown as owed, a failed read shown as "nothing", an unsaved job sheet thrown
// away by a click, or the next job started on the wrong address. The page's own
// code and its own money functions run here. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { jobsOfCustomer, nextJobFor, phoneKey, emailKeys, firstPhone } from "../website/js/lib/customer-page.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const TL = { en, es, fr };
const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const between = (from, to) => {
  const a = html.indexOf(from), b = html.indexOf(to, a);
  assert.ok(a > 0 && b > a, from);
  return html.slice(a, b);
};
const CODE = between("\nconst CUST_MAIL_JOBS = ", "\n$('j_customer').addEventListener");
const MONEY = between("function netPaid(j){", "/** Why a job was cancelled");

let n = 0;
const job = (customer_name, more = {}) => ({ id: `id${++n}`, sync_id: `s${n}`, customer_name, status: "ACCEPTED", created_at: `2026-01-01T00:00:${String(n % 60).padStart(2, "0")}Z`, ...more });
const ids = (list) => list.map((j) => j.sync_id).sort();

test("a phone is compared by its digits, an email by its letters, and a made-up number is nobody's", () => {
  assert.equal(phoneKey("+1 (555) 010-4567"), "5550104567");
  assert.equal(phoneKey("555.010.4567 or 555-010-9999"), "5550104567");
  assert.equal(phoneKey("555-010-4567 555-010-9999"), "5550104567", "two numbers with a space still find the job under the first");
  for (const no of ["", null, "000-000-0000", "ask wife", "12"]) assert.equal(phoneKey(no), "", String(no));
  assert.deepEqual(emailKeys("Ann@Example.test; bob@example.test, none"), ["ann@example.test", "bob@example.test"]);
});

test("jobs join by phone or email, and a second number leads on to more", () => {
  const a = job("Ann Smith", { phone: "555-010-4567" });
  const b = job("SMITH, Ann", { phone: "1 555 010 4567", email: "ann@example.test" });
  const c = job("Ann Smith", { phone: "555-010-8888", email: "Ann@example.test" });
  const other = job("Carl Jones", { phone: "555-010-1111" });
  const all = [a, b, c, other];
  for (const from of [a, b, c]) assert.deepEqual(ids(jobsOfCustomer(from, all).sure), ids([a, b, c]));
  assert.deepEqual(jobsOfCustomer(a, all).maybe, []);
  assert.deepEqual(jobsOfCustomer(a, all).sure[0], c, "newest first");
});

test("strangers under one shared address are never added together, only named", () => {
  const shared = { email: "office@example.test" };
  const ann = job("Ann Smith", shared), bob = job("Bob Jones", shared), blank = job("", shared);
  const r = jobsOfCustomer(ann, [ann, blank, bob]);
  assert.deepEqual([ids(r.sure), ids(r.maybe)], [ids([ann, blank]), ids([bob])], "the job without a name is no bridge to Bob");
  const twoLlc = jobsOfCustomer(job("Oak Homes LLC", shared), [job("Elm Yards LLC", shared)]);
  assert.equal(twoLlc.sure.length, 1, "LLC is not a name");
});

test("two people with the same first name under one shared address stay two people", () => {
  const shared = { email: "office@example.test" };
  const smith = job("John Smith", shared), jones = job("John Jones", shared), john = job("John", shared);
  for (const all of [[smith, jones], [smith, john, jones], [jones, john, smith]]) {
    const r = jobsOfCustomer(smith, all);
    assert.ok(!r.sure.includes(jones) && r.maybe.includes(jones), "also with a job for just John between them");
  }
  const mary = job("Mary Smith", shared), turned = job("SMITH, John", shared), longer = job("John A. Smith Garcia", shared);
  assert.deepEqual(ids(jobsOfCustomer(smith, [smith, mary, turned, longer]).sure), ids([smith, mary, turned, longer]), "one family, and one name written three ways");
});

test("the same name with other details is a maybe, and a shared customer record is certain", () => {
  const a = job("José Díaz", { phone: "555-010-4567" }), b = job("Jose Diaz", { phone: "555-010-0001" });
  assert.deepEqual(ids(jobsOfCustomer(a, [a, b]).maybe), ids([b]));
  const c = job("Ann", { customer_id: "C1" }), d = job("Smith household", { customer_id: "C1" });
  assert.deepEqual(ids(jobsOfCustomer(c, [c, d]).sure), ids([c, d]));
  const none = job(""), none2 = job("");
  assert.deepEqual(jobsOfCustomer(none, [none, none2]), { sure: [none], maybe: [] }, "two blanks have nothing in common");
});

test("the next job starts with the address only when there has been just one", () => {
  const a = job("Ann", { phone: "555-010-4567", address: "1 Elm St" }), b = job("Ann", { email: "ann@example.test", address: "1 elm st " });
  assert.deepEqual(nextJobFor(a, [a, b]), { customer_name: "Ann", phone: "555-010-4567", email: "ann@example.test", address: "1 elm st " });
  assert.equal(nextJobFor(a, [a, b, job("Ann", { address: "2 Oak St" })]).address, "");
});

function office({ jobs, payments = [], openJob = null, sheetOn = false, edited = false, yes = true, money = true, edit = true, mail = true, paidOk = true, rpc = async () => ({ data: [], error: null }), lang = "en" }) {
  const els = {}, did = [], questions = [];
  const $ = (id) => (els[id] ??= { id, style: {}, textContent: "", innerHTML: "", removeAttribute(k) { delete this[k]; }, on: false,
    classList: { add: () => { els[id].on = true; }, remove: () => { els[id].on = false; }, contains: () => els[id].on } });
  $("jobOverlay").on = sheetOn;
  const scope = { $, jobs, payments, openJob, jobsOfCustomer, nextJobFor, firstPhone, canUseMail: mail,
    canSeeMoney: () => money, canEdit: () => edit, jobSheetEdited: () => edited, ensureFullPayments: async () => paidOk,
    db: { rpc: async (name, args) => { did.push(["rpc", name, args.p_job_sync_id]); return rpc(args.p_job_sync_id); } },
    tr: (k, ...a) => { assert.ok(k in TL[lang], k); return a.reduce((s, v) => s.replace("%s", v), TL[lang][k]); },
    esc: (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"),
    money: (v) => "$" + Number(v || 0).toFixed(2), day: (v) => (v ? String(v).slice(0, 10) : "—"), bizPretty: (s) => s,
    stampMs: (v) => (v ? new Date(v).getTime() : 0), contractTotalOf: (j) => j.contract_total ?? 0, jobStatusLabel: (s) => s,
    jobMailRowHtml: (t) => `[mail ${t.id}]`, parseAddressList: (s) => ({ ok: emailKeys(s) }),
    ask: async (q) => { questions.push(q); return yes; }, showJob: (id) => did.push(["job", id]), switchTab: (t) => did.push(["tab", t]),
    openMailThread: (id) => did.push(["thread", id]), openWizard: (id, o) => did.push(["wizard", id, o]), openCompose: (o) => did.push(["compose", o]) };
  const api = new Function(...Object.keys(scope), `${MONEY}\n${CODE}
    return { openCustomer, closeCustomer, paintCustomer, customerMoney, openCustomerJob, openCustomerThread, newJobForCustomer, emailCustomer };`)(...Object.values(scope));
  return { ...api, els, did, questions };
}
const who = { phone: "555-010-4567", email: "ann@example.test" };

test("money: a quote is not owed, a cancelled job counts what was kept, another person's is left out", async () => {
  const jobs = [job("Ann", { ...who, contract_total: 1000, amount_paid: 400 }), job("Ann", { ...who, status: "COMPLETED", contract_total: 500, amount_paid: 550, refunded_amount: 50 }),
    job("Ann", { ...who, status: "SENT", contract_total: 700 }), job("Ann", { ...who, status: "DECLINED", contract_total: 9000 }),
    job("Ann", { ...who, contract_total: 2000, amount_paid: 300, cancelled_at: "2026-02-01", cancellation_retained: 100 }),
    job("Bob", { contract_total: 77777, email: "ann@example.test" })];
  const o = office({ jobs });
  assert.deepEqual(o.customerMoney(jobs.slice(0, 5)), { sold: 1600, paid: 1200, owed: 600, refund: 200, quoted: 700 });
  await o.openCustomer(jobs[0]);
  const shown = o.els.custMoney.innerHTML.replace(/<[^>]+>/g, " ");
  for (const v of ["$1600.00", "$1200.00", "$600.00", "$200.00", "$700.00"]) assert.ok(shown.includes(v), v);
  assert.equal((o.els.custJobs.innerHTML.match(/data-custjob=/g) || []).length, 5);
  assert.equal((o.els.custMaybe.innerHTML.match(/data-custjob=/g) || []).length, 1);
});

test("payments are this customer's, newest first, and a failed read is said", async () => {
  const a = job("Ann", who), b = job("Bob");
  const payments = [{ job_sync_id: a.sync_id, amount: 10, method: "CASH", received_at: "2026-01-02" }, { job_sync_id: a.sync_id, amount: -5, method: "CHECK", reference: "No <7>", received_at: "2026-03-02" },
    { job_sync_id: b.sync_id, amount: 999, received_at: "2026-03-03" }];
  let o = office({ jobs: [a, b], payments });
  await o.openCustomer(a);
  const list = o.els.custPayments.innerHTML;
  assert.ok(list.indexOf("$-5.00") < list.indexOf("$10.00") && list.includes("Cash") && list.includes("No &lt;7>"));
  assert.doesNotMatch(list, /999/);
  o = office({ jobs: [a], paidOk: false });
  await o.openCustomer(a);
  assert.ok(o.els.custPayments.innerHTML.includes(en.custPaymentsMissed) && !o.els.custPayments.innerHTML.includes(en.custNoPayments));
});

test("who may not see money sees none, and who has no company mail is not asked about it", async () => {
  const a = job("Ann", { ...who, contract_total: 4321, amount_paid: 1 });
  const o = office({ jobs: [a], payments: [{ job_sync_id: a.sync_id, amount: 1, received_at: "2026-01-02" }], money: false, mail: false, edit: false });
  await o.openCustomer(a);
  assert.deepEqual([o.els.custMoneyPanel.style.display, o.els.custMailPanel.style.display, o.els.custEmail.style.display, o.els.custNew.style.display], ["none", "none", "none", "none"]);
  assert.doesNotMatch(Object.values(o.els).map((e) => e.innerHTML).join(""), /\$/);
  assert.deepEqual(o.did, []);
});

test("emails of all the jobs, each once, newest first; a failed read is not 'no email'", async () => {
  const jobs = Array.from({ length: 14 }, () => job("Ann", who));
  let o = office({ jobs, rpc: async () => ({ data: [{ id: "old", last_message_at: "2026-01-01" }, { id: "new", last_message_at: "2026-02-01" }], error: null }) });
  await o.openCustomer(jobs[0]);
  assert.equal(o.els.custMail.innerHTML, "[mail new][mail old]");
  assert.equal(o.did.length, 12);
  assert.match(o.els.custMailNote.textContent, /12 newest/);
  for (const rpc of [async () => ({ data: null, error: { message: "x" } }), async () => { throw new Error("offline"); }]) {
    o = office({ jobs: jobs.slice(0, 1), rpc });
    await o.openCustomer(jobs[0]);
    assert.deepEqual([o.els.custMailNote.textContent, o.els.custMail.innerHTML], [en.custMailMissed, ""]);
  }
});

test("an answer that comes late stays off the next customer's page", async () => {
  const a = job("Ann", who), b = job("Bob", { phone: "555-010-2222" });
  let late;
  const o = office({ jobs: [a, b], rpc: (id) => (id === a.sync_id ? new Promise((r) => { late = () => r({ data: [{ id: "anns" }], error: null }); }) : { data: [{ id: "bobs" }], error: null }) });
  const first = o.openCustomer(a);
  await o.openCustomer(b);
  late();
  await first;
  assert.deepEqual([o.els.custTitle.textContent, o.els.custMail.innerHTML], ["Bob", "[mail bobs]"]);
});

test("leaving an edited job sheet is asked about; a no keeps both open", async () => {
  const a = job("Ann", who), b = job("Ann", who);
  let o = office({ jobs: [a, b], openJob: a, sheetOn: true, edited: true, yes: false, mail: false });
  await o.openCustomer(a);
  await o.openCustomerJob(b.id);
  await o.newJobForCustomer();
  assert.deepEqual([o.questions.length, o.did.length, o.els.jobOverlay.on, o.els.custOverlay.on], [2, 0, true, true]);
  await o.openCustomerJob(a.id);
  assert.deepEqual([o.questions.length, o.els.jobOverlay.on, o.els.custOverlay.on], [2, true, false], "the job already open is only uncovered");
  o = office({ jobs: [a, b], openJob: a, sheetOn: true, edited: true });
  await o.openCustomer(a);
  o.did.length = 0;
  await o.openCustomerThread("t1");
  assert.deepEqual([o.did, o.els.jobOverlay.on], [[["tab", "mail"], ["thread", "t1"]], false]);
});

test("a new job and an email start with what is known, in every language", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const a = job("Ann", { ...who, address: "1 Elm St" });
    const o = office({ jobs: [a], lang });
    await o.openCustomer(a);
    o.did.length = 0;
    o.emailCustomer();
    await o.newJobForCustomer();
    assert.deepEqual(o.did, [["compose", { to: "ann@example.test" }], ["wizard", null, { who: { customer_name: "Ann", ...who, address: "1 Elm St" } }]]);
  }
  assert.match(html, /who: opts\.who \|\| null/);
  assert.match(between("function wizStepWhoHtml(){", "\n}\n"), /const j = wiz\.job \|\| wiz\.who \|\| \{\};/);
});

test("the page's words exist in all languages, and the search opens it for a customer", () => {
  for (const k of Object.keys(en).filter((k) => /^cust[A-Z]/.test(k))) for (const l of [es, fr]) assert.ok(l[k], k);
  assert.match(between("function openSearchResult(i){", "\n}\n"), /r\.kind === 'customer'\) openCustomer\(job\); else showJob\(job\.id\)/);
  const at = (id) => html.indexOf(`<div class="overlay" id="${id}">`);
  assert.ok(at("jobOverlay") < at("custOverlay") && at("custOverlay") < at("mailOverlay") && at("custOverlay") < at("wizOverlay"), "drawn over the job sheet, under the compose window");
});
