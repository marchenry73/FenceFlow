// THE OFFICE CAN SEE AND CHOOSE THE COLOUR OF A FENCE.
//
// The owner asked for the fence's colour "for all the fences on there", with
// the prices. The phone got a picker. The office could only type a colour
// while making a new job, never showed which colour a run had, and could not
// change it afterwards.
//
// Part 1 runs the phone's own cases (RunColourOptionsTest.kt) against the
// office's copy of the rule. Part 2 runs the real sheet out of the page
// against a stand-in page and database. No network.
//
// Run:  node --test tests/a537-the-office-can-choose-the-fence-colour.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { colourOptions, matchColour } from "../website/js/lib/fence-colours.mjs";

const SRC = readFileSync("website/dashboard.html", "utf8");

const row = (role, color_or_finish, unit_price = 10, fence_type = "VINYL", is_active = true) =>
  ({ role, color_or_finish, unit_price, fence_type, is_active });
/** The phone test's catalog: Tan in the big parts, White everywhere. */
const owners = () => [
  row("PANEL", "White", 54.15), row("PANEL", "Tan", 54.5), row("PANEL", "Gray", 54.5),
  row("END_POST", "White", 16.56), row("END_POST", "Tan", 21.25),
  row("LINE_POST", "White", 13.18), row("LINE_POST", "Tan", 17.25),
  row("POST_CAP", "White", 0.78), row("POST_CAP", "Tan", 1.75),
  row("CORNER_POST", "White", 16.56), row("TRIM", "White", 2),
  row("CONCRETE_BAG", "", 6.25, "UNIVERSAL"),
];
const find = (cat, colour, type = "VINYL") => colourOptions(cat, type).find((o) => o.colour === colour);

/* ---------- part 1: the rule ---------- */

test("a colour names the parts it is missing, and its cheapest panel", () => {
  const tan = find([...owners(), row("PANEL", "Tan", 73.9)], "Tan");
  assert.deepEqual(tan.missingRoles, ["CORNER_POST", "TRIM"]);
  assert.equal(tan.panelPrice, 54.5);
  // CANARY: stock the two, and nothing is missing.
  assert.deepEqual(find([...owners(), row("CORNER_POST", "Tan"), row("TRIM", "Tan")], "Tan").missingRoles, []);
});

test("the colour that covers most leads, then price, then name", () => {
  assert.deepEqual(colourOptions(owners(), "VINYL").map((o) => o.colour), ["White", "Tan", "Gray"]);
  const noPanels = [row("LATCH", "Black"), row("LATCH", "Almond")];
  assert.deepEqual(colourOptions(noPanels, "VINYL").map((o) => o.colour), ["Almond", "Black"]);
});

test("no panel in a colour is no price, never zero", () => {
  const black = find([...owners(), row("LATCH", "Black", 25.87)], "Black");
  assert.equal(black.panelPrice, null);
  assert.ok(black.missingRoles.includes("PANEL"));
  assert.equal(find([row("PANEL", "Red", 0)], "Red").panelPrice, null, "an unpriced panel is not a free one");
});

test("a part with no colour is nobody's missing part", () => {
  const cat = [...owners(), row("STIFFENER", "", 5)];
  for (const o of colourOptions(cat, "VINYL")) assert.ok(!o.missingRoles.includes("STIFFENER"));
});

test("one paint is one entry; other fences, retired and deleted rows offer nothing", () => {
  const cat = [...owners(), row("PANEL", "tan", 60), row("PANEL", "Cedar", 40, "WOOD"),
    row("PANEL", "Almond", 50, "VINYL", false), { ...row("PANEL", "Blue"), deleted_at: "x" }];
  assert.deepEqual(colourOptions(cat, "VINYL").map((o) => o.colour), ["White", "Tan", "Gray"]);
  assert.deepEqual(colourOptions(cat, "WOOD").map((o) => o.colour), ["Cedar"]);
  assert.deepEqual(colourOptions([], "VINYL"), []);
  assert.deepEqual(colourOptions(null, "VINYL"), []);
});

