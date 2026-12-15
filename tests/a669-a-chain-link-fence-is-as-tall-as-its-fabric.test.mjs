// a669 -- A CHAIN LINK FENCE IS AS TALL AS ITS FABRIC, WHEREVER SOMEBODY READS IT.
//
//   node --test tests/a669-a-chain-link-fence-is-as-tall-as-its-fabric.test.mjs
//
// Chain link keeps its height in fabric_height_ft. Every other type keeps it in
// panel_height_ft, and that column is never empty: it starts at 6. So
// `panel_height_ft || fabric_height_ft` was always the panel figure, and a 4 ft
// chain link fence went out as 6 ft on the quote the customer approves, on the
// approval email, in the letter to the association and in the office's lists,
// while the engine bought 4 ft fabric.
//
// The phone's half is FenceHeightOnPaperTest.kt.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describeJob, scopeOfWorkLines } from "../supabase/functions/_shared/job-spec.ts";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").split("\r\n").join("\n");
const html = read("website/dashboard.html");

function fn(name) {
  const from = html.indexOf(`function ${name}(`);
  assert.ok(from >= 0, `missing: ${name}`);
  const to = html.indexOf("\n}\n", from);
  assert.ok(to > from, `missing end: ${name}`);
  return html.slice(from, to + 2);
}

const run = (over = {}) => ({
  sync_id: "a", label: "Back", fence_type: "CHAIN_LINK", color_or_finish: "",
  panel_height_ft: 6, fabric_height_ft: 4, post_spacing_ft: 10,
  concrete_bags_per_post: 1, is_teardown: false, sort_order: 0, ...over,
});

test("the one rule: fabric for chain link, panel for everything else", async () => {
  const { shownHeightFt } = await import("../supabase/functions/_shared/fence-height.ts");
  assert.equal(shownHeightFt(run()), 4);
  assert.equal(shownHeightFt(run({ fence_type: "VINYL" })), 6);
  assert.equal(shownHeightFt(run({ fence_type: "WOOD", panel_height_ft: 4.5 })), 4.5);
  // One column unusable: the other one, rather than nothing.
  assert.equal(shownHeightFt(run({ fabric_height_ft: 0 })), 6);
  assert.equal(shownHeightFt(run({ fabric_height_ft: null, panel_height_ft: 5 })), 5);
  assert.equal(shownHeightFt(run({ fence_type: "VINYL", panel_height_ft: null })), 4);
  // Neither is a height: 0, so each caller says what it does then.
  assert.equal(shownHeightFt(run({ fabric_height_ft: null, panel_height_ft: null })), 0);
  assert.equal(shownHeightFt(run({ fabric_height_ft: "x", panel_height_ft: -2 })), 0);
  assert.equal(shownHeightFt({}), 0);
});

test("the letter to the association says the fabric's height", () => {
  const spec = describeJob({ customer_name: "Pat", address: "1 Test Street" }, [run()],
    { a: { feet: 100, gateCount: 0, gateFeet: 0 } });
  assert.deepEqual(spec.heights, [4]);
  const letter = scopeOfWorkLines(spec, { name: "Test Fence" }).join("\n");
  assert.match(letter, /Height: 4 ft\./);
  assert.match(letter, /4 ft high/);
  assert.doesNotMatch(letter, /\b6 ft/);
});

test("the letter's function reads the column it needs", () => {
  const columns = /const RUN_COLUMNS =([\s\S]*?);/.exec(read("supabase/functions/hoa-letter/index.ts"))[1];
  assert.match(columns, /\bfabric_height_ft\b/);
  assert.match(columns, /\bpanel_height_ft\b/);
});

test("the quote page and the approval email follow the same rule", async () => {
  const { shownHeightFt } = await import("../supabase/functions/_shared/fence-height.ts");
  for (const f of ["quote-view", "quote-approval-email"]) {
    const src = read(`supabase/functions/${f}/index.ts`);
    assert.ok(/\bfabric_height_ft\b[^;]*is_teardown/.test(src), `${f} reads the fabric height`);
    // The function's own line, run. quote-view writes the rule out, so it is
    // held to the shared one here.
    const lines = [...src.matchAll(/^\s*heightFt: (.*),$/gm)];
    assert.equal(lines.length, 1, `${f}: one place states a height`);
    const heightOf = new Function("r", "shownHeightFt", `return ${lines[0][1]};`);
    for (const fence_type of ["CHAIN_LINK", "VINYL", "WOOD", "SPLIT_RAIL"])
      for (const panel_height_ft of [6, 4.5, 0, null])
        for (const fabric_height_ft of [4, 5, 0, null]) {
          const r = { fence_type, panel_height_ft, fabric_height_ft };
          assert.equal(heightOf(r, shownHeightFt), shownHeightFt(r) || 6, `${f} ${JSON.stringify(r)}`);
        }
    assert.equal(heightOf(run(), shownHeightFt), 4, f);
  }
});

test("the office's lists say the fabric's height", () => {
  const ctx = {
    tr: (key, ...args) => [key, ...args].join(":"),
    wizFenceTypeLabel: (t) => t, fmtFeetPart: (n) => String(n), fmtFeet: (n) => String(n),
  };
  vm.createContext(ctx);
  vm.runInContext(`${fn("wizRunSummary")}\n${fn("tplSpecSummary")}`, ctx);
  const chain = run({ panel_width_ft: 6 });
  assert.match(ctx.wizRunSummary(chain, 0), /wizRunFtTall:4\b/);
  assert.match(ctx.wizRunSummary({ ...chain, fence_type: "VINYL" }, 0), /wizRunFtTall:6\b/);
  assert.match(ctx.tplSpecSummary(chain), /^4 ft tall/);
  assert.match(ctx.tplSpecSummary({ ...chain, fence_type: "VINYL" }), /^6 ft tall/);
  // Neither changes the row it was given: the same object is saved later.
  assert.equal(chain.panel_height_ft, 6);
});

test("a chain link build has one height box, not two", () => {
  // Both were on screen, and the one named plainly "Height" did nothing.
  const has = (s) => assert.ok(html.includes(s), `missing: ${s}`);
  has(`<div\${s.fence_type==='CHAIN_LINK'?' style="display:none"':''}><label for="wz_panel_h">`);
  has(`<div\${s.fence_type==='CHAIN_LINK'?' style="display:none"':''}><label for="sw_panel_h">`);
  assert.match(fn("tplRefreshTypeBlock"), /\$\('tpl_panel_h_box'\)\.style\.display = tplDraftSpec\.fence_type==='CHAIN_LINK' \? 'none' : ''/);
  has(`<div id="tpl_panel_h_box"><label data-t="tplFieldHeight" for="tpl_panel_h">`);
  // The satellite window, opened from the wizard, shows the build's height.
  assert.match(fn("openSatelliteForWizard"), /wiz\.spec\.fence_type==='CHAIN_LINK' \? wiz\.spec\.fabric_height_ft \?\? 4/);
});
