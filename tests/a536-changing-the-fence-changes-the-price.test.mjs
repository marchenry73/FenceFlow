// CHANGING THE FENCE FROM THE OFFICE CHANGES THE PRICE TOO.
//
// "Correct this run" said "the run is re-measured and the job re-priced from
// it", and the satellite tool said "saved runs price themselves". Neither
// priced anything. On an approved quote the database withdrew the approval and
// the customer was asked to approve the NEW fence at the OLD price.
//
// This lifts the real handlers and helpers out of the office and runs them
// against a stand-in database and price-job. No network.
//
// Run:  node --test tests/a536-changing-the-fence-changes-the-price.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("website/dashboard.html", "utf8");

const block = (from) => {
  let depth = 0;
  for (let j = from; j < SRC.length; j++) {
    if (SRC[j] === "{") depth++;
    else if (SRC[j] === "}") { depth--; if (!depth) return SRC.slice(from, j + 1); }
  }
  throw new Error("unbalanced");
};
const handler = (head) => {
  const at = SRC.indexOf(head);
  assert.ok(at > 0, "not found: " + head);
  return block(at + head.length - 1);
};
const grab = (name) => {
  let at = SRC.indexOf("function " + name + "(");
  if (at < 0) return "";   // before the fix the helper did not exist
  const open = SRC.indexOf("{", SRC.indexOf(")", at));
  const body = block(open);
  if (SRC.slice(at - 6, at) === "async ") at -= 6;
  return SRC.slice(at, open) + body;
};

const CORRECT = handler("$('re_save').addEventListener('click', async () => {");
const RESTORE = handler("$('reapprovalHistoryRows').addEventListener('click', async (e) => {");

/**
 * One office with one job. `price` is what price-job answers for the fence as
 * it stands; the approval rule is the database's own, in miniature: a change
 * withdraws the approval, and a run write brings it back only when the drawing
 * AND the stored price are the approved ones.
 */
function office({ job = {}, priceFails = null, noScale = false, approvedPoints = "OLD", startPoints = "OLD" } = {}) {
  const row = {
    id: "job-1", sync_id: "js-1", updated_at: "t0", contract_total: 1000,
    quote_approved_at: "2026-12-01", reapproval_required_at: null, ...job,
  };
  const world = { row, points: startPoints, priceCalls: [], notes: [], msgs: [], shown: [], writes: [] };
  const priceOf = (pts) => (pts === approvedPoints ? 1000 : 1400);
  const writeRun = (patch) => {
    world.writes.push(patch);
    world.points = patch.points_encoded ?? world.points;
    if (world.points !== approvedPoints && row.quote_approved_at) {
      row.quote_approved_at = null; row.reapproval_required_at = "now"; row.updated_at = "t1";
    } else if (row.reapproval_required_at && world.points === approvedPoints && row.contract_total === 1000) {
      row.quote_approved_at = "2026-12-01"; row.reapproval_required_at = null; row.updated_at = "t2";
    }
    return { error: null };
  };
  const btn = { disabled: false, dataset: { reapprestore: "w-1" } };
  btn.closest = () => btn;
  const els = {
    re_save: { disabled: false },
    jobOverlay: { classList: { contains: (c) => c === "on" } },
    satSave: { disabled: false }, satLoop: { checked: false },
    satLabel: { value: "Back" }, satType: { value: "VINYL" }, satHeight: { value: "6" }, satSpacing: { value: "6" },
  };
  const env = {
    $: (id) => els[id],
    canEdit: () => true,
    ask: async () => true,
    msg: (box, text, kind) => world.msgs.push({ box, text, kind }),
    savedNote: (text, kind) => world.notes.push({ text, kind }),
    tr: (k, ...a) => (a.length ? k + ":" + a.join("|") : k),
    plainError: (t) => t,
    money: (n) => "$" + n,
    encodePointsList: () => "NEW", encodeGateMarkers: () => "",
    callPriceJob: async (sid, mode, expected) => {
      world.priceCalls.push({ sid, mode, expected });
      if (priceFails) return priceFails;
      if (expected !== row.updated_at) return { status: 409, body: {} };
      row.contract_total = priceOf(world.points);
      return { status: 200, body: { output: { totals: { grand_total: row.contract_total } } } };
    },
    officePricingErrorMessage: (status) => "why" + status,
    repricedNote: (j, grand, plain) => plain + ":$" + grand,
    db: {
      from: (table) => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "w-1", resolved_at: null }, error: null }) }) }),
        update: (patch) => ({ eq: async () => writeRun(patch) }),
        insert: async (r) => (table === "fence_runs" ? writeRun({ points_encoded: r.points_encoded }) : { error: null }),
      }),
    },
    runChangedElsewhere: async () => "",   // a544's
    showJob: (id) => world.shown.push(id),
    reapprovalRows: [{ id: "w-1", at: "2026-12-02T10:00:00Z" }],
    reapprovalRestoreState: () => ({ kind: "ok", run: { id: "run-7", label: "Back" }, points: "OLD", gates: "", closed: false, full: false }),
    REAPPROVAL_RESTORE_WHY_NOT: {},
    profile: { company_id: "co-1", full_name: "Pat", role: "OWNER" },
    crypto: { randomUUID: () => "uuid" },
    console: { warn() {} },
    SAT: { pts: [[0, 0], [9, 0]], gates: [], job: { id: "job-1", sync_id: "js-1" }, fromWizard: false },
    runs: [], num: Number, jobHasUnmeasurablePhotoWork: () => noScale, jobDrawingScale: () => 20,
    satPointsToRunSpace: () => [], satGatesToRunSpace: () => [], effectiveClosedLoop: () => false,
    satLength: () => 9, fmtFeet: (n) => n + " ft", closeSatelliteOverlay() {},
  };
  const names = Object.keys(env);
  const make = (call) => new Function(...names, "row", "btn", `
    let jobs = [{ ...row }], openJob = jobs[0];
    let runEdit = { dirty: true, run: { id: "run-7" }, points: [], gates: [], teardown: false, startJoint: "", endJoint: "" };
    const runEditClose = () => { runEdit = null; };
    const loadAll = async () => { jobs = [{ ...row }]; };
    ${grab("repriceAfterRunChange")}
    ${grab("runTryId")} ${grab("runTryResult")}
    ${grab("saveSatelliteRun")}
    return async (e) => { ${call} };`)(...names.map((n) => env[n]), row, btn);
  return {
    world,
    correct: make(`await (async () => ${CORRECT})();`),
    restore: () => make(`await (async () => ${RESTORE})();`)({ target: btn }),
    satellite: make("await saveSatelliteRun();"),
  };
}

