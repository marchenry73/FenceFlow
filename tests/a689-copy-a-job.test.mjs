// Copying a job in the office: a new draft with the same fence and rates.
//
// What can go wrong: the old customer's quote, money or approval on the new
// job; a fence of another length because the two drawings have another scale; a
// corner post billed twice; a typed line lost; a lost reply that makes the
// fence twice; a copy that stops half way and looks finished. The page's own
// wizard code runs here against tables that keep one row per sync_id, and the
// real pricing engine prices the source and the copy. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { priceJob, PRICING_ENGINE_VERSION } from "../supabase/functions/_shared/pricing/index.ts";
import { COPIED_JOB_COLUMNS, copiedBuild, copiedJobColumns, copyRows } from "../website/js/lib/job-copy.mjs";
import { decodeRunPoints, runLengthFt } from "../website/js/lib/pay.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const take = (name) => {
  const i = html.search(new RegExp(`^(async )?function ${name}\\(`, "m"));
  assert.ok(i >= 0, name);
  return html.slice(i, html.indexOf("\n}\n", i) + 3);
};

const J1 = "11111111-1111-4111-8111-111111111111";
const run = (sync_id, more = {}) => ({ id: "row-" + sync_id, company_id: "old-co", sync_id, job_sync_id: "src", label: "Back",
  fence_type: "VINYL", points_encoded: "0:0,400:0,400:200", gates_encoded: "100:0:4.5:WALL:OUT", closed_loop: false,
  is_teardown: false, manual_linear_feet: null, manual_corner_count: 0, suppressed_roles: "POST_CAP", sort_order: 1,
  start_joint: "", end_joint: "", deleted_at: null, deleted_by: "", updated_at: "2026-01-01", edit_version: 7, ...more });
const line = (sync_id, more = {}) => ({ id: "row-" + sync_id, company_id: "old-co", sync_id, job_sync_id: "src",
  fence_run_sync_id: "r1", run_sync_id: null, role: "PANEL", description: "Panel", quantity: 9, unit: "EA", unit_price: 50,
  supplier_unit_price: null, taxable: true, auto_generated: false, sort_order: 0, deleted_at: null, deleted_by: "",
  updated_at: "2026-01-01", edit_version: 3, ...more });
const copy = (o) => { let n = 0; return copyRows({ runs: [], lines: [], scale: 20, jobSyncId: "new", companyId: "co", newId: () => "n" + ++n, ...o }); };
const feet = (r, scale) => runLengthFt(decodeRunPoints(r.points_encoded), r.closed_loop, scale);

test("a side comes along whole, under new ids, on the new job", () => {
  const src = run("r1");
  const [r] = copy({ runs: [src] }).runs;
  assert.deepEqual([r.sync_id === src.sync_id, r.job_sync_id, r.company_id], [false, "new", "co"]);
  for (const k of ["id", "updated_at", "edit_version", "deleted_at", "deleted_by"]) assert.ok(!(k in r), k);
  const mine = ["id", "updated_at", "edit_version", "deleted_at", "deleted_by", "sync_id", "job_sync_id", "company_id"];
  for (const k of Object.keys(src).filter((k) => !mine.includes(k))) assert.deepEqual(r[k], src[k], k);
});

test("a drawing at another scale keeps its length and its gates' widths", () => {
  for (const scale of [80, 37.25, 20, 10]) {
    const src = run("r1");
    const [r] = copy({ runs: [src], scale }).runs;
    assert.ok(Math.abs(feet(r, 20) - feet(src, scale)) < 0.01, `${scale}: ${feet(r, 20)} ft`);
    const [x, , ...rest] = r.gates_encoded.split(":");
    assert.deepEqual(rest, ["4.5", "WALL", "OUT"]);
    assert.ok(Math.abs(x / 20 - 100 / scale) < 0.01, "the gate stays at its place on the side");
  }
});

test("a photo without a scale: typed feet come along, a side only drawn is left out and counted", () => {
  const out = copy({ scale: null, runs: [run("r1"), run("r2", { manual_linear_feet: 60 })],
    lines: [line("l1"), line("l2", { fence_run_sync_id: "r2" })] });
  assert.equal(out.unmeasured, 1);
  assert.deepEqual(out.runs.map((r) => [r.manual_linear_feet, r.points_encoded]), [[60, ""]]);
  assert.equal(out.lines.length, 1, "nor a line for a side that stayed behind");
});

