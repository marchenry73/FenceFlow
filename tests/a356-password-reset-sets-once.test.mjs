// THE PASSWORD-RESET PANEL'S "SET PASSWORD" HOLDS ITSELF WHILE THE UPDATE IS OUT.
//
// submitNewPassword had no in-flight guard. A double tap on "Set password and
// continue", or a held Enter in either box (the panel's keydown listener calls
// the function directly and repeats), sent two updateUser calls. The first set
// the password and swapped the form for "Your password is changed". The second
// was refused by the provider ("New password should be different from the old
// password"), and because #recoveryMsg sits ABOVE #recoveryForm rather than in
// it, that refusal was painted in red over the success panel. A person who
// just fixed a locked-out phone was told it failed.
//
// The button is now disabled while the update is out, and the function itself
// refuses while it is disabled -- the same pattern as signIn() and a355.
//
// This lifts the REAL function out of the office and runs it against a
// hand-answered auth stub. No network.
//
// Run:  node --test tests/a356-password-reset-sets-once.test.mjs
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

/** The guard lines this cycle added, so a planted copy can be checked to fail without them. */
const stripGuard = (src) => src
  .replace(/\n\s*if\(setBtn && setBtn\.disabled\) return;/, "")
  .replace(/\n\s*if\(setBtn\) setBtn\.disabled=true;/, "")
  .replace(/\n\s*finally \{ if\(setBtn\) setBtn\.disabled=false; \}/, "");

const SAME = { message: "New password should be different from the old password." };

function harness({ plant = false, p1 = "correct horse", p2 = p1 } = {}) {
  const pending = [];   // updateUser calls, answered by hand
  const msgs = [];
  const els = {};
  const $ = (id) => (els[id] ||= { value: "", disabled: false, textContent: "", className: "", style: { display: "" } });
  $("recoveryNew").value = p1;
  $("recoveryNew2").value = p2;
  $("recoveryForm").style.display = "block";
  $("recoveryDone").style.display = "none";
  const env = {
    $,
    // The real msg() writes the box; keep the last one so "what's on screen" can be read.
    msg: (box, t, kind) => { msgs.push({ box, text: t, kind }); $(box).textContent = t; $(box).className = "msg " + kind; },
    tr: (k) => k,
    db: { auth: { updateUser: (arg) => new Promise((resolve, reject) => pending.push({ arg, resolve, reject })) } },
  };
  const names = Object.keys(env);
  const src = plant ? stripGuard(grab("submitNewPassword")) : grab("submitNewPassword");
  const submit = new Function(...names, src + "\nreturn submitNewPassword;")(...names.map((n) => env[n]));
  // A click on a disabled <button> never fires its listener.
  const click = () => ($("recoverySet").disabled ? undefined : submit());
  // The panel's Enter listener calls submitNewPassword directly.
  const enter = () => submit();
  const tick = () => new Promise((r) => setImmediate(r));
  return { submit, click, enter, pending, msgs, $, tick };
}

test("a triple tap sends one update; the success panel shows with no error above it", async () => {
  const h = harness();
  const first = h.click(); h.click(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 1, "one updateUser, not three");
  assert.deepEqual(h.pending[0].arg, { password: "correct horse" });
  assert.equal(h.$("recoverySet").disabled, true, "Set is held while the update is out");
  h.pending[0].resolve({ error: null });
  await first;
  assert.equal(h.$("recoverySet").disabled, false, "the button is given back");
  assert.equal(h.$("recoveryForm").style.display, "none");
  assert.equal(h.$("recoveryDone").style.display, "block");
  assert.equal(h.$("recoveryMsg").textContent, "", "no message over the success panel");
  assert.equal(h.$("recoveryNew").value, "");
  assert.equal(h.$("recoveryNew2").value, "");
});

test("a held Enter (repeating keydowns) plus a click also sends one update", async () => {
  const h = harness();
  const first = h.enter(); h.enter(); h.enter(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 1, "Enter can't slip past a held button");
  h.pending[0].resolve({ error: null });
  await first;
  assert.equal(h.$("recoveryMsg").textContent, "");
});

test("a provider refusal and an offline rejection give the button back, show why and keep the form", async () => {
  const h = harness();
  let p = h.click(); await h.tick();
  h.pending[0].resolve({ error: { message: "Password is known to be weak and easy to guess" } });
  await p;
  assert.equal(h.$("recoverySet").disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "recoveryMsg", text: "Password is known to be weak and easy to guess", kind: "err" });
  assert.equal(h.$("recoveryForm").style.display, "block", "the form stays so they can try another");

  p = h.click(); await h.tick();
  h.pending[1].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.$("recoverySet").disabled, false, "not stuck after a thrown request");
  assert.deepEqual(h.msgs.at(-1), { box: "recoveryMsg", text: "Failed to fetch", kind: "err" });
  assert.equal(h.$("recoveryNew").value, "correct horse", "what they typed is kept for a retry");
  assert.equal(h.$("recoveryDone").style.display, "none");
});

test("too short or mismatched refuses before touching the button or the provider", async () => {
  for (const [p1, p2, key] of [["short", "short", "authErrPasswordLength"], ["", "", "authErrPasswordLength"],
                                ["long enough 1", "long enough 2", "recoveryErrMismatch"]]) {
    const h = harness({ p1, p2 });
    await h.click();
    assert.equal(h.pending.length, 0, key);
    assert.deepEqual(h.msgs, [{ box: "recoveryMsg", text: key, kind: "err" }]);
    assert.equal(h.$("recoverySet").disabled, false);
  }
  // A very long password is sent once, exactly as typed (no trimming of a password).
  const long = " " + "x".repeat(500) + " ";
  const h = harness({ p1: long });
  const p = h.click(); h.click();
  await h.tick();
  assert.equal(h.pending.length, 1);
  assert.equal(h.pending[0].arg.password, long);
  h.pending[0].resolve({ error: null });
  await p;
});

test("PLANTED: without the guard a double tap sends two updates and the refusal paints over the success", async () => {
  const h = harness({ plant: true });
  const a = h.click(); const b = h.click();
  await h.tick();
  assert.equal(h.pending.length, 2, "the planted copy must reproduce the bug");
  h.pending[0].resolve({ error: null });
  await a;
  h.pending[1].resolve({ error: SAME });
  await b;
  assert.equal(h.$("recoveryDone").style.display, "block");
  assert.equal(h.$("recoveryMsg").textContent, SAME.message, "red refusal above 'Your password is changed'");
});

test("the message box sits outside the form (why the bug showed), and the button and Enter are wired once", () => {
  const panel = SRC.slice(SRC.indexOf('id="recoveryPanel"'), SRC.indexOf('id="recoveryDone"'));
  assert.ok(panel.indexOf('id="recoveryMsg"') < panel.indexOf('id="recoveryForm"'));
  assert.equal((SRC.match(/id="recoverySet"/g) || []).length, 1);
  assert.equal((SRC.match(/\$\('recoverySet'\)\.addEventListener\('click',submitNewPassword\)/g) || []).length, 1);
  assert.match(SRC, /e\.key==='Enter' && e\.target\.tagName==='INPUT'\)\{ e\.preventDefault\(\); submitNewPassword\(\); \}/);
});
