// A calendar left open shows old days. Dragging a job there wrote over the day
// somebody else had set meanwhile, and said nothing. Runs the real drop handler.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const cut = (from, to) => { const i = html.indexOf(from); assert.ok(i > 0, from); return html.slice(i, html.indexOf(to, i) + to.length); };
const FNS = cut("async function rescheduleJobToDate(", "\n}\n") + cut("async function dateChangedMeanwhile(", "\n}\n");
const DROP = cut("dayEl.addEventListener('drop',", "\n    });").replace("dayEl.addEventListener('drop',", "const drop = (").replace(/\);$/, ");");

const OLD = "2026-12-14T13:00:00+00:00", THEIRS = "2026-12-21T13:00:00+00:00";

/** Drops job J on 16 December; `stored` is the day the database holds. */
async function drag({ shown = OLD, stored = OLD, read = "ok", fns = FNS, drop = DROP } = {}) {
  const row = { id: "J", scheduled_date: stored }, job = { id: "J", customer_name: "Ann", scheduled_date: shown }, said = [];
  let painted = 0;
  const env = {
    jobs: [job], canEdit: () => true, d: (v) => new Date(v), dateLocale: () => "en-US", console: { error() {} },
    tr: (...a) => a.join("|"), msg: (_id, text, kind) => { if (text) said.push([text, kind]); }, plainError: (s) => s,
    renderCal: () => { painted++; }, dayEl: { dataset: { date: "2026-12-16" }, classList: { remove() {} } },
    db: { from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => { if (read === "thrown") throw new Error("offline"); return read === "error" ? { data: null, error: { message: "busy" } } : { data: { ...row }, error: null }; } }) }),
      update: (patch) => ({ eq: () => ({ select: async () => { Object.assign(row, patch); return { data: [{ id: "J" }], error: null }; } }) }),
    }) },
  };
  const handler = new Function(...Object.keys(env), fns + drop + "\nreturn drop;")(...Object.values(env));
  await handler({ preventDefault() {}, dataTransfer: { getData: () => "J" } });
  return { row, job, said, painted };
}
const day = (v) => new Date(v).getDate();

test("somebody else moved it meanwhile: theirs stays, is shown, and is said", async () => {
  const r = await drag({ stored: THEIRS });
  assert.equal(r.row.scheduled_date, THEIRS);
  assert.equal(r.job.scheduled_date, THEIRS);
  assert.equal(r.painted, 1);
  assert.equal(r.said.length, 1);
  assert.match(r.said[0][0], /^calMoveClash\|Ann\|Dec 21, 2026$/);
  assert.equal(r.said[0][1], "err");
});

test("the day taken off, or set on a job that had none, counts too", async () => {
  const off = await drag({ stored: null });
  assert.equal(off.row.scheduled_date, null);
  assert.match(off.said[0][0], /jobClashEmpty$/);
  assert.equal((await drag({ shown: null, stored: THEIRS })).row.scheduled_date, THEIRS);
});

test("nothing changed: the drag is saved, also when the same moment is written another way", async () => {
  for (const stored of [OLD, "2026-12-14T08:00:00-05:00"]) {
    const r = await drag({ stored });
    assert.equal(day(r.row.scheduled_date), 16);
    assert.deepEqual(r.said, []);
  }
  assert.equal(day((await drag({ shown: null, stored: null })).row.scheduled_date), 16);
});

test("a failed look does not stop the move", async () => {
  for (const read of ["error", "thrown"]) assert.equal(day((await drag({ read })).row.scheduled_date), 16, read);
});

test("CANARY: without the look, their day is lost", async () => {
  const r = await drag({ stored: THEIRS, drop: DROP.replace("await dateChangedMeanwhile(job)", "null") });
  assert.equal(day(r.row.scheduled_date), 16);
});

test("the sentence is there in three languages, with both blanks", () => {
  const seen = [en, es, fr].map((m) => JSON.stringify(m).match(/"calMoveClash":"([^"]*)"/)?.[1]);
  for (const s of seen) assert.equal((s || "").match(/%s/g)?.length, 2, s);
  assert.equal(new Set(seen).size, 3);
});