test("two sides on one corner post still share it, and not with the old job", () => {
  const out = copy({ runs: [run("r1", { end_joint: J1 }), run("r2", { start_joint: J1 })] }).runs;
  assert.equal(out[0].end_joint, out[1].start_joint);
  assert.ok(out[0].end_joint && out[0].end_joint !== J1);
  assert.deepEqual([out[0].start_joint, out[1].end_joint], ["", ""]);
  const { start_joint, end_joint, ...without } = run("r3");
  assert.ok(!("start_joint" in copy({ runs: [without] }).runs[0]), "a column the database lacks is not invented");
});

test("only what a person typed or changed comes along as a line, on the right side", () => {
  const out = copy({ runs: [run("r1"), run("r2")], lines: [line("edited", { fence_run_sync_id: "r2" }),
    line("made", { auto_generated: true }), line("extra", { fence_run_sync_id: null, role: null, description: "Core drilling" })] });
  assert.deepEqual(out.lines.map((l) => [l.description, l.fence_run_sync_id]), [["Panel", out.runs[1].sync_id], ["Core drilling", null]]);
  assert.ok(out.lines.every((l) => l.auto_generated === false && l.job_sync_id === "new" && !("id" in l) && !("run_sync_id" in l)));
});

test("the copy costs what the job costs, worked out afresh: every shared pricing case, at four scales", () => {
  const dir = new URL("../fixtures/pricing/", import.meta.url);
  const wrong = [];
  let compared = 0, cents = 0;
  for (const file of readdirSync(dir).filter((f) => f !== "manifest.json")) {
    const input = JSON.parse(readFileSync(new URL(file, dir), "utf8")).input;
    for (const scale of [20, 80, 37.25, 12.5]) {
      // The same fence as if it had been drawn at `scale`: first blown up from its own.
      const was = input.pixels_per_foot, by = scale / was;
      const at = (marks) => (marks ? marks.split(",").map((m) => { const [x, y, ...rest] = m.split(":"); return [x * by, y * by, ...rest].join(":"); }).join(",") : "");
      const runs = input.runs.map((r) => ({ ...r, points_encoded: at(r.points_encoded), gates_encoded: at(r.gates_encoded) }));
      const price = (runs, existing_items, ppf) => priceJob({ ...input, engine_version: PRICING_ENGINE_VERSION, pixels_per_foot: Math.fround(ppf),
        job: { ...input.job, calibration_pixels_per_foot: Math.fround(ppf) }, runs, existing_items, change_orders: [] }).totals.grand_total;
      const source = price(runs, input.existing_items.filter((l) => !l.auto_generated), scale);
      let n = 0;
      const made = copyRows({ runs, lines: input.existing_items, scale, jobSyncId: "new", companyId: "co",
        newId: () => `22222222-2222-4222-8222-${String(++n).padStart(12, "0")}` });
      const copied = price(made.runs, made.lines, 20);
      compared++;
      if (source > 0) cents++;
      if (Math.abs(source - copied) > 0.005) wrong.push([file, scale, source, copied]);
    }
  }
  assert.ok(compared > 300 && cents > 200, `${compared} compared, ${cents} with a price`);
  assert.deepEqual(wrong, []);
});

test("the job columns are rates and the build: nothing of the sale or the customer", () => {
  const listed = html.slice(html.indexOf("const JOB_COLUMNS = ["), html.indexOf("\n]", html.indexOf("const JOB_COLUMNS = [")));
  const full = Object.fromEntries([...listed.matchAll(/'([a-z_0-9]+)'/g)].map(([, k]) => [k, "x"]));
  const got = copiedJobColumns(full);
  assert.deepEqual(Object.keys(got).sort(), [...COPIED_JOB_COLUMNS].sort(), "the page reads each of them");
  for (const k of Object.keys(got)) assert.doesNotMatch(k, /customer|phone|email|address|quote|sign|paid|deposit|discount|total|status|note|site_|locate|permit|hoa|card|cancel|_at$/, k);
  assert.deepEqual(copiedJobColumns({ markup_percent: 0, job_type: null }), { markup_percent: 0 }, "a 0 is an answer");
});

