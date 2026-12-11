// SETTINGS > APP LOGINS: THE "COMPANY EMAIL" TICK COMES BACK AFTER AN OFFLINE FAILURE.
//
// wireSeatMailToggles wires one checkbox per member (set_mail_access). A
// refused call put the tick back, but a THROWN one (offline, a dropped
// connection) escaped as an unhandled rejection: the box stayed dimmed for
// good AND kept the new tick, which was never saved -- an owner read
// "allowed" beside someone who still could not use company mail. a386 fixed
// the role picker in the same table and missed this box. a394.
//
// This lifts the REAL wireSeatMailToggles out of the office and runs it
// against a fake DOM and a hand-answered db. No network.
//
// Run:  node --test tests/a394-mail-access-toggle-recovers-offline.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("website/dashboard.html", "utf8");

const grab = (src, name) => {
  const start = src.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  let i = src.indexOf("{", src.indexOf(")", start)), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") { depth--; if (!depth) return src.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};

const PRE_A394 =
  "cb.disabled = true;\n" +
  "      const { error } = await db.rpc('set_mail_access', { p_profile: id, p_allowed: want });\n" +
  "      cb.disabled = false;";

function harness({ answer, plant = false }) {
  let fn = grab(SRC, "wireSeatMailToggles");
  if (plant) {
    const out = fn.replace(/cb\.disabled = true;[\s\S]*?cb\.disabled = false;/, PRE_A394);
    if (out === fn) throw new Error("plant did not apply");
    fn = out;
  }
  const msgs = [];
  const calls = [];
  let change = null;
  const cb = {
    dataset: { mailAccess: "u-al" }, checked: false, disabled: false,
    addEventListener: (ev, h) => { if (ev === "change") change = h; },
  };
  const env = {
    document: {
      querySelectorAll: (sel) => {
        if (sel !== "#seatRows input[data-mail-access]") throw new Error("unexpected selector " + sel);
        return [cb];
      },
    },
    db: { rpc: async (name, args) => { calls.push([name, args]); return answer(); } },
    msg: (id, text, kind) => msgs.push([id, text, kind]),
    tr: (k, ...a) => (a.length ? k + ":" + a.join(",") : k),
    plainError: (s) => (/fetch/i.test(s) ? "No connection." : s),
  };
  const make = new Function(...Object.keys(env), fn + "\nreturn wireSeatMailToggles;");
  const wire = make(...Object.values(env));
  wire([{ id: "u-al", full_name: "Al" }]);
  const tick = async (to) => {
    cb.checked = to;
    let unhandled = null;
    try { await change(); } catch (e) { unhandled = e; }
    return unhandled;
  };
  return { cb, msgs, calls, tick };
}

test("a thrown call puts the tick back, gives the box back and says why", async () => {
  const h = harness({ answer: () => { throw new TypeError("Failed to fetch"); } });
  const leaked = await h.tick(true);
  assert.equal(leaked, null, "the rejection must not escape");
  assert.equal(h.cb.checked, false, "the unsaved tick is taken back");
  assert.equal(h.cb.disabled, false, "the box is live again");
  assert.deepEqual(h.msgs, [["seatMsg", "No connection.", "err"]]);
});

test("a thrown call with no readable message still says something", async () => {
  const h = harness({ answer: () => { throw undefined; } });
  await h.tick(false);
  assert.equal(h.cb.checked, true, "an unsaved un-tick is put back too");
  assert.equal(h.cb.disabled, false);
  assert.deepEqual(h.msgs, [["seatMsg", "errNetwork", "err"]]);
});

test("a refusal still puts the tick back with the server's words", async () => {
  const h = harness({ answer: () => ({ error: { message: "Only the owner can do that." } }) });
  await h.tick(true);
  assert.equal(h.cb.checked, false);
  assert.equal(h.cb.disabled, false);
  assert.deepEqual(h.msgs, [["seatMsg", "Only the owner can do that.", "err"]]);
});

test("a saved change keeps the tick and says who", async () => {
  const h = harness({ answer: () => ({ error: null }) });
  await h.tick(true);
  assert.equal(h.cb.checked, true);
  assert.equal(h.cb.disabled, false);
  assert.deepEqual(h.calls, [["set_mail_access", { p_profile: "u-al", p_allowed: true }]]);
  assert.deepEqual(h.msgs, [["seatMsg", "setMailAccessGranted:Al", "ok"]]);
});

test("canary: the planted pre-a394 handler leaks the throw and keeps the unsaved tick", async () => {
  const h = harness({ plant: true, answer: () => { throw new TypeError("Failed to fetch"); } });
  const leaked = await h.tick(true);
  assert.ok(leaked instanceof TypeError, "the old handler let the rejection out");
  assert.equal(h.cb.checked, true, "and showed a tick that was never saved");
  assert.equal(h.cb.disabled, true, "on a box that stayed dimmed");
});