test("matching forgives case and spaces, and never invents a colour", () => {
  const opts = colourOptions(owners(), "VINYL");
  assert.equal(matchColour(opts, "  tan ").colour, "Tan");
  assert.equal(matchColour(opts, "Purple"), null);
  assert.equal(matchColour(opts, "   "), null);
});

/* ---------- part 2: the sheet ---------- */

const from = SRC.indexOf("let runColor = null;");
const to = SRC.indexOf("/* THE FENCE CHANGED, SO THE PRICE HAS TO.");
const SHEET = SRC.slice(from, to);

function sheet({ run = {}, others = [], job = {}, answer, edit = true, money = true, catalog = owners() } = {}) {
  assert.ok(from > 0 && to > from, "the colour sheet was not found in the page");
  const els = {};
  const $ = (id) => (els[id] ||= {
    id, value: "", textContent: "", innerHTML: "", className: "", checked: false, disabled: false, style: {}, on: {},
    addEventListener(type, f) { this.on[type] = f; },
    classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, contains(c) { return this.set.has(c); } },
  });
  const runs = [{ id: 1, sync_id: "r1", job_sync_id: "js", fence_type: "VINYL", color_or_finish: "", ...run }, ...others];
  const log = { writes: [], repriced: [], shown: [], msgs: [], notes: [] };
  const env = {
    $, colourOptions, matchColour, catalog, runs,
    canEdit: () => edit, canSeeMoney: () => money,
    openJob: { id: "job-1", sync_id: "js", ...job },
    msg: (box, text, kind) => log.msgs.push({ box, text, kind }),
    savedNote: (text, kind) => log.notes.push({ text, kind }),
    tr: (k, ...a) => (a.length ? k + ":" + a.join("|") : k),
    money: (n) => "$" + n, esc: (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"),
    catRoleLabel: (r) => r, wizFenceTypeLabel: (t) => t, plainError: (t) => t,
    db: { from: (table) => ({ update: (patch) => ({ in: (c, ids) => ({ is: () => ({ select: async () => {
      log.writes.push({ table, patch, ids });
      if (answer instanceof Error) throw answer;
      return answer || { data: ids.map((id) => ({ id })), error: null };
    } }) }) }) }) },
    loadAll: async () => {}, showJob: (id) => log.shown.push(id),
    repriceAfterRunChange: async (id) => { log.repriced.push(id); return true; },
    console: { warn() {} },
  };
  const names = Object.keys(env);
  const api = new Function(...names, SHEET + "\nreturn { runColorOpen, runColorSave, runColorWanted, runColorRepaintForLang };")(
    ...names.map((n) => env[n]));
  $("jobOverlay").classList.add("on");
  const pick = (value) => $("rc_rows").on.change({ target: { name: "rc_pick", value } });
  const type = (value) => { $("rc_other").value = value; $("rc_other").on.input(); };
  return { ...api, $, log, pick, type, open: () => $("runColorOverlay").classList.contains("on") };
}
const checked = (html) => [...html.matchAll(/value="([^"]*)" checked/g)].map((m) => m[1]);

test("the sheet lists each colour with its panel price and its gaps, with the run's own chosen", () => {
  const s = sheet({ run: { color_or_finish: " tan " } });
  s.runColorOpen("r1");
  assert.ok(s.open());
  const html = s.$("rc_rows").innerHTML;
  assert.deepEqual(checked(html), ["Tan"], "stored with stray spaces, still recognised");
  assert.match(html, /rcPanelFrom:\$54\.5\. rcMissing:CORNER_POST, TRIM/);
  assert.match(html, /rcPanelFrom:\$54\.15\. rcCoversAll/);
  assert.equal(s.$("rc_other").value, "");
});

