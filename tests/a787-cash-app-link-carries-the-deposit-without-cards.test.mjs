// The Cash App link on the quote page carries the amount due, so the app opens
// with it filled in ("a figure typed by hand at a kerbside is a figure that can
// be wrong"). It took that figure from dueNow(), which is 0 whenever the
// company cannot take cards, so exactly the companies that rely on Cash App got
// a bare profile link and their customer typed the deposit by hand.
// dueNow(true) is the same figure without the card gate; the card button keeps
// dueNow().
//   node --test --import ./scripts/sandbox/register.mjs tests/a787-cash-app-link-carries-the-deposit-without-cards.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");
function grab(name) {
  const start = src.indexOf("function " + name + "(");
  assert.ok(start >= 0, name + " not found");
  const end = src.indexOf("\n}\n", start);
  return src.slice(start, end + 2);
}
const dueNowFor = (quote) => new Function("quote", grab("dueNow") + "\nreturn dueNow;")(quote);

const NO_CARDS = { paymentsReady: false, deposit: 1500, depositDue: 1500, balanceDue: 6000 };

test("without cards the card button is offered nothing, and the Cash App figure is still the deposit", () => {
  const dueNow = dueNowFor(NO_CARDS);
  assert.equal(dueNow(), 0, "no card button: unchanged");
  assert.equal(dueNow(true), 1500);
});

test("the figure is the same rule either way: paid deposit, finished work, a deposit not payable, no quote", () => {
  for (const [why, q, want] of [
    ["deposit already paid", { ...NO_CARDS, depositDue: 0 }, 0],
    ["work finished: the balance", { ...NO_CARDS, workFinished: true, balanceDue: 6000 }, 6000],
    ["work finished, under 50 cents left", { ...NO_CARDS, workFinished: true, balanceDue: 0.3 }, 0],
    ["deposit not payable", { ...NO_CARDS, depositPayable: false }, 0],
    ["cards on", { ...NO_CARDS, paymentsReady: true }, 1500],
  ]) {
    const dueNow = dueNowFor(q);
    assert.equal(dueNow(true), want, why);
    assert.equal(dueNow(), q.paymentsReady ? want : 0, why + ": the card button");
  }
  assert.equal(dueNowFor(null)(true), 0, "no quote read yet");
});

test("the Cash App link asks for dueNow(true); the card row and button still ask dueNow()", () => {
  const render = grab("renderHowToPay");
  assert.match(render, /cashAppLink\(p\.value, dueNow\(true\)\)/);
  assert.match(render, /payHowModel\(q, balance, dueNow\(\)>0\)/);
  assert.match(grab("showPayButton"), /const due = dueNow\(\);/);
});