test("correcting a side re-prices the job from the corrected fence", async () => {
  const o = office();
  await o.correct();
  assert.equal(o.world.row.quote_approved_at, null, "control: the approval was withdrawn");
  assert.deepEqual(o.world.priceCalls, [{ sid: "js-1", mode: "commit", expected: "t1" }],
    "priced once, against the job as it stands after the write");
  assert.equal(o.world.row.contract_total, 1400, "she is not asked to approve the new fence at the old price");
  assert.deepEqual(o.world.notes.at(-1), { text: "jobSavedRepricedNote:$1400", kind: "ok" });
  assert.equal(o.world.shown.at(-1), "job-1", "the sheet shows the new price");
});

test("when pricing fails the office is told the price is still the old one", async () => {
  const o = office({ priceFails: { status: 403, body: {} } });
  await o.correct();
  assert.equal(o.world.row.contract_total, 1000);
  assert.deepEqual(o.world.notes.at(-1), { text: "runPriceNotUpdated:why403", kind: "err" });
  assert.deepEqual(o.world.msgs.at(-1), { box: "jobRunsMsg", text: "runPriceNotUpdated:why403", kind: "err" },
    "and it stays on the sheet after the note at the foot has gone");
});

test("a run measured from the satellite photo is priced, and keeps its walk-it-first warning", async () => {
  const o = office({ job: { quote_approved_at: null } });
  await o.satellite();
  assert.equal(o.world.priceCalls.length, 1);
  assert.equal(o.world.row.contract_total, 1400);
  const last = o.world.notes.at(-1);
  assert.match(last.text, /satWalkItCaveat/);
  assert.match(last.text, /jobSavedRepricedNote:\$1400/);
});

test("a cancelled job, and one the new-client wizard still holds, are not re-priced", async () => {
  for (const job of [{ cancelled_at: "2026-12-05" }, { wizard_step: 4 }]) {
    const o = office({ job });
    await o.correct();
    assert.equal(o.world.priceCalls.length, 0, JSON.stringify(job));
  }
});

test("a drawing on a photo with no scale never overwrites the price with $0", async () => {
  const o = office({ noScale: true });
  await o.correct();
  assert.equal(o.world.priceCalls.length, 0, "price-job would have answered $0");
  assert.equal(o.world.row.contract_total, 1000);
  assert.deepEqual(o.world.notes.at(-1), { text: "runPriceNotUpdated:qBlockZeroBtnTitle.", kind: "err" });
});

test("putting the approved drawing back brings back the price, and with it the approval", async () => {
  const o = office();
  await o.correct();                       // the mistake: $1,400, approval gone
  assert.equal(o.world.row.contract_total, 1400);
  await o.restore();                       // and the way out of it
  assert.equal(o.world.row.contract_total, 1000, "the restored drawing is priced");
  assert.equal(o.world.row.quote_approved_at, "2026-12-01", "same fence, same price: her approval stands");
  assert.deepEqual(o.world.msgs.at(-1),
    { box: "reapprovalHistoryMsg", text: "reapprovalRestoreDoneApproved", kind: "ok" });
});

test("when the price does not come back, neither does the approval, and the page says so", async () => {
  const o = office({ priceFails: { status: 0, body: {} } });
  Object.assign(o.world.row, { quote_approved_at: null, reapproval_required_at: "x", contract_total: 1400 });
  o.world.points = "NEW";
  await o.restore();
  assert.equal(o.world.row.quote_approved_at, null);
  assert.equal(o.world.writes.length, 1, "no second write without a fresh price");
  assert.equal(o.world.msgs.at(-1).text, "reapprovalRestoreDoneWaiting");
});

test("the new sentence exists in all three languages, with room for the reason", () => {
  for (const lang of ["en", "es", "fr"]) {
    const dict = readFileSync(`website/js/i18n/${lang}.mjs`, "utf8");
    assert.match(dict, /\brunPriceNotUpdated:'[^']*%s/, lang);
  }
});
