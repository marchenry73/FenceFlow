// SETTINGS > PRODUCT KEYS: THE PANEL SURVIVES A DROPPED READ.
//
// loadDeviceKeys hides the panel, then asks list_device_keys. A THROWN read
// (offline, a dropped connection -- often right after a successful revoke)
// escaped with the panel still hidden: the whole section vanished with no
// word, which reads as "my keys are gone". loadDeviceLock had the same bare
// await on its company_settings read. And saveDeviceLock's finally re-enabled
// the lock switch even after a failed re-read had locked it on purpose. a396.
//
// This lifts the REAL loadDeviceKeys, loadDeviceLock and saveDeviceLock out of
// the office and runs them against a fake DOM and a hand-answered db. No network.
//
// Run:  node --test tests/a396-device-keys-list-survives-offline.test.mjs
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

const offline = () => { throw new TypeError("Failed to fetch"); };

function env({ list, lock, save = () => ({ error: null }), role = "OWNER", pre }) {
  const msgs = [], rendered = [];
  const els = {
    deviceKeysPanel: { style: { display: "none" } },
    dkPointerPanel: { style: { display: "none" } },
    dkRequireKey: { disabled: true, checked: false },
    dkLockOwnerOnly: { style: {} },
    dkLockMsg: { className: "msg" },
  };
  const e = {
    $: (id) => els[id],
    db: {
      rpc: async (name, args) => (name === "list_device_keys" ? list() : save(name, args)),
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => lock() }) }) }),
    },
    msg: (id, text, kind) => msgs.push([id, text, kind]),
    tr: (k, ...a) => (a.length ? k + ":" + a.join(",") : k),
    canEdit: () => true,
    profile: { role, company_id: "c1" },
    renderDeviceKeyRows: (rows) => rendered.push(rows),
    console: { error() {} },
  };
  const make = new Function(...Object.keys(e),
    "let dkLockLoaded = false;\n" +
    "async " + grab(SRC, "loadDeviceKeys") + "\nasync " + grab(SRC, "loadDeviceLock") +
    "\nasync " + grab(SRC, "saveDeviceLock") +
    "\nreturn { loadDeviceKeys, loadDeviceLock, saveDeviceLock, loaded: () => dkLockLoaded };");
  const api = make(...Object.values(e));
  const run = async (f) => { try { await f(); return null; } catch (err) { return err; } };
  return { els, msgs, rendered, api, run };
}

test("list: a thrown read keeps the panel shown and says the LIST is stale", async () => {
  const h = env({ list: offline, lock: () => ({ data: { require_device_key: true } }) });
  const leaked = await h.run(() => h.api.loadDeviceKeys());
  assert.equal(leaked, null, "the rejection must not escape");
  assert.equal(h.els.deviceKeysPanel.style.display, "", "panel stays visible");
  assert.equal(h.els.dkPointerPanel.style.display, "none", "dashboard pointer stays hidden on an error");
  assert.deepEqual(h.msgs, [["dkMsg", "dkListLoadFailed", "err"]]);
  assert.equal(h.rendered.length, 0, "rows are left as last read, not wiped");
});

test("list: a missing function still hides the panel; a refusal still shows its words", async () => {
  let h = env({ list: () => ({ error: { message: "Could not find the function public.list_device_keys", code: "PGRST202" } }) });
  await h.api.loadDeviceKeys();
  assert.equal(h.els.deviceKeysPanel.style.display, "none");
  assert.deepEqual(h.msgs, []);

  h = env({ list: () => ({ error: { message: "Only an owner or a manager can." } }) });
  await h.api.loadDeviceKeys();
  assert.equal(h.els.deviceKeysPanel.style.display, "");
  assert.deepEqual(h.msgs, [["dkMsg", "Only an owner or a manager can.", "err"]]);
});

