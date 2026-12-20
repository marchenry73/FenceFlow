// ON A PHONE, APPROVE AND PAY STAY IN REACH.
//
// The approve panel sits under the 3D stage, the totals and the breakdown: on a
// phone, a long scroll from the top. A bar at the bottom carries the figure and
// one button to it while it is off screen (ideas list, quote page 4).
//
//   node --test tests/a703-the-quote-page-keeps-approve-and-pay-in-reach-on-a-phone.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const PAGE = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");
const fn = (name) => {
  const at = PAGE.indexOf("function " + name + "("), end = PAGE.indexOf("\n}", at);
  assert.ok(at > 0, name);
  return PAGE.slice(at, end + 2);
};
const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);
const L = new Function(TABLE + "; return L;")();
const MONEY = PAGE.match(/const money=[^\n]*/)[0];
const STATE = PAGE.match(/const actionBar=[^\n]*/)[0];

// A page with the elements the bar reads, and observers that hand their
// callbacks back to the test.
function page(quote, lang = "en", { observers = true } = {}) {
  const els = {};
  const mk = (id) => ({ id, tagName: "DIV", style: {}, textContent: "", hidden: true, className: "", disabled: false,
    listeners: {}, addEventListener(t, f) { this.listeners[t] = f; }, scrolled: null, focused: false, clicked: 0,
    scrollIntoView(o) { this.scrolled = o; }, focus() { this.focused = true; }, click() { this.clicked++; } });
  const $ = (id) => (els[id] ??= mk(id));
  $("approveBox").style.display = "none";
  $("payBtn").style.display = "none";
  $("signName").tagName = "INPUT";
  const body = { classes: new Set(), classList: { toggle(c, on) { on ? body.classes.add(c) : body.classes.delete(c); } } };
  const doc = { body, listeners: {}, addEventListener(t, f) { doc.listeners[t] = f; } };
  const seen = {};
  class IO { constructor(cb) { seen.io = cb; } observe() {} }
  class MO { constructor(cb) { seen.mo = cb; } observe() {} }
  const run = new Function("$", "quote", "LANG", "document", "IntersectionObserver", "MutationObserver", "matchMedia",
    `${TABLE}\n${MONEY}\n${STATE}\n${fn("tr")}\n${fn("dueNow")}\n${fn("actionBarState")}\n${fn("syncActionBar")}\n` +
    `${fn("actionBarPress")}\n${fn("wireActionBar")}\nwireActionBar(); return { sync: syncActionBar, state: actionBar };`);
  const api = run($, quote, lang, doc, observers ? IO : undefined, observers ? MO : undefined, () => ({ matches: false }));
  const see = (id, on) => seen.io([{ target: $(id), isIntersecting: on }]);
  return { els, $, body, doc, see, ...api, seen };
}

const OPEN = { total: 12500, deposit: 0, paymentsReady: false };

test("an open quote: the total and Approve while the panel is off screen, gone once it is in view", () => {
  const p = page(OPEN);
  p.$("approveBox").style.display = "";
  p.sync();
  assert.equal(p.$("actionBar").hidden, false);
  assert.equal(p.$("actionBar").className, "approve");
  assert.equal(p.$("actionBarLabel").textContent, "Total");
  assert.equal(p.$("actionBarAmount").textContent, "$12,500.00");
  assert.equal(p.$("actionBarBtn").textContent, "Approve");
  assert.ok(p.body.classes.has("has-bar"), "the page makes room for it");
  p.see("approveBox", true);
  assert.equal(p.$("actionBar").hidden, true);
  assert.ok(!p.body.classes.has("has-bar"));
  p.see("approveBox", false);
  assert.equal(p.$("actionBar").hidden, false);
});

test("Approve brings the panel up and puts her in the name box; it approves nothing", () => {
  const p = page(OPEN);
  p.$("approveBox").style.display = "";
  p.sync();
  p.$("actionBarBtn").listeners.click();
  assert.equal(p.$("approveBox").scrolled.block, "center");
  assert.equal(p.$("signName").focused, true);
  assert.equal(p.$("payBtn").clicked, 0);
  assert.equal(p.$("approveBtn").clicked, 0);
});

