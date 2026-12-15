// The office can email a supplier the materials from "What to buy".
//
// What can go wrong costs money: asking again for what is already ordered,
// asking for twice the amount because a deleted line was still on the page,
// showing the supplier a price, or marking a job "ordered" when the letter
// never went. The page's own code runs here on a fake page and a fake
// database. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as lib from "../website/js/lib/supplier-order.mjs";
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
const CODE = between("\nlet matOrder = null;", "/* ---------- chase list: rank open sales work");

const job = (sync_id, customer_name, more = {}) => ({ sync_id, customer_name, address: `${sync_id} Test St`, status: "ACCEPTED", materials_status: "NOT_ORDERED", ...more });
const line = (job_sync_id, description, quantity, more = {}) => ({ id: `${job_sync_id}-${description}`, job_sync_id, description, quantity, unit: "EA", unit_price: 98765, ...more });

function office({ jobs, items, runs = [], catalog = [], manufacturers = [{ sync_id: "S1", name: "Yard One", email: "yard@example.test" }, { sync_id: "S2", name: "Yard Two", email: "" }],
  failed = [], asked = [], yes = true, template = "", company = "Test Fence Co", edit = true, updated = (ids) => ids, lang = "en" }) {
  const els = {}, composed = [], questions = [], writes = [];
  const $ = (id) => (els[id] ??= { style: {}, textContent: "", innerHTML: "", value: "", disabled: false, on: false,
    classList: { add: () => { els[id].on = true; }, remove: () => { els[id].on = false; } } });
  const db = { from: (t) => {
    const w = { t, where: {} };
    const q = { update: (v) => { w.set = v; return q; }, eq: (k, v) => { w.where[k] = v; return q; }, in: (k, v) => { w.where[k] = v; return q; },
      select: async () => { writes.push(w); return { data: updated(w.where.sync_id).map((sync_id) => ({ sync_id })), error: null }; } };
    return q;
  } };
  const scope = { $, db, jobs, items, runs, catalog, manufacturers, ...lib, canUseMail: true, profile: { company_id: "C" }, LANG: lang,
    tr: (k, ...a) => { assert.ok(k in TL[lang], k); return a.reduce((s, v) => s.replace("%s", v), TL[lang][k]); },
    esc: (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"),
    d: (s) => (s ? new Date(s) : null), dateLocale: () => "en-US", canEdit: () => edit,
    msg: (id, text, kind) => Object.assign($(id), { textContent: text, kind }),
    askedToCancel: (j) => asked.includes(j.sync_id), ensureItemsForJobs: async () => ({ failedIds: new Set(failed) }),
    decodeRunPoints: (s) => (s ? s.split(";") : []), decodeRunGates: () => [], manufacturerName: (id) => manufacturers.find((m) => m.sync_id === id)?.name || "",
    quoteSendCompanyFacts: async () => ({ companyName: company, companyPhone: "555-0100", orderTemplate: template }),
    openCompose: async (o) => { composed.push(o); }, ask: async (q) => { questions.push(q); return yes; }, loadAll: async () => {},
    document: { querySelectorAll: () => [] } };
  const api = new Function(...Object.keys(scope), `${CODE}
    return { openSupplierOrder, tickSupplierOrder, paintSupplierOrder, writeSupplierOrder, offerMarkOrdered };`)(...Object.values(scope));
  const boxes = (id) => [...$(id).innerHTML.matchAll(/type="checkbox" data-so-(?:job|line)="([^"]*)"[^>]*?( checked)?>\s*<span[^>]*>([^<]*)/g)].map((m) => [m[3], !!m[2]]);
  return { ...api, els, $, composed, questions, writes, jobsShown: () => boxes("soJobs"), linesShown: () => boxes("soLines"),
    tick: (data, checked) => api.tickSupplierOrder({ target: { checked, dataset: data } }) };
}

test("only sold jobs with nothing ordered yet are on it, and the amounts are added up", async () => {
  const o = office({ jobs: [job("a", "Ann"), job("b", "Bob"), job("c", "Ordered", { materials_status: "ORDERED" }), job("d", "Quoted", { status: "QUOTED" }),
    job("e", "Cancelled", { cancelled_at: "2026-12-01" }), job("f", "Asked")], asked: ["f"],
  items: [..."abcdef"].map((id) => line(id, "Panel", 10.1)).concat(line("a", "Cap", 3)) });
  await o.openSupplierOrder();
  assert.deepEqual(o.jobsShown(), [["Ann", true], ["Bob", true]]);
  assert.deepEqual(o.linesShown(), [["Cap: 3 EA", true], ["Panel: 20.2 EA", true]]);
  o.tick({ soJob: "b" }, false);
  assert.deepEqual(o.linesShown(), [["Cap: 3 EA", true], ["Panel: 10.1 EA", true]]);
  o.tick({ soJob: "a" }, false);
  assert.deepEqual([o.els.soWrite.disabled, o.linesShown().length], [true, 0], "nothing ticked, nothing to write");
});

test("old fence coming down is not bought, a changed drawing waits, and a gap in the list is said", async () => {
  const run = (job_sync_id, sync_id, more) => ({ job_sync_id, sync_id, points_encoded: "0,0;9,0", ...more });
  const o = office({ jobs: [job("a", "Ann"), job("b", "Bob", { reapproval_required_at: "2026-12-10" }), job("c", "Cat")],
    items: [line("a", "Panel", 4, { fence_run_sync_id: "r1" }), line("a", "Haul away", 1, { fence_run_sync_id: "r2" }), line("b", "Panel", 9), line("c", "Panel", 2, { fence_run_sync_id: "r4" })],
    runs: [run("a", "r1"), run("a", "r2", { is_teardown: true }), run("c", "r4"), run("c", "r5"), run("a", "r6", { points_encoded: "" })] });
  await o.openSupplierOrder();
  assert.deepEqual(o.jobsShown(), [["Ann", true], ["Bob", false], ["Cat", true]]);
  assert.match(o.els.soJobs.innerHTML, /has not approved the changed drawing/);
  assert.deepEqual(o.linesShown(), [["Panel: 6 EA", true]]);
  assert.match(o.els.soPartial.textContent, /not complete.*: Cat\.$/);
});

test("what the catalog says another supplier sells starts unticked, and can be ticked", async () => {
  const o = office({ jobs: [job("a", "Ann", { preferred_manufacturer_sync_id: "S1" })], items: [line("a", "Panel", 4), line("a", "Concrete", 8), line("a", "Screws", 1)],
    catalog: [{ name: "Panel", manufacturer_sync_id: "S1" }, { name: "Concrete", manufacturer_sync_id: "S2" }] });
  await o.openSupplierOrder();
  assert.equal(o.els.so_supplier.value, "S1", "the supplier chosen on the job");
  assert.deepEqual(o.linesShown(), [["Concrete: 8 EA", false], ["Panel: 4 EA", true], ["Screws: 1 EA", true]]);
  assert.match(o.els.soLines.innerHTML, /Yard Two/);
  o.tick({ soLine: JSON.stringify(["Concrete", "EA"]) }, true);
  assert.deepEqual(o.linesShown()[0], ["Concrete: 8 EA", true]);
  await o.writeSupplierOrder();
  assert.equal(o.composed[0].to, "yard@example.test");
  assert.equal(o.composed[0].supplierOrderFor.left, 0);
});

test("the letter asks for the ticked lines, in each language, with no price and no customer's name", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const o = office({ lang, jobs: [job("a", "Ann", { scheduled_date: "2099-03-04T12:00:00" }), job("b", "Bob", { scheduled_date: "2001-03-04T12:00:00" })], items: [line("a", "Panel", 4), line("b", "Cap", 2)] });
    await o.openSupplierOrder();
    o.tick({ soLine: JSON.stringify(["Cap", "EA"]) }, false);
    await o.writeSupplierOrder();
    const [c] = o.composed;
    assert.match(c.subject, /Test Fence Co, 2 /);
    assert.match(c.body, /\n- Panel: 4 EA\n/);
    assert.match(c.body, /- a Test St, 3\/4\/2099\n- b Test St\n/, "a day that has passed is left out");
    assert.doesNotMatch(c.body, /Cap|Ann|Bob|98765|2001|undefined/);
    assert.match(c.body, /Test Fence Co\n555-0100$/);
    assert.deepEqual([c.jobSyncId, c.supplierOrderFor], [null, { ids: ["a", "b"], names: "Ann, Bob", left: 1 }]);
    assert.equal(o.els.soOverlay.on, false);
  }
});

