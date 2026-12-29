// The 29 Dec review of that night's own work (a784, a785). Three faults, each
// in something added hours earlier:
//
// 1. a784 made the office's &office=1 mean "this open is not her first look".
//    The mark stayed on the address bar, so an owner who pressed Open and then
//    copied the address to text it to her sent the mark with it: her opens
//    were never stamped ("sent, not opened" for ever, the "you have not opened
//    it" nudge to a customer who had), and her language was not remembered.
//    Now the page keeps the mark for the tab (per quote) and takes it off the
//    address.
//
// 2. a785 offered "Start my own business instead" for any refusal the server
//    wrote. One of those is not a verdict on the invitation: when the token
//    refresh just before the claim fails, the claim goes with a token that
//    names no invitation and the server answers "not invited". A second
//    business beside the one waiting is what the forward to welcome.html was
//    built to prevent. Now that case offers Try again and Sign out, only.
//
// 3. a785's ?own=1 stayed on the office's address, so another login in the
//    same tab (an invited owner on a shared office PC) inherited the choice
//    and was asked to name a business instead of being sent to claim theirs.
//
// Reads the pages as text and runs their marked blocks on fakes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const PAGE = read("website/quote.html");
const WELCOME = read("website/welcome.html");
const DASH = read("website/dashboard.html");

const block = (src, name) => {
  const m = new RegExp(`/\\* ${name} \\*/([\\s\\S]*?)/\\* END ${name} \\*/`).exec(src);
  assert.ok(m, `the ${name} block is marked`);
  return m[1];
};

/* ---------- 1. the office's mark, kept for the tab and off the address ---------- */

