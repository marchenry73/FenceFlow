// The office's order window can text the order to the supplier, as the
// phone's "Text Order" does (SupplierOrder.kt canTextOrderTo).
//
// What can go wrong: a button for a supplier with no number a phone would
// dial (a draft to nobody), a text that says something the email does not, a
// job offered as "ordered" when nothing tells the page the text went, or an
// office computer with no texting app leaving the person with nothing. The
// page's own code runs here on a fake page. No network.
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
const line = (job_sync_id, description, quantity) => ({ id: `${job_sync_id}-${description}`, job_sync_id, description, quantity, unit: "EA", unit_price: 98765 });
const SUPPLIERS = [{ sync_id: "S1", name: "Yard One", email: "yard@example.test", phone: "(561) 555-0142 ext 9" },
  { sync_id: "S2", name: "Yard Two", email: "two@example.test", phone: "ask for Dana" },
  { sync_id: "S3", name: "Yard Three", email: "", phone: "" }];

function office({ jobs, items, lang = "en", clipboard = true, edit = true, company = "Test Fence Co", manufacturers = SUPPLIERS }) {
  const els = {}, composed = [], opened = [], copied = [], questions = [];
  const $ = (id) => (els[id] ??= { style: {}, textContent: "", innerHTML: "", value: "", disabled: false, on: false,
    classList: { add: () => { els[id].on = true; }, remove: () => { els[id].on = false; } } });
  const scope = { $, db: {}, jobs, items, runs: [], catalog: [], manufacturers, ...lib, canUseMail: true, profile: { company_id: "C" }, LANG: lang,
    tr: (k, ...a) => { assert.ok(k in TL[lang], k); return a.reduce((s, v) => s.replace("%s", v), TL[lang][k]); },
    esc: (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"),
    d: (s) => (s ? new Date(s) : null), dateLocale: () => "en-US", canEdit: () => edit,
    msg: (id, text, kind) => Object.assign($(id), { textContent: text, kind }),
    askedToCancel: () => false, ensureItemsForJobs: async () => ({ failedIds: new Set() }),
    decodeRunPoints: () => [], decodeRunGates: () => [], manufacturerName: (id) => manufacturers.find((m) => m.sync_id === id)?.name || "",
    quoteSendCompanyFacts: async () => ({ companyName: company, companyPhone: "555-0100", orderTemplate: "" }),
    openCompose: async (o) => { composed.push(o); }, ask: async (q) => { questions.push(q); return true; }, loadAll: async () => {},
    document: { querySelectorAll: () => [] },
    window: { open: (href) => { opened.push(href); return null; } },
    navigator: { clipboard: { writeText: async (t) => { if (!clipboard) throw new Error("not allowed"); copied.push(t); } } } };
  const api = new Function(...Object.keys(scope), `${CODE}
    return { openSupplierOrder, tickSupplierOrder, writeSupplierOrder, textSupplierOrder, paintSupplierOrder };`)(...Object.values(scope));
  const pick = (id) => { $("so_supplier").value = id; api.paintSupplierOrder(); };
  return { ...api, els, composed, opened, copied, questions, pick,
    tick: (data, checked) => api.tickSupplierOrder({ target: { checked, dataset: data } }) };
}

test("the number is the phone's rule: the first one a phone would dial, or none", () => {
  assert.equal(lib.orderTextTo("(561) 555-0142 ext 9"), "5615550142");
  assert.equal(lib.orderTextTo("+1 561.555.0142 / 561 555 0199"), "+15615550142");
  for (const none of ["ask for Dana", "ext 4321", "", null, undefined, "555-010 ext 4321"]) assert.equal(lib.orderTextTo(none), "", String(none));
  assert.equal(lib.orderTextHref("5615550142", "Hi & thanks\n- Panel: 4 EA"), "sms:5615550142?&body=Hi%20%26%20thanks%0A-%20Panel%3A%204%20EA");
  assert.equal(lib.orderTextHref("", "Hi"), "", "no number, no draft");
});

test("the button shows only for a supplier with a number, and only with something ticked", async () => {
  const o = office({ jobs: [job("a", "Ann")], items: [line("a", "Panel", 4)] });
  await o.openSupplierOrder();
  assert.equal(o.els.soText.style.display, "none", "no supplier picked");
  o.pick("S1");
  assert.deepEqual([o.els.soText.style.display, o.els.soText.disabled], ["", false]);
  for (const id of ["S2", "S3"]) { o.pick(id); assert.equal(o.els.soText.style.display, "none", id); }
  o.pick("S1");
  o.tick({ soJob: "a" }, false);
  assert.equal(o.els.soText.disabled, true, "nothing ticked, nothing to text");
  await o.textSupplierOrder();
  assert.equal(o.opened.length, 0);
});

test("the text is the email's letter, to the supplier's number, copied too, and the window stays open", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const o = office({ lang, jobs: [job("a", "Ann"), job("b", "Bob")], items: [line("a", "Panel", 4), line("b", "Cap", 2)] });
    await o.openSupplierOrder();
    o.pick("S1");
    await o.textSupplierOrder();
    await o.writeSupplierOrder();
    const [email] = o.composed;
    assert.equal(o.opened.length, 1);
    assert.equal(o.opened[0], lib.orderTextHref("5615550142", email.body), "the same words as the email");
    assert.deepEqual(o.copied, [email.body]);
    assert.doesNotMatch(email.body, /98765|Ann|Bob/, "no price, no customer");
    assert.equal(o.els.soMsg.textContent, TL[lang].soTextCopied.replace("%s", "Yard One") + " " + TL[lang].soTextMark);
    assert.equal(o.els.soMsg.kind, "ok");
    assert.equal(o.questions.length, 0, "never offered as ordered: nothing says the text went");
  }
});

