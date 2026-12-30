// The build boxes of the setup wizard, the New client wizard and the template
// window, and the wizard's gate rows, read "6ft" or an emptied box as 0. The
// takeoff counts no panels and no posts for a size of 0 (unitsToCover), so the
// fence was quoted without them, and a 0 ft gate cost nothing. a775 and a782
// had asked the other saves; these were written down as left.
//
// The page's own functions run, with stand-ins for the DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unreadableNumberBox, numberBoxLabel } from "../website/js/lib/number-boxes.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SRC = read("../website/dashboard.html");

function grab(name) {
  const m = new RegExp("(^|\\n)(async )?function " + name + "\\(").exec(SRC);
  assert.ok(m, "function not found: " + name);
  const start = m.index + m[1].length, open = SRC.indexOf("{", SRC.indexOf(")", start));
  for (let j = open, depth = 0; j < SRC.length; j++) {
    if (SRC[j] === "{") depth++;
    else if (SRC[j] === "}" && !--depth) return SRC.slice(start, j + 1);
  }
}
const constOf = (name) => {
  const at = SRC.indexOf("\nconst " + name + " =");
  assert.ok(at > 0, name);
  return SRC.slice(at, SRC.indexOf(";\n", at) + 2);
};

/** boxes: { id: value }, a value of BAD being text the browser cannot read. */
const BAD = Symbol("6ft");
function page(boxes, { gates = [], runs = [] } = {}) {
  const els = {}, msgs = [], wrote = [];
  for (const [id, v] of Object.entries(boxes)) {
    els[id] = { id, value: v === BAD ? "" : v, disabled: false, labels: [{ textContent: id }],
      validity: { badInput: v === BAD }, focus() { this.focused = true; } };
  }
  const env = {
    $: (id) => els[id] || null, unreadableNumberBox, numberBoxLabel,
    num: (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; },
    tr: (k, ...a) => [k, ...a].join("|"), msg: (box, text, kind) => msgs.push({ box, text, kind }),
    wizSyncRunFieldsFromDom() {}, runs,
    wizSyncSpecFromDom() { wrote.push("read"); throw new Error("went on"); },
    swSyncSpecFromDom() { wrote.push("read"); throw new Error("went on"); },
    wizPatchJob: async () => { wrote.push("job"); return {}; },
    wiz: { job: { sync_id: "j" }, spec: { fence_type: "VINYL" }, templates: [],
      currentRun: { points: null, gates, manual_linear_feet: boxes.wz_run_feet === BAD ? "" : boxes.wz_run_feet ?? "" } },
  };
  const names = ["notANumber", "wizLockedSpacing", "buildBoxesRefused", "buildTypeRefused", "wizSaveBuild", "swSaveBuild",
    "wizRunPending", "wizAddRun", "wizSaveRunsStep"];
  const fns = new Function(...Object.keys(env), constOf("buildBoxIds") + constOf("wizRunBoxIds")
    + names.map(grab).join("\n") + "\nreturn {" + names.join(",") + "};")(...Object.values(env));
  return { ...fns, els, msgs, wrote };
}

const build = (p, type, over = {}) => Object.fromEntries(Object.entries({
  fence_type: type, panel_h: "6", panel_w: "8", spacing: "8", bags: "1", gate_w: "4", ...over,
}).map(([k, v]) => [p + "_" + k, v]));

for (const [p, save, box] of [["wz", "wizSaveBuild", "wizMsg"], ["sw", "swSaveBuild", "swMsg"]]) {
  test(`${save}: "6ft" in any build box is refused, also the wood ones, and nothing is read or written`, async () => {
    const wood = { wood_rails: "3", picket_w: "5.5", picket_gap: "0" };
    for (const k of ["panel_h", "panel_w", "spacing", "bags", "gate_w", "wood_rails", "picket_w", "picket_gap"]) {
      const w = page(build(p, "WOOD", { ...wood, [k]: BAD }));
      assert.equal(await w[save](), false, k);
      assert.deepEqual(w.msgs, [{ box, text: `numUnreadableErr|${p}_${k}`, kind: "err" }]);
      assert.ok(w.els[`${p}_${k}`].focused);
      assert.deepEqual(w.wrote, []);
    }
  });
  test(`${save}: an emptied or 0 size that pricing counts by is refused`, async () => {
    for (const [type, k] of [["VINYL", "panel_w"], ["VINYL", "panel_h"], ["WOOD", "spacing"], ["CHAIN_LINK", "fabric_h"], ["CHAIN_LINK", "spacing"]]) {
      for (const v of ["", "0"]) {
        const w = page(build(p, type, { ...(type === "CHAIN_LINK" ? { fabric_h: "4" } : {}), [k]: v }));
        assert.equal(await w[save](), false, `${type} ${k}`);
        assert.equal(w.msgs[0].text, `numAboveZeroErr|${p}_${k}`);
      }
    }
  });
  test(`${save}: control, a zero that means something goes through; a negative does not`, async () => {
    // No concrete, no gap between pickets, no usual gate, a panel width a chain link never uses.
    for (const w of [page(build(p, "WOOD", { bags: "0", gate_w: "", picket_gap: "0", panel_w: "" })),
      page(build(p, "CHAIN_LINK", { fabric_h: "4", panel_h: "", panel_w: "0" })), page(build(p, "VINYL"))]) {
      await assert.rejects(w[save](), /went on/);
      assert.deepEqual(w.msgs, []);
    }
    const neg = page(build(p, "VINYL", { bags: "-1" }));
    assert.equal(await neg[save](), false);
    assert.equal(neg.msgs[0].text, `numBelowZeroErr|${p}_bags`);
  });
}

