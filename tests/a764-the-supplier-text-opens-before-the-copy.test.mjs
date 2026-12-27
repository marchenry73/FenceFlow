// "Send as a text" in the office's order window copies the letter AND opens
// the texting app. a757 moved the network read out of the click, but the click
// still awaited the clipboard before window.open. A real clipboard write
// settles in a later task, not a microtask, and Safari gives a script no
// window once the click's own turn has been left: the copy worked, the texting
// app never opened, and the line under the button said it had.
//
// a757's stand-in clipboard resolved at once and could not see this. Here the
// clipboard answers a task later (or never, or with a refusal), and the page's
// allowance is the same "until the next macrotask" as a757's. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as lib from "../website/js/lib/supplier-order.mjs";
import en from "../website/js/i18n/en.mjs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const a = html.indexOf("\nlet matOrder = null;"), b = html.indexOf("/* ---------- chase list: rank open sales work", a);
assert.ok(a > 0 && b > a);
const CODE = html.slice(a, b);
const later = (ms = 5) => new Promise((r) => setTimeout(r, ms));

function office({ clipboard }) {
  const els = {}, opened = [];
  let allowed = false;
  const $ = (id) => (els[id] ??= { style: {}, textContent: "", innerHTML: "", value: "", disabled: false,
    classList: { add() {}, remove() {} } });
  const scope = { $, db: {}, jobs: [{ sync_id: "a", customer_name: "Ann", address: "1 Test St", status: "ACCEPTED", materials_status: "NOT_ORDERED" }],
    items: [{ id: "i", job_sync_id: "a", description: "Panel", quantity: 4, unit: "EA" }], runs: [], catalog: [],
    manufacturers: [{ sync_id: "S1", name: "Yard One", email: "yard@example.test", phone: "561 555 0142" }],
    ...lib, canUseMail: true, profile: { company_id: "C" }, LANG: "en",
    tr: (k, ...v) => v.reduce((s, x) => s.replace("%s", x), en[k] ?? k), esc: (s) => String(s || ""),
    d: (s) => (s ? new Date(s) : null), dateLocale: () => "en-US", canEdit: () => false,
    msg: (id, text, kind) => Object.assign($(id), { textContent: text, kind }),
    askedToCancel: () => false, ensureItemsForJobs: async () => ({ failedIds: new Set() }),
    decodeRunPoints: () => [], decodeRunGates: () => [], manufacturerName: () => "",
    quoteSendCompanyFacts: async () => ({ companyName: "Test Fence Co", companyPhone: "", orderTemplate: "" }),
    openCompose: async () => {}, ask: async () => false, loadAll: async () => {},
    document: { querySelectorAll: () => [] },
    window: { open: (href) => { if (allowed) opened.push(href); return null; } },
    navigator: clipboard === undefined ? {} : { clipboard } };
  const api = new Function(...Object.keys(scope), `${CODE}
    return { openSupplierOrder, textSupplierOrder, paintSupplierOrder };`)(...Object.values(scope));
  const click = () => { allowed = true; setTimeout(() => { allowed = false; }, 0); return api.textSupplierOrder(); };
  const ready = async () => {
    await api.openSupplierOrder();
    els.so_supplier.value = "S1"; api.paintSupplierOrder();
    await later(); await later();
  };
  return { ...api, els, opened, click, ready };
}

const said = (o) => o.els.soMsg.textContent;
const COPIED = en.soTextCopied.replace("%s", "Yard One"), OPENED = en.soTextOpened.replace("%s", "Yard One");

test("a clipboard that answers a task later (every real one) does not cost the texting app its click", async () => {
  const wrote = [];
  const o = office({ clipboard: { writeText: (t) => { wrote.push(t); return later(20); } } });
  await o.ready();
  await o.click();
  assert.equal(o.opened.length, 1, "opened in the click's own turn, not after the copy");
  assert.match(o.opened[0], /^sms:5615550142\?&body=/);
  assert.equal(wrote.length, 1, "and the letter is still copied");
  assert.equal(decodeURIComponent(o.opened[0].split("body=")[1]), wrote[0], "the same letter in both");
  assert.equal(said(o), COPIED);
  assert.equal(o.els.soText.disabled, false);
});

test("a copy the browser refuses later is said as 'opened', and the texting app opened all the same", async () => {
  const o = office({ clipboard: { writeText: () => later(20).then(() => { throw new Error("NotAllowedError"); }) } });
  await o.ready();
  await o.click();
  assert.equal(o.opened.length, 1);
  assert.deepEqual([said(o), o.els.soMsg.kind], [OPENED, "ok"]);
});

test("a page with no clipboard at all (http, an old browser) opens the texting app and does not say 'copied'", async () => {
  for (const clipboard of [undefined, { writeText: () => { throw new Error("no"); } }]) {
    const o = office({ clipboard });
    await o.ready();
    await o.click();
    assert.equal(o.opened.length, 1);
    assert.deepEqual([said(o), o.els.soMsg.kind], [OPENED, "ok"]);
    assert.equal(o.els.soText.disabled, false);
  }
});

test("the page's source opens before it waits on the copy", () => {
  const fn = CODE.slice(CODE.indexOf("async function textSupplierOrder"), CODE.indexOf("async function offerMarkOrdered"));
  const open = fn.indexOf("window.open("), waits = [...fn.matchAll(/await\s+(?!supplierOrderLetter)/g)].map((m) => m.index);
  assert.ok(open > 0 && waits.length > 0);
  assert.ok(waits.every((i) => i > open), "nothing but the letter (already in hand) is awaited before window.open");
});
