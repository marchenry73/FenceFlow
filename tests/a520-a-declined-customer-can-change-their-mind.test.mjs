// A customer says no, the office marks the job declined, and a week later the
// customer opens the same link and approves.
//
// The approval was taken, the contract went out and the deposit could be paid,
// but the job stayed DECLINED. The office files that under Lost: not on the
// calendar's waiting list, not in materials, and the customer is waiting for a
// crew. The real quote-view handler runs here on a fake database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { APPROVED, world } from "./_edge-fn-world.mjs";

const approve = async (job) => {
  const w = world("quote-view", { job: { quote_approved_at: null, ...job } });
  const r = await w.post({ action: "approve", name: "Pat Customer", phone4: "4321" });
  return { r, job: w.tables.jobs[0] };
};

test("approving a declined job makes it a sold job again", async () => {
  const { r, job } = await approve({ status: "DECLINED" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(job.quote_approved_at);
  assert.equal(job.accepted_total, 1000);
  assert.equal(job.status, "ACCEPTED");
});

test("a draft or sent quote still moves on, and a finished job stays finished", async () => {
  for (const [from, to] of [["DRAFT", "ACCEPTED"], ["SENT", "ACCEPTED"], ["ACCEPTED", "ACCEPTED"], ["COMPLETED", "COMPLETED"]])
    assert.equal((await approve({ status: from })).job.status, to, from);
});

test("a second press on a job approved earlier and declined since does not reopen it", async () => {
  // The office's no came after the customer's yes, and nothing new was agreed.
  const { r, job } = await approve({ status: "DECLINED", quote_approved_at: APPROVED });
  assert.equal(r.status, 200);
  assert.equal(job.status, "DECLINED");
});

test("a cancelled job is still refused, whatever its status", async () => {
  const { r, job } = await approve({ status: "DECLINED", cancelled_at: APPROVED });
  assert.equal(r.status, 409);
  assert.equal(job.quote_approved_at, null);
  assert.equal(job.status, "DECLINED");
});
