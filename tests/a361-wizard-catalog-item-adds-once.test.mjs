// THE NEW-CLIENT WIZARD'S "ADD TO CATALOG AND RE-PRICE" ADDS THE ITEM ONCE.
//
// wizAddCatalogItem had no hold. Each call mints a fresh crypto.randomUUID()
// sync_id, so a double tap inserted the same item twice: two rows in the
// catalog and on every phone. It now holds a flag (and dims its button) from
// the tap until the reload and the re-price have replaced the form.
//
// This lifts the REAL function out of the office and runs it against a
// hand-answered db stub. No network.
//
// Run:  node --test tests/a361-wizard-catalog-item-adds-once.test.mjs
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

/** The in-flight check this cycle added, so a planted copy can be checked to fail without it. */
const stripGuard = (src) => src.replace("if(wizCatAdding) return;", "");

function harness({ plant = false, name = "Vinyl panel 6x8" } = {}) {
  const inserts = [];   // answered by hand
  const reloads = [];   // answered by hand
  const msgs = [];
  let uuid = 0, dryRuns = 0;
  const els = {
    wz_cat_name_0: { value: name }, wz_cat_unit_0: { value: "" }, wz_cat_price_0: { value: "42.5" },
    wz_cat_name_1: { value: "Vinyl post" }, wz_cat_unit_1: { value: "EA" }, wz_cat_price_1: { value: "30" },
  };
  const buttons = { 0: { disabled: false }, 1: { disabled: false } };
  const env = {
    $: (id) => els[id] || null,
    document: { querySelector: (sel) => buttons[(sel.match(/data-add-cat="(\d+)"/) || [])[1]] || null },
    num: (v) => Number(v) || 0,
    tr: (k) => k,
    profile: { company_id: "co-1" },
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    crypto: { randomUUID: () => "uuid-" + ++uuid },
    db: { from: (table) => ({ insert: (row) => new Promise((resolve, reject) => inserts.push({ table, row, resolve, reject })) }) },
    loadAll: () => new Promise((resolve, reject) => reloads.push({ resolve, reject })),
    wizRefreshJob: () => {},
    wizRunDryRun: async () => { dryRuns++; },
  };
  const names = Object.keys(env);
  const fn = plant ? stripGuard(grab("wizAddCatalogItem")) : grab("wizAddCatalogItem");
  const body = "let wizCatAdding = false;\n" + fn + "\nreturn wizAddCatalogItem;";
  const add = new Function(...names, body)(...names.map((n) => env[n]));
  // The real button: a click on a disabled <button> never fires its listener.
  const click = (i = 0) => (buttons[i].disabled ? undefined : add(i, i ? "POST" : "PANEL", "VINYL"));
  const tick = () => new Promise((r) => setImmediate(r));
  return { add, click, inserts, reloads, msgs, els, buttons, tick, dryRuns: () => dryRuns };
}

test("a double tap, and a tap on a second form, insert one item and hold until the re-price", async () => {
  const h = harness();
  const first = h.click(0); h.click(0); h.click(1);
  await h.tick();
  assert.equal(h.inserts.length, 1, "one insert, not three");
  assert.equal(h.inserts[0].table, "material_items");
  assert.deepEqual(h.inserts[0].row, {
    company_id: "co-1", sync_id: "uuid-1", name: "Vinyl panel 6x8", role: "PANEL", fence_type: "VINYL",
    unit: "EA", unit_price: 42.5, taxable: true, is_active: true,
  });
  assert.equal(h.buttons[0].disabled, true);

  h.inserts[0].resolve({ error: null });
  await h.tick();
  assert.equal(h.reloads.length, 1, "the catalog reloads");
  assert.equal(h.els.wz_cat_name_0.value, "", "the saved name is emptied");
  // The form is still on screen until the re-price replaces it; only the hold stops a second row.
  await h.add(0, "PANEL", "VINYL"); await h.add(1, "POST", "VINYL");
  assert.equal(h.inserts.length, 1, "no second row while the reload is out");

  h.reloads[0].resolve();
  await first;
  assert.equal(h.dryRuns(), 1, "re-priced once");
  assert.equal(h.buttons[0].disabled, false, "given back (the re-price has replaced it by then)");
  assert.equal(h.msgs.length, 0);

  h.click(1); await h.tick();
  assert.equal(h.inserts.length, 2, "the next missing part can be added afterwards");
  assert.equal(h.inserts[1].row.name, "Vinyl post");
});

test("an error and an offline rejection give the button back with a message", async () => {
  const h = harness();
  let p = h.click(); await h.tick();
  h.inserts[0].resolve({ error: { message: "new row violates row-level security policy" } });
  await p;
  assert.equal(h.buttons[0].disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "wizEstMsg", text: "new row violates row-level security policy", kind: "err" });
  assert.equal(h.els.wz_cat_name_0.value, "Vinyl panel 6x8", "a refused item keeps its name for another try");
  assert.equal(h.reloads.length, 0);

  p = h.click(); await h.tick();
  h.inserts[1].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.buttons[0].disabled, false, "not stuck after a thrown request");
  assert.deepEqual(h.msgs.at(-1), { box: "wizEstMsg", text: "Failed to fetch", kind: "err" });
});

test("a failed reload after a saved insert is not a failed add, and a re-tap is refused as unnamed", async () => {
  const h = harness();
  const p = h.click(); await h.tick();
  h.inserts[0].resolve({ error: null });
  await h.tick();
  h.reloads[0].reject(new TypeError("Failed to fetch"));
  await p;   // must not reject
  assert.equal(h.buttons[0].disabled, false);
  assert.equal(h.msgs.length, 0);
  await h.click();
  assert.equal(h.inserts.length, 1, "the form left on screen cannot add the same item again");
  assert.deepEqual(h.msgs.at(-1), { box: "wizEstMsg", text: "wizEstNameItem", kind: "err" });
});

test("a blank name writes nothing and leaves the button alone", async () => {
  const h = harness({ name: "   " });
  await h.click();
  assert.equal(h.inserts.length, 0);
  assert.equal(h.buttons[0].disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "wizEstMsg", text: "wizEstNameItem", kind: "err" });
});

test("PLANTED: without the in-flight check, a tap on a second form writes a second row", async () => {
  assert.notEqual(stripGuard(grab("wizAddCatalogItem")), grab("wizAddCatalogItem"), "control: the guard was found and stripped");
  const h = harness({ plant: true });
  h.click(0); h.click(1);
  await h.tick();
  assert.equal(h.inserts.length, 2, "the defect: two inserts while the first is out");
  for (const i of h.inserts) i.resolve({ error: null });
});

test("the flag is declared once and the buttons are still wired through it", () => {
  assert.equal([...SRC.matchAll(/let wizCatAdding = false;/g)].length, 1);
  assert.match(SRC, /b\.addEventListener\('click', \(\)=>wizAddCatalogItem\(\+b\.dataset\.addCat, b\.dataset\.role, b\.dataset\.ft\)\)/);
});