/** quote.html's own lines from the reader-language block to the fetch, run on a fake tab. */
function openQuote(search, { token = "tok-1", store = {}, storeFails = false } = {}) {
  const m = /\/\* READER LANG \*\/([\s\S]*?)\/\* END READER LANG \*\/\s*([\s\S]*?)try\{ r=await fetch/.exec(PAGE);
  assert.ok(m, "the reader-language block and the lines after it");
  const address = [];
  const sessionStorage = {
    getItem: (k) => { if (storeFails) throw new Error("blocked"); return k in store ? store[k] : null; },
    setItem: (k, v) => { if (storeFails) throw new Error("blocked"); store[k] = String(v); },
  };
  const history = { state: null, replaceState: (_s, _t, u) => address.push(String(u)) };
  const location = { search, href: "https://fenceflowapp.com/quote.html" + search };
  const out = new Function("location", "LANG", "token", "sessionStorage", "history",
    `let OFFICE_MARK=''; ${m[1]} ${m[2]} return { OFFICE_MARK, READER_LANG };`)(location, "en", token, sessionStorage, history);
  return { ...out, store, address };
}

test("the office's Open: the mark is kept for the tab and taken off the address", () => {
  const r = openQuote("?t=tok-1&office=1");
  assert.equal(r.OFFICE_MARK, "&office=1");
  assert.equal(r.READER_LANG, "");
  assert.deepEqual(r.address, ["https://fenceflowapp.com/quote.html?t=tok-1"], "what he copies from the bar is her link");
  assert.equal(r.store["ff_office_tok-1"], "1");
  // Everything else on the address stays.
  assert.deepEqual(openQuote("?t=tok-1&lang=es&office=1").address, ["https://fenceflowapp.com/quote.html?t=tok-1&lang=es"]);
});

test("a reload in that tab is still the office, with nothing on the address", () => {
  const first = openQuote("?t=tok-1&office=1");
  const again = openQuote("?t=tok-1", { store: first.store });
  assert.equal(again.OFFICE_MARK, "&office=1", "quote-view is still told, so no first-look stamp");
  assert.equal(again.READER_LANG, "", "and his language is still not hers");
  assert.deepEqual(again.address, [], "nothing to take off");
});

test("it is kept per quote: another quote opened in the tab by its plain link is a customer's open", () => {
  const first = openQuote("?t=tok-1&office=1");
  const other = openQuote("?t=tok-2", { token: "tok-2", store: first.store });
  assert.equal(other.OFFICE_MARK, "");
  assert.equal(other.READER_LANG, "&lang=en");
  // And Back to the first one is the office again (the option cards go between quotes).
  assert.equal(openQuote("?t=tok-1", { store: first.store }).OFFICE_MARK, "&office=1");
});

test("a customer's link keeps nothing and changes nothing", () => {
  const r = openQuote("?t=tok-1");
  assert.equal(r.OFFICE_MARK, "");
  assert.equal(r.READER_LANG, "&lang=en");
  assert.deepEqual(r.store, {});
  assert.deepEqual(r.address, []);
  assert.equal(openQuote("?t=tok-1&office=0").OFFICE_MARK, "");
});

test("a browser that refuses the store leaves the mark on the address, so a reload is still the office", () => {
  const r = openQuote("?t=tok-1&office=1", { storeFails: true });
  assert.equal(r.OFFICE_MARK, "&office=1");
  assert.equal(r.READER_LANG, "");
  assert.deepEqual(r.address, [], "not taken off when it could not be kept");
});

/* ---------- 2. "not invited" from a stale token is not a refusal ---------- */

function refuse(err, unjudged) {
  const els = {};
  const $ = (id) => (els[id] ??= { id, style: { display: "" }, textContent: "", onclick: null });
  const calls = [];
  const db = { auth: { signOut: async () => ({ error: null }) } };
  const location = { replace: (u) => calls.push("go " + u) };
  const tr = (k) => "[" + k + "]";
  const boot = () => { calls.push("boot"); };
  new Function("$", "db", "location", "tr", "boot", `${block(WELCOME, "CLAIM REFUSED")}; return claimRefused;`)($, db, location, tr, boot)(err, unjudged);
  return { els, calls };
}

test("a claim sent with a token that named no invitation is not a refusal: no new business, Try again", () => {
  const { els, calls } = refuse({ code: "P0001", message: "This account was not invited to a business." }, true);
  assert.equal(els.ownBusinessBtn.style.display, "none", "her invitation is still waiting for her");
  assert.equal(els.needTitle.textContent, "[couldNotConfirmHead]");
  assert.equal(els.needWhy.textContent, "[couldNotConfirmSub]", "not the server's 'not invited'");
  assert.equal(els.claimRetry.style.display, "");
  assert.equal(els.claimWayOut.style.display, "flex", "sign out is still there");
  els.claimRetry.onclick();
  assert.deepEqual(calls, ["boot"]);
  assert.equal(els.needLink.style.display, "none");
  assert.equal(els.loading.style.display, "");
  assert.equal(els.claimWayOut.style.display, "none", "whatever boot() shows next starts clean");
  assert.equal(els.havePassword.style.display, "");
  assert.equal(els.needTitle.textContent, "[needTitleDefault]");
  assert.equal(els.needWhy.textContent, "[needWhyDefault]");
});

test("a dropped connection can be tried again too; a real refusal cannot", () => {
  assert.equal(refuse({ message: "Failed to fetch" }).els.claimRetry.style.display, "");
  const real = refuse({ code: "P0001", message: "That business already has an owner." }, false);
  assert.equal(real.els.claimRetry.style.display, "none");
  assert.equal(real.els.ownBusinessBtn.style.display, "");
  assert.equal(real.els.needTitle.textContent, "[claimRefusedTitle]");
});

test("welcome.html asks whether the token carried the invitation before calling it a refusal", () => {
  assert.match(WELCOME, /claimRefused\(claimError, !tokenCarriesCompany\(await currentAccessToken\(\), invitedCompany\)\);\s*return;/);
  assert.match(WELCOME, /<button class="btn" id="claimRetry" type="button" data-t="retryConfirm">/);
  for (const lang of ["en", "es", "fr"]) {
    const L = new Function(`${/const L = (\{[\s\S]*?\n\});/.exec(WELCOME)[1].replace(/^/, "return ")}`)();
    for (const k of ["retryConfirm", "couldNotConfirmSub", "couldNotConfirmHead"]) assert.ok(L[lang][k], `${lang}.${k}`);
  }
});

/* ---------- 3. ?own=1 does not outlive the login that chose it ---------- */

function chosen(search, userId, store = {}, { storeFails = false } = {}) {
  const address = [];
  const sessionStorage = {
    getItem: (k) => { if (storeFails) throw new Error("blocked"); return k in store ? store[k] : null; },
    setItem: (k, v) => { if (storeFails) throw new Error("blocked"); store[k] = String(v); },
  };
  const history = { state: null, replaceState: (_s, _t, u) => address.push(String(u)) };
  const location = { search, href: "https://fenceflowapp.com/dashboard.html" + search };
  const fn = new Function("location", "sessionStorage", "history", `${block(DASH, "OWN BUSINESS")}; return ownBusinessChosen;`)(location, sessionStorage, history);
  return { answer: fn({ id: userId }), store, address };
}

test("the choice is kept against the login and taken off the office's address", () => {
  const first = chosen("?own=1&tab=jobs", "u1");
  assert.equal(first.answer, true);
  assert.equal(first.store.ff_own_business, "u1");
  assert.deepEqual(first.address, ["https://fenceflowapp.com/dashboard.html?tab=jobs"]);
  // The address as it now is: the same login is still let through, another one is forwarded.
  assert.equal(chosen("?tab=jobs", "u1", first.store).answer, true);
  const other = chosen("?tab=jobs", "u2", first.store);
  assert.equal(other.answer, false, "an invited owner signing in on the same tab goes to claim their business");
  assert.equal(other.store.ff_own_business, "u1", "and does not take the choice over");
});

test("a store the browser refuses leaves ?own=1 on the address, or the next boot() would loop", () => {
  const r = chosen("?own=1", "u1", {}, { storeFails: true });
  assert.equal(r.answer, true);
  assert.deepEqual(r.address, []);
});
