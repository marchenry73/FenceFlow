/* A TEARDOWN RUN IS NOT BUILT FENCE, so it does not pay a per-foot crew.
 *
 * The office's per-foot pay measured a job's footage with jobBuiltFeet(),
 * which filtered deleted runs and nothing else. `is_teardown` marks the OLD
 * fence coming out: the pricing engine takes it out of linearFeet and charges
 * it as teardown instead, and every other footage tally in the office already
 * filters it -- the installed-feet figure, the fence-type breakdown, the
 * per-job feet column. Per-foot pay did not.
 *
 * So on a replacement job, 200 ft of old fence out and 200 ft of new fence in
 * -- the commonest teardown job there is -- the office measured 400 ft and
 * paid $3,200 where the phone paid $1,600, for 200 ft of fence. CrewPay.kt
 * has filtered teardown runs since the same bug bit on the phone once; its
 * comment there says it "doubled their pay on the commonest teardown job
 * there is".
 *
 * These run the office's REAL exported functions. Both directions are pinned:
 * a teardown run must not add footage, and an ordinary run must still add it
 * -- a jobBuiltFeet() that returned 0 for everything would satisfy half of
 * this file and pay nobody anything.
 *
 * Reported by the Android session's money audit of 7 Dec 2026, which lifted
 * this same exported function and got the same $3,200.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/* The library under test is website/js/lib/pay.mjs unless A249_PAY names
   another file, which is how the red runs are done: these same checks pointed
   at a scratch copy with the teardown filter taken out, to prove each one can
   actually fail. Both the behaviour and the source checks below read THIS
   path, so a broken copy fails the whole file rather than half of it. */
const PAY = process.env.A249_PAY || "website/js/lib/pay.mjs";
const {
  jobBuiltFeet, runBuiltFeet, perFootCredits, perFootPayForJob,
} = await import(pathToFileURL(resolve(PAY)).href);

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); console.log("  ok    " + name); pass++; }
  catch (e) { console.log("  FAIL  " + name + "\n        " + e.message); fail++; }
};
const near = (name, got, want) => t(name, () =>
  assert.ok(Math.abs(got - want) < 1e-9, "got " + got + ", wanted " + want));

// A replacement job: the old fence out, a new one the same length in.
const JOB = {
  sync_id: "j1", status: "COMPLETED", calibration_pixels_per_foot: 20,
  assigned_employee_sync_id: "e1", updated_at: "2026-12-01T00:00:00Z",
};
const install  = { job_sync_id: "j1", manual_linear_feet: 200, is_teardown: false };
const teardown = { job_sync_id: "j1", manual_linear_feet: 200, is_teardown: true  };
const gone     = { job_sync_id: "j1", manual_linear_feet: 200, is_teardown: false,
                   deleted_at: "2026-11-30T00:00:00Z" };
const LUIS = { sync_id: "e1", name: "Luis", pay_type: "PER_FOOT",
               per_foot_rate: 8, hourly_rate: 0 };

console.log("1. the footage a job is paid on");
near("an install run counts",                     jobBuiltFeet(JOB, [install]), 200);
near("a teardown run does not",                   jobBuiltFeet(JOB, [teardown]), 0);
near("the replacement job is 200 ft, not 400",    jobBuiltFeet(JOB, [install, teardown]), 200);
near("a deleted run still does not count",        jobBuiltFeet(JOB, [install, gone]), 200);
near("two real installs do add up",               jobBuiltFeet(JOB, [install, { ...install, job_sync_id: "j1" }]), 400);
near("another job's runs are still ignored",      jobBuiltFeet(JOB, [install, { ...teardown, job_sync_id: "j2", is_teardown: false }]), 200);
// A drawn teardown run, not just a typed one: the exclusion must sit above
// the measurement, not inside the manual-length branch.
const drawnTeardown = { job_sync_id: "j1", is_teardown: true,
  points_encoded: "0:0,4000:0" };                        // 4000 px / 20 = 200 ft
near("a DRAWN teardown run measures 200 ft on its own",
     runBuiltFeet(drawnTeardown, 20), 200);
near("...and still adds nothing to the job",      jobBuiltFeet(JOB, [install, drawnTeardown]), 200);

console.log("2. what the crew member is paid");
const payOf = runs => {
  const c = perFootCredits([JOB], [], [LUIS], runs);
  assert.equal(c.length, 1, "expected exactly one credit, got " + c.length);
  return c[0].pay;
};
near("install only: 200 ft x $8",                 payOf([install]), 1600);
near("install + teardown: still $1,600",          payOf([install, teardown]), 1600);
t("not the old $3,200", () => assert.notEqual(payOf([install, teardown]), 3200));
t("the office and the phone agree to the cent", () =>
  assert.equal(payOf([install, teardown]).toFixed(2), (200 * 8).toFixed(2)));
near("a teardown-only job pays nothing, because nothing was built",
     payOf([teardown]), 0);
// The share is split before the rate is applied, so two per-foot workers on
// the replacement job get half of 200 ft each and not half of 400.
near("two per-foot workers split 200 ft, not 400",
     perFootPayForJob(jobBuiltFeet(JOB, [install, teardown]), 2, 8, true), 800);

console.log("3. the rule is in the code, not only in this file");
// Comments stripped first: a check that can be satisfied by a sentence in a
// comment is a check on my own prose.
const paySrc = readFileSync(PAY, "utf8");
const bare = paySrc.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const body = (() => {
  const at = bare.indexOf("export function jobBuiltFeet(");
  assert.ok(at >= 0, "jobBuiltFeet is not exported from pay.mjs any more");
  const open = bare.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < bare.length; i++) {
    if (bare[i] === "{") depth++;
    else if (bare[i] === "}") { depth--; if (!depth) return bare.slice(open, i + 1); }
  }
  throw new Error("unbalanced braces in jobBuiltFeet");
})();
t("jobBuiltFeet's own body excludes teardown runs", () =>
  assert.match(body, /!\s*r\.is_teardown/));
t("...and still excludes deleted ones", () =>
  assert.match(body, /!\s*r\.deleted_at/));
// The phone half of the same rule. If this ever goes red, the two halves have
// drifted and one of them is paying twice -- which is the whole incident.
const kt = readFileSync(
  "app/src/main/java/com/fenceestimator/app/estimate/CrewPay.kt", "utf8");
t("CrewPay.kt still filters teardown runs out of its own footage", () =>
  assert.match(kt, /filterNot\s*\{\s*it\.isTeardown\s*\}/));

console.log("4. CANARY -- this file can fail");
// Not a claim about the page: a deliberate wrong implementation, run, to show
// the assertions above would have caught the bug they were written for. The
// pre-fix behaviour was exactly "filter deleted_at only".
const brokenJobBuiltFeet = (job, allRuns) => {
  const px = Number(job.calibration_pixels_per_foot) || 20;
  return (allRuns || []).filter(r => r.job_sync_id === job.sync_id && !r.deleted_at)
    .reduce((s, r) => s + runBuiltFeet(r, px), 0);
};
t("CANARY: the pre-fix measurement doubles the replacement job", () =>
  assert.equal(brokenJobBuiltFeet(JOB, [install, teardown]), 400));
t("CANARY: and pays $3,200 for 200 ft of fence", () =>
  assert.equal(perFootPayForJob(brokenJobBuiltFeet(JOB, [install, teardown]), 1, 8, true), 3200));
t("CANARY: the fixed one does not", () =>
  assert.notEqual(jobBuiltFeet(JOB, [install, teardown]),
                  brokenJobBuiltFeet(JOB, [install, teardown])));

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
