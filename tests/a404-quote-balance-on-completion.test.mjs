// a404 -- the homeowner's quote says WHEN the rest is paid (gap G2).
//
//   node --test tests/a404-quote-balance-on-completion.test.mjs
//
// WHY THIS EXISTS. quote.html's "Left to pay" is what is still owed today, so
// before the deposit comes in it equals the Total. A homeowner reading
// "Total $9,710 / Deposit to begin $1,800 / Left to pay $9,710" was never told
// the other $7,910 waits until the fence is up -- the "deposit now, balance on
// completion" split Housecall Pro and Jobber spell out, and the one the
// product's own home page promises (index.html step5P).
//
// The rule this file holds, on the page's REAL totals block (sliced out of
// website/quote.html and executed, the way a67 does it):
//   1. deposit still owed and something left after it -> one .depnote line with
//      Total minus the deposit asked for, in all three languages;
//   2. deposit paid in full -> no line ("Left to pay" already IS that figure);
//   3. no deposit, or a deposit that is the whole price -> no line;
//   4. part of the deposit paid -> the line stays, with the same figure;
//   5. "Left to pay" and Total are unchanged (no existing figure moves).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const PAGE = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");

const tableSrc = (src) => {
  const start = src.indexOf("const L = {");
  const end = src.indexOf("\n};", start);
  assert.ok(start > 0 && end > start, "could not find the page's translation table");
  return src.slice(start, end + 3);
};
const L = new Function(`${tableSrc(PAGE)}\nreturn L;`)();
const grabFn = (src, name) => {
  const start = src.indexOf("function " + name + "(");
  assert.ok(start > 0, "not found: " + name);
  let depth = 0;
  for (let j = src.indexOf("{", start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") { depth--; if (!depth) return src.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};
const grabConstLine = (src, name) => {
  const start = src.indexOf("const " + name + "=");
  assert.ok(start > 0, "not found: " + name);
  const end = src.indexOf("\n", start);
  return src.slice(start, end < 0 ? src.length : end);
};
function totalsMarkupFrom(src) {
  const a = src.indexOf("const rows=[];");
  const b = src.indexOf("$('totals').innerHTML=rows.join('');", a);
  assert.ok(a > 0 && b > a, "could not find the totals rows block in website/quote.html");
  return new Function(
    tableSrc(src) + "\nlet LANG='en';\nlet quote=null;\n"
    + grabFn(src, "tr") + "\n" + grabConstLine(src, "money") + "\n" + grabConstLine(src, "esc") + "\n"
    + grabFn(src, "balanceOwed") + "\n" + grabFn(src, "validUntilText") + "\n"
    + "return function(q, lang){ LANG=lang||'en'; quote=q;\n" + src.slice(a, b) + "\nreturn rows.join(''); };"
  )();
}
const totalsMarkup = totalsMarkupFrom(PAGE);
const LANGS = ["en", "es", "fr"];
const lineIn = (html, lang) => {
  const head = L[lang].balanceOnCompletion.split("%s")[0].trim();
  const tail = L[lang].balanceOnCompletion.split("%s")[1].trim();
  return html.split("<div").find((c) => c.includes(tail) && (!head || c.includes(head)));
};

const UNPAID = { total: 9710, deposit: 1800, depositDue: 1800, balanceDue: 9710 };
const PART = { total: 9710, deposit: 1800, depositDue: 1300, balanceDue: 9210 };
const PAID = { total: 9710, deposit: 1800, depositDue: 0, balanceDue: 7910 };
const NONE = { total: 9710, deposit: 0, depositDue: 0, balanceDue: 9710 };
const WHOLE = { total: 1800, deposit: 1800, depositDue: 1800, balanceDue: 1800 };

test("the string is in all three languages, carries one %s, and the three differ", () => {
  const seen = new Set();
  for (const lang of LANGS) {
    const s = L[lang].balanceOnCompletion;
    assert.equal(typeof s, "string", `${lang}: no balanceOnCompletion`);
    assert.equal(s.split("%s").length, 2, `${lang}: needs exactly one %s`);
    assert.ok(!/[<>&]/.test(s), `${lang}: markup characters in a string drawn without esc()`);
    assert.ok(!seen.has(s), `${lang}: repeats another language`);
    seen.add(s);
  }
});

test("deposit still owed: one quiet note with Total minus the deposit, in en/es/fr", () => {
  for (const lang of LANGS) {
    const html = totalsMarkup(UNPAID, lang);
    const row = lineIn(html, lang);
    assert.ok(row, `${lang}: no balance-on-completion line`);
    assert.ok(row.includes('class="depnote"'), `${lang}: drawn as a money row, not a note`);
    assert.ok(row.includes("$7,910.00"), `${lang}: wrong figure: ${row}`);
    // No existing figure moved: Total and Left to pay are still the server's.
    assert.ok(html.includes(L[lang].balanceDue + "</span><span>$9,710.00"), `${lang}: Left to pay changed`);
    assert.equal(html.split(L[lang].balanceOnCompletion.split("%s")[1].trim()).length, 2, `${lang}: drawn twice`);
  }
});

test("part of the deposit paid: the line stays, figure still Total minus the deposit asked", () => {
  for (const lang of LANGS) {
    const row = lineIn(totalsMarkup(PART, lang), lang);
    assert.ok(row && row.includes("$7,910.00"), `${lang}: ${row}`);
  }
});

test("deposit paid, no deposit, or deposit = whole price: no line", () => {
  for (const [name, q] of [["paid", PAID], ["none", NONE], ["whole", WHOLE]]) {
    for (const lang of LANGS) {
      const html = totalsMarkup(q, lang);
      assert.ok(html.includes(L[lang].total), `${name}/${lang}: positive control, totals empty`);
      assert.equal(lineIn(html, lang), undefined, `${name}/${lang}: line drawn when it should not be`);
    }
  }
});

test("an older quote-view with no depositDue (string figures too) still gets the line", () => {
  const row = lineIn(totalsMarkup({ total: "5000", deposit: "1000", balanceDue: 5000 }, "en"), "en");
  assert.ok(row && row.includes("$4,000.00"), String(row));
});

test("CANARY: the checks fail on the page with the line taken back out", () => {
  const line = PAGE.split("\n").find((l) => l.includes("tr('balanceOnCompletion'"));
  assert.ok(line, "could not find the render line");
  const old = totalsMarkupFrom(PAGE.replace(line + "\n", ""));
  const html = old(UNPAID, "en");
  assert.ok(html.includes("$1,800.00"), "canary broke the block");
  assert.equal(lineIn(html, "en"), undefined);
});
