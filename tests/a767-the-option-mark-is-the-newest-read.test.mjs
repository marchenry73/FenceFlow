// a767: two things the review of a759 (the jobs list's "Option: Better" mark)
// found. a759 went in with an auto-checkpoint and had not been read by anybody.
//
//  1. The marks are read at page load and again after an option is renamed.
//     The two reads can overlap, and whichever answered LAST painted: a slow
//     older read put the old name back until the next load.
//  2. The mark of an option nobody has chosen yet ("Option: Better") has no
//     tone class, and nothing styled .jc-option: it drew as loose bold words.
//
// The glue is lifted out of dashboard.html and run on stubs. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { optionMarks, optionMarkWords } from "../website/js/lib/job-options.mjs";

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
const row = (id, group, label) => ({ id, option_group: group, option_label: label, status: "QUOTED" });

function glue(read) {
  const words = { jobOptionNamed: "Option: %s", jobOptionOneOf: "One of %s options" };
  const make = new Function("readOptionGroups", "optionMarks", "optionMarkWords", "tr", "esc", "pagedRows", "db", "console",
    "let jobOptionMarks = new Map();\n" + "async " + grab("loadJobOptionMarks") + "\n" + grab("jobOptionPill") +
    "\nreturn { load: loadJobOptionMarks, pill: jobOptionPill };");
  return make(read, optionMarks, optionMarkWords, (k, a) => (words[k] ?? k).replace("%s", a), (s) => String(s), null, null, { warn() {} });
}

test("an older read that answers last does not put the old name back", async () => {
  const waiting = [];
  const g = glue(() => new Promise((answer) => waiting.push(answer)));
  const atLoad = g.load();          // the page load's read, slow
  const afterRename = g.load();     // the read after "Better" was renamed "Premium"
  waiting[1]({ rows: [row(1, "g", "Premium"), row(2, "g", "Good")] });
  await afterRename;
  assert.match(g.pill({ id: 1 }), />Option: Premium</);
  waiting[0]({ rows: [row(1, "g", "Better"), row(2, "g", "Good")] });
  await atLoad;
  assert.match(g.pill({ id: 1 }), />Option: Premium</, "the page load's slow read painted over the newer one");
});

test("an older read that FAILS last, or a newer one that fails, changes nothing it should not", async () => {
  const waiting = [];
  const g = glue(() => new Promise((answer) => waiting.push(answer)));
  const first = g.load(), second = g.load();
  waiting[1]({ rows: [row(1, "g", "Premium"), row(2, "g", "Good")] });
  waiting[0]({ error: { message: "timeout" } });
  await Promise.all([first, second]);
  assert.match(g.pill({ id: 1 }), />Option: Premium</);
  const third = g.load();
  waiting[2]({ error: { message: "timeout" } });
  await third;
  assert.match(g.pill({ id: 1 }), />Option: Premium</, "a failed read keeps the last marks (a759)");
  // and one read on its own still paints
  const fourth = g.load();
  waiting[3]({ rows: [row(1, "g", "Best"), row(2, "g", "Good")] });
  await fourth;
  assert.match(g.pill({ id: 1 }), />Option: Best</);
});

test("the mark with no tone has an outline from a theme token, and a chosen / not chosen mark keeps its own", () => {
  const rule = DASH.match(/\n\s*\.pill\.jc-option\{([^}]*)\}/);
  assert.ok(rule, "nothing styles .pill.jc-option: 'Option: Better' draws as loose bold words");
  assert.equal(rule[1].trim(), "border-color:var(--line)", "a token, so it holds in dark mode; no colour of its own");
  // Same weight of selector as .pill.ok / .pill.na, so it has to come first to lose to them.
  const at = DASH.indexOf(".pill.jc-option{");
  assert.ok(at < DASH.indexOf("\n  .pill.ok{") && at < DASH.indexOf("\n  .pill.na{"));
  assert.ok(at > DASH.indexOf("\n  .pill{display:inline-block"), "after the base .pill, whose border is transparent");
  // The untoned pill really is emitted without a tone.
  const g = glue(async () => ({ rows: [row(1, "g", "Better"), row(2, "g", "Good")] }));
  return g.load().then(() => assert.equal(g.pill({ id: 1 }), '<span class="pill jc-option">Option: Better</span>'));
});
