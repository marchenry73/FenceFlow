// A copied job (a689), after the copy: what a side added to it is built of, and
// what is said about the old fence that came along.
//
// The wizard skips its build step for a copy and took the template of the job
// copied from. Most jobs made on a phone name none, so a side added to a copied
// wood fence, or added because "it is not copied, add it below", was priced as
// the company's default vinyl. And a side to tear down looked like a new one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BUILD_COLUMNS, copiedBuild, copyRows } from "../website/js/lib/job-copy.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const take = (name) => {
  const i = html.search(new RegExp(`^(async )?function ${name}\\(`, "m"));
  assert.ok(i >= 0, name);
  return html.slice(i, html.indexOf("\n}\n", i) + 3);
};

const VINYL = { sync_id: "tpl-vinyl", fence_type: "VINYL", color_or_finish: "White", panel_width_ft: 6, panel_height_ft: 6,
  post_spacing_ft: 6, concrete_bags_per_post: 1, wood_style: "PRIVACY", wood_rail_count: 3, gate_width_ft: 4, gate_mounting: "LINE", is_default: true };
const wood = { sync_id: "w", fence_type: "WOOD", color_or_finish: "Cedar", panel_width_ft: 8, panel_height_ft: 5, post_spacing_ft: 8,
  concrete_bags_per_post: 2, wood_style: "SPACED_PICKET", wood_rail_count: 2, picket_gap_in: 0, include_top_rail: false,
  is_teardown: false, sort_order: 2, label: "Back", points_encoded: "0:0,9:9" };
const old = { ...wood, sync_id: "o", fence_type: "CHAIN_LINK", is_teardown: true, sort_order: 0 };

/** The step's own loading code and the call that adds a side. */
async function addedSide({ copyBuild, templateSyncId = null, templates = [VINYL] }) {
  const wiz = { templates: [], spec: {}, templateSyncId, copyBuild };
  const env = { db: { rpc: async () => ({ data: templates, error: null }) }, msg() {}, tr: (k) => k };
  const names = ["wizLoadTemplates", "wizPickTemplateSilently", "buildRunOverrides"];
  const fns = new Function("wiz", ...Object.keys(env), `${names.map(take).join("\n")}\nreturn { wizLoadTemplates, buildRunOverrides };`)(wiz, ...Object.values(env));
  await fns.wizLoadTemplates();
  return { wiz, sent: fns.buildRunOverrides(wiz.spec, { label: "Side" }) };
}

test("a side added to a copied fence is built like it, with or without a template", async () => {
  const copyBuild = copiedBuild([old, wood]);
  for (const templateSyncId of [null, "tpl-vinyl", "tpl-deleted"]) {
    const { wiz, sent } = await addedSide({ copyBuild, templateSyncId });
    assert.deepEqual([sent.fence_type, sent.color_or_finish, sent.panel_height_ft, sent.post_spacing_ft, sent.wood_style, sent.wood_rail_count],
      ["WOOD", "Cedar", 5, 8, "SPACED_PICKET", 2], String(templateSyncId));
    assert.deepEqual([sent.picket_gap_in, sent.include_top_rail], [0, false], "0 and no are answers");
    assert.equal(wiz.templateSyncId, "tpl-vinyl", "the server still needs a template to start from");
    assert.equal(wiz.spec.gate_width_ft, 4, "a side has no gate size of its own");
  }
});

test("an ordinary new client still starts from the template", async () => {
  const { sent } = await addedSide({ copyBuild: undefined });
  assert.deepEqual([sent.fence_type, sent.color_or_finish], ["VINYL", "White"]);
});

test("the build is the first new side's: never an old fence's, and nothing of the side itself", () => {
  assert.equal(copiedBuild([old, { ...wood, sort_order: 5, fence_type: "VINYL" }, wood]).fence_type, "WOOD");
  assert.deepEqual([copiedBuild([old]), copiedBuild([])], [{}, {}]);
  assert.deepEqual(Object.keys(copiedBuild([wood])).filter((k) => !BUILD_COLUMNS.includes(k)), []);
  const listed = take("buildRunOverrides").match(/const fields = \[([^\]]+)\]/)[1];
  assert.deepEqual([...listed.matchAll(/'(\w+)'/g)].map((m) => m[1]), BUILD_COLUMNS, "the same columns as a new side sends");
});

test("the copy reads the build from the sides in the database, before they are written", () => {
  assert.match(take("wizCopyFence"), /started\.copyBuild = copiedBuild\(sides\.data\);/);
});

test("typed feet on a photo without a scale: its gates keep their widths and lose their place on the photo", () => {
  const [r] = copyRows({ runs: [{ ...wood, manual_linear_feet: 60, gates_encoded: "310:95:4.5:WALL:OUT,20:5:10:LINE:IN" }], lines: [],
    scale: null, jobSyncId: "new", companyId: "co", newId: () => "n" }).runs;
  assert.deepEqual([r.points_encoded, r.gates_encoded], ["", "0:0:4.5:WALL:OUT,0:0:10:LINE:IN"]);
});

/** Step 3 as it is drawn, with the words of `lang`. */
function step3({ copyOf = { customer_name: "Ann" }, teardown_enabled = true, sides = [wood, old] } = {}, lang = en) {
  const wiz = { job: { sync_id: "new", teardown_enabled }, copyOf, currentRun: { gates: [] } };
  const env = { runs: sides.map((r) => ({ ...r, job_sync_id: "new" })), esc: (s) => String(s), canEdit: () => true, fmtFeet: String, fmtFeetPart: String,
    tr: (k, ...a) => { assert.ok(lang[k], k); return a.reduce((s, v) => s.replace("%s", v), lang[k]); }, wizFenceTypeLabel: (t) => t, wizGateRowsHtml: () => "", wizRunFeetFromPoints: () => 0 };
  return new Function("wiz", ...Object.keys(env), `${take("wizRunSummary")}\n${take("wizStepRunsHtml")}\nreturn wizStepRunsHtml();`)(wiz, ...Object.values(env));
}

test("an old fence that came along is named, and its charge is said while it is on, in all languages", () => {
  for (const lang of [en, es, fr]) {
    const shown = step3({}, lang);
    assert.ok(shown.includes(lang.copyJobOldFence));
    assert.ok(lang.copyJobOldFence.includes(lang.opTeardownWord), "the note uses the word the list shows");
    assert.equal(shown.split(" · " + lang.opTeardownWord).length - 1, 1, "the old side, not the new one");
  }
  assert.ok(!step3({ teardown_enabled: false }).includes(en.copyJobOldFence), "not charged, not said");
  assert.ok(!step3({ copyOf: null }).includes(en.copyJobOldFence), "an ordinary new client asked for it");
});