test("list: success is unchanged (panel, pointer, rows, then the lock)", async () => {
  const h = env({ list: () => ({ data: [{ code: "A" }], error: null }), lock: () => ({ data: { require_device_key: true }, error: null }) });
  await h.api.loadDeviceKeys();
  assert.equal(h.els.deviceKeysPanel.style.display, "");
  assert.equal(h.els.dkPointerPanel.style.display, "");
  assert.deepEqual(h.rendered, [[{ code: "A" }]]);
  assert.equal(h.els.dkRequireKey.checked, true);
  assert.equal(h.els.dkRequireKey.disabled, false);
  assert.equal(h.api.loaded(), true);
});

test("lock: a thrown read keeps the switch locked and says why", async () => {
  const h = env({ list: () => ({ data: [], error: null }), lock: offline });
  const leaked = await h.run(() => h.api.loadDeviceKeys());
  assert.equal(leaked, null, "the rejection must not escape");
  assert.equal(h.els.dkRequireKey.disabled, true, "switch stays disabled");
  assert.equal(h.els.dkRequireKey.checked, false);
  assert.equal(h.api.loaded(), false);
  assert.deepEqual(h.msgs, [["dkLockMsg", "dkLockLoadFailed", "err"]]);
});

test("save: a failed save whose re-read also drops leaves the switch locked", async () => {
  let reads = 0;
  const h = env({
    list: () => ({ data: [], error: null }),
    lock: () => (++reads === 1 ? { data: { require_device_key: true }, error: null } : offline()),
    save: offline,
  });
  await h.api.loadDeviceLock();
  assert.equal(h.els.dkRequireKey.disabled, false);
  h.els.dkRequireKey.checked = false; // the owner unticks it
  const leaked = await h.run(() => h.api.saveDeviceLock());
  assert.equal(leaked, null, "the rejection must not escape");
  assert.equal(h.api.loaded(), false);
  assert.equal(h.els.dkRequireKey.disabled, true, "not re-enabled showing a guessed 'off'");
  assert.equal(h.msgs.at(-1)[0], "dkLockMsg");
  assert.match(h.msgs.at(-1)[1], /^dkLockSaveFailed/);
});

test("save: success still re-enables the switch for the owner", async () => {
  let stored = true;
  const h = env({
    list: () => ({ data: [], error: null }),
    lock: () => ({ data: { require_device_key: stored }, error: null }),
    save: (name, args) => { stored = args.new_settings.require_device_key; return { error: null }; },
  });
  await h.api.loadDeviceLock();
  h.els.dkRequireKey.checked = false;
  await h.api.saveDeviceLock();
  assert.equal(h.els.dkRequireKey.checked, false);
  assert.equal(h.els.dkRequireKey.disabled, false);
  assert.deepEqual(h.msgs.at(-1), ["dkLockMsg", "dkLockNowOff", "ok"]);
});

test("the new line exists in en, es and fr", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const s = readFileSync(`website/js/i18n/${lang}.mjs`, "utf8");
    assert.match(s, /\bdkListLoadFailed:'[^']{20,}'/, lang);
  }
});

test("canary: the old bare list read leaks and leaves the panel hidden", async () => {
  const fn = grab(SRC, "loadDeviceKeys");
  const bare = fn.replace(/let data, error;\s*try \{\s*\(([\s\S]*?)\);\s*\} catch \(e\) \{[\s\S]*?\}\n/, "const $1;\n");
  assert.notEqual(bare, fn, "plant did not apply");
  const panel = { style: { display: "" } };
  const els = { deviceKeysPanel: panel, dkPointerPanel: { style: {} } };
  const load = new Function("$", "db", "msg", "tr", "canEdit", "renderDeviceKeyRows", "loadDeviceLock", "console",
    "async " + bare + "\nreturn loadDeviceKeys;")((id) => els[id], { rpc: async () => offline() }, () => {}, (k) => k, () => true, () => {}, async () => {}, { error() {} });
  await assert.rejects(load(), TypeError);
  assert.equal(panel.style.display, "none", "the old shape vanished the panel");
});