/** The page's step 1 and Next, on made-up tables. `fail` refuses a table's
    write; `lose` stores it and loses the reply. */
function office({ source = {}, runs = [run("r1"), run("r2")], lines = [line("l1")] } = {}) {
  const src = { id: "row-src", sync_id: "src", company_id: "co", customer_name: "Ann Old", email: "ann@example.test", markup_percent: 33,
    labor_rate_per_ft: 11, discount_percent: 12, deposit_amount: 500, quote_approved_at: "2026-01-02", calibration_pixels_per_foot: 80, ...source };
  const tables = { jobs: [src], fence_runs: [...runs], estimate_line_items: [...lines] };
  const said = [], els = {}, fail = {}, lose = {}, broken = {}, rendered = [];
  let id = 0;
  const answer = (t, data) => (broken[t] ? { data: null, error: { message: "no read" } } : { data, error: null });
  const env = {
    $: (k) => (els[k] ??= { value: "", disabled: false }), num: Number, numOr: (v, d) => (v === "" ? d : Number(v)),
    tr: (k, ...a) => [k, ...a].join("|"), msg: (_b, text, kind) => said.push([text, kind]), plainError: (s) => s, console: { warn() {} },
    profile: { company_id: "co" }, jobs: [], crypto: { randomUUID: () => "uuid-" + ++id }, copiedBuild, copiedJobColumns, copyRows,
    companySettingsRow: async () => ({ ok: true, settings: {} }), settingOr: (_s, _k, d) => d, outOfRange: () => false,
    loadAll: async () => {}, wizRefreshJob() {}, wizClose() {}, wizPatchJob: async () => ({}), wizSaveEdited: async () => true,
    pagedRows: async (build) => build(), wizRenderStep: async () => rendered.push(wiz.step),
    // Who & build are one screen since a722: the build half is saved on the same Next.
    wizSaveBuild: async () => (rendered.push("build saved"), true),
    db: { from: (t) => ({
      insert: (row) => ({ select: () => ({ maybeSingle: async () => { const r = { id: "row-" + row.sync_id, ...row }; tables[t].push(r); return { data: r, error: null }; } }) }),
      upsert: async (rows, o) => {
        assert.deepEqual(o, { onConflict: "company_id,sync_id", ignoreDuplicates: true });
        if (fail[t]) { fail[t]--; return { error: { message: "refused" } }; }
        for (const r of rows) if (!tables[t].some((x) => x.sync_id === r.sync_id)) tables[t].push(r);
        if (lose[t]) { lose[t]--; throw new TypeError("Failed to fetch"); }
        return { error: null };
      },
      select: () => {
        const want = [];
        const q = { eq: (k, v) => (want.push([k, v]), q), is: (k, v) => (want.push([k, v]), q),
          rows: () => tables[t].filter((r) => want.every(([k, v]) => (r[k] ?? null) === v)),
          maybeSingle: async () => answer(t, q.rows()[0] || null),
          then: (ok, no) => Promise.resolve(answer(t, q.rows())).then(ok, no) };
        return q;
      },
    }) },
  };
  // What the job sheet had loaded, before somebody calibrated the photo again.
  const wiz = { step: 1, job: null, who: null, copyOf: { ...src, calibration_pixels_per_foot: 999 }, revisit: false };
  const names = ["jobDrawingScale", "wizSaveWho", "wizCopyFence", "wizNext"];
  const fns = new Function("wiz", ...Object.keys(env), `${names.map(take).join("\n")}\nreturn { wizNext };`)(wiz, ...Object.values(env));
  env.$("wz_customer_name").value = "Bob New";
  const made = (t) => tables[t].filter((r) => r.job_sync_id === wiz.job?.sync_id);
  return { next: fns.wizNext, wiz, tables, said, fail, lose, broken, rendered, made };
}

test("Next makes a draft for the new customer, with the fence, and goes to the fence line", async () => {
  const o = office();
  await o.next();
  const job = o.tables.jobs[1];
  assert.deepEqual([o.tables.jobs.length, job.customer_name, job.email, job.status, job.wizard_step], [2, "Bob New", "", "DRAFT", 3]);
  assert.deepEqual([job.markup_percent, job.labor_rate_per_ft, job.calibration_pixels_per_foot], [33, 11, 20]);
  for (const k of ["discount_percent", "deposit_amount", "quote_approved_at"]) assert.ok(!(k in job), k);
  assert.deepEqual([o.made("fence_runs").length, o.made("estimate_line_items").length, o.wiz.step], [2, 1, 3]);
  assert.ok(Math.abs(feet(o.made("fence_runs")[0], 20) - 7.5) < 0.01, "measured at the stored scale, not at the open sheet's older one");
  assert.deepEqual([o.said, o.rendered], [[], [3]]);
});