test("choosing a colour saves it on the run and prices the job again", async () => {
  const s = sheet();
  s.runColorOpen("r1");
  assert.deepEqual(checked(s.$("rc_rows").innerHTML), [""], "no colour yet");
  s.pick("Tan");
  await s.runColorSave();
  assert.deepEqual(s.log.writes, [{ table: "fence_runs", patch: { color_or_finish: "Tan" }, ids: [1] }]);
  assert.deepEqual(s.log.repriced, ["job-1"]);
  assert.equal(s.open(), false);
});

test("a typed colour the catalog stocks is saved in the catalog's spelling; another is saved with a warning", async () => {
  const s = sheet();
  s.runColorOpen("r1");
  s.type(" TAN ");
  assert.deepEqual(checked(s.$("rc_rows").innerHTML), ["Tan"]);
  assert.equal(s.$("rc_hint").textContent, "");
  s.type("Sage");
  assert.equal(s.$("rc_hint").textContent, "rcOtherHint");
  await s.runColorSave();
  assert.equal(s.log.writes[0].patch.color_or_finish, "Sage");
});

test("one press can colour every run of that fence type, and only those", async () => {
  const other = (id, extra) => ({ id, sync_id: "r" + id, job_sync_id: "js", fence_type: "VINYL", color_or_finish: "", ...extra });
  const s = sheet({ others: [other(2), other(3, { fence_type: "WOOD" }), other(4, { is_teardown: true }),
    other(5, { job_sync_id: "another" }), other(6, { color_or_finish: "Tan" }), other(7, { deleted_at: "x" })] });
  s.runColorOpen("r1");
  assert.equal(s.$("rc_allRow").style.display, "flex");
  s.pick("Tan");
  s.$("rc_all").checked = true;
  await s.runColorSave();
  assert.deepEqual(s.log.writes[0].ids, [1, 2], "already tan, torn out, wood, deleted and another job's are left alone");
});

test("nothing changed writes nothing and prices nothing", async () => {
  const s = sheet({ run: { color_or_finish: "Tan" } });
  s.runColorOpen("r1");
  await s.runColorSave();
  assert.equal(s.log.writes.length, 0);
  assert.equal(s.log.repriced.length, 0);
  assert.equal(s.open(), false);
});

test("offline, refused, or a run gone meanwhile: the sheet stays, says why, and nothing is re-priced", async () => {
  for (const [answer, why] of [[new Error("offline"), "offline"], [{ error: { message: "denied" } }, "denied"],
    [{ data: [], error: null }, "reRunGone"]]) {
    const s = sheet({ answer });
    s.runColorOpen("r1");
    s.pick("Tan");
    await s.runColorSave();
    assert.deepEqual(s.log.msgs.at(-1), { box: "rc_msg", text: "rcSaveFailed:" + why, kind: "err" });
    assert.ok(s.open());
    assert.equal(s.$("rc_save").disabled, false, "Save can be pressed again");
    assert.equal(s.log.repriced.length, 0);
  }
});

test("closed while saving: the sheet opened since is left alone, and a failure is still said", async () => {
  for (const answer of [undefined, new Error("offline")]) {
    const s = sheet({ answer, others: [{ id: 2, sync_id: "r2", job_sync_id: "js", fence_type: "VINYL", color_or_finish: "White" }] });
    s.runColorOpen("r1");
    s.pick("Tan");
    const saving = s.runColorSave();
    s.$("rc_close").on.click();
    s.runColorOpen("r2");
    await saving;
    assert.ok(s.open(), "the second sheet stays open");
    assert.equal(s.runColorWanted(), "White");
    assert.deepEqual(s.log.notes, answer ? [{ text: "rcSaveFailed:offline", kind: "err" }] : []);
  }
});

