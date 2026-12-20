// A CHANGE ORDER CAN BE ADDED, CHANGED AND REMOVED IN THE OFFICE.
//
// The customer signs on the phone; until then it moves no money. What can go
// wrong is money: an order that is never billed, one charged twice, or terms
// changed under a signature that came in meanwhile.
//
// The real functions run here against a made-up table that keeps the filters
// and the one-row-per-sync_id rule. No network.
//
// Run:  node --test tests/a691-change-orders-made-in-the-office.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addingOrders, orderIsOpen, orderTerms, sameTerms } from "../website/js/lib/change-orders.mjs";
import { billableTotal } from "../supabase/functions/_shared/quote-deposit.ts";

const SRC = readFileSync("website/dashboard.html", "utf8");
const grab = (name) => {
  let start = SRC.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  if (SRC.slice(start - 6, start) === "async ") start -= 6;
  const i = SRC.indexOf("{", SRC.indexOf(")", start));
  // Every function read here closes with a brace in the first column.
  return SRC.slice(start, SRC.indexOf("\n}", i) + 2);
};
const FNS = ["stampMs", "anchoredTotalOf", "coIsBilled", "coSignatureLink", "coButtons", "resetCoForm", "paintCoAdd", "openCoForm",
  "keepOrder", "saveCo", "removeCo", "renderJobExtras"];

const SIGNED = "2026-12-01T12:00:00Z", LATER = "2026-12-05T12:00:00Z";
const accepted = (over = {}) => ({ id: 1, sync_id: "job-1", status: "ACCEPTED", accepted_total: 5000, signed_at: SIGNED,
  quote_approved_at: null, reapproval_required_at: null, cancelled_at: null, deleted_at: null, ...over });
const order = (over = {}) => ({ sync_id: "co-1", company_id: "co", job_sync_id: "job-1", description: "Extra gate",
  additional_feet: 0, additional_cost: 900, material_cost: 200, signed_at: null, in_accepted_total: false,
  deleted_at: null, updated_at: "t1", ...over });

function office({ job = accepted(), rows = [], perms = [], role = "OWNER", open = true } = {}) {
  const tables = { change_orders: rows, jobs: [{ ...job }] }, msgs = [], asked = [];
  let lose = -1, uuid = 0, tick = 1, during = null;   // lose: answers still to come before one is lost
  const answer = (r) => { if (lose >= 0 && lose-- === 0) throw new TypeError("Failed to fetch"); return r; };
  const from = (table) => {
    const tests = []; let patch = null, add = null, one = false;
    const q = {
      select: () => q, order: () => q, maybeSingle: () => { one = true; return q; },
      eq: (k, v) => { tests.push((r) => r[k] === v); return q; },
      is: (k, v) => { tests.push((r) => (r[k] ?? null) === v); return q; },
      update: (p) => { patch = p; return q; }, insert: (r) => { add = r; return q; },
      then: (ok, no) => (async () => {
        if (during) { const d = during; during = null; d(tables); }
        if (add) {
          if (tables[table].some((r) => r.sync_id === add.sync_id)) return answer({ data: null, error: { code: "23505", message: "duplicate" } });
          const r = { ...order({ description: "", additional_cost: 0, material_cost: 0 }), ...add, updated_at: "t" + ++tick };
          tables[table].push(r);
          return answer({ data: [{ ...r }], error: null });
        }
        const hit = tables[table].filter((r) => tests.every((t) => t(r)));
        if (patch) hit.forEach((r) => Object.assign(r, patch, { updated_at: "t" + ++tick }));
        const data = hit.map((r) => ({ ...r }));
        return answer({ data: one ? data[0] || null : data, error: null });
      })().then(ok, no),
    };
    return q;
  };
  const els = {};
  const $ = (id) => (els[id] ||= { value: "", disabled: false, textContent: "", className: "", innerHTML: "", style: {}, validity: {},
    focus() {}, querySelectorAll: () => [], classList: { contains: () => open }, dataset: {} });
  const env = { $, db: { from }, profile: { company_id: "co" }, canEdit: () => ["OWNER", "MANAGER"].includes(role),
    canSeeMoney: () => true, hasPerm: (p) => role === "OWNER" || perms.includes(p), tr: (k, ...a) => [k, ...a].join("|"),
    setT: (el, k) => { el.textContent = k; }, esc: (s) => String(s ?? ""), money: (v) => "$" + v, fmtFeetPart: String,
    stateChip: () => "", dateLocale: () => "en-US", msg: (box, text, kind) => msgs.push({ box, text, kind }), plainError: (m) => m,
    crypto: { randomUUID: () => "page-" + ++uuid }, ask: async (a) => { asked.push(a); return true; },
    addingOrders, orderIsOpen, orderTerms, sameTerms };
  const p = new Function(...Object.keys(env), `
    let openJob, orders = [], coForm = null, jobExtras = { punch: [], orders: [] };
    const canChangeOrders = () => canEdit() && hasPerm('SEE_MONEY');
    ${FNS.map(grab).join("\n")}
    async function loadJobExtras(sid){
      const { data } = await db.from('change_orders').select('*').eq('job_sync_id', sid).is('deleted_at', null);
      jobExtras.orders = data; renderJobExtras();
    }
    return { openCoForm, saveCo, removeCo, resetCoForm, paintCoAdd, loadJobExtras,
      show: async (j) => { openJob = j; await loadJobExtras(j.sync_id); resetCoForm(); },
      shown: () => jobExtras.orders, all: () => orders, form: () => coForm };`)(...Object.values(env));
  const fill = (what, charge, materials = "", feet = "") => {
    $("coWhat").value = what; $("coCharge").value = charge; $("coMaterials").value = materials; $("coFeet").value = feet;
  };
  return { ...p, $, fill, job, tables, msgs, asked, orders: tables.change_orders,
    loseReply: (after = 0) => { lose = after; }, meanwhile: (f) => { during = f; } };
}

