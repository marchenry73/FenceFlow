// A Jobs list left open shows old days and old crew. Setting a date or a crew
// member on several jobs at once wrote over what somebody else had set
// meanwhile, and said nothing. Runs the real applyJobBatch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const at = html.indexOf("async function applyJobBatch(");
assert.ok(at > 0);
const FN = html.slice(at, html.indexOf("\n}\n", at) + 3);

const OLD = "2026-12-14T13:00:00+00:00", THEIRS = "2026-12-21T13:00:00+00:00", MINE = "2026-12-16T13:00:00.000Z";

/** Runs one batch. `shown` is what the list holds, `stored` what the database does. */
async function batch({ shown, stored, patch, yes = true, read = "ok", fn = FN }) {
  const db = stored.map((r) => ({ ...r })), asked = [], said = [];
  let loads = 0;
  const env = {
    jobs: shown, jobSel: new Set(shown.map((j) => String(j.id))), employees: [{ sync_id: "e1", name: "Bob" }],
    canEdit: () => true, jobsCountWords: (n) => n + " jobs", d: (v) => new Date(v), dateLocale: () => "en-US",
    tr: (...a) => a.join("|"), msg: (_id, text, kind) => said.push([text, kind]), loadAll: async () => { loads++; },
    ask: async (q) => { asked.push(q); return yes; },
    db: { from: () => ({
      select: () => ({ in: (_col, ids) => ({ limit: async (n) => {
        if (read === "thrown") throw new Error("offline");
        if (read === "error") return { data: null, error: { message: "busy" } };
        return { data: db.filter((r) => ids.includes(String(r.id))).slice(0, n).map((r) => ({ ...r })), error: null };
      } }) }),
      update: (p) => ({ in: () => ({ select: async () => { db.forEach((r) => Object.assign(r, p)); return { data: db.map((r) => ({ id: r.id })), error: null }; } }) }),
    }) },
  };
  const run = new Function(...Object.keys(env), fn + "\nreturn applyJobBatch;")(...Object.values(env));
  const ok = await run(patch, "Q?", "done");
  return { ok, db, asked, said, loads };
}
const job = (id, name, rest) => ({ id, customer_name: name, ...rest });
const two = { shown: [job(1, "Ann", { scheduled_date: OLD }), job(2, "Ben", { scheduled_date: null })], patch: { scheduled_date: MINE } };

test("a day somebody else set meanwhile is named in the question, and No keeps it", async () => {
  const r = await batch({ ...two, stored: [{ id: 1, scheduled_date: THEIRS }, { id: 2, scheduled_date: null }], yes: false });
  assert.equal(r.asked.length, 1);
  assert.match(r.asked[0].body, /\njobBatchClash\nAnn: Dec 21, 2026$/);
  assert.doesNotMatch(r.asked[0].body, /Ben/);
  assert.equal(r.asked[0].danger, true);
  assert.equal(r.ok, false);
  assert.equal(r.db[0].scheduled_date, THEIRS);
  assert.equal(r.loads, 1, "the list then shows their day");
});

test("Yes still replaces it", async () => {
  const r = await batch({ ...two, stored: [{ id: 1, scheduled_date: THEIRS }, { id: 2, scheduled_date: null }] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.db.map((x) => x.scheduled_date), [MINE, MINE]);
  assert.deepEqual(r.said, [["done", "ok"]]);
});

test("a day taken off counts too", async () => {
  const r = await batch({ ...two, stored: [{ id: 1, scheduled_date: null }, { id: 2, scheduled_date: null }] });
  assert.match(r.asked[0].body, /Ann: jobClashEmpty$/);
});

test("crew: the name, nobody, and somebody this page does not know", async () => {
  const shown = ["a", "b", "c"].map((n, i) => job(i + 1, n, { assigned_employee_sync_id: "e9" }));
  const stored = ["e1", null, "e7"].map((v, i) => ({ id: i + 1, assigned_employee_sync_id: v }));
  const r = await batch({ shown, stored, patch: { assigned_employee_sync_id: "e5" } });
  assert.match(r.asked[0].body, /\na: Bob\nb: jobBatchUnassigned\nc: jobBatchThatCrew$/);
});

test("nothing to say: the ordinary question, and No reloads nothing", async () => {
  const cases = [
    [{ id: 1, scheduled_date: "2026-12-14T08:00:00-05:00" }, { id: 2, scheduled_date: null }], // the same moment
    [{ id: 1, scheduled_date: MINE }, { id: 2, scheduled_date: MINE }],                         // already what is asked for
  ];
  for (const stored of cases) {
    const r = await batch({ ...two, stored, yes: false });
    assert.equal(r.asked[0].body, "jobBatchAskBody|2 jobs");
    assert.equal(r.asked[0].danger, false);
    assert.equal(r.loads, 0);
  }
});

test("a failed look does not stop the change", async () => {
  for (const read of ["error", "thrown"]) {
    const r = await batch({ ...two, stored: [{ id: 1, scheduled_date: THEIRS }, { id: 2, scheduled_date: null }], read });
    assert.equal(r.ok, true, read);
    assert.equal(r.asked[0].body, "jobBatchAskBody|2 jobs");
  }
});

test("a long list is cut at eight and says so", async () => {
  const shown = Array.from({ length: 12 }, (_, i) => job(i, "N" + i, { scheduled_date: OLD }));
  const r = await batch({ shown, stored: shown.map((j) => ({ id: j.id, scheduled_date: THEIRS })), patch: two.patch });
  assert.equal(r.asked[0].body.match(/Dec 21/g).length, 8);
  assert.match(r.asked[0].body, /\nqBlockAndMore\|N7: Dec 21, 2026$/);
});

test("more jobs than one answer holds: the last one is still looked at", async () => {
  const shown = Array.from({ length: 1201 }, (_, i) => job(i, "N" + i, { scheduled_date: OLD }));
  const stored = shown.map((j) => ({ id: j.id, scheduled_date: j.id === 1200 ? THEIRS : OLD }));
  const r = await batch({ shown, stored, patch: two.patch, yes: false });
  assert.match(r.asked[0].body, /\nN1200: Dec 21, 2026$/);
});

test("CANARY: without the look, the question says nothing about their day", async () => {
  const fn = FN.replace("await changedSinceLoaded()", "[]");
  assert.notEqual(fn, FN);
  const r = await batch({ ...two, stored: [{ id: 1, scheduled_date: THEIRS }, { id: 2, scheduled_date: null }], fn });
  assert.doesNotMatch(r.asked[0].body, /Ann/);
  assert.equal(r.db[0].scheduled_date, MINE);
});

test("the sentence is there in three languages", () => {
  const seen = [en, es, fr].map((m) => JSON.stringify(m).match(/"jobBatchClash":"([^"]+)"/)?.[1]);
  assert.ok(seen.every(Boolean));
  assert.equal(new Set(seen).size, 3);
});
