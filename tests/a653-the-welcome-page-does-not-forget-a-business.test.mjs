// When the profile could not be read, the welcome page told somebody who has a
// business that there was nothing to set up. It now says it could not check,
// and Try again starts over. Runs the page's own code.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a653-the-welcome-page-does-not-forget-a-business.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("website/welcome.html", "utf8");
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a > 0 && b > a, from); return src.slice(a, b); };
const code = cut("function showNeedLink(", "let startAgain") + cut("let startAgain", "\nfunction render()")
  + cut("$('retryConfirm').addEventListener", "\n});") + "\n});";

function page(answers) {
  const els = {}, said = [];
  let retry;
  const $ = (id) => (els[id] ||= { style: {}, value: "", textContent: "", addEventListener: (_e, f) => { if (id === "retryConfirm") retry = f; } });
  const profile = () => answers.length > 1 ? answers.shift() : answers[0];
  const db = { from: (t) => { const q = { select: () => q, eq: () => q, maybeSingle: async () => t === "profiles" ? profile() : { data: { name: "Sample Fence" } } }; return q; } };
  const api = new Function("$", "db", "say", "tr", "linkProblem", "currentUser", "render", "read", "location", "history",
    `let state = { known:false }, myCompanyId; ${code}\n return { boot, state: () => state, company: () => myCompanyId };`)(
    $, db, (id, t) => said.push(t), (k) => k, () => null, async () => ({ id: "U", email: "a@sample.test", user_metadata: {} }), () => {},
    async () => ({ known: true, details: true, agreement: true, plan: true }), { search: "", pathname: "/" }, { replaceState() {} });
  return { ...api, els, said, retry: () => retry() };
}
const DOWN = { data: null, error: { message: "timeout" } }, MINE = { data: { company_id: "C1", full_name: "Pat" }, error: null };

test("an unread profile is 'could not check', never 'nothing to set up'", async () => {
  const p = page([DOWN]);
  await p.boot();
  assert.notEqual(p.els.needLink?.style.display, "block");
  assert.equal(p.els.flow.style.display, "block");
  assert.deepEqual([p.state().known, p.state().detail], [false, "timeout"]);
});

test("Try again starts over and gets there, or says it still cannot", async () => {
  const p = page([DOWN, DOWN, MINE]);
  await p.boot();
  const again = p.retry();
  assert.notEqual(p.els.loading.style.display, "none", "something is on screen while it checks");
  await again;
  assert.equal(p.said.at(-1), "stillCannotConfirm");
  await p.retry();
  assert.equal(p.said.at(-1), "");
  assert.equal(p.state().known, true);
  assert.equal(p.company(), "C1");
  assert.equal(p.els.bName.value, "Sample Fence", "and the form is filled, which the old retry never did here");
});

test("control: somebody with no business is still told so", async () => {
  const p = page([{ data: { company_id: null }, error: null }]);
  await p.boot();
  assert.equal(p.els.needLink.style.display, "block");
});