test("approved with a deposit due: what is due now, and Pay now is the pay button's own press", () => {
  const p = page({ total: 12500, deposit: 2500, depositDue: 2500, paymentsReady: true });
  p.$("payBtn").style.display = "";
  p.sync();
  assert.equal(p.$("actionBar").className, "pay");
  assert.equal(p.$("actionBarLabel").textContent, "Due now");
  assert.equal(p.$("actionBarAmount").textContent, "$2,500.00");
  assert.equal(p.$("actionBarBtn").textContent, "Pay now");
  p.$("actionBarBtn").listeners.click();
  assert.equal(p.$("payBtn").clicked, 1);
  assert.equal(p.$("payBtn").scrolled.block, "center", "so a refusal under the button is seen");
  // While the pay button is busy (disabled) the bar steps aside, and never presses twice.
  p.$("payBtn").disabled = true;
  p.sync();
  assert.equal(p.$("actionBar").hidden, true);
  p.see("payBtn", true);
  assert.equal(p.$("actionBar").hidden, true);
});

test("nothing to approve or pay: no bar (cancelled, refused price, paid up, not loaded)", () => {
  for (const q of [OPEN, { total: 100, paymentsReady: true, depositDue: 0, deposit: 0 }, null]) {
    const p = page(q);
    p.sync();
    assert.equal(p.$("actionBar").hidden, true, JSON.stringify(q));
  }
  // A pay button standing with nothing due (an old page state) offers no bar either.
  const p = page({ total: 100, paymentsReady: false });
  p.$("payBtn").style.display = "";
  p.sync();
  assert.equal(p.$("actionBar").hidden, true);
});

test("while she types, the bar steps aside; moving box to box does not bring it back", () => {
  const p = page(OPEN);
  p.$("approveBox").style.display = "";
  p.sync();
  const input = { tagName: "INPUT" }, area = { tagName: "TEXTAREA" };
  p.doc.listeners.focusin({ target: area });
  assert.equal(p.$("actionBar").hidden, true);
  p.doc.listeners.focusout({ target: area, relatedTarget: input });
  assert.equal(p.$("actionBar").hidden, true);
  p.doc.listeners.focusout({ target: input, relatedTarget: null });
  assert.equal(p.$("actionBar").hidden, false);
  p.doc.listeners.focusin({ target: { tagName: "BUTTON" } });
  assert.equal(p.$("actionBar").hidden, false);
});

test("a browser without the observers keeps the page as it was", () => {
  const p = page(OPEN, "en", { observers: false });
  p.$("approveBox").style.display = "";
  p.sync();
  assert.equal(p.$("actionBar").hidden, true);
  assert.equal(p.$("actionBarBtn").listeners.click, undefined);
});

test("every path that shows or hides the controls passes the observers", () => {
  const p = page(OPEN);
  p.$("approveBox").style.display = "";
  p.seen.mo([]);
  assert.equal(p.$("actionBar").hidden, false);
  p.$("approveBox").style.display = "none"; // approved, or a cancel request
  p.seen.mo([]);
  assert.equal(p.$("actionBar").hidden, true);
});

test("three languages, short enough for a 360px bar", () => {
  for (const lang of ["en", "es", "fr"]) {
    for (const k of ["barApprove", "barPay", "barDueNow"]) {
      assert.ok(L[lang][k], lang + " " + k);
      assert.ok(L[lang][k].length <= 20, lang + " " + k + " is short");
      if (lang !== "en") assert.notEqual(L[lang][k], L.en[k], lang + " " + k);
    }
    const p = page({ total: 900, deposit: 300, depositDue: 300, paymentsReady: true }, lang);
    p.$("payBtn").style.display = "";
    p.sync();
    assert.equal(p.$("actionBarBtn").textContent, L[lang].barPay);
    assert.equal(p.$("actionBarLabel").textContent, L[lang].barDueNow);
  }
});

test("markup and CSS: hidden by default, phone width only, a 48px target, room left under the page", () => {
  assert.match(PAGE, /<div id="actionBar" hidden>/);
  assert.match(PAGE, /<button type="button" id="actionBarBtn"><\/button>/);
  const css = PAGE.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.match(css, /\n  #actionBar\{display:none\}/, "hidden at desktop width");
  const phone = css.slice(css.indexOf("#actionBar{display:none}"));
  const media = phone.slice(phone.indexOf("@media (max-width:560px){"), phone.indexOf("@media (prefers-reduced-motion"));
  assert.match(media, /#actionBar:not\(\[hidden\]\)\{display:flex;[^}]*position:fixed/);
  assert.match(media, /#actionBarBtn\{[^}]*min-height:48px/);
  assert.match(media, /body\.has-bar \.wrap\{padding-bottom:120px\}/);
  assert.match(PAGE, /\nwireActionBar\(\);\nload\(\)\.then\(renderReach\);/);
});
