// "START FROM FENCEFLOWAPP'S CATALOG" ADDS THE SEED ROWS ONCE.
//
// startFromSeedCatalog works out which seed rows are missing from `catalog`,
// which only refreshes after the insert and the reload land. A second tap and
// confirm while the first insert was out (or one tap on the Catalog tab and one
// in the setup wizard's Supplier step) inserted the whole seed set again, each
// row with a fresh crypto.randomUUID() sync_id. material_items has no unique
// index that would refuse it. It now holds a flag, and dims both buttons, from
// the confirmed tap until the reload has filled `catalog`.
//
// This lifts the REAL function out of the office and runs it against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a366-seed-catalog-adds-once.test.mjs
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

const SEED = [{ name: "Vinyl panel 6x8", role: "PANEL" }, { name: "Vinyl post", role: "LINE_POST" }];

/** The in-flight checks this cycle added, so a planted copy can be checked to fail without them. */
const stripGuard = (src) => src
  .replace("if(!canEdit() || seedCatalogBusy) return;", "if(!canEdit()) return;")
  .replace("if(!ok || seedCatalogBusy) return;", "if(!ok) return;");

function harness({ canEdit = true, plant = false, wizard = false } = {}) {
  const inserts = [];   // answered by hand
  const reloads = [];   // answered by hand
  const msgs = [];
  let uuid = 0, asks = 0;
  const els = { catStartSeed: { disabled: false } };
  if (wizard) els.sw_seed_catalog = { disabled: false };
  const env = {
    canEdit: () => canEdit,
    $: (id) => els[id] || null,
    profile: { company_id: "co-1" },
    CATALOG_SEED: SEED,
    // The real rule, reduced: a seed row is offered unless `catalog` has it.
    catalogSeedRowsToAdd: (cat, seed) => seed.filter((s) => !cat.some((c) => c.name === s.name)),
    catBackgroundMsgId: () => (wizard ? "swMsg" : "catMsg"),
    ask: async () => { asks++; return true; },
    tr: (k, n) => (n === undefined ? k : k + ":" + n),
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    crypto: { randomUUID: () => "uuid-" + ++uuid },
    db: { from: (table) => ({ insert: (rows) => new Promise((resolve, reject) => inserts.push({ table, rows, resolve, reject })) }) },
    refreshCatalog: () => new Promise((resolve, reject) => reloads.push({ resolve, reject })),
  };
  const names = Object.keys(env);
  const fn = plant ? stripGuard(grab("startFromSeedCatalog")) : grab("startFromSeedCatalog");
  const body = "let catalog = [];\nlet seedCatalogBusy = false;\n" + grab("setSeedCatalogBusy") + "\n" + fn +
    "\nreturn { add: startFromSeedCatalog, setCatalog: (c) => { catalog = c; } };";
  const api = new Function(...names, body)(...names.map((n) => env[n]));
  // The real button: a click on a disabled <button> never fires its listener.
  const click = (id = "catStartSeed") => (els[id].disabled ? undefined : api.add());
  const tick = () => new Promise((r) => setImmediate(r));
  return { ...api, click, inserts, reloads, msgs, els, tick, asks: () => asks };
}

test("a second confirmed tap while the insert is out adds nothing, and both buttons are held until the reload lands", async () => {
  const h = harness({ wizard: true });
  const first = h.click();
  await h.tick();
  assert.equal(h.inserts.length, 1);
  assert.equal(h.inserts[0].table, "material_items");
  assert.deepEqual(h.inserts[0].rows, [
    { name: "Vinyl panel 6x8", role: "PANEL", sync_id: "uuid-1", company_id: "co-1" },
    { name: "Vinyl post", role: "LINE_POST", sync_id: "uuid-2", company_id: "co-1" },
  ]);
  assert.equal(h.els.catStartSeed.disabled, true);
  assert.equal(h.els.sw_seed_catalog.disabled, true, "the wizard's button is held too");

  // The wizard rebuilds its button enabled: a tap there must still be refused.
  h.els.sw_seed_catalog.disabled = false;
  await h.click("sw_seed_catalog");
  assert.equal(h.inserts.length, 1, "no second seed set while the insert is out");

  h.inserts[0].resolve({ error: null });
  await h.tick();
  assert.equal(h.reloads.length, 1, "the catalog reloads");
  // Before the reload answers `catalog` is still empty, so only the hold stops a second set.
  await h.add();
  assert.equal(h.inserts.length, 1, "no second seed set while the reload is out");

  h.setCatalog(SEED.map((s) => ({ ...s })));
  h.reloads[0].resolve();
  await first;
  assert.equal(h.els.catStartSeed.disabled, false, "given back");
  assert.equal(h.els.sw_seed_catalog.disabled, false);
  assert.deepEqual(h.msgs, [{ box: "swMsg", text: "catSeedAddedMany:2", kind: "ok" }]);

  await h.add();
  assert.equal(h.inserts.length, 1, "once the rows exist it refuses on its own");
  assert.deepEqual(h.msgs.at(-1), { box: "swMsg", text: "catSeedAllPresent", kind: "ok" });
});

test("an error and an offline rejection give the buttons back with a message", async () => {
  const h = harness();
  let p = h.click(); await h.tick();
  h.inserts[0].resolve({ error: { message: "new row violates row-level security policy" } });
  await p;
  assert.equal(h.els.catStartSeed.disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "catMsg", text: "new row violates row-level security policy", kind: "err" });
  assert.equal(h.reloads.length, 0);

  p = h.click(); await h.tick();
  h.inserts[1].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.els.catStartSeed.disabled, false, "not stuck after a thrown request");
  assert.deepEqual(h.msgs.at(-1), { box: "catMsg", text: "Failed to fetch", kind: "err" });
});

test("a failed reload after a saved insert gives the buttons back and isn't reported as a failed add", async () => {
  const h = harness();
  const p = h.click(); await h.tick();
  h.inserts[0].resolve({ error: null });
  await h.tick();
  h.reloads[0].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.els.catStartSeed.disabled, false);
  assert.deepEqual(h.msgs, [{ box: "catMsg", text: "catSeedAddedMany:2", kind: "ok" }]);
});

test("a read-only role writes nothing, asks nothing and leaves the buttons alone", async () => {
  const ro = harness({ canEdit: false });
  await ro.add();
  assert.equal(ro.inserts.length, 0);
  assert.equal(ro.asks(), 0);
  assert.equal(ro.els.catStartSeed.disabled, false);
});

test("PLANTED: without the in-flight checks, a second confirmed tap inserts the seed set twice", async () => {
  assert.notEqual(stripGuard(grab("startFromSeedCatalog")), grab("startFromSeedCatalog"), "control: the guards were found and stripped");
  const h = harness({ plant: true, wizard: true });
  h.add();
  await h.tick();
  h.add();   // e.g. the wizard's rebuilt button, not dimmed
  await h.tick();
  assert.equal(h.inserts.length, 2, "the defect: two inserts");
  assert.notEqual(h.inserts[0].rows[0].sync_id, h.inserts[1].rows[0].sync_id, "different sync_ids, so real duplicates");
  for (const i of h.inserts) i.resolve({ error: null });
});

test("one flag, and each button still wired once", () => {
  assert.equal([...SRC.matchAll(/let seedCatalogBusy = false;/g)].length, 1);
  assert.equal([...SRC.matchAll(/id="catStartSeed"/g)].length, 1);
  assert.equal([...SRC.matchAll(/addEventListener\('click', startFromSeedCatalog\)/g)].length, 2);
});