test("one job uses the company's own order template, filled once", async () => {
  const o = office({ jobs: [job("a", "{total} $& www.bad.example")], items: [line("a", "Panel", 4)], template: "For {customerName} at {address}:\n{lineItems}\nTotal: {total}\n{businessName}" });
  await o.openSupplierOrder();
  await o.writeSupplierOrder();
  assert.equal(o.composed[0].body, "For {total} $& at a Test St:\n- Panel: 4 EA\nTotal: please reply with your price\nTest Fence Co");
  assert.equal(o.composed[0].jobSyncId, "a");
  const bare = lib.buildSupplierOrderEmail({ companyName: "Co", template: "Hello {businessName}", lines: [{ name: "Panel", qty: 4, unit: "EA" }], jobs: [{ address: "1 A St" }] }, "en");
  assert.match(bare.text, /- Panel: 4 EA/, "a template with no place for the materials is not used");
});

test("nothing to order, a list that could not be read, and a missing business name are said", async () => {
  let o = office({ jobs: [job("a", "Ann", { materials_status: "ORDERED" })], items: [line("a", "Panel", 4)] });
  await o.openSupplierOrder();
  assert.deepEqual([o.els.materialsMsg.textContent, !!o.els.soOverlay?.on], [en.soNothing, false]);
  o = office({ jobs: [job("a", "Ann"), job("b", "Bob")], items: [line("a", "Panel", 4), line("b", "Panel", 4)], failed: ["b"] });
  await o.openSupplierOrder();
  assert.deepEqual(o.jobsShown(), [["Ann", true]]);
  assert.match(o.els.soMsg.textContent, /Bob/);
  o = office({ jobs: [job("a", "Ann")], items: [line("a", "Panel", 4)], company: "" });
  await o.openSupplierOrder();
  await o.writeSupplierOrder();
  assert.deepEqual([o.composed.length, o.els.soMsg.textContent, o.els.soWrite.disabled], [0, en.jobPhotosNoCompany, false]);
});

