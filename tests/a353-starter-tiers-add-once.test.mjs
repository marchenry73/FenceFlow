// "ADD STARTER TIERS" WRITES THE STARTER SET ONCE.
//
// addStarterTiers was guarded only by `tiers.length`, which refreshes after
// the insert and the reload land. A double tap (or one tap on Settings' button
// and one on the setup wizard's) inserted the whole starter set twice, each row
// with a fresh crypto.randomUUID() sync_id: duplicate tiers in every quote's
// tier picker. It now holds a flag, and dims both buttons, from the tap until
// the reload has filled `tiers`.
//
// This lifts the REAL function out of the office and runs it against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a353-starter-tiers-add-once.test.mjs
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

const STARTER = [{ name: "Good", sort_order: 1 }, { name: "Better", sort_order: 2 }];

/** The in-flight check this cycle added, so a planted copy can be checked to fail without it. */
const stripGuard = (src) => src.replace(" || starterTiersBusy) return;", ") return;");

function harness({ canEdit = true, plant = false, wizard = false } = {}) {
  const inserts = [];   // answered by hand
  const reloads = [];   // answered by hand
  const msgs = [];
  let uuid = 0;
  const els = { tierAddStarter: { disabled: false } };
  if (wizard) els.sw_tier_starter = { disabled: false };
  const env = {
    canEdit: () => canEdit,
    $: (id) => els[id] || null,
    profile: { company_id: "co-1" },
    tiers: [],
    sw: wizard ? {} : null,
    swCurrentKey: () => "tiers",
    starterTierRows: () => STARTER.map((r) => ({ ...r })),
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    crypto: { randomUUID: () => "uuid-" + ++uuid },
    db: { from: (table) => ({ insert: (rows) => new Promise((resolve, reject) => inserts.push({ table, rows, resolve, reject })) }) },
    refreshTiers: () => new Promise((resolve, reject) => reloads.push({ resolve, reject })),
  };
  const names = Object.keys(env).filter((n) => n !== "tiers");
  const fn = plant ? stripGuard(grab("addStarterTiers")) : grab("addStarterTiers");
  const body = "let tiers = [];\nlet starterTiersBusy = false;\n" + grab("setStarterTiersBusy") + "\n" + fn +
    "\nreturn { add: addStarterTiers, setTiers: (t) => { tiers = t; } };";
  const api = new Function(...names, body)(...names.map((n) => env[n]));
  // The real button: a click on a disabled <button> never fires its listener.
  const click = (id = "tierAddStarter") => (els[id].disabled ? undefined : api.add());
  const tick = () => new Promise((r) => setImmediate(r));
  return { ...api, click, inserts, reloads, msgs, els, tick };
}

test("a triple tap inserts the starter set once and holds both buttons until the reload lands", async () => {
  const h = harness({ wizard: true });
  const first = h.click(); h.click(); h.click("sw_tier_starter");
  await h.tick();
  assert.equal(h.inserts.length, 1, "one insert, not three");
  assert.equal(h.inserts[0].table, "pricing_tiers");
  assert.deepEqual(h.inserts[0].rows, [
    { name: "Good", sort_order: 1, sync_id: "uuid-1", company_id: "co-1" },
    { name: "Better", sort_order: 2, sync_id: "uuid-2", company_id: "co-1" },
  ]);
  assert.equal(h.els.tierAddStarter.disabled, true);
  assert.equal(h.els.sw_tier_starter.disabled, true, "the wizard's button is held too");

  h.inserts[0].resolve({ error: null });
  await h.tick();
  assert.equal(h.reloads.length, 1, "the list reloads");
  // Still before the reload answers: `tiers` is empty, so only the hold stops a second set.
  assert.equal(await h.add(), undefined);
  assert.equal(h.inserts.length, 1, "no second set while the reload is out");
  assert.equal(h.els.tierAddStarter.disabled, true);

  h.setTiers([{ sync_id: "uuid-1" }, { sync_id: "uuid-2" }]);
  h.reloads[0].resolve();
  await first;
  assert.equal(h.els.tierAddStarter.disabled, false, "given back (renderTiers hides it by then)");
  assert.equal(h.els.sw_tier_starter.disabled, false);
  await h.add();
  assert.equal(h.inserts.length, 1, "once tiers exist it refuses on its own");
  assert.equal(h.msgs.length, 0);
});

test("an error and an offline rejection give the buttons back with a message in the right box", async () => {
  const h = harness();
  let p = h.click(); await h.tick();
  h.inserts[0].resolve({ error: { message: "new row violates row-level security policy" } });
  await p;
  assert.equal(h.els.tierAddStarter.disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "tierMsg", text: "new row violates row-level security policy", kind: "err" });
  assert.equal(h.reloads.length, 0);

  p = h.click(); await h.tick();
  h.inserts[1].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.els.tierAddStarter.disabled, false, "not stuck after a thrown request");
  assert.deepEqual(h.msgs.at(-1), { box: "tierMsg", text: "Failed to fetch", kind: "err" });

  const w = harness({ wizard: true });
  p = w.click("sw_tier_starter"); await w.tick();
  w.inserts[0].reject(new TypeError("Failed to fetch"));
  await p;
  assert.equal(w.msgs.at(-1).box, "swMsg", "inside the wizard the message goes to the wizard");
  assert.equal(w.els.sw_tier_starter.disabled, false);
});

test("a failed reload after a saved insert gives the buttons back and isn't reported as a failed add", async () => {
  const h = harness();
  const p = h.click(); await h.tick();
  h.inserts[0].resolve({ error: null });
  await h.tick();
  h.reloads[0].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.els.tierAddStarter.disabled, false);
  assert.equal(h.msgs.length, 0);
});

test("a read-only role and a company with tiers write nothing and leave the buttons alone", async () => {
  const ro = harness({ canEdit: false });
  await ro.add();
  assert.equal(ro.inserts.length, 0);
  assert.equal(ro.els.tierAddStarter.disabled, false);

  const has = harness();
  has.setTiers([{ sync_id: "t1" }]);
  await has.add();
  assert.equal(has.inserts.length, 0);
  assert.equal(has.els.tierAddStarter.disabled, false);
});

test("PLANTED: without the in-flight check, a call that skips the dimmed button writes the set twice", async () => {
  assert.notEqual(stripGuard(grab("addStarterTiers")), grab("addStarterTiers"), "control: the guard was found and stripped");
  const h = harness({ plant: true });
  h.add(); h.add();   // e.g. a wizard button re-rendered mid-insert, so not dimmed
  await h.tick();
  assert.equal(h.inserts.length, 2, "the defect: two inserts");
  assert.notEqual(h.inserts[0].rows[0].sync_id, h.inserts[1].rows[0].sync_id, "different sync_ids, so real duplicates");
  for (const i of h.inserts) i.resolve({ error: null });
});

test("the dead company_settings read is gone, and each button is wired once", () => {
  assert.ok(!grab("addStarterTiers").includes("company_settings"), "no unused round trip before the insert");
  assert.equal([...SRC.matchAll(/id="tierAddStarter"/g)].length, 1);
  assert.equal([...SRC.matchAll(/\$\('tierAddStarter'\)\.addEventListener\('click', addStarterTiers\);/g)].length, 1);
  assert.equal([...SRC.matchAll(/starter\.addEventListener\('click', addStarterTiers\)/g)].length, 1);
  assert.equal([...SRC.matchAll(/let starterTiersBusy = false;/g)].length, 1);
});
