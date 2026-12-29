// A sign-up whose business could not be created said nothing. boot() makes the
// company from the name typed on the sign-up form; when the server refused or
// the line dropped, the error was thrown away and "Start a new business" came up
// under a "Creating your account…" that never finished. LIVE by main's code
// (29 Dec inventory, reader item).
//
// Runs the REAL branch of boot() and the real signUp(), against stand-ins.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const DASH = read("website/dashboard.html");

const between = (from, to) => {
  const a = DASH.indexOf(from), b = DASH.indexOf(to, a);
  assert.ok(a >= 0 && b > a, "found: " + from);
  return DASH.slice(a, b);
};
const BRANCH = between("    // No company yet. If they told us its name at sign-up",
  "  }\n  // An owner who has not started setting up belongs on the welcome page.");
const SAME = between("function sameAddress(", "/* END SAME ADDRESS */");
const SIGN_UP = between("async function signUp(){", "async function finishCompany(){");

const TYPED = { name: "Pat TESTONLY", company: "TESTONLY Fence", email: "Pat@example.test" };

async function noCompanyYet({ stored = JSON.stringify(TYPED), answers = [], refused = false } = {}) {
  const store = new Map(stored == null ? [] : [["ff_pending_company", stored]]);
  const els = {}, rpc = [], modes = [], logged = [];
  const $ = (id) => (els[id] ||= { value: "", textContent: "", className: "msg",
    classList: { contains(c) { return els[id].className.split(" ").includes(c); } } });
  $("authMsg").textContent = "authCreatingAccount";
  $("authMsg").className = "msg working";
  let booted = 0;
  const denied = () => { throw new Error("The operation is insecure."); };
  const env = {
    $, user: { email: "pat@example.test" },
    tr: (k, ...a) => [k, ...a].join("|"),
    plainError: (t) => "plain:" + t,
    msg: (id, text, kind) => { $(id).textContent = text; $(id).className = "msg " + kind; },
    setAuthMode: (m) => modes.push(m),
    localStorage: refused ? { getItem: denied, setItem: denied, removeItem: denied }
      : { getItem: (k) => store.get(k) ?? null, removeItem: (k) => store.delete(k) },
    boot: async () => { booted++; },
    db: { rpc: async (name, args) => { rpc.push({ name, args }); return { error: answers.shift() ?? null }; } },
    console: { error: (...a) => logged.push(a) },
  };
  const names = Object.keys(env);
  await new Function(...names, `let signedInEmail;\n${SAME}\nreturn (async () => {\n${BRANCH}\n})();`)(...names.map((n) => env[n]));
  return { msg: { text: $("authMsg").textContent, cls: $("authMsg").className }, $, rpc, modes, booted, store, logged };
}

test("a refused business is said on the form, with the reason and the name still typed in", async () => {
  const r = await noCompanyYet({ answers: [{ message: "TypeError: Failed to fetch" }] });
  assert.deepEqual(r.modes, ["company"]);
  assert.deepEqual(r.msg, { text: "authErrCompanyNotMade|plain:TypeError: Failed to fetch", cls: "msg err" });
  assert.equal(r.$("suCompany").value, "TESTONLY Fence");
  assert.equal(r.$("suName").value, "Pat TESTONLY");
  assert.ok(r.store.has("ff_pending_company"), "kept, so a reload tries again");
  assert.equal(r.booted, 0);
  assert.equal(r.logged.length, 1);
});

test("made: the office opens and the name is forgotten", async () => {
  const r = await noCompanyYet();
  assert.deepEqual(r.rpc, [{ name: "create_company_with_owner",
    args: { company_name: "TESTONLY Fence", owner_name: "Pat TESTONLY" } }]);
  assert.equal(r.booted, 1);
  assert.equal(r.store.size, 0);
  assert.deepEqual(r.modes, []);
});

test("already made by a try whose answer was lost: the office opens, once, with nothing left to try again", async () => {
  const r = await noCompanyYet({ answers: [{ message: "You already belong to a business." }] });
  assert.equal(r.booted, 1);
  assert.equal(r.store.size, 0, "forgotten before boot(), so it cannot loop");
  assert.deepEqual(r.modes, []);
});

test("no name to try, a garbled one, or storage refused: the form asks, and nothing still claims to be working", async () => {
  for (const o of [{ stored: null }, { stored: "{not json" }, { refused: true }]) {
    const r = await noCompanyYet(o);
    assert.equal(r.rpc.length, 0);
    assert.deepEqual(r.modes, ["company"], JSON.stringify(o));
    assert.deepEqual(r.msg, { text: "", cls: "msg" });
  }
});

test("storage refused at sign-up does not turn a made account into an error", async () => {
  const els = {}, msgs = [];
  const $ = (id) => (els[id] ||= { value: "" });
  $("suCompany").value = "TESTONLY Fence"; $("email").value = "pat@example.test"; $("password").value = "long enough";
  let booted = 0;
  const env = {
    $, msg: (_i, text, kind) => { msgs.push({ text, kind }); }, tr: (k) => k,
    setAuthMode() {}, rememberEmail() {}, boot: async () => { booted++; },
    localStorage: { setItem() { throw new Error("QuotaExceededError"); } },
    db: { auth: { signUp: async () => ({ data: { session: { access_token: "x" } }, error: null }) } },
  };
  const names = Object.keys(env);
  await new Function(...names, `${SIGN_UP}\nreturn signUp;`)(...names.map((n) => env[n]))();
  assert.equal(booted, 1);
  assert.ok(!msgs.some((m) => m.kind === "err"));
});

test("the sentence is in English, Spanish and French and names the button as the form does", () => {
  for (const lang of ["en", "es", "fr"]) {
    const src = read(`website/js/i18n/${lang}.mjs`);
    const m = /^\s*authErrCompanyNotMade:'([^\n]*)',$/m.exec(src);
    assert.ok(m, lang);
    assert.equal(m[1].split("%s").length, 2, `${lang} has room for the reason`);
    const button = /authBtnCompany:'([^']*)'/.exec(src)[1];
    assert.ok(m[1].includes(button), `${lang} names the button`);
  }
});
