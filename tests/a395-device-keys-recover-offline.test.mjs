// SETTINGS > PRODUCT KEYS: REVOKE AND "MAKE A KEY" RECOVER AFTER AN OFFLINE FAILURE.
//
// A refused revoke_device_key / mint_device_key gave the button back with the
// server's words, but a THROWN call (offline, a dropped connection) escaped as
// an unhandled rejection: the button stayed dimmed for good and nothing was
// said. For Revoke that is a security lie by silence -- an owner cancelling a
// lost phone's key sees no error and may believe it worked. a395, the same
// shape as a386/a394.
//
// This lifts the REAL renderDeviceKeyRows and mintDeviceKey out of the office
// and runs them against a fake DOM and a hand-answered db. No network.
//
// grab() starts at "function", so mintDeviceKey's "async " is put back by hand.
//
// Run:  node --test tests/a395-device-keys-recover-offline.test.mjs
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

const DK_CONST = SRC.slice(SRC.indexOf("const DK_STATE_CLASS"), SRC.indexOf("function renderDeviceKeyRows("));

function env({ answer, confirm = true }) {
  const msgs = [], calls = [];
  let reloads = 0, shown = null;
  const revokeBtn = {
    dataset: { dkRevoke: "ABCD2345" }, disabled: false, handler: null,
    addEventListener(ev, h) { if (ev === "click") this.handler = h; },
  };
  const els = {
    dkEmpty: { style: {} }, dkRows: { innerHTML: "" },
    dkMintBtn: { disabled: false }, dkLabelInput: { value: " Van 2 " }, dkDaysInput: { value: "7" },
  };
  const e = {
    $: (id) => els[id],
    document: { querySelectorAll: (sel) => (sel === "#dkRows button[data-dk-revoke]" ? [revokeBtn] : []) },
    db: { rpc: async (name, args) => { calls.push([name, args]); return answer(name); } },
    msg: (id, text, kind) => msgs.push([id, text, kind]),
    tr: (k, ...a) => (a.length ? k + ":" + a.join(",") : k),
    esc: (s) => String(s ?? ""),
    day: (s) => String(s ?? ""),
    ask: async () => confirm,
    plainError: (s) => (/fetch/i.test(s) ? "No connection." : s),
    loadDeviceKeys: async () => { reloads++; },
    showMintedCode: (c) => { shown = c; },
  };
  const make = new Function(...Object.keys(e),
    DK_CONST + grab(SRC, "renderDeviceKeyRows") + "async " + grab(SRC, "mintDeviceKey") +
    "\nreturn { renderDeviceKeyRows, mintDeviceKey };");
  const api = make(...Object.values(e));
  api.renderDeviceKeyRows([{ code: "ABCD2345", label: "Van 2", state: "ready", expires_at: "2026-12-18" }]);
  const run = async (f) => { try { await f(); return null; } catch (err) { return err; } };
  return {
    els, msgs, calls, revokeBtn,
    get reloads() { return reloads; }, get shown() { return shown; },
    revoke: () => run(() => revokeBtn.handler()),
    mint: () => run(() => api.mintDeviceKey()),
  };
}

const offline = () => { throw new TypeError("Failed to fetch"); };

test("revoke: a thrown call gives the button back and says why", async () => {
  const h = env({ answer: offline });
  const leaked = await h.revoke();
  assert.equal(leaked, null, "the rejection must not escape");
  assert.equal(h.revokeBtn.disabled, false, "Revoke is live again");
  assert.deepEqual(h.msgs, [["dkMsg", "No connection.", "err"]]);
  assert.equal(h.reloads, 0, "no re-read offline (it would hide the panel)");
});

test("revoke: a throw with no readable message falls back to errNetwork", async () => {
  const h = env({ answer: () => { throw undefined; } });
  await h.revoke();
  assert.equal(h.revokeBtn.disabled, false);
  assert.deepEqual(h.msgs, [["dkMsg", "errNetwork", "err"]]);
});

test("revoke: refusal, gone and success paths are unchanged", async () => {
  let h = env({ answer: () => ({ error: { message: "Only an owner or a manager can." } }) });
  await h.revoke();
  assert.equal(h.revokeBtn.disabled, false);
  assert.deepEqual(h.msgs, [["dkMsg", "Only an owner or a manager can.", "err"]]);

  h = env({ answer: () => ({ data: false, error: null }) });
  await h.revoke();
  assert.deepEqual(h.msgs, [["dkMsg", "dkRevokeGoneMsg", "err"]]);
  assert.equal(h.reloads, 1);

  h = env({ answer: () => ({ data: true, error: null }) });
  await h.revoke();
  assert.deepEqual(h.calls, [["revoke_device_key", { p_code: "ABCD2345" }]]);
  assert.deepEqual(h.msgs, [["dkMsg", "dkRevokedOk", "ok"]]);
  assert.equal(h.reloads, 1);
});

test("revoke: cancelling the confirm sends nothing", async () => {
  const h = env({ answer: offline, confirm: false });
  await h.revoke();
  assert.deepEqual(h.calls, []);
  assert.equal(h.revokeBtn.disabled, false);
});

test("make a key: a thrown call gives the button back, keeps the label, says why", async () => {
  const h = env({ answer: offline });
  const leaked = await h.mint();
  assert.equal(leaked, null, "the rejection must not escape");
  assert.equal(h.els.dkMintBtn.disabled, false, "Make a key is live again");
  assert.equal(h.els.dkLabelInput.value, " Van 2 ", "the typed label is kept for a retry");
  assert.equal(h.shown, null, "no code is shown");
  assert.deepEqual(h.msgs, [["dkMsg", "No connection.", "err"]]);
  assert.equal(h.reloads, 0);
});

test("make a key: success is unchanged", async () => {
  const h = env({ answer: () => ({ data: "WXYZ6789", error: null }) });
  await h.mint();
  assert.deepEqual(h.calls, [["mint_device_key", { p_label: "Van 2", p_days: 7 }]]);
  assert.equal(h.shown, "WXYZ6789");
  assert.equal(h.els.dkLabelInput.value, "");
  assert.equal(h.els.dkMintBtn.disabled, false);
  assert.deepEqual(h.msgs, [["dkMsg", "dkMintedOk", "ok"]]);
  assert.equal(h.reloads, 1);
});

test("canary: without the guard, a throw leaks and leaves the buttons dimmed", async () => {
  const fn = grab(SRC, "mintDeviceKey");
  const bare = fn.replace(/let code, error;\s*try \{\s*\(([\s\S]*?)\);\s*\} catch \(e\) \{[\s\S]*?\}\n/, "const $1;\n");
  assert.notEqual(bare, fn, "plant did not apply");
  const btn = { disabled: false };
  const els = { dkMintBtn: btn, dkLabelInput: { value: "x" }, dkDaysInput: { value: "" } };
  const mint = new Function("$", "db", "msg", "tr", "plainError", "showMintedCode", "loadDeviceKeys",
    "async " + bare + "\nreturn mintDeviceKey;")((id) => els[id], { rpc: async () => offline() }, () => {}, (k) => k, (s) => s, () => {}, async () => {});
  await assert.rejects(mint(), TypeError);
  assert.equal(btn.disabled, true, "the old shape stayed dimmed");
});
