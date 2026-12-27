// The office's jobs list marks a job that is one option of a Good / Better /
// Best quote (Ideas 2026-12-26; A4's written "Open: the jobs list does not
// mark grouped jobs").
//
// A pill beside the status: "Option: Better" (or "One of 3 options" with no
// name), "Chosen option: Better" once that one is approved or signed, and
// "Not chosen: Good" on the others of a group where one was chosen. Read
// apart from the jobs list (its own request, never in JOB_COLUMNS), display
// only: a failed read or a database without r123 shows no marks and keeps
// the list working.
//
// js/lib/job-options.mjs runs against a fake database; the row's glue is
// read from dashboard.html. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { optionMarks, optionMarkWords, optionAgreed, readOptionGroups, OPTION_GROUP_COLUMNS } from "../website/js/lib/job-options.mjs";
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
    else if (DASH[j] === "}" && --depth === 0) return DASH.slice(start, j + 1);
  }
  throw new Error("unbalanced: " + name);
};

const row = (id, group, extra = {}) => ({ id, option_group: group, option_label: "", status: "QUOTED", ...extra });

test("only a group that still has two or more jobs is marked", () => {
  const marks = optionMarks([
    row(1, "g1", { option_label: "Good" }), row(2, "g1", { option_label: "  Better  " }), row(3, "g1"),
    row(4, "g2"),                                       // alone: its copy was deleted
    row(5, "g3"), row(6, "g3", { cancelled_at: "2026-12-20T10:00:00Z" }),  // the other is cancelled
    row(7, null),
  ]);
  assert.deepEqual([...marks.keys()].sort(), ["1", "2", "3"]);
  assert.deepEqual(marks.get("1"), { label: "Good", size: 3, chosen: false, otherChosen: false });
  assert.equal(marks.get("2").label, "Better", "the label as stored, trimmed");
  assert.equal(marks.get("3").label, "");
  assert.equal(optionMarks(null).size, 0);
  assert.equal(optionMarks([null, {}]).size, 0);
});

test("the chosen one and the others are told apart, by quote-view's rule", () => {
  const marks = optionMarks([
    row(1, "g", { option_label: "Good" }),
    row(2, "g", { option_label: "Better", quote_approved_at: "2026-12-21T10:00:00Z" }),
    row(3, "g"),
  ]);
  assert.equal(marks.get("2").chosen, true);
  assert.equal(marks.get("2").otherChosen, false);
  assert.equal(marks.get("1").otherChosen, true);
  assert.equal(marks.get("3").otherChosen, true);

  assert.equal(optionAgreed({ signed_at: "x" }), true, "signed in person");
  assert.equal(optionAgreed({ reapproval_required_at: "x" }), true, "an approval waiting for a new yes");
  assert.equal(optionAgreed({ quote_approved_at: "x", status: "DECLINED" }), false, "declined since");
  assert.equal(optionAgreed({}), false);
  assert.equal(optionAgreed(null), false);

  const declined = optionMarks([row(1, "g", { quote_approved_at: "x", status: "DECLINED" }), row(2, "g")]);
  assert.equal(declined.get("2").otherChosen, false, "a declined yes is nobody's choice");
});

test("the words: named or counted, open, chosen or not chosen", () => {
  assert.equal(optionMarkWords(undefined), null);
  assert.deepEqual(optionMarkWords({ label: "Better", size: 3, chosen: false, otherChosen: false }),
    { key: "jobOptionNamed", arg: "Better", tone: "" });
  assert.deepEqual(optionMarkWords({ label: "", size: 3, chosen: false, otherChosen: false }),
    { key: "jobOptionOf", arg: "3", tone: "" });
  assert.deepEqual(optionMarkWords({ label: "Best", size: 2, chosen: true, otherChosen: false }),
    { key: "jobOptionChosenNamed", arg: "Best", tone: "ok" });
  assert.deepEqual(optionMarkWords({ label: "", size: 2, chosen: true, otherChosen: false }),
    { key: "jobOptionChosenOf", arg: "2", tone: "ok" });
  assert.deepEqual(optionMarkWords({ label: "Good", size: 2, chosen: false, otherChosen: true }),
    { key: "jobOptionOtherNamed", arg: "Good", tone: "na" });
  assert.deepEqual(optionMarkWords({ label: "", size: 2, chosen: false, otherChosen: true }),
    { key: "jobOptionOtherOf", arg: "2", tone: "na" });
});

test("every key is in en, es and fr, with its one %s, and es / fr are translated", () => {
  const keys = ["jobOptionNamed", "jobOptionOf", "jobOptionChosenNamed", "jobOptionChosenOf", "jobOptionOtherNamed", "jobOptionOtherOf"];
  for (const k of keys) {
    for (const [name, dict] of [["en", en], ["es", es], ["fr", fr]]) {
      const s = dict[k] ?? dict.dashboard?.[k] ?? Object.values(dict).find((v) => v && typeof v === "object" && k in v)?.[k];
      assert.equal(typeof s, "string", name + " " + k);
      assert.equal(s.split("%s").length, 2, name + " " + k + " has one %s");
      if (name !== "en") {
        const e = en[k] ?? Object.values(en).find((v) => v && typeof v === "object" && k in v)?.[k];
        assert.notEqual(s, e, name + " " + k + " is translated");
      }
    }
  }
});

