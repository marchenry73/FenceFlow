// A batch reads the server before it asks. A date picked in that gap put a
// second question on the one dialog the page has, over the first, and a single
// Yes answered both: a crew nobody had confirmed was set. Runs the real code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const cut = (head) => {
  const at = html.indexOf(head);
  assert.ok(at > 0, head);
  return html.slice(at, html.indexOf("\n}\n", at) + 3);
};
const BATCH = cut("async function applyJobBatch("), ASK = cut("function ask({ title");
const tick = () => new Promise((r) => setImmediate(r));

/** The page's one dialog, with the real ask() on it. */
function page(fn = BATCH) {
  const els = {};
  const $ = (id) => (els[id] ||= {
    on: {}, classList: { toggle() {} }, showModal() { this.open = true; }, close() { this.open = false; },
    addEventListener(k, f) { (this.on[k] ||= new Set()).add(f); },
    removeEventListener(k, f) { this.on[k]?.delete(f); },
    fire(k) { [...(this.on[k] || [])].forEach((f) => f()); },
  });
  const writes = [], gate = {};
  gate.open = new Promise((r) => { gate.go = r; });
  const env = {
    $, jobs: [{ id: 1, customer_name: "Ann" }], jobSel: new Set(["1"]), employees: [], canEdit: () => true,
    jobsCountWords: String, d: (v) => new Date(v), dateLocale: () => "en-US", tr: (...a) => a.join("|"), msg() {},
    loadAll: async () => {},
    db: { from: () => ({
      select: () => ({ in: () => ({ limit: async () => { await gate.open; return { data: [{ id: 1 }], error: null }; } }) }),
      update: (p) => ({ in: () => ({ select: async () => { writes.push(p); return { data: [{ id: 1 }], error: null }; } }) }),
    }) },
  };
  const run = new Function(...Object.keys(env), ASK + fn + "\nreturn applyJobBatch;")(...Object.values(env));
  return { run, $, writes, gate };
}
const CREW = { assigned_employee_sync_id: "e1" }, DAY = { scheduled_date: "2026-12-16T13:00:00.000Z" };

async function twoAtOnce(fn) {
  const p = page(fn);
  const both = [p.run(CREW, "Crew?", "done"), p.run(DAY, "Day?", "done")];
  p.gate.go();
  await tick();
  p.title = p.$("askTitle").textContent;
  p.$("askYes").fire("click");
  await Promise.all(both);
  return p;
}

test("one Yes answers one question, the one on the screen", async () => {
  const p = await twoAtOnce();
  assert.equal(p.title, "Crew?");
  assert.deepEqual(p.writes, [CREW]);
});

test("the next batch can be asked afterwards, also after a No", async () => {
  const p = await twoAtOnce();
  for (const [press, count] of [["askNo", 1], ["askYes", 2]]) {
    const again = p.run(DAY, "Day?", "done");
    await tick();
    p.$(press).fire("click");
    assert.equal(await again, press === "askYes");
    assert.equal(p.writes.length, count);
  }
});

test("CANARY: without the guard one Yes writes both", async () => {
  const fn = BATCH.replace("if(applyJobBatch.asking) return false;", "");
  assert.notEqual(fn, BATCH);
  const p = await twoAtOnce(fn);
  assert.equal(p.title, "Day?");
  assert.deepEqual(p.writes, [CREW, DAY]);
});
