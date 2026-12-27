// The office makes Good / Better / Best options (plan item A4, piece 2).
//
// "Offer another option" on a job sheet copies the job through the wizard,
// as "Copy this job" does, and the copy joins the job's group
// (jobs.option_group, r123 NOT APPLIED). An "Option name on the quote" box
// sets the label. Both stay hidden until the job's own read of the columns
// answers, so the office works exactly as before on a database without r123
// -- and the office's JOB_COLUMNS never names them.
//
// js/lib/job-options.mjs runs against a fake database; the sheet's glue is
// lifted from dashboard.html onto stub elements. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readJobOption, cleanOptionLabel, groupForNewOption, saveOptionLabel, OPTION_LABEL_MAX } from "../website/js/lib/job-options.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const DASH = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const grab = (name) => {
  const start = DASH.indexOf("function " + name + "(");
  assert.ok(start > 0, "not found: " + name);
  let depth = 0;
  for (let j = DASH.indexOf("{", start); j < DASH.length; j++) {
    if (DASH[j] === "{") depth++;
    else if (DASH[j] === "}" && --depth === 0) {
      const s = DASH.slice(start - 6, start) === "async " ? start - 6 : start;
      return DASH.slice(s, j + 1);
    }
  }
  throw new Error("unbalanced: " + name);
};