test("a job is marked ordered only after a yes, only where nothing was ordered, and a miss is said", async () => {
  const sent = { ids: ["a", "b"], names: "Ann, Bob", left: 2 };
  let o = office({ jobs: [], items: [] });
  await o.offerMarkOrdered(sent);
  assert.match(o.questions[0].body, /^Ann, Bob\n\n2 items were not on this order/);
  assert.deepEqual(o.writes, [{ t: "jobs", set: { materials_status: "ORDERED" }, where: { company_id: "C", sync_id: ["a", "b"], materials_status: "NOT_ORDERED" } }]);
  assert.equal(o.els.materialsMsg.kind, "ok");
  o = office({ jobs: [], items: [], updated: () => ["a"] });
  await o.offerMarkOrdered(sent);
  assert.deepEqual([o.els.materialsMsg.textContent, o.els.materialsMsg.kind], [en.soMarkFailed, "err"]);
  for (const no of [{ yes: false }, { edit: false }]) {
    o = office({ jobs: [], items: [], ...no });
    await o.offerMarkOrdered(sent);
    assert.equal(o.writes.length, 0);
  }
});

test("the question comes only from a send that is known to have gone", () => {
  const calls = html.split("\n").filter((l) => l.includes("offerMarkOrdered(") && !l.includes("function offerMarkOrdered"));
  assert.equal(calls.length, 1);
  assert.ok(between("function composeSent(c, body){", "\nasync function closeCompose(){").includes(calls[0]));
  assert.match(html, /supplierOrderFor: o\.supplierOrderFor \|\| null/);
});

test("a line deleted elsewhere leaves the page when the list is read again; a failed read keeps it", async () => {
  const src = between("async function ensureItemsForJobs(", "\n}\n") + "\n}";
  const read = async (answer) => {
    const q = { select: () => q, is: () => q, in: () => q };
    return new Function("pagedRows", "db", `let items = [{ id: 1, job_sync_id: "a" }, { id: 2, job_sync_id: "a" }, { id: 3, job_sync_id: "z" }];
      ${src}
      return ensureItemsForJobs(["a"]).then((r) => ({ ids: items.map((i) => i.id).sort(), failed: [...r.failedIds] }));`)(async (f) => { f(); return answer; }, { from: () => q });
  };
  assert.deepEqual(await read({ data: [{ id: 2, job_sync_id: "a" }, { id: 4, job_sync_id: "a" }], error: null }), { ids: [2, 3, 4], failed: [] });
  assert.deepEqual(await read({ data: null, error: { message: "down" } }), { ids: [1, 2, 3], failed: ["a"] });
});

test("the button, the window and its boxes are wired", () => {
  for (const [id, fn] of [["matOrderBtn", "openSupplierOrder"], ["soClose", "closeSupplierOrder"], ["soWrite", "writeSupplierOrder"]])
    assert.ok(html.includes(`$('${id}').addEventListener('click', ${fn})`), id);
  for (const id of ["soJobs", "soLines"]) assert.ok(html.includes(`$('${id}').addEventListener('change', tickSupplierOrder)`), id);
  assert.match(between("async function initMail(", "\n}\n"), /\$\('matOrderBtn'\)\.style\.display = canUseMail/);
});
