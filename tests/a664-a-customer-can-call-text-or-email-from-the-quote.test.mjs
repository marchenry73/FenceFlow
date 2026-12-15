// THE CUSTOMER CAN REACH THE CONTRACTOR FROM THE QUOTE.
//
// The phone number and address were plain text in the header, and somebody who
// wanted one thing changed could only approve or say no. Now: Call, Text and
// Email, with the message already naming the job.
//
//   node --test tests/a664-a-customer-can-call-text-or-email-from-the-quote.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { firstPhone } from "../website/js/lib/customer-page.mjs";

const PAGE = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");
const fn = (name) => {
  const at = PAGE.indexOf("function " + name + "("), end = PAGE.indexOf("\n}", at);
  assert.ok(at > 0, name);
  return PAGE.slice(at, end + 2);
};
const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);
const L = new Function(TABLE + "; return L;")();

function open(quote, lang = "en") {
  const els = {};
  const $ = (id) => (els[id] ??= { style: {}, textContent: "", innerHTML: "" });
  const esc = PAGE.match(/const esc=[^\n]*/)[0];
  const links = new Function("$", "quote", "LANG",
    `${TABLE}\n${esc}\n${fn("tr")}\n${fn("reachLinks")}\n${fn("renderReach")}\nrenderReach(); return quote ? reachLinks(quote) : [];`)($, quote, lang);
  return { els, links: Object.fromEntries(links.map((l) => [l.key, l.href])) };
}
const CO = { name: "TESTONLY Fence Co", phone: "(555) 010-0100", email: "office@testfence.example" };

test("call, text and email, each about this job", () => {
  const { els, links } = open({ company: CO, address: "12 Oak St & 5th" });
  assert.equal(links.reachCall, "tel:5550100100");
  const body = L.en.reachBody.replace("%s", "12 Oak St & 5th");
  assert.equal(links.reachSms, "sms:5550100100?&body=" + encodeURIComponent(body));
  const mail = new URL(links.reachMail);
  assert.equal(mail.pathname, "office@testfence.example");
  assert.equal(mail.searchParams.get("body"), body);
  assert.match(mail.searchParams.get("subject"), /12 Oak St & 5th/);
  assert.equal(els.reach.style.display, "");
  assert.match(els.reachLead.textContent, /TESTONLY Fence Co/);
  assert.equal((els.reachRow.innerHTML.match(/<a class="keep-link"/g) || []).length, 3);
});

test("a number typed with a country code or an extension still dials", () => {
  const tel = (phone) => open({ company: { phone } }).links.reachCall;
  assert.equal(tel("+1 555 010 0100"), "tel:+15550100100");
  assert.equal(tel("555-010-0100 ext. 12"), "tel:5550100100");
  assert.equal(tel("555.010.0100 x12"), "tel:5550100100");
});

test("of two numbers in the box the first is dialled, the way the office does it", () => {
  const tel = (phone) => open({ company: { phone } }).links.reachCall;
  for (const phone of ["555-010-0100 / 555-010-0199", "555-010-0100 555-010-0199", "555-010-0100, 555-010-0199", "Office (555) 010-0100 or 555-010-0199"])
    assert.equal(tel(phone), "tel:5550100100", phone);
  for (const phone of ["+44 20 7946 0958", "+1 (555) 010-0100", "555-0100", "555-010-0100 x12", "12345678901234567890", "call me", "12"])
    assert.equal(tel(phone), firstPhone(phone) ? "tel:" + firstPhone(phone) : undefined, phone);
});

test("only what the company gave is offered, and nothing at all hides the panel", () => {
  assert.deepEqual(Object.keys(open({ company: { email: CO.email } }).links), ["reachMail"]);
  assert.deepEqual(Object.keys(open({ company: { phone: CO.phone } }).links), ["reachCall", "reachSms"]);
  for (const company of [undefined, {}, { phone: "call me", email: "no at sign" }]) {
    const { els, links } = open({ company });
    assert.deepEqual(links, {});
    assert.equal(els.reach.style.display, "none");
  }
  assert.equal(open(null).els.reach.style.display, "none", "a link that did not open");
});

test("what a company typed cannot break out of the link", () => {
  const { els } = open({ company: { phone: '5550100100"><img src=x>', email: 'a"onclick=x@b.example' }, address: '"><script>' });
  assert.doesNotMatch(els.reachRow.innerHTML, /<img|<script|"onclick/);
});

test("no address: the message names the customer, or says nothing made up", () => {
  assert.match(decodeURIComponent(open({ company: CO, customerName: "Pat" }).links.reachSms), /Pat/);
  assert.equal(open({ company: CO }).links.reachSms, "sms:5550100100");
  assert.equal(open({ company: CO }).links.reachMail, "mailto:office@testfence.example");
});

test("in the page before the no, shown after the quote opens, in three languages", () => {
  assert.ok(PAGE.indexOf('id="reach"') > 0 && PAGE.indexOf('id="reach"') < PAGE.indexOf('id="declineAsk"'));
  assert.match(PAGE, /\nload\(\)\.then\(renderReach\);/);
  for (const lang of ["en", "es", "fr"]) {
    const { els } = open({ company: CO, address: "12 Oak St" }, lang);
    for (const k of ["reachCall", "reachSms", "reachMail"]) assert.ok(els.reachRow.innerHTML.includes(">" + L[lang][k] + "<"), lang + k);
    for (const k of ["reachHead", "reachLead", "reachSubject", "reachBody"]) {
      assert.ok(L[lang][k], lang + " " + k);
      if (lang !== "en") assert.notEqual(L[lang][k], L.en[k], k);
    }
  }
});
