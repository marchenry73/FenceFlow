// The Jobs list could not answer "Ben's jobs" or "what was booked in March"
// (office idea 11, left open by a684): no filter by person and none by date.
// Now a Crew picker and a booked from/to pair sit beside the chips; they stack
// with the chips and the search, Clear empties them, and ticking all then
// exporting takes exactly what is shown.
process.env.TZ = "America/New_York";
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, src, grab, loadTL } from "./a27-pricelist-lib.mjs";

const CREW = [
  { sync_id: "e1", name: "Ana" }, { sync_id: "e2", name: "Ben" },
  { sync_id: "gone", name: "Cal", is_active: false }, { sync_id: "blank", name: "  " },
];
const ASSIGN = [
  { job_sync_id: "extra", employee_sync_id: "e2", kind: "CREW" },
  { job_sync_id: "ended", employee_sync_id: "e2", kind: "CREW", ended_at: "2026-03-02T12:00:00Z" },
  { job_sync_id: "seen", employee_sync_id: "e2", kind: "ACCESS" },
];
// Local 08:00 on a day, as the office saves a booked day.
const on = (y, m, d, h = 8) => new Date(y, m - 1, d, h).toISOString();
const job = (id, extra = {}) => ({ id, sync_id: id, status: "ACCEPTED", customer_name: id, ...extra });
const JOBS = [
  job("lead", { assigned_employee_sync_id: "e2", scheduled_date: on(2026, 3, 1) }),
  job("extra", { assigned_employee_sync_id: "e1", scheduled_date: on(2026, 3, 31) }),
  job("ended", { scheduled_date: on(2026, 3, 15) }),
  job("seen", { scheduled_date: on(2026, 3, 15) }),
  job("old", { assigned_employee_sync_id: "gone", scheduled_date: on(2025, 11, 3) }),
  // 11pm on 31 March in New York is 1 April in UTC: still a March job here.
  job("late", { scheduled_date: on(2026, 3, 31, 23) }),
  job("april", { scheduled_date: on(2026, 4, 1) }),
  job("feb", { scheduled_date: on(2026, 2, 28, 23) }),
  job("no date", { assigned_employee_sync_id: "e2" }),
];

function page(view = {}, { employees = CREW } = {}) {
  const box = { innerHTML: "", value: "", dataset: {} };
  const jobView = { q: "", status: "ALL", view: "ALL", who: "", from: "", to: "", ...view };
  const P = load(["jobsMatching", "jobMatchesView", "jobHasText", "jobWhoWhen", "jobOnPerson", "jobInDates",
    "openAssignmentsFor", "localDayInput", "renderJobWhoPicker"], {
    jobs: JOBS, jobView, jobAssignments: ASSIGN, employees, d: (s) => (s ? new Date(s) : null),
    tr: (k) => k, esc: String, $: () => box, jobOptionMarks: new Map(),
  });
  return { P, box, jobView, ids: () => P.jobsMatching().map((j) => j.id) };
}

test("a person finds the jobs they lead and the ones they are extra crew on, not ended or access-only rows", () => {
  assert.deepEqual(page({ who: "e2" }).ids(), ["lead", "extra", "no date"]);
  assert.deepEqual(page({ who: "e1" }).ids(), ["extra"]);
});

test("somebody who has left still finds their old jobs", () => {
  assert.deepEqual(page({ who: "gone" }).ids(), ["old"]);
});

test("a date range is the booked day in the office's time zone, both ends included", () => {
  assert.deepEqual(page({ from: "2026-03-01", to: "2026-03-31" }).ids(), ["lead", "extra", "ended", "seen", "late"]);
});

test("one end alone works, and a job with no date is outside any range", () => {
  assert.deepEqual(page({ from: "2026-03-31" }).ids(), ["extra", "late", "april"]);
  assert.deepEqual(page({ to: "2026-02-28" }).ids(), ["old", "feb"]);
  assert.ok(!page({ from: "2000-01-01" }).ids().includes("no date"));
});