test("the fence type is put back when a box could not be read, so the redraw does not turn it into 0", () => {
  const w = page(build("wz", "WOOD", { panel_h: BAD }));
  assert.equal(w.buildTypeRefused("wz", { fence_type: "VINYL" }, "wizMsg"), true);
  assert.equal(w.els.wz_fence_type.value, "VINYL");
  const ok = page(build("wz", "WOOD"));
  assert.equal(ok.buildTypeRefused("wz", { fence_type: "VINYL" }, "wizMsg"), false);
  assert.equal(ok.els.wz_fence_type.value, "WOOD");
  for (const p of ["tpl", "wz", "sw"]) {
    assert.match(SRC, new RegExp(`\\$\\('${p}_fence_type'\\)\\.addEventListener\\('change', ?\\(\\) ?=> ?\\{\\s*if\\(buildTypeRefused\\('${p}'`), p);
  }
});

test("Next over '120 ft' that was never added is stopped, not priced without that run", async () => {
  const w = page({ wz_run_feet: BAD, wz_run_corners: "0" }, { runs: [{ job_sync_id: "j" }] });
  assert.equal(await w.wizSaveRunsStep(), false);
  assert.deepEqual(w.msgs, [{ box: "wizMsg", text: "numUnreadableErr|wz_run_feet", kind: "err" }]);
  assert.deepEqual(w.wrote, []);
  const ok = page({ wz_run_feet: "", wz_run_corners: "0" }, { runs: [{ job_sync_id: "j" }] });
  assert.equal(await ok.wizSaveRunsStep(), true, "control: nothing typed goes on");
});

test("Add this run: an unreadable gate, and a gate with no width, are refused before anything is sent", async () => {
  const g = (widthFt) => [{ widthFt: 4 }, { widthFt }];
  const bad = page({ wz_run_feet: "120", wz_run_corners: "0", wz_run_gate_w_0: "4", wz_run_gate_w_1: BAD }, { gates: g(4) });
  await bad.wizAddRun();
  assert.deepEqual(bad.msgs, [{ box: "wizRunMsg", text: "numUnreadableErr|wz_run_gate_w_1", kind: "err" }]);
  const zero = page({ wz_run_feet: "120", wz_run_corners: "0", wz_run_gate_w_0: "4", wz_run_gate_w_1: "" }, { gates: g(0) });
  await zero.wizAddRun();
  assert.deepEqual(zero.msgs, [{ box: "wizRunMsg", text: "reGateWidthBad", kind: "err" }]);
  assert.match(grab("wizGateRowsHtml"), /class="wz-gate-w" id="wz_run_gate_w_\$\{i\}"/);
});

test("the template window and the satellite tool ask as well", () => {
  const tpl = grab("saveTplDialog");
  assert.ok(tpl.indexOf("buildBoxesRefused('tpl'") > 0 && tpl.indexOf("buildBoxesRefused('tpl'") < tpl.indexOf("tplSyncSpecFromDom();"));
  const sat = grab("saveSatelliteRun");
  assert.ok(sat.indexOf("notANumber(['satHeight', 'satSpacing']") > 0);
  assert.ok(sat.indexOf("notANumber(['satHeight', 'satSpacing']") < sat.indexOf("disabled = true"));
  assert.match(SRC, /\$\('satGateAdd'\)\.addEventListener\('click', \(\) => \{\s*if\(notANumber\(\['satGateWidth'\]/);
});

test("the new sentence is in all three languages", () => {
  for (const l of ["en", "es", "fr"]) assert.match(read(`../website/js/i18n/${l}.mjs`), /numAboveZeroErr:'%s /, l);
});
