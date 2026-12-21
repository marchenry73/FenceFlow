// Before she types her name, the quote page says in a few lines what she is
// agreeing to (plan item A3): the fence shown, at its total; the deposit when
// one is asked; the rest when the work is done; until when the price holds;
// and that a later change to the drawing comes back to her for a new yes.
// Every line is a fact the page already shows or a rule the product keeps
// (the re-approval trigger, the finished-job balance button), never a term
// only the contractor's own contract can set.
//
// The page's real functions run on stub elements. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const PAGE = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");
const grabFn = (name) => {
  const start = PAGE.indexOf("function " + name + "(");
  assert.ok(start > 0, "not found: " + name);
  let depth = 0;
  for (let j = PAGE.indexOf("{", start); j < PAGE.length; j++) {
    if (PAGE[j] === "{") depth++;
    else if (PAGE[j] === "}" && --depth === 0) return PAGE.slice(start, j + 1);
  }
  throw new Error("unbalanced: " + name);
};
const grabLine = (name) => { const s = PAGE.indexOf("const " + name + "="); return PAGE.slice(s, PAGE.indexOf("\n", s)); };
const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);
const L = new Function(TABLE + "; return L;")();

const KIT = `${TABLE}
  ${grabLine("money")}
  ${grabLine("esc")}
  ${["tr", "validUntilText", "agreementLines", "renderAgreement"].map(grabFn).join("\n")}`;

const lines = (q, lang = "en") => new Function("LANG", "quote", `${KIT}\n return agreementLines(quote);`)(lang, q);
function draw(q, lang) {
  const els = {};
  const $ = (id) => (els[id] ??= { style: { display: "none" }, textContent: "", innerHTML: "" });
  new Function("$", "quote", "LANG", `${KIT}\n renderAgreement();`)($, q, lang);
  return els.agreeList;
}

test("a priced quote with a deposit: the fence at its total, the deposit, the rest, the date, a change comes back", () => {
  const got = lines({ total: 5000, deposit: 1000, validUntil: "2027-01-20" });
  assert.deepEqual(got.map((l) => l[0]), ["agreeWork", "agreeDeposit", "agreeRest", "agreeUntil", "agreeChanges"]);
  assert.deepEqual(got[0].slice(1), ["$5,000.00"]);
  assert.deepEqual(got[1].slice(1), ["$1,000.00"]);
  assert.deepEqual(got[2].slice(1), ["$4,000.00"], "the rest is the total less the deposit");
  assert.equal(got[3][1], new Date("2027-01-20T12:00:00Z").toLocaleDateString("en", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" }));
});

test("no deposit asked: no deposit line and no 'rest' line, the price is the whole of it", () => {
  assert.deepEqual(lines({ total: 5000, deposit: 0 }).map((l) => l[0]), ["agreeWork", "agreeChanges"]);
});

test("a deposit of the whole price leaves no 'rest' line; a cent of rounding is not a rest", () => {
  assert.deepEqual(lines({ total: 5000, deposit: 5000 }).map((l) => l[0]), ["agreeWork", "agreeDeposit", "agreeChanges"]);
  assert.deepEqual(lines({ total: 5000, deposit: 4999.999 }).map((l) => l[0]), ["agreeWork", "agreeDeposit", "agreeChanges"]);
});

test("nothing to agree to when there is no price, or the quote cannot be approved", () => {
  for (const q of [null, {}, { total: 0 }, { total: 5000, cancelledAt: "2026-12-10T00:00:00Z" },
    { total: 5000, approvedAt: "2026-12-10T00:00:00Z" }, { total: 5000, approvalBlocked: "price_below_agreed" }]) {
    assert.deepEqual(lines(q), [], JSON.stringify(q));
  }
});

test("drawn in each language, with a heading, the figures escaped as text", () => {
  for (const lang of ["en", "es", "fr"]) {
    for (const k of ["agreeHead", "agreeWork", "agreeDeposit", "agreeRest", "agreeUntil", "agreeChanges"]) {
      assert.ok(L[lang][k], `${lang}.${k}`);
    }
    const el = draw({ total: 5000, deposit: 1000, validUntil: "2027-01-20" }, lang);
    assert.equal(el.style.display, "", lang);
    assert.ok(el.innerHTML.includes(L[lang].agreeHead), lang);
    assert.ok(el.innerHTML.includes(L[lang].agreeWork.replace("%s", "$5,000.00")), lang);
    assert.ok(el.innerHTML.includes(L[lang].agreeRest.replace("%s", "$4,000.00")), lang);
    assert.ok(el.innerHTML.includes(L[lang].agreeChanges), lang);
    assert.equal((el.innerHTML.match(/<li>/g) || []).length, 5, lang);
  }
  const none = draw({ total: 0 }, "en");
  assert.equal(none.style.display, "none");
  assert.equal(none.innerHTML, "");
});

test("it sits in the approve box above the name, and load() draws it", () => {
  const box = PAGE.slice(PAGE.indexOf('id="approveBox"'), PAGE.indexOf('id="approveBtn"'));
  assert.ok(box.indexOf('id="agreeList"') > 0 && box.indexOf('id="agreeList"') < box.indexOf('id="signName"'));
  const load = grabFn("load");
  assert.ok(load.indexOf("renderAgreement()") > load.indexOf("render()"));
});
