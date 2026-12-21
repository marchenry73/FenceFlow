// Independent review, 21 Dec 2026 08:00, of the quote page's new panels
// (a714 to a719) and the office boxes behind them. What it found and fixed:
//
//  - Office Settings: a trust figure EMPTIED (or "Licensed and insured" set
//    back to "Not set") was skipped like any blank number, so the quote went
//    on saying it while the page said Saved. An emptied box now stores 0.
//  - "What you are agreeing to" named the whole deposit on a new yes after a
//    change, when she had already paid it.
//  - "Where your job stands" ticked "Deposit paid" on a finished job whose
//    deposit was never paid.
//  - Another option chosen, with no option name: the sentence had empty
//    quotation marks. After approving, the option cards stayed up.
//  - The lockout sentence said "a few minutes"; with r124 it can be a day.
//
// (The quote-view side of the review is in a717.) The page's and the office's
// real code runs on stub elements. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const PAGE = read("website/quote.html");
const DASH = read("website/dashboard.html");

const grabFrom = (src) => (name) => {
  const start = src.indexOf("function " + name + "(");
  assert.ok(start > 0, "not found: " + name);
  let depth = 0;
  for (let j = src.indexOf("{", start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error("unbalanced: " + name);
};
const grabFn = grabFrom(PAGE);
const grabLine = (name) => { const s = PAGE.indexOf("const " + name + "="); return PAGE.slice(s, PAGE.indexOf("\n", s)); };
const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);
const L = new Function(TABLE + "; return L;")();

// ------------------------------------------------------- the office's boxes --

/** The loop of saveSettings that builds the payload, run on stub boxes. */
function payloadFor(clean, now) {
  const from = DASH.indexOf("const typedHere = el =>");
  const to = DASH.indexOf("/* The email box writes BOTH stores", from);
  assert.ok(from > 0 && to > from, "the payload loop moved");
  const set = DASH.slice(DASH.indexOf("const SET={"), DASH.indexOf("};", DASH.indexOf("const SET={")) + 2);
  const setNum = DASH.slice(DASH.indexOf("const SET_NUM=["), DASH.indexOf("];", DASH.indexOf("const SET_NUM=[")) + 2);
  const $ = (id) => (id in now ? { value: now[id], defaultValue: "" } : null);
  // Only the boxes this case names; the stub page has no others.
  return new Function("$", "SET_CLEAN", "num", "colourUnset", "NOW",
    `${set}\n${setNum}\nconst payload={};\n${DASH.slice(from, to)}
     return Object.fromEntries(Object.entries(payload).filter(([k]) => Object.entries(SET).some(([el, key]) => key === k && el in NOW)));`)(
    $, clean, (v) => Number(v) || 0, false, now);
}

test("a trust figure emptied in Settings is taken off the quote (stored as 0), not silently kept", () => {
  const loaded = { s_since_year: "2009", s_warranty_years: "2", s_insured: "1", s_tax: "7" };
  // Emptied: each goes up as 0, which quote-view's trustFrom does not show.
  assert.deepEqual(payloadFor(loaded, { s_since_year: "", s_warranty_years: " ", s_insured: "", s_tax: "7" }),
    { quote_since_year: 0, quote_warranty_years: 0, quote_insured: 0 });
  // Blank all along: still left out, as every blank number is.
  assert.deepEqual(payloadFor({ s_since_year: "", s_warranty_years: "", s_insured: "", s_tax: "7" },
    { s_since_year: "", s_warranty_years: "", s_insured: "", s_tax: "7" }), {});
  // Any other number emptied keeps the old rule: left alone, never zero.
  assert.deepEqual(payloadFor(loaded, { ...loaded, s_tax: "" }), {});
  // A typed figure goes up as typed.
  assert.deepEqual(payloadFor(loaded, { ...loaded, s_since_year: "2011" }), { quote_since_year: 2011 });
  // No record of what was loaded: a blank is not turned into a zero.
  assert.deepEqual(payloadFor(null, { s_since_year: "", s_warranty_years: "", s_insured: "" }), {});
});

test("another option opens the wizard on the SAME customer; a plain copy still opens empty", () => {
  // The quote page links a group's quotes to each other, so an option typed
  // for somebody else would show that person's name and price to this one.
  const who = grabFrom(DASH)("wizStepWhoHtml");
  const head = who.slice(who.indexOf("{") + 1, who.indexOf("return `"));
  const pick = new Function("wiz", "esc", `${head}\n return ['customer_name','phone','email','address'].map(who);`);
  const src = { customer_name: "Pat TESTONLY", phone: "555-010-4567", email: "pat@example.test", address: "1 Test Lane" };
  assert.deepEqual(pick({ copyOf: src, optionGroup: "g" }, String), Object.values(src), "an option: filled in");
  assert.deepEqual(pick({ copyOf: src, optionGroup: null }, String), ["", "", "", ""], "a copy: empty, as before");
  // What was already typed on this step wins over the source job.
  assert.equal(pick({ copyOf: src, optionGroup: "g", who: { customer_name: "Pat T. TESTONLY" } }, String)[0], "Pat T. TESTONLY");
  for (const k of ["customer_name", "phone", "email", "address"]) {
    assert.ok(who.includes(`value="\${esc(who('${k}'))}"`), k);
  }
});

test("the option name box belongs to the job by id, and is not repainted while it is typed in", () => {
  const refresh = grabFrom(DASH)("refreshJobOptions");
  const save = grabFrom(DASH)("saveJobOptionLabel");
  for (const fn of [refresh, save]) {
    assert.match(fn, /if \(!openJob \|\| openJob\.id !== job\.id\) return;/);
    assert.doesNotMatch(fn, /openJob !== job\b/);
  }
  assert.match(refresh, /document\.activeElement === \$\('j_option_label'\);\s+if \(!typingName\) \$\('j_option_label'\)\.value = state\.label;/);
});

// ----------------------------------------------------------- the quote page --

const KIT = `${TABLE}
  ${grabLine("money")}
  ${grabLine("esc")}
  ${["tr", "validUntilText", "agreementLines", "progressSteps"].map(grabFn).join("\n")}`;
const lines = (q) => new Function("LANG", "quote", `${KIT}\n return agreementLines(quote);`)("en", q);
const steps = (q) => new Function("LANG", "quote", `${KIT}\n return progressSteps(quote, Date.parse("2026-12-21T12:00:00Z"));`)("en", q);

test("a new yes after a change: a deposit already paid is not asked for again in the list", () => {
  const paid = lines({ total: 5000, deposit: 1000, depositDue: 0 });
  assert.deepEqual(paid.map((l) => l[0]), ["agreeWork", "agreeRest", "agreeChanges"]);
  assert.deepEqual(paid[1].slice(1), ["$4,000.00"], "the rest is still the total less the deposit");
  // Part paid: what is still asked of it.
  const part = lines({ total: 5000, deposit: 1000, depositDue: 400 });
  assert.deepEqual(part[1], ["agreeDeposit", "$400.00"]);
  // Nothing said about what is due (an older quote-view): the deposit, as before.
  assert.deepEqual(lines({ total: 5000, deposit: 1000 })[1], ["agreeDeposit", "$1,000.00"]);
});

test("a finished job whose deposit was never paid shows no 'Deposit paid' tick", () => {
  const APPROVED = { approvedAt: "2026-12-01T12:00:00Z", total: 5000 };
  const unpaid = steps({ ...APPROVED, deposit: 500, depositDue: 500, workFinished: true });
  assert.deepEqual(unpaid.map((s) => s.key), ["stepApproved", "stepScheduled", "stepBuilding", "stepDone"]);
  const paid = steps({ ...APPROVED, deposit: 500, depositDue: 0, workFinished: true });
  assert.deepEqual(paid.map((s) => `${s.key}:${s.state}`)[1], "stepDeposit:done");
});

test("another option chosen: no empty quotation marks, and the cards come down after a yes", () => {
  const render = grabFn("render");
  assert.match(render, /String\(q\.optionChosen\.label\|\|''\)\.trim\(\)\) \? tr\('optionChosen', q\.optionChosen\.label\) : tr\('optionChosenNow'\)/);
  const mark = grabFn("markApproved");
  assert.ok(mark.indexOf("delete quote.options") > 0 && mark.indexOf("renderOptions()") > mark.indexOf("delete quote.options"));
  // Refused because another option was approved meanwhile: the page is read again.
  assert.match(grabFn("doApprove"), /j\.code==='option_chosen'\)\{ location\.reload\(\); return; \}/);
});

test("the lockout sentence no longer promises 'a few minutes' (r124: up to a day)", () => {
  for (const lang of ["en", "es", "fr"]) {
    const s = L[lang].phoneLast4Locked;
    assert.ok(s && s.includes("15"), lang);
    assert.doesNotMatch(s, /few minutes|unos minutos|quelques minutes/, lang);
  }
});
