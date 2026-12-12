// "CREATE MY COMPANY" AND "CREATE MY ACCOUNT" HOLD THE BUTTON WHILE THEY ARE OUT.
//
// signIn() routed to signUp() / finishCompany() BEFORE its own one-at-a-time
// guard, so those two modes of the same #signIn button had no hold. A double
// tap or a held Enter (the #auth panel's keydown listener calls signIn()
// directly) called create_company_with_owner twice. That RPC's "You already
// belong to a business" check takes no lock, so two calls close together could
// both pass it and create two companies (one left empty and orphaned); a later
// one was refused, and the refusal was painted in red over the first one's
// success. On sign-up, a second auth.signUp painted "User already registered"
// over "Almost there".
//
// The button is now held from the first press until boot() has run.
//
// Lifts the REAL functions out of the office, against hand-answered stubs.
// No network.
//
// Run:  node --test tests/a357-create-company-once.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("website/dashboard.html", "utf8");

const grab = (name) => {
  let start = SRC.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  if (SRC.slice(start - 6, start) === "async ") start -= 6;
  let i = SRC.indexOf("{", SRC.indexOf(")", start)), depth = 0;
  for (let j = i; j < SRC.length; j++) {
    if (SRC[j] === "{") depth++;
    else if (SRC[j] === "}") { depth--; if (!depth) return SRC.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};

/** This cycle's hold, removed, so a planted copy can be shown to fail without it. */
const stripGuard = (src) => {
  const out = src.replace(
    /if\(authMode==='signup' \|\| authMode==='company'\)\{[\s\S]*?finally \{ \$\('signIn'\)\.disabled = false; \}\n  \}/,
    "if(authMode==='signup') return signUp();\n  if(authMode==='company') return finishCompany();");
  if (out === src) throw new Error("guard not found to strip");
  return out;
};

function harness({ mode = "company", plant = false } = {}) {
  const pending = { rpc: [], signUp: [], boot: [] };
  const msgs = [];
  const els = {};
  const $ = (id) => (els[id] ||= { value: "", disabled: false, textContent: "", className: "", classList: { contains: () => false }, focus() {} });
  $("suCompany").value = "Smith Fence & Gate";
  $("suName").value = "Ann Smith";
  $("email").value = "ann@example.com";
  $("password").value = "long enough";
  const store = new Map();
  const env = {
    $,
    msg: (box, t, kind) => { msgs.push({ box, text: t, kind }); $(box).textContent = t; $(box).className = "msg " + kind; },
    tr: (k) => k,
    authMode: mode,
    setAuthMode: () => {},
    rememberEmail: () => {},
    localStorage: { setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
    location: { hash: "", pathname: "/dashboard.html", search: "" },
    history: { replaceState() {} },
    boot: () => new Promise((resolve) => pending.boot.push(resolve)),
    db: {
      rpc: (name, args) => new Promise((resolve, reject) => pending.rpc.push({ name, args, resolve, reject })),
      auth: { signUp: (a) => new Promise((resolve, reject) => pending.signUp.push({ a, resolve, reject })) },
    },
  };
  const names = Object.keys(env);
  const signInSrc = plant ? stripGuard(grab("signIn")) : grab("signIn");
  const signIn = new Function(...names,
    [signInSrc, grab("signUp"), grab("finishCompany")].join("\n") + "\nreturn signIn;")(...names.map((n) => env[n]));
  const click = () => ($("signIn").disabled ? undefined : signIn());
  const enter = () => signIn();
  const tick = () => new Promise((r) => setImmediate(r));
  return { signIn, click, enter, pending, msgs, $, store, tick };
}

test("a triple tap on 'Create my company' calls the RPC once and leaves no error on screen", async () => {
  const h = harness();
  const first = h.click(); h.click(); h.click();
  await h.tick();
  assert.equal(h.pending.rpc.length, 1, "one create_company_with_owner, not three");
  assert.equal(h.pending.rpc[0].name, "create_company_with_owner");
  assert.deepEqual(h.pending.rpc[0].args, { company_name: "Smith Fence & Gate", owner_name: "Ann Smith" });
  assert.equal(h.$("signIn").disabled, true, "held while the RPC is out");
  h.pending.rpc[0].resolve({ error: null });
  await h.tick();
  assert.equal(h.pending.boot.length, 1);
  assert.equal(h.$("signIn").disabled, true, "still held while boot() runs");
  h.enter();
  await h.tick();
  assert.equal(h.pending.rpc.length, 1, "Enter during boot() does nothing");
  h.pending.boot[0]();
  await first;
  assert.equal(h.$("signIn").disabled, false);
  assert.ok(!h.msgs.some((m) => m.kind === "err"), "no red message");
});

test("a held Enter plus a click on 'Create my account' signs up once", async () => {
  const h = harness({ mode: "signup" });
  const first = h.enter(); h.enter(); h.click();
  await h.tick();
  assert.equal(h.pending.signUp.length, 1, "one auth.signUp");
  assert.deepEqual(h.pending.signUp[0].a, { email: "ann@example.com", password: "long enough" });
  h.pending.signUp[0].resolve({ data: { session: null }, error: null });
  await first;
  assert.equal(h.$("signIn").disabled, false, "given back after 'Almost there'");
  assert.equal(h.msgs.at(-1).text, "authInfoAlmostThere");
  assert.ok(JSON.parse(h.store.get("ff_pending_company")).company, "the pending company is remembered");
});

test("a refusal or an offline rejection gives the button back with the reason and keeps what was typed", async () => {
  const h = harness();
  let p = h.click();
  await h.tick();
  h.pending.rpc[0].resolve({ error: { message: "You already belong to a business." } });
  await p;
  assert.equal(h.$("signIn").disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "authMsg", text: "You already belong to a business.", kind: "err" });
  assert.equal(h.$("suCompany").value, "Smith Fence & Gate");

  p = h.click();
  await h.tick();
  assert.equal(h.pending.rpc.length, 2, "a retry goes through");
  h.pending.rpc[1].reject(new TypeError("Failed to fetch"));
  await p;
  assert.equal(h.$("signIn").disabled, false, "an offline throw does not leave the button stuck");
  assert.deepEqual(h.msgs.at(-1), { box: "authMsg", text: "Failed to fetch", kind: "err" });
  assert.equal(h.pending.boot.length, 0);
});

test("a blank company name refuses without a request and without leaving the button stuck", async () => {
  const h = harness();
  h.$("suCompany").value = "   ";
  await h.click();
  assert.equal(h.pending.rpc.length, 0);
  assert.equal(h.$("signIn").disabled, false);
  assert.equal(h.msgs.at(-1).text, "authErrEnterCompany");
  const s = harness({ mode: "signup" });
  s.$("password").value = "short";
  await s.click();
  assert.equal(s.pending.signUp.length, 0);
  assert.equal(s.$("signIn").disabled, false);
});

test("a setup code is claimed once too", async () => {
  const h = harness();
  h.$("suSetupCode").value = " ab12cd ";
  const first = h.click(); h.enter();
  await h.tick();
  assert.equal(h.pending.rpc.length, 1);
  assert.equal(h.pending.rpc[0].name, "claim_company_setup");
  assert.equal(h.pending.rpc[0].args.setup_code, "AB12CD");
  h.pending.rpc[0].resolve({ error: null });
  await h.tick();
  h.pending.boot[0]();
  await first;
  assert.equal(h.$("signIn").disabled, false);
});

test("PLANTED: without the hold, a double tap calls create_company_with_owner twice", async () => {
  const h = harness({ plant: true });
  h.click(); h.click();
  await h.tick();
  assert.equal(h.pending.rpc.length, 2, "the bug this cycle fixes");
});

test("ordinary sign-in is untouched: it still routes past the new block", () => {
  const src = grab("signIn");
  assert.ok(src.includes("db.auth.signInWithPassword"));
  assert.equal(src.match(/if\(\$\('signIn'\)\.disabled\) return;/g).length, 2, "one hold per path");
  assert.equal((SRC.match(/\$\('signIn'\)\.addEventListener\('click',signIn\)/g) || []).length, 1, "wired once");
});