test("a refused, lost or unread copy stays on step 1, says so, and the next try makes nothing twice", async () => {
  for (const [how, table] of [["fail", "fence_runs"], ["fail", "estimate_line_items"], ["lose", "fence_runs"], ["lose", "estimate_line_items"]]) {
    const o = office();
    o[how][table] = 1;
    await o.next();
    assert.equal(o.wiz.step, 1, how + table);
    assert.match(o.said.at(-1)[0], /^copyJobFailed\|/);
    await o.next();
    assert.deepEqual([o.wiz.step, o.tables.jobs.length, o.made("fence_runs").length, o.made("estimate_line_items").length], [3, 2, 2, 1], how + table);
  }
  for (const table of ["fence_runs", "estimate_line_items"]) {
    const o = office();
    o.broken[table] = true;
    await o.next();
    assert.deepEqual([o.wiz.step, o.made("fence_runs").length], [1, 0], "a fence that could not be read is not an empty fence");
    o.broken[table] = false;
    await o.next();
    assert.deepEqual([o.wiz.step, o.made("fence_runs").length], [3, 2]);
  }
});

test("going back and on again does not copy again; deleted sides stay behind", async () => {
  const o = office({ runs: [run("r1"), run("gone", { deleted_at: "2026-01-01" })] });
  await o.next();
  o.wiz.step = 1;
  await o.next();
  assert.deepEqual([o.made("fence_runs").length, o.wiz.step], [1, 3]);
});

test("an ordinary new client saves who and the build on one Next, then goes to the fence line", async () => {
  const o = office();
  o.wiz.copyOf = null;
  o.wiz.buildShown = true;   // as wizRenderStep draws step 1 for a new client
  await o.next();
  // The insert says 2; the build's own save (stubbed here) moves it to 3.
  assert.deepEqual([o.wiz.step, o.tables.jobs[1].wizard_step, o.made("fence_runs").length], [3, 2, 0]);
  assert.deepEqual(o.rendered, ["build saved", 3]);
});

test("a copy's first screen has no build to save", async () => {
  const o = office();
  await o.next();
  assert.ok(!o.rendered.includes("build saved"));
});

test("the button is for who may edit, asks about unsaved changes, and the boxes open empty", async () => {
  assert.match(take("showJob"), /\$\('j_copy'\)\.style\.display = canEdit\(\) \? '' : 'none';/);
  const opened = [];
  const press = (edit, leave) => new Function("openJob", "canEdit", "leaveForCustomer", "openWizard", `${take("copyThisJob")}\nreturn copyThisJob();`)(
    { id: 1 }, () => edit, async () => leave, (...a) => opened.push(a));
  await press(false, true); await press(true, false);
  assert.deepEqual(opened, []);
  await press(true, true);
  assert.deepEqual(opened, [[null, { copyOf: { id: 1 } }]]);
  const form = (wiz) => new Function("wiz", "tr", "esc", `${take("wizStepWhoHtml")}\nreturn wizStepWhoHtml();`)(wiz, (k, ...a) => [k, ...a].join("|"), (s) => String(s).replace(/</g, "&lt;"));
  const shown = form({ copyOf: { customer_name: "Ann <Old>", email: "ann@example.test" } });
  assert.match(shown, /copyJobWho\|Ann &lt;Old>/);
  assert.match(shown, /id="wz_customer_name" value=""/);
  assert.doesNotMatch(shown, /ann@example/);
  assert.doesNotMatch(form({}), /copyJob/);
});

test("the words exist in all languages with the same blanks", () => {
  for (const k of ["copyJobBtn", "copyJobSame", "copyJobWho", "copyJobCame", "copyJobUnmeasured", "copyJobFailed"])
    for (const l of [en, es, fr]) assert.equal((l[k].match(/%s/g) || []).length, (en[k].match(/%s/g) || []).length, k);
});