const bill = (j, orders) => billableTotal({ contractTotal: 5000, acceptedTotal: j.accepted_total, signedAt: j.signed_at,
  quoteApprovedAt: j.quote_approved_at, reapprovalRequiredAt: j.reapproval_required_at, amountPaid: 0, refundedAmount: 0, depositAmount: 0,
  changeOrders: orders.map((o) => ({ additionalCost: o.additional_cost, signedAt: o.signed_at, deletedAt: o.deleted_at,
    inAcceptedTotal: o.in_accepted_total })) });

test("an order is added for the job on screen, unsigned, and bills nothing until it is signed", async () => {
  const o = office(); await o.show(o.job);
  o.openCoForm(); o.fill("  Extra gate ", "900", "200", "4");
  await o.saveCo();
  const [r] = o.orders;
  assert.equal(o.orders.length, 1);
  assert.deepEqual([r.description, r.additional_cost, r.material_cost, r.additional_feet, r.job_sync_id, r.company_id, r.signed_at],
    ["Extra gate", 900, 200, 4, "job-1", "co", null]);
  assert.equal(o.msgs.at(-1).text, "jobCoSavedMsg");
  assert.equal(o.form(), null, "the form closes");
  assert.equal(o.all().length, 1, "and the page's own list has it");
  assert.equal(bill(o.job, o.orders), 5000, "the server bills no unsigned order");
  r.signed_at = LATER;
  assert.equal(bill(o.job, o.orders), 5900, "and the signed one on top of the accepted price");
});

test("only while an accepted price stands; every other state says why", () => {
  const at = (over) => { const j = accepted(over); return addingOrders(j, j.accepted_total && !j.reapproval_required_at && (j.signed_at || j.quote_approved_at) ? j.accepted_total : null); };
  assert.equal(at({}), "add");
  assert.equal(at({ status: "QUOTED", signed_at: null, accepted_total: null }), "notYet");
  assert.equal(at({ reapproval_required_at: LATER }), "notYet");
  assert.equal(at({ accepted_total: null }), "phone");
  assert.equal(at({ cancelled_at: LATER }), "none");
  assert.equal(at({ status: "DECLINED" }), "none");
});

