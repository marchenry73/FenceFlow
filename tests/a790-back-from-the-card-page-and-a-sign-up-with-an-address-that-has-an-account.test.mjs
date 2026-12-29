// Two more of the 29 Dec inventory's reader items, confirmed in the code, both
// LIVE by main's code.
//
// 1. Back from the card page. "Pay the deposit" holds its button and sends the
//    browser to the card page; "Approve and pay" leaves before any pay button
//    is drawn. A phone's Back then puts the quote page back exactly as it was
//    left (the back/forward cache runs no script again): a button still held,
//    or no way to pay at all, until she thinks to reload. Now a page that sent
//    her to the card page reads the quote again when it is shown from that
//    cache.
//
// 2. Signing up with an address that already has an account. With "Confirm
//    email" on, the sign-in service answers as for a new address (a user, no
//    session) and sends nothing; the office said "confirm the email we just
//    sent you" and the person waited for a letter that never came. The answer
//    is marked (a user with no identities), and the office now says there is
//    an account already and to sign in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const PAGE = read("website/quote.html");
const DASH = read("website/dashboard.html");

/* ---------- 1. back from the card page ---------- */

function quotePage() {
  const m = /\/\* BACK FROM THE CARD PAGE \*\/([\s\S]*?)\/\* END BACK FROM THE CARD PAGE \*\//.exec(PAGE);
  assert.ok(m, "the block is marked");
  const calls = [];
  let shown = null;
  const window = { addEventListener: (name, fn) => { assert.equal(name, "pageshow"); shown = fn; } };
  const location = { reload: () => calls.push("reload") };
  const leave = new Function("window", "location", `${m[1]}; return () => { leftForCardPage = true; };`)(window, location);
  assert.equal(typeof shown, "function", "it listens for the page being shown");
  return { calls, leave, show: (persisted) => shown({ persisted }) };
}

test("put back from the cache after she left for the card page: the quote is read again", () => {
  const p = quotePage();
  p.leave();
  p.show(true);
  assert.deepEqual(p.calls, ["reload"]);
});

test("an ordinary load, or a page put back that never sent her to pay, is left alone", () => {
  const first = quotePage();
  first.show(false);
  first.show(true);
  assert.deepEqual(first.calls, [], "a name typed in the approve box is not thrown away");
  const loaded = quotePage();
  loaded.leave();
  loaded.show(false);
  assert.deepEqual(loaded.calls, [], "a normal load already read it");
});

test("the page notes that it is leaving at the one place it opens the card page", () => {
  assert.match(PAGE, /leftForCardPage=true;\s*location\.href=j\.url;/);
  assert.equal((PAGE.match(/location\.href=j\.url/g) || []).length, 1);
});

/* ---------- 2. an address that already has an account ---------- */

const grab = (name) => {
  let start = DASH.indexOf("function " + name + "(");
  assert.ok(start >= 0, "found " + name);
  if (DASH.slice(start - 6, start) === "async ") start -= 6;
  const open = DASH.indexOf("{", DASH.indexOf(")", start));
  let depth = 0;
  for (let j = open; j < DASH.length; j++) {
    if (DASH[j] === "{") depth++;
    else if (DASH[j] === "}") { depth--; if (!depth) return DASH.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};

async function signUpAnswered(data) {
  const msgs = [], modes = [], store = new Map();
  const els = {};
  const $ = (id) => (els[id] ||= { value: "" });
  $("suCompany").value = "TESTONLY Fence"; $("suName").value = "Pat TESTONLY";
  $("email").value = "pat@example.test"; $("password").value = "long enough";
  let booted = 0;
  const env = {
    $, msg: (_box, text, kind) => { msgs.push({ text, kind }); }, tr: (k) => k,
    setAuthMode: (m) => modes.push(m), rememberEmail: () => {},
    localStorage: { setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
    boot: async () => { booted++; },
    db: { auth: { signUp: async () => ({ data, error: null }) } },
  };
  const names = Object.keys(env);
  await new Function(...names, `${grab("signUp")}\nreturn signUp;`)(...names.map((n) => env[n]))();
  return { last: msgs.at(-1), modes, booted, store };
}

test("an address that already has an account is told so, on the sign-in form, and not to wait for an email", async () => {
  const r = await signUpAnswered({ session: null, user: { id: "u-fake", identities: [] } });
  assert.deepEqual(r.last, { text: "authInfoAlreadyHasAccount", kind: "info" });
  assert.deepEqual(r.modes, ["signin"]);
  assert.equal(r.booted, 0);
});

test("a new address is still told to confirm the email", async () => {
  for (const user of [{ id: "u1", identities: [{ id: "i1" }] }, { id: "u1" }, null, undefined]) {
    const r = await signUpAnswered({ session: null, user });
    assert.deepEqual(r.last, { text: "authInfoAlmostThere", kind: "info" }, JSON.stringify(user));
    assert.ok(JSON.parse(r.store.get("ff_pending_company")).company, "the business name is kept for the first sign-in");
  }
});

test("a sign-up that signs in at once goes straight on", async () => {
  const r = await signUpAnswered({ session: { access_token: "x" }, user: { id: "u1", identities: [] } });
  assert.equal(r.booted, 1);
  assert.notEqual(r.last && r.last.text, "authInfoAlreadyHasAccount");
});

test("the sentence is in English, Spanish and French and names the link as the form does", async () => {
  for (const [lang, link] of [["en", "Forgot your password?"], ["es", "¿Olvidaste tu contraseña?"], ["fr", "Mot de passe oublié ?"]]) {
    const src = read(`website/js/i18n/${lang}.mjs`);
    const m = /^\s*authInfoAlreadyHasAccount:'([^\n]*)',$/m.exec(src);
    assert.ok(m, lang);
    assert.ok(m[1].includes(link), `${lang} names the link`);
    assert.ok(src.includes(`authForgotLink:'${link}'`), `${lang} link label`);
  }
});