/** jobs rows, and whether the r123 columns exist. */
function fakeDb(rows, { live = true, writable = true } = {}) {
  const writes = [];
  class Q {
    constructor() { this.f = []; this.op = "select"; }
    select(cols) { if (this.op === "select") this.cols = cols; return this; }
    eq(k, v) { this.f.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.f.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    update(p) { this.op = "update"; this.p = p; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      const names = /option_/.test(this.cols ?? "") || Object.keys(this.p ?? {}).some((k) => /^option_/.test(k));
      if (!live && names) return { data: null, error: { message: "column jobs.option_group does not exist" } };
      const hit = rows.filter((r) => this.f.every((f) => f(r)));
      if (this.op === "update") {
        if (!writable) return { data: [], error: null };
        writes.push({ ...this.p });
        hit.forEach((r) => Object.assign(r, this.p));
        return { data: hit.map((r) => ({ id: r.id })), error: null };
      }
      return { data: this.one ? hit[0] ?? null : hit, error: null };
    }
  }
  return { from: () => new Q(), writes };
}

// ------------------------------------------------------------ the module --

test("the read says whether the columns exist, and where the job stands", async () => {
  assert.deepEqual(await readJobOption(fakeDb([{ id: 1, option_group: null, option_label: null }]), 1),
    { live: true, group: null, label: "" });
  assert.deepEqual(await readJobOption(fakeDb([{ id: 1, option_group: "g", option_label: "Good" }]), 1),
    { live: true, group: "g", label: "Good" });
  assert.deepEqual(await readJobOption(fakeDb([{ id: 1 }], { live: false }), 1), { live: false, group: null, label: "" });
  assert.deepEqual(await readJobOption({ from() { throw new Error("offline"); } }, 1), { live: false, group: null, label: "" });
});

test("a new option joins the job's group, or a new group written onto the job first, only while it has none", async () => {
  const grouped = fakeDb([{ id: 1, option_group: "g1" }]);
  assert.deepEqual(await groupForNewOption(grouped, 1, { live: true, group: "g1" }, () => "new"), { group: "g1" });
  assert.deepEqual(grouped.writes, [], "an existing group is not rewritten");

  const lone = fakeDb([{ id: 1, option_group: null }]);
  assert.deepEqual(await groupForNewOption(lone, 1, { live: true, group: null }, () => "g2"), { group: "g2" });
  assert.deepEqual(lone.writes, [{ option_group: "g2" }]);

  // Grouped by somebody else between the read and the press: theirs is used.
  const raced = fakeDb([{ id: 1, option_group: "theirs" }]);
  assert.deepEqual(await groupForNewOption(raced, 1, { live: true, group: null }, () => "mine"), { group: "theirs" });

  // A write that reached no row is not a group.
  const refused = fakeDb([{ id: 1, option_group: null }], { writable: false });
  assert.ok((await groupForNewOption(refused, 1, { live: true, group: null }, () => "x")).error);
  assert.ok((await groupForNewOption(fakeDb([{ id: 1 }], { live: false }), 1, { live: true, group: null }, () => "x")).error);
});

test("a label is one line of at most 40 characters, and a write that reached nothing is an error", async () => {
  assert.equal(OPTION_LABEL_MAX, 40);
  assert.equal(cleanOptionLabel("  6 ft\n vinyl  "), "6 ft vinyl");
  assert.equal(cleanOptionLabel("x".repeat(60)).length, 40);
  assert.equal(cleanOptionLabel(null), "");
  const db = fakeDb([{ id: 1, option_group: "g" }]);
  assert.deepEqual(await saveOptionLabel(db, 1, "  Better "), { label: "Better" });
  assert.deepEqual(db.writes, [{ option_label: "Better" }]);
  assert.ok((await saveOptionLabel(fakeDb([{ id: 1 }], { writable: false }), 1, "Good")).error);
  assert.ok((await saveOptionLabel(fakeDb([{ id: 2 }]), 1, "Good")).error, "no such row");
});

// -------------------------------------------------------------- the sheet --

function sheet({ live = true, group = null, label = "", edit = true } = {}) {
  const els = {};
  const $ = (id) => (els[id] ??= { style: { display: "x" }, value: "", textContent: "", className: "" });
  const opened = [];
  const job = { id: 7 };
  const db = fakeDb([{ id: 7, option_group: group, option_label: label }], { live });
  const api = new Function("$", "db", "openJobIn", "canEdit", "openWizard", "readJobOption", "groupForNewOption", "saveOptionLabel", `
    let openJob = openJobIn;
    const tr = (k, ...a) => [k, ...a].join('|'), plainError = (s) => s;
    const msg = (id, text, kind) => { $(id).textContent = text; $(id).className = 'msg ' + kind; };
    const leaveForCustomer = async () => true;
    const loadJobOptionMarks = async () => {}, renderJobs = () => {};   // the jobs list's mark (a759)
    ${grab("refreshJobOptions")}
    ${grab("offerAnotherOption")}
    ${grab("saveJobOptionLabel")}
    let jobOptionState = null;
    return { refreshJobOptions, offerAnotherOption, saveJobOptionLabel, close: () => { openJob = null; } };`)(
    $, db, job, () => edit, (id, opts) => opened.push(opts), readJobOption, groupForNewOption, saveOptionLabel);
  return { els, db, job, opened, ...api };
}

test("without r123, or for someone who does not edit jobs, the sheet shows neither the button nor the box", async () => {
  for (const s of [sheet({ live: false }), sheet({ edit: false })]) {
    await s.refreshJobOptions(s.job);
    assert.equal(s.els.j_option.style.display, "none");
    assert.equal(s.els.j_option_row.style.display, "none");
    await s.offerAnotherOption();
    assert.deepEqual(s.opened, [], "and the button does nothing");
  }
});

test("a job in no group: the button, no box; pressing it groups the job and opens the wizard on a copy in that group", async () => {
  const s = sheet();
  await s.refreshJobOptions(s.job);
  assert.equal(s.els.j_option.style.display, "");
  assert.equal(s.els.j_option_row.style.display, "none");
  await s.offerAnotherOption();
  const group = s.db.writes[0]?.option_group;
  assert.ok(group, "the job got a group");
  assert.deepEqual(s.opened, [{ copyOf: s.job, optionGroup: group }]);
  assert.equal(s.els.j_option_row.style.display, "", "and the name box shows");
});

test("a job in a group: the box holds its label, a change saves it, a failure says so", async () => {
  const s = sheet({ group: "g", label: "Good" });
  await s.refreshJobOptions(s.job);
  assert.equal(s.els.j_option_row.style.display, "");
  assert.equal(s.els.j_option_label.value, "Good");
  s.els.j_option_label.value = "  Better ";
  await s.saveJobOptionLabel();
  assert.equal(s.els.j_option_label.value, "Better");
  assert.match(s.els.optionMsg.textContent, /optionLabelSaved/);
  assert.deepEqual(s.db.writes, [{ option_label: "Better" }]);
});

test("an answer for a sheet since closed is dropped", async () => {
  const s = sheet({ group: "g" });
  const pending = s.refreshJobOptions(s.job);
  s.close();
  await pending;
  assert.equal(s.els.j_option.style.display, "none");
});

test("wired: imported, the sheet asks on open, the wizard writes the group on the copy only, words in three languages", () => {
  assert.match(DASH, /import \{ readJobOption, groupForNewOption, saveOptionLabel, OPTION_LABEL_MAX \} from '\.\/js\/lib\/job-options\.mjs';/);
  assert.match(grab("showJob"), /refreshJobOptions\(openJob\)/);
  assert.match(DASH, /\$\('j_option'\)\.addEventListener\('click', offerAnotherOption\)/);
  assert.match(DASH, /\$\('j_option_label'\)\.addEventListener\('change', saveJobOptionLabel\)/);
  assert.match(grab("openWizard"), /optionGroup: opts\.optionGroup \|\| null/);
  assert.match(DASH, /if\(wiz\.copyOf && wiz\.optionGroup\) patch\.option_group = wiz\.optionGroup;/);
  const cols = DASH.slice(DASH.indexOf("const JOB_COLUMNS = ["), DASH.indexOf("]", DASH.indexOf("const JOB_COLUMNS = [")));
  assert.doesNotMatch(cols, /option_/, "the jobs list never names the r123 columns");
  for (const k of ["optionOfferBtn", "optionLabelLabel", "optionLabelPh", "optionLabelNote", "optionOfferFailed", "optionLabelFailed", "optionLabelSaved"]) {
    for (const [lang, d] of [["en", en], ["es", es], ["fr", fr]]) assert.ok(d[k], `${lang}.${k}`);
  }
});
