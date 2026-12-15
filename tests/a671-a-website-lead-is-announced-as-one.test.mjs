// SOMEBODY ASKING FOR A QUOTE IS NOT "ADDED TO THE SCHEDULE".
//
// The get-a-quote page adds a job, and the push for it read "New job added:
// Dana Smith was added to the schedule." Nobody was on a schedule; somebody was
// waiting for a call.
//
//   node --test tests/a671-a-website-lead-is-announced-as-one.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { jobPushAudience, jobPushEvent, jobPushMessage } from "../supabase/functions/_shared/job-push.ts";

// The row as the trigger sends it after lead-intake's insert, defaults filled in.
const lead = (over = {}) => ({ sync_id: "J1", company_id: "c", customer_name: "Dana Smith", status: "DRAFT",
  referral_source: "Website", assigned_employee_sync_id: null, scheduled_date: null, ...over });
const event = (record, type = "INSERT", old_record = null) => jobPushEvent({ type, record, old_record });
const words = (record) => jobPushMessage(event(record), false);

test("a lead from the website says so, and says what to do", () => {
  assert.deepEqual(words(lead()), { title: "New lead from your website", body: "Dana Smith wants a quote. Call them back soon." });
  assert.equal(words(lead({ customer_name: " " })).body, "Somebody wants a quote. Call them back soon.");
});

test("the mark read here is the one lead-intake writes", () => {
  const src = readFileSync(new URL("../supabase/functions/lead-intake/index.ts", import.meta.url), "utf8");
  const insert = src.slice(src.indexOf('from("jobs").insert('));
  assert.match(insert, /referral_source: "Website"/);
  assert.doesNotMatch(insert.slice(0, insert.indexOf("});")), /status|scheduled_date|assigned_employee/, "or the push no longer sees a lead");
});

test("any other new job keeps its words", () => {
  for (const over of [{ referral_source: "Friend" }, { referral_source: null }, { status: "ACCEPTED" },
    { scheduled_date: "2026-12-20" }, { assigned_employee_sync_id: "e1" }]) {
    assert.equal(words(lead(over)).title, "New job added", JSON.stringify(over));
  }
});

test("saving a lead later is not a second lead", () => {
  assert.equal(event(lead({ notes: "called" }), "UPDATE", lead()), null);
  assert.equal(event(lead({ status: "ACCEPTED" }), "UPDATE", lead()).kind, "ACCEPTED");
});

test("it reaches the people who see every job, and no crew", () => {
  const p = (id, role) => ({ id, role, permission_overrides: null });
  const told = jobPushAudience({ event: event(lead()), employees: [{ sync_id: "e1", profile_id: "crew", is_active: true, deleted_at: null }],
    profiles: [p("owner", "OWNER"), p("sales", "SALES"), p("crew", "CREW")], crewSyncIds: [] });
  assert.deepEqual([...told.keys()], ["owner", "sales"]);
});