test("the acceptance withdrawn while the form was open: nothing is added, it would never be billed", async () => {
  const o = office(); await o.show(o.job);
  o.openCoForm(); o.fill("Gate", "900");
  o.tables.jobs[0].reapproval_required_at = LATER;
  await o.saveCo();
  assert.equal(o.orders.length, 0);
  assert.equal(o.msgs.at(-1).text, "jobCoNoLonger");
  assert.ok(o.form(), "what was typed stays");
});

test("reply lost, changed, saved again: one order, with the change", async () => {
  const o = office(); await o.show(o.job);
  o.openCoForm(); o.fill("Gate", "900");
  o.loseReply(1);      // the job is read first; the insert's answer is the one lost
  await o.saveCo();
  assert.equal(o.orders.length, 1, "control: it landed");
  assert.equal(o.msgs.at(-1).text, "errNetwork");
  o.$("coCharge").value = "950";
  await o.saveCo();
  assert.deepEqual(o.orders.map((r) => r.additional_cost), [950]);
  assert.equal(o.msgs.at(-1).text, "jobCoSavedMsg");
});

test("no answer at all is said, and the form stays to try again", async () => {
  const o = office(); await o.show(o.job);
  o.openCoForm(); o.fill("Gate", "900"); o.loseReply();
  await o.saveCo();
  assert.deepEqual([o.msgs.at(-1).text, o.msgs.at(-1).kind], ["errNetwork", "err"]);
  assert.ok(o.form());
  assert.equal(o.$("coSave").disabled, false);
  await o.saveCo();
  assert.equal(o.orders.length, 1);
});

test("signed on a phone while the office was typing: the signed terms stand", async () => {
  const o = office({ rows: [order()] }); await o.show(o.job);
  o.openCoForm(o.shown()[0]); o.$("coCharge").value = "1200";
  o.meanwhile((t) => Object.assign(t.change_orders[0], { signed_at: LATER, updated_at: "t9" }));
  await o.saveCo();
  assert.equal(o.orders[0].additional_cost, 900);
  assert.deepEqual([o.msgs.at(-1).text, o.msgs.at(-1).kind], ["jobCoMoved", "err"]);
  assert.equal(o.shown()[0].signed_at, LATER, "the list shows it signed");
});

test("somebody else changed it first: theirs stands; the same edit pressed twice counts as saved", async () => {
  const o = office({ rows: [order()] }); await o.show(o.job);
  o.openCoForm(o.shown()[0]); o.$("coCharge").value = "1200";
  o.meanwhile((t) => Object.assign(t.change_orders[0], { additional_cost: 700, updated_at: "t9" }));
  await o.saveCo();
  assert.equal(o.orders[0].additional_cost, 700);
  assert.equal(o.msgs.at(-1).text, "jobCoMoved");

  const p = office({ rows: [order()] }); await p.show(p.job);
  p.openCoForm(p.shown()[0]); p.$("coCharge").value = "1200"; p.loseReply();
  await p.saveCo();
  assert.equal(p.orders[0].additional_cost, 1200, "control: the first press did land");
  await p.saveCo();
  assert.equal(p.msgs.at(-1).text, "jobCoSavedMsg");
});

test("an order inside the accepted price, or signed, has no buttons and cannot be opened or removed", async () => {
  for (const over of [{ signed_at: LATER }, { in_accepted_total: true }]) {
    const o = office({ rows: [order(over)] }); await o.show(o.job);
    assert.doesNotMatch(o.$("coRows").innerHTML, /data-co-/);
    o.openCoForm(o.shown()[0]);
    assert.equal(o.form(), null);
    await o.removeCo("co-1");
    assert.equal(o.orders[0].deleted_at, null);
  }
});

test("removed into the trash after a question, never once it is signed", async () => {
  const o = office({ rows: [order()] }); await o.show(o.job);
  await o.removeCo("co-1");
  assert.equal(o.asked.length, 1);
  assert.ok(o.orders[0].deleted_at && o.orders[0].deleted_by);
  assert.equal(o.msgs.at(-1).text, "jobCoRemovedMsg");
  const p = office({ rows: [order()] }); await p.show(p.job);
  p.meanwhile((t) => { t.change_orders[0].signed_at = LATER; });
  await p.removeCo("co-1");
  assert.equal(p.orders[0].deleted_at, null);
  assert.equal(p.msgs.at(-1).text, "jobCoMoved");
});