test("a range typed back to front is read the right way round", () => {
  assert.deepEqual(page({ from: "2026-03-31", to: "2026-03-01" }).ids(), page({ from: "2026-03-01", to: "2026-03-31" }).ids());
});

test("person and dates stack with each other and with the status chips", () => {
  assert.deepEqual(page({ who: "e2", from: "2026-03-10", to: "2026-03-31" }).ids(), ["extra"]);
  assert.deepEqual(page({ who: "e2", status: "DRAFT" }).ids(), []);
});

test("with neither set, nothing is filtered (and an older jobView without the fields still works)", () => {
  assert.equal(page().ids().length, JOBS.length);
  const P = load(["jobsMatching", "jobMatchesView", "jobHasText"], { jobs: JOBS, jobView: { q: "", status: "ALL", view: "ALL" } });
  assert.equal(P.jobsMatching().length, JOBS.length);
});

test("the picker lists named people, those still here first, marks who left, and drops a pick that is gone", () => {
  const { P, box, jobView } = page({ who: "e2" });
  P.renderJobWhoPicker();
  const values = [...box.innerHTML.matchAll(/value="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(values, ["", "e1", "e2", "gone"]);
  assert.match(box.innerHTML, />Cal \(jobFilterWhoLeft\)</);
  assert.equal(box.value, "e2");
  const lost = page({ who: "e2" }, { employees: CREW.filter((e) => e.sync_id !== "e2") });
  lost.P.renderJobWhoPicker();
  assert.equal(lost.jobView.who, "");
  assert.equal(lost.box.value, "");
  // An empty list (a reload under way, a failed read) keeps the pick.
  const empty = page({ who: "e2" }, { employees: [] });
  empty.P.renderJobWhoPicker();
  assert.equal(empty.jobView.who, "e2");
});

test("the picker is not rebuilt when nothing in it changed, so an open list stays open", () => {
  const { P, box } = page();
  P.renderJobWhoPicker();
  let writes = 0;
  const kept = box.innerHTML;
  Object.defineProperty(box, "innerHTML", { get: () => kept, set: () => { writes++; } });
  P.renderJobWhoPicker();
  assert.equal(writes, 0);
});

test("the page wires it: controls, the count says it is filtered, Clear empties it, export takes the ticked rows", () => {
  for (const id of ["jobWho", "jobFrom", "jobTo"]) assert.match(src, new RegExp(`id="${id}"`));
  assert.match(src, /<input type="date" id="jobFrom">/);
  const render = grab("renderJobs");
  assert.match(render, /renderJobWhoPicker\(\);/);
  assert.match(render, /\|\| !!\(jobView\.who \|\| jobView\.from \|\| jobView\.to\)/);
  assert.match(src, /\$\('jobsClear'\)\.addEventListener\('click', \(\)=>\{[\s\S]{0,200}jobView\.who=''; jobView\.from=''; jobView\.to=''; \$\('jobFrom'\)\.value=''; \$\('jobTo'\)\.value='';/);
  for (const [id, key] of [["jobWho", "who"], ["jobFrom", "from"], ["jobTo", "to"]])
    assert.match(src, new RegExp(`\\$\\('${id}'\\)\\.addEventListener\\('change', e=>\\{ jobView\\.${key} = e\\.target\\.value; renderJobs\\(\\); \\}\\);`));
  // Every box keeps a 44px tap height.
  assert.match(src, /\.jt-more select,\.jt-more input\[type=date\]\{[^}]*min-height:44px/);
});

test("the new words are there in three languages", () => {
  const TL = loadTL();
  for (const lang of ["en", "es", "fr"])
    for (const key of ["jobFilterWho", "jobFilterWhoAny", "jobFilterWhoLeft", "jobFilterFrom", "jobFilterTo"])
      assert.ok(TL[lang][key], lang + " " + key);
});