/** jobs rows; `refuse` gives the error the read answers. */
function fakeDb(rows, refuse) {
  const seen = [];
  class Q {
    constructor() { this.f = []; }
    select(cols) { this.cols = cols; return this; }
    not(k, op, v) { seen.push(["not", k, op, v]); this.f.push((r) => r[k] != null); return this; }
    is(k, v) { seen.push(["is", k, v]); this.f.push((r) => r[k] == null); return this; }
    then(a, b) {
      return Promise.resolve(refuse ? { data: null, error: refuse } : { data: rows.filter((r) => this.f.every((f) => f(r))), error: null }).then(a, b);
    }
  }
  return { from: (t) => { seen.push(["from", t]); return new Q(); }, seen };
}
const paged = async (build) => await build();

test("the read asks only for grouped, not deleted jobs, and a refusal is never a throw", async () => {
  const db = fakeDb([row(1, "g"), row(2, null), row(3, "g", { deleted_at: "x" })]);
  const got = await readOptionGroups(paged, db);
  assert.deepEqual(got.rows.map((r) => r.id), [1]);
  assert.deepEqual(db.seen, [["from", "jobs"], ["not", "option_group", "is", null], ["is", "deleted_at", null]]);
  assert.match(OPTION_GROUP_COLUMNS, /option_group/);

  assert.deepEqual(await readOptionGroups(paged, fakeDb([], { code: "42703", message: "column jobs.option_group does not exist" })),
    { rows: [] }, "before r123: no marks, no error");
  const failed = await readOptionGroups(paged, fakeDb([], { message: "timeout" }));
  assert.equal(failed.error.message, "timeout");
  const thrown = await readOptionGroups(async () => { throw new Error("offline"); }, null);
  assert.equal(thrown.error.message, "offline");
});

test("the jobs list draws the pill beside the status, from its own read, never from JOB_COLUMNS", () => {
  const cols = DASH.slice(DASH.indexOf("const JOB_COLUMNS = ["), DASH.indexOf("];", DASH.indexOf("const JOB_COLUMNS = [")));
  assert.doesNotMatch(cols, /option_/, "the list must not fail before r123");

  const render = grab("renderJobs");
  const status = render.slice(render.indexOf('class="jc-status"'), render.indexOf('class="jc-stage"'));
  assert.match(status, /\$\{jobOptionPill\(j\)\}/);

  const loadAll = grab("loadAll");
  assert.match(loadAll, /const optionMarksLoad = loadJobOptionMarks\(\);/);
  assert.match(loadAll, /await optionMarksLoad;/);
  assert.ok(loadAll.indexOf("await optionMarksLoad;") < loadAll.indexOf("allJobsLoaded = took('lwJobs'"),
    "read before the first paint of the list");

  // The pill's glue, run on stubs.
  const pillSrc = grab("jobOptionPill");
  const loadSrc = grab("loadJobOptionMarks");
  const make = new Function("readOptionGroups", "optionMarks", "optionMarkWords", "tr", "esc", "pagedRows", "db", "console",
    "let jobOptionMarks = new Map();\n" + "async " + loadSrc + "\n" + pillSrc + "\nreturn { load: loadJobOptionMarks, pill: jobOptionPill };");
  let answer = { rows: [row(1, "g", { option_label: "<b>Best</b>", signed_at: "x" }), row(2, "g")] };
  const words = { jobOptionChosenNamed: "Chosen option: %s", jobOptionOtherOf: "Not chosen, of %s options" };
  const tr = (k, a) => words[k].replace("%s", a);
  const esc = (s) => String(s).replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const glue = make(async () => answer, optionMarks, optionMarkWords, tr, esc, null, null, { warn() {} });
  return (async () => {
    assert.equal(glue.pill({ id: 1 }), "", "nothing before the read");
    await glue.load();
    assert.equal(glue.pill({ id: 1 }), '<span class="pill jc-option ok">Chosen option: &lt;b&gt;Best&lt;/b&gt;</span>');
    assert.equal(glue.pill({ id: 2 }), '<span class="pill jc-option na">Not chosen, of 2 options</span>');
    assert.equal(glue.pill({ id: 3 }), "");
    answer = { error: { message: "timeout" } };
    await glue.load();
    assert.match(glue.pill({ id: 1 }), /Chosen option/, "a failed read keeps the last marks");
  })();
});

test("a saved option name redraws the list's mark", () => {
  const save = grab("saveJobOptionLabel");
  assert.match(save, /loadJobOptionMarks\(\)\.then\(renderJobs\)/);
  assert.ok(save.indexOf("loadJobOptionMarks()") > save.indexOf("if (got.error)"), "only after a save that landed");
});
