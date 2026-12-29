// A login with no company whose account still names an invitation (re-invited
// to another address, or the business already claimed by its owner) was stuck:
// the office forwarded it to welcome.html, the claim there was refused, the
// page showed only the refusal, and "I already have a password" went back to
// the office, which forwarded it to welcome.html again. No sign-out, no way to
// start a business of their own.
//
// Now a refused claim shows what happened and two ways out: sign out (to use
// another account), and, when the server itself refused (P0001, a sentence it
// wrote, not a dropped connection), "Start my own business instead", which
// opens the office with ?own=1. The office then asks for a business name
// instead of forwarding, for that login, for the rest of the tab's session.
//
// Reads the two pages as text and runs their marked blocks on fakes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const WELCOME = read("website/welcome.html");
const DASH = read("website/dashboard.html");

const block = (src, name) => {
  const m = new RegExp(`/\\* ${name} \\*/([\\s\\S]*?)/\\* END ${name} \\*/`).exec(src);
  assert.ok(m, `the ${name} block is marked`);
  return m[1];
};

function fakePage() {
  const els = {};
  const $ = (id) => (els[id] ??= { id, style: { display: "" }, textContent: "", onclick: null });
  return { els, $ };
}

/** welcome.html's claimRefused, run with fake elements and a fake sign-out. */
function refuse(err, { signOutFails = false } = {}) {
  const { els, $ } = fakePage();
  const calls = [];
  const db = { auth: { signOut: async () => { calls.push("signOut"); if (signOutFails) throw new Error("offline"); return { error: null }; } } };
  const location = { replace: (u) => calls.push("go " + u) };
  const tr = (k) => "[" + k + "]";
  const fn = new Function("$", "db", "location", "tr", `${block(WELCOME, "CLAIM REFUSED")}; return claimRefused;`)($, db, location, tr);
  fn(err);
  return { els, calls };
}

test("a refusal the server wrote: what happened, sign out, and start my own business", () => {
  const { els } = refuse({ code: "P0001", message: "That business already has an owner." });
  assert.equal(els.needLink.style.display, "block");
  assert.equal(els.needTitle.textContent, "[claimRefusedTitle]");
  assert.equal(els.needWhy.textContent, "That business already has an owner. [claimRefusedWhy]");
  assert.equal(els.claimWayOut.style.display, "flex");
  assert.equal(els.ownBusinessBtn.style.display, "");
  assert.equal(els.havePassword.style.display, "none", "the link that looped back is not offered");
});

test("a dropped connection is not a refusal: no new business offered, sign out still there", () => {
  for (const err of [{ message: "Failed to fetch" }, { code: "PGRST301", message: "JWT expired" }, {}]) {
    const { els } = refuse(err);
    assert.equal(els.claimWayOut.style.display, "flex");
    assert.equal(els.ownBusinessBtn.style.display, "none", JSON.stringify(err));
    assert.equal(els.needTitle.textContent, "[couldNotConfirmHead]", "not told the invitation is unusable");
    assert.equal(els.needWhy.textContent, err.message || "");
  }
});

test("sign out goes to the office's sign-in, also when the sign-out itself fails", async () => {
  for (const signOutFails of [false, true]) {
    const { els, calls } = refuse({ code: "P0001", message: "x" }, { signOutFails });
    await els.claimSignOut.onclick();
    assert.deepEqual(calls, ["signOut", "go dashboard.html"]);
  }
});

test("welcome.html calls it on a refused claim, and has the buttons and the ids (both .btn, the page's 44px+ button)", () => {
  // (a788: it also passes whether the token carried the invitation at all.)
  assert.match(WELCOME, /if \(claimError\) \{\s*(\/\/[^\n]*\n\s*)*claimRefused\(claimError, [^\n]*\);\s*return;\s*\}/);
  assert.match(WELCOME, /<a class="btn ghost" id="havePassword" href="dashboard.html" data-t="alreadyHavePassword">/);
  assert.match(WELCOME, /<div id="claimWayOut" style="display:none[^"]*">/);
  assert.match(WELCOME, /<a class="btn" id="ownBusinessBtn" href="dashboard.html\?own=1" data-t="startOwnBusiness">/);
  assert.match(WELCOME, /<button class="btn ghost" id="claimSignOut" type="button" data-t="signOutUseAnother">/);
});

test("the new words are in English, Spanish and French", () => {
  const L = new Function(`${/const L = (\{[\s\S]*?\n\});/.exec(WELCOME)[1].replace(/^/, "return ")}`)();
  for (const lang of ["en", "es", "fr"]) {
    for (const k of ["claimRefusedTitle", "claimRefusedWhy", "startOwnBusiness", "signOutUseAnother"]) {
      assert.ok(L[lang][k] && L[lang][k].trim(), `${lang}.${k}`);
    }
  }
  assert.notEqual(L.es.startOwnBusiness, L.en.startOwnBusiness);
  assert.notEqual(L.fr.signOutUseAnother, L.en.signOutUseAnother);
});

/** dashboard.html's ownBusinessChosen, run with a fake address and session store. */
function chosen(search, userId, store = {}) {
  const sessionStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
  };
  const fn = new Function("location", "sessionStorage", `${block(DASH, "OWN BUSINESS")}; return ownBusinessChosen;`)({ search }, sessionStorage);
  return { answer: fn({ id: userId }), store };
}

test("the office stops forwarding a login that chose its own business, for that login only", () => {
  assert.equal(chosen("", "u1").answer, false, "no choice: forwarded as before");
  assert.equal(chosen("?own=0", "u1").answer, false);
  const first = chosen("?own=1", "u1");
  assert.equal(first.answer, true);
  assert.equal(chosen("", "u1", first.store).answer, true, "the next boot() in the tab, the ?own=1 gone");
  assert.equal(chosen("", "u2", first.store).answer, false, "another login in the same tab is forwarded");
});

test("a store the browser refuses still honours the address", () => {
  const fn = new Function("location", "sessionStorage", `${block(DASH, "OWN BUSINESS")}; return ownBusinessChosen;`)(
    { search: "?own=1" }, { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } });
  assert.equal(fn({ id: "u1" }), true);
});

test("the office's forward to welcome.html asks first", () => {
  assert.match(DASH, /if \(user\.user_metadata\?\.company_id && !ownBusinessChosen\(user\)\) \{\s*location\.replace\('welcome\.html'\);/);
});
