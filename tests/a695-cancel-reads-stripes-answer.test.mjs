// a695: after "Cancel my plan", the Billing tab says what STRIPE did.
//
// cancelMyPlan (a694) used to decide "your plan has ended" from the company
// row's subscription_status. That row is the webhook's last word and can be
// stale: a plan whose failed payment has since gone through still reads
// past_due there, the function only set it to end with the paid time, and the
// owner was told it had ended and the page reloaded on them. The answer from
// the function is the only one that knows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const DASH = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const SRC = DASH.slice(DASH.indexOf("async function cancelMyPlan"), DASH.indexOf("async function keepMyPlan"));

function run({ stored, answer }) {
  const said = [];
  let reloads = 0;
  const env = {
    billingRow: () => ({ subscription_status: stored }),
    ask: async () => true,
    tr: (k) => k,
    msg: (_id, text, kind) => said.push([text, kind]),
    paintPlanEnd: () => {},
    billingAction: async () => answer,
    setTimeout: (fn) => fn(),
    location: { reload: () => { reloads++; } },
  };
  const make = new Function(...Object.keys(env),
    `let planEnd = null, planEndBusy = false;\n${SRC}\nreturn cancelMyPlan;`);
  return { go: make(...Object.values(env)), said, reloads: () => reloads };
}

test("a stale past_due row, but Stripe only set the plan to end later: not told it ended", async () => {
  const w = run({ stored: "past_due", answer: { status: "active", ending: true, endsAt: 1, periodEnd: 1 } });
  await w.go();
  assert.deepEqual(w.said, [["billEndingSetMsg", "ok"]]);
  assert.equal(w.reloads(), 0);
});

test("Stripe ended it now: told so, and the page reloads", async () => {
  const w = run({ stored: "active", answer: { status: "canceled", ending: false, endsAt: null, periodEnd: null } });
  await w.go();
  assert.deepEqual(w.said, [["billCancelledNowMsg", "ok"]]);
  assert.equal(w.reloads(), 1);
});

test("control: an active plan set to end later is told so", async () => {
  const w = run({ stored: "active", answer: { status: "active", ending: true, endsAt: 1, periodEnd: 1 } });
  await w.go();
  assert.deepEqual(w.said, [["billEndingSetMsg", "ok"]]);
  assert.equal(w.reloads(), 0);
});
