// "Send as a text" in the office's order window opens the texting app from
// script (window.open of an sms: link). A browser allows that only for a short
// time after the click (Chrome: a few seconds of "user activation"), so a752's
// first version, which read the company's two rows AFTER the click, could be
// blocked silently on a slow line. Now the rows are read as the window opens
// and the click waits on nothing but what is already in hand.
//
// The fake page models the click's allowance as "until the next macrotask":
// anything that waits on the network (a timer here) comes too late. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as lib from "../website/js/lib/supplier-order.mjs";
import en from "../website/js/i18n/en.mjs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const a = html.indexOf("\nlet matOrder = null;"), b = html.indexOf("/* ---------- chase list: rank open sales work", a);
assert.ok(a > 0 && b > a);
const CODE = html.slice(a, b);
const later = () => new Promise((r) => setTimeout(r, 5));

function office({ facts }) {
  const els = {}, opened = [], composed = [];
  let allowed = false;
  const $ = (id) => (els[id] ??= { style: {}, textContent: "", innerHTML: "", value: "", disabled: false,
    classList: { add() {}, remove() {} } });
  const scope = { $, db: {}, jobs: [{ sync_id: "a", customer_name: "Ann", address: "1 Test St", status: "ACCEPTED", materials_status: "NOT_ORDERED" }],
    items: [{ id: "i", job_sync_id: "a", description: "Panel", quantity: 4, unit: "EA" }], runs: [], catalog: [],
    manufacturers: [{ sync_id: "S1", name: "Yard One", email: "yard@example.test", phone: "561 555 0142" }],
    ...lib, canUseMail: true, profile: { company_id: "C" }, LANG: "en",
    tr: (k, ...v) => v.reduce((s, x) => s.replace("%s", x), en[k] ?? k), esc: (s) => String(s || ""),
    d: (s) => (s ? new Date(s) : null), dateLocale: () => "en-US", canEdit: () => true,
    msg: (id, text, kind) => Object.assign($(id), { textContent: text, kind }),
    askedToCancel: () => false, ensureItemsForJobs: async () => ({ failedIds: new Set() }),
    decodeRunPoints: () => [], decodeRunGates: () => [], manufacturerName: () => "",
    quoteSendCompanyFacts: facts, openCompose: async (o) => { composed.push(o); }, ask: async () => false, loadAll: async () => {},
    document: { querySelectorAll: () => [] },
    window: { open: (href) => { if (allowed) opened.push(href); return null; } },
    navigator: { clipboard: { writeText: async () => {} } } };
  const api = new Function(...Object.keys(scope), `${CODE}
    return { openSupplierOrder, writeSupplierOrder, textSupplierOrder, paintSupplierOrder };`)(...Object.values(scope));
  const click = () => { allowed = true; setTimeout(() => { allowed = false; }, 0); return api.textSupplierOrder(); };
  return { ...api, els, opened, composed, click };
}

const slowFacts = () => {
  const calls = [];
  const fn = async () => { calls.push(1); await later(); return { companyName: "Test Fence Co", companyPhone: "", orderTemplate: "" }; };
  return { fn, calls };
};

test("the company's rows are read as the window opens, so the click's text opens at once", async () => {
  const f = slowFacts();
  const o = office({ facts: f.fn });
  await o.openSupplierOrder();
  assert.equal(f.calls.length, 1, "read when the window opens");
  o.els.so_supplier.value = "S1"; o.paintSupplierOrder();
  await later(); await later();
  await o.click();
  assert.equal(o.opened.length, 1, "the texting app opened inside the click's allowance");
  assert.match(o.opened[0], /^sms:5615550142\?&body=/);
  assert.equal(f.calls.length, 1, "not read again at the click");
  await o.writeSupplierOrder();
  assert.equal(o.composed.length, 1, "the email uses the same read");
  assert.equal(f.calls.length, 1);
});

test("a read that failed at the open is made again at the press, as before", async () => {
  let n = 0;
  const o = office({ facts: async () => { n++; if (n === 1) throw new Error("offline"); return { companyName: "Test Fence Co", companyPhone: "", orderTemplate: "" }; } });
  await o.openSupplierOrder();
  o.els.so_supplier.value = "S1"; o.paintSupplierOrder();
  await o.writeSupplierOrder();
  assert.equal(n, 2);
  assert.equal(o.composed.length, 1, "the second read's letter");
  assert.notEqual(o.els.soMsg.kind, "err", "no error said");
});

test("a read that found no business name (a refused read answers empty) is made again at the press", async () => {
  let n = 0;
  const o = office({ facts: async () => ({ companyName: ++n === 1 ? "" : "Test Fence Co", companyPhone: "", orderTemplate: "" }) });
  await o.openSupplierOrder();
  o.els.so_supplier.value = "S1"; o.paintSupplierOrder();
  await o.writeSupplierOrder();
  assert.deepEqual([n, o.composed.length], [2, 1]);
  const none = office({ facts: async () => ({ companyName: "", companyPhone: "", orderTemplate: "" }) });
  await none.openSupplierOrder();
  none.els.so_supplier.value = "S1"; none.paintSupplierOrder();
  await none.click();
  assert.deepEqual([none.opened.length, none.els.soMsg.textContent], [0, en.jobPhotosNoCompany], "still said when there is truly none");
});

test("both reads failing still says the network failed", async () => {
  const o = office({ facts: async () => { throw new Error("offline"); } });
  await o.openSupplierOrder();
  o.els.so_supplier.value = "S1"; o.paintSupplierOrder();
  await o.click();
  assert.deepEqual([o.opened.length, o.els.soMsg.textContent, o.els.soMsg.kind], [0, en.errNetwork, "err"]);
});
