// A fence with no materials priced quotes labour alone and reads like a finished
// price. The phone asks before it sends one (a26-catalog-no-materials); the
// office says it beside the quote link and blocks nothing. Runs the page's code.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a625-the-office-says-when-no-materials-are-priced.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, grab, src } from "./a27-pricelist-lib.mjs";
import { decodeRunPoints } from "../website/js/lib/pay.mjs";

const DICT = {};
for (const l of ["en", "es", "fr"]) DICT[l] = (await import(`../website/js/i18n/${l}.mjs`)).default;

const LINE = "0.0:0.0,2000.0:0.0";
const job = (o = {}) => ({ sync_id: "J1", survey_storage_path: null, calibration_pixels_per_foot: null, ...o });
const run = (o = {}) => ({ job_sync_id: "J1", points_encoded: LINE, gates_encoded: "", manual_linear_feet: 0, is_teardown: false, ...o });
const PRICED = [{ quantity: 10, unit_price: 52 }];

function note(j, runs, li, { money = true, lang = "en" } = {}) {
  const box = { style: {}, textContent: "left from the last job" };
  load(["decodeRunGates", "fenceWithNoMaterials", "paintNoMaterials"], {
    openJob: j, runs, decodeRunPoints, jobLedgerMissed: {}, canSeeMoney: () => money,
    $: (id) => (id === "q_nomaterials" ? box : null), tr: (k) => DICT[lang][k] ?? k,
  }).paintNoMaterials(li);
  assert.equal(box.style.display === "block", box.textContent !== "", "shown exactly when it says something");
  return box.textContent;
}

test("a fence to build with no materials priced is said so, in the office's language", () => {
  assert.equal(decodeRunPoints(LINE).length, 2, "control: the fixture is a drawn line");
  for (const lang of ["en", "es", "fr"]) {
    const said = note(job(), [run()], [], { lang });
    assert.equal(said, DICT[lang].qNoMaterials);
    assert.ok(said.length > 60 && !/%s/.test(said));
  }
  assert.notEqual(DICT.es.qNoMaterials, DICT.en.qNoMaterials);
  assert.notEqual(DICT.fr.qNoMaterials, DICT.en.qNoMaterials);
  assert.ok(note(job(), [run({ points_encoded: "", manual_linear_feet: 100 })], []), "typed footage counts");
  assert.ok(note(job(), [run()], [{ quantity: 10, unit_price: 0 }]), "lines at $0 are not priced");
});

test("a job with materials is not nagged, whichever price carries them", () => {
  assert.equal(note(job(), [run()], PRICED), "");
  assert.equal(note(job(), [run()], [{ quantity: 2, unit_price: 0, supplier_unit_price: 40 }]), "", "a supplier's price counts");
});

test("nor is one with nothing to build, or whose zero has another reason", () => {
  assert.equal(note(job(), [], []), "", "a new job");
  assert.equal(note(job(), [run({ points_encoded: "" })], []), "", "a run with nothing on it");
  assert.equal(note(job(), [run({ is_teardown: true })], []), "", "the old fence needs none");
  assert.equal(note(job(), [run({ deleted_at: "2026-12-01" })], []), "");
  assert.equal(note(job(), [run({ job_sync_id: "J2" })], []), "", "another job's fence");
  assert.equal(note(job({ survey_storage_path: "p.jpg" }), [run()], []), "", "an uncalibrated photo has its own block");
  assert.ok(note(job({ survey_storage_path: "p.jpg", calibration_pixels_per_foot: 12 }), [run()], []), "control: calibrated");
});

test("nor once the customer has agreed, the job is cancelled, or the reader may not see prices", () => {
  const AT = "2026-12-01T12:00:00Z";
  for (const k of ["quote_approved_at", "signed_at", "cancelled_at"]) assert.equal(note(job({ [k]: AT }), [run()], []), "", k);
  assert.equal(note(job(), [run()], [], { money: false }), "", "their lines were never sent to this page");
});

async function wizardNote({ j = job(), li = [], runs = [run()], fail = null, money = true, meanwhile = () => {} } = {}) {
  const box = { style: { display: "none" }, textContent: "" };
  const wiz = { job: j };
  const asked = [];
  const db = { from: (t) => {
    const q = { select: () => q, is: () => q, eq: (k, v) => { asked.push([t, k, v]); return q; } };
    return Object.assign(q, { table: t });
  } };
  await load(["decodeRunGates", "fenceWithNoMaterials", "wizNoteNoMaterials"], {
    wiz, db, unverifiedPricesOn: () => [], decodeRunPoints, canSeeMoney: () => money, tr: (k) => DICT.en[k] ?? k,
    $: (id) => (id === "wz_q_nomaterials" ? box : null),
    pagedRows: async (build) => {
      const t = build().table;
      meanwhile(wiz);
      return t === fail ? { data: null, error: { message: "x" } } : { data: t === "fence_runs" ? runs : li, error: null };
    },
  }).wizNoteNoMaterials();
  return { said: box.style.display === "block" ? box.textContent : "", asked };
}

test("the new client wizard says it too, from the database's lines, and claims nothing it could not read", async () => {
  const bare = await wizardNote();
  assert.equal(bare.said, DICT.en.qNoMaterials);
  assert.deepEqual(bare.asked, [["estimate_line_items", "job_sync_id", "J1"], ["fence_runs", "job_sync_id", "J1"]]);
  assert.equal((await wizardNote({ li: PRICED })).said, "");
  assert.equal((await wizardNote({ fail: "estimate_line_items" })).said, "", "a failed read is not 'no materials'");
  assert.equal((await wizardNote({ fail: "fence_runs" })).said, "");
  assert.equal((await wizardNote({ money: false })).said, "");
  assert.equal((await wizardNote({ j: job({ signed_at: "2026-12-01" }) })).said, "");
  assert.equal((await wizardNote({ meanwhile: (w) => { w.job = job({ sync_id: "J2" }); } })).said, "", "another client was opened meanwhile");
  // (Since a728 the schedule is drawn above Send on the same screen.)
  assert.match(grab("wizRenderStep"), /case 7: body\.innerHTML = wizStepScheduleHtml\(\) \+ wizStepSendHtml\(\); wizWireSend\(\); wizNoteNoMaterials\(\); break;/);
  assert.match(grab("wizStepSendHtml"), /id="wz_q_nomaterials"/);
});

test("it is painted with the job's loaded lines, beside the quote link, and blocks nothing", () => {
  assert.match(grab("paintJobLedger"), /const li=items\.filter\(i=>i\.job_sync_id===sid\);[\s\S]*paintNoMaterials\(li\);/);
  assert.equal((src.match(/id="q_nomaterials"/g) || []).length, 1);
  const at = src.indexOf('id="q_nomaterials"');
  assert.ok(at > src.indexOf('id="q_link"') && at < src.indexOf('id="q_provisional"'));
  assert.doesNotMatch(grab("paintNoMaterials"), /disabled/);
});