test("the window is still open after a text, and the email can follow", async () => {
  const o = office({ jobs: [job("a", "Ann")], items: [line("a", "Panel", 4)] });
  await o.openSupplierOrder();
  o.pick("S1");
  await o.textSupplierOrder();
  assert.equal(o.els.soOverlay.on, true);
  await o.writeSupplierOrder();
  assert.equal(o.composed[0].to, "yard@example.test");
});

test("no clipboard, no edit right, no business name", async () => {
  let o = office({ jobs: [job("a", "Ann")], items: [line("a", "Panel", 4)], clipboard: false, edit: false });
  await o.openSupplierOrder();
  o.pick("S1");
  await o.textSupplierOrder();
  assert.equal(o.opened.length, 1, "a refused copy still opens the draft");
  assert.equal(o.els.soMsg.textContent, en.soTextOpened.replace("%s", "Yard One"), "nothing about setting jobs without the right to");
  o = office({ jobs: [job("a", "Ann")], items: [line("a", "Panel", 4)], company: "" });
  await o.openSupplierOrder();
  o.pick("S1");
  await o.textSupplierOrder();
  assert.deepEqual([o.opened.length, o.els.soMsg.textContent, o.els.soText.disabled], [0, en.jobPhotosNoCompany, false]);
});

test("the button is wired, worded in every language, and marking stays for a known send", () => {
  assert.ok(html.includes("$('soText').addEventListener('click', textSupplierOrder)"));
  assert.match(html, /<button class="btn btn-grey" id="soText" type="button" style="display:none" data-t="soTextBtn">/);
  for (const lang of ["en", "es", "fr"]) for (const k of ["soTextBtn", "soTextCopied", "soTextOpened", "soTextMark"]) {
    assert.ok(TL[lang][k], `${lang} ${k}`);
    if (k !== "soTextBtn" && k !== "soTextMark") assert.equal(TL[lang][k].split("%s").length, 2, `${lang} ${k} names the supplier once`);
  }
  assert.doesNotMatch(between("async function textSupplierOrder(", "\n}\n"), /offerMarkOrdered|materials_status/);
});