test("only an owner or manager may, and a customer's yes is mentioned first", () => {
  const crew = sheet({ edit: false });
  crew.runColorOpen("r1");
  assert.equal(crew.open(), false);
  for (const [job, warned] of [[{}, false], [{ quote_approved_at: "x" }, true], [{ signed_at: "x" }, true],
    [{ signed_at: "x", reapproval_required_at: "y" }, false]]) {
    const s = sheet({ job });
    s.runColorOpen("r1");
    assert.equal(s.$("rc_warn").textContent, warned ? "rcAgreedWarn" : "", JSON.stringify(job));
  }
  const noMoney = sheet({ money: false });
  noMoney.runColorOpen("r1");
  assert.doesNotMatch(noMoney.$("rc_rows").innerHTML, /\$/);
});

test("a colour with markup in its name is text, and an empty catalog still lets one be typed", () => {
  const s = sheet({ catalog: [row("PANEL", '<img src=x onerror="a">', 9)] });
  s.runColorOpen("r1");
  assert.doesNotMatch(s.$("rc_rows").innerHTML, /<img/);
  const empty = sheet({ catalog: [] });
  empty.runColorOpen("r1");
  assert.equal(empty.$("rc_sub").textContent, "rcEmpty:VINYL");
  empty.type("Tan");
  assert.equal(empty.runColorWanted(), "Tan");
});

/* ---------- the wiring ---------- */

test("the run card shows the colour and offers the sheet, but not for a fence being torn out", () => {
  const at = SRC.indexOf("function jobRunsHtml(");
  const body = SRC.slice(at, SRC.indexOf("\n}\n", at) + 2);
  const render = (r) => new Function("canEdit", "tr", "esc", "decodeRunPoints", "decodeRunGates", "wizFenceTypeLabel", "runFootageLabel",
    body + "\nreturn jobRunsHtml;")(() => true, (k) => k, (s) => String(s || ""), () => [], () => [], (t) => t, () => "")([r], 20);
  const tan = render({ sync_id: "r1", fence_type: "VINYL", color_or_finish: "Tan" });
  assert.match(tan, /VINYL · Tan/);
  assert.match(tan, /data-runcolor="r1"/);
  const old = render({ sync_id: "r1", fence_type: "VINYL", is_teardown: true });
  assert.doesNotMatch(old, /data-runcolor/);
});

test("the new-client wizard offers the same colours, and a language change repaints the sheet", () => {
  const wire = SRC.slice(SRC.indexOf("function wizWireBuild(){"), SRC.indexOf("async function wizSaveBuild(){"));
  assert.match(wire, /wizWireColour\(\);/);
  assert.match(wire, /colourOptions\(catalog, wiz\.spec\.fence_type\)/);
  assert.match(SRC, /try \{ runColorRepaintForLang\(\); \}/);
});

test("the sheet's own styles use theme colours that exist, and its choices are tall enough to tap", () => {
  const rules = [...SRC.matchAll(/^ {2}#runColorOverlay [^{]+\{([^}]*)\}/gm)].map((m) => m[1]).join("\n");
  const tokens = [...rules.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]);
  assert.ok(tokens.length >= 3);
  for (const t of tokens) assert.ok(SRC.includes(t + ":#"), t + " is not a token of this page");
  assert.doesNotMatch(rules, /#[0-9a-f]{3,6}\b(?!\w)/i, "no fixed colours, or dark mode breaks");
  assert.match(rules, /min-height:44px/);
});

test("every sentence is in all three languages, with the same slots", () => {
  const keys = [...new Set([...SHEET.matchAll(/'(rc[A-Z]\w*)'/g)].map((m) => m[1])), "rcBtn", "rcHead", "rcOther", "rcSave"];
  assert.ok(keys.length >= 14, "found " + keys.length);
  const slots = {};
  for (const lang of ["en", "es", "fr"]) {
    const dict = readFileSync(`website/js/i18n/${lang}.mjs`, "utf8");
    for (const k of keys) {
      const m = dict.match(new RegExp("\\b" + k + ":'([^']*)'"));
      assert.ok(m, lang + " has no " + k);
      const n = (m[1].match(/%s/g) || []).length;
      assert.equal(slots[k] ??= n, n, lang + " " + k);
    }
  }
});