test("who may: money and job rights to add and change, the delete right to remove", async () => {
  const see = async (role, perms) => { const o = office({ role, perms, rows: [order()] }); await o.show(o.job); return o; };
  const manager = await see("MANAGER", ["SEE_MONEY"]);
  assert.match(manager.$("coRows").innerHTML, /data-co-edit/);
  assert.doesNotMatch(manager.$("coRows").innerHTML, /data-co-del/);
  assert.equal(manager.$("coOpen").style.display, "");
  for (const [role, perms] of [["MANAGER", []], ["ACCOUNTANT", ["SEE_MONEY"]]]) {
    const o = await see(role, perms);
    assert.doesNotMatch(o.$("coRows").innerHTML, /data-co-/);
    assert.equal(o.$("coOpen").style.display, "none");
    o.openCoForm();
    assert.equal(o.form(), null);
  }
});

test("the list says which orders are on the bill, as the server bills them", async () => {
  for (const [over, word] of [[{ signed_at: LATER }, "jobCoCounted"], [{}, "jobCoNotInTotal"],
    [{ signed_at: "2026-11-01T12:00:00Z" }, "jobCoNotInTotal"], [{ signed_at: LATER, in_accepted_total: true }, null]]) {
    const o = office({ rows: [order(over)] }); await o.show(o.job);
    const said = o.$("coRows").innerHTML.match(/jobCoCounted|jobCoNotInTotal/)?.[0] ?? null;
    assert.equal(said, word);
    assert.equal(bill(o.job, o.orders) > 5000, word === "jobCoCounted", "control: the server's own sum");
  }
});

test("what is typed: words, a charge, and materials no higher; text in a number box is refused, not read as none", () => {
  const t = (over) => orderTerms({ what: "Gate", feet: "", charge: "900", materials: "", unreadable: false, ...over });
  assert.deepEqual(t({ charge: "900.005" }).terms, { description: "Gate", additional_feet: 0, additional_cost: 900.01, material_cost: 0 });
  assert.equal(t({ what: "  " }).problem, "jobCoNeedWhat");
  for (const charge of ["", "0", "-5", "0.001"]) assert.equal(t({ charge }).problem, "jobCoNeedCharge");
  assert.equal(t({ materials: "900.01" }).problem, "jobCoMaterialsTooHigh");
  assert.ok(t({ materials: "900" }).terms);
  for (const bad of [{ unreadable: true }, { feet: "-1" }, { materials: "-1" }, { feet: "1,5" }]) assert.equal(t(bad).problem, "jobCoBadNumber");
});

test("saved with the sheet closed: the next new order is its own, not written over the last", async () => {
  const o = office({ open: false }); await o.show(o.job);
  o.openCoForm(); o.fill("Gate", "900"); await o.saveCo();
  assert.equal(o.form(), null);
  assert.equal(o.msgs.at(-1).box, "jobsMsg", "said where it can be seen");
  o.openCoForm(); o.fill("Post", "50"); await o.saveCo();
  assert.equal(o.orders.length, 2);
});

test("the page is wired, and every word is there in three languages", async () => {
  for (const id of ["coOpen", "coSave", "coCancel"]) assert.match(SRC, new RegExp(`\\$\\('${id}'\\)\\.addEventListener`));
  assert.match(grab("showJob"), /coForm\.job !== openJob\.sync_id\) resetCoForm\(\); else paintCoAdd\(\);/);
  assert.match(grab("loadJobExtras"), /created_at, updated_at'/, "the edit is compared with the row that was read");
  const keys = [...new Set(SRC.match(/\bjobCo(?!st|l|m)[A-Z]\w+/g))];
  assert.ok(keys.length > 20);
  for (const l of ["en", "es", "fr"]) {
    const words = (await import(`../website/js/i18n/${l}.mjs`)).default;
    for (const k of keys) assert.ok(words[k], `${l} ${k}`);
  }
});
