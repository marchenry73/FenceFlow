// Two small untruths in the automatic follow-ups.
//
//  - A finished job with nothing paid on it got "To get your job on the
//    schedule, the next step is the deposit". The fence was already up.
//  - The office's "what would send right now" counted today's sends from
//    midnight UTC, the sender from the company's midnight. From 7 or 8 in the
//    evening in New York the list ignored everything sent that day, and
//    promised letters the daily cap would stop.
//
// The real letter and the real count run here. No network, no mail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { countSentToday, previewDueFollowUps, DEFAULT_SETTINGS } from "../website/js/lib/follow-ups.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const js = stripTypeScriptTypes(read("supabase/functions/send-follow-ups/index.ts")).replace(/^import[\s\S]*?from\s*"[^"]+";?[ \t]*$/gm, "");
const { buildEmail, localDayStartUtc } = new Function("Deno", js + "\nreturn { buildEmail, localDayStartUtc };")({ serve() {}, env: { get() {} } });
const letter = (status) => buildEmail("approved_no_deposit", { customer_name: "Pat Example", status }, "TESTONLY Fence Co", "https://site.test/q", null);

test("a finished fence is not asked for a deposit to get on the schedule", () => {
  const built = letter("COMPLETED");
  for (const part of [built.subject, built.text, built.html]) assert.doesNotMatch(part, /schedule/);
  assert.match(built.text, /your fence from TESTONLY Fence Co is finished, and our records show a payment is still open/);
  assert.match(built.text, /https:\/\/site\.test\/q/);
  const waiting = letter("ACCEPTED");
  assert.match(waiting.text, /To get your job on the schedule, the next step is the deposit/, "before the work, the letter is as it was");
  assert.equal(waiting.subject, "One more step to get your fence scheduled");
});

test("the office counts the same day as the sender", () => {
  const s = { ...DEFAULT_SETTINGS, timezone: "America/New_York" };
  const evening = new Date("2026-12-12T01:30:00Z");   // 8:30 pm on the 11th in New York
  const log = ["2026-12-11T15:00:00Z", "2026-12-12T01:00:00Z", "2026-12-11T04:59:00Z"].map((sent_at) => ({ sent_at }));
  assert.equal(countSentToday(log, s, evening), 2, "morning and evening of the same day, not the night before");
  for (const now of [evening, new Date("2026-07-04T03:59:00Z"), new Date("2026-07-04T04:01:00Z")]) {
    for (const [timezone, offset] of [["America/New_York", now.getUTCMonth() === 6 ? -4 : -5], ["Pacific/Honolulu", -10]]) {
      const start = new Date(localDayStartUtc(now, offset)).getTime();
      const rows = [start - 1000, start].map((t) => ({ sent_at: new Date(t).toISOString() }));
      assert.equal(countSentToday(rows, { ...s, timezone }, now), 1, `${timezone} ${now.toISOString()}`);
    }
  }
  assert.equal(countSentToday(null, s, evening), 0);
});

test("so a cap used up this morning still stops the list in the evening", () => {
  const evening = new Date("2026-12-12T01:30:00Z");
  const s = { ...DEFAULT_SETTINGS, enabled: true, quote_sent_no_view_enabled: true, daily_cap: 1 };
  const jobs = [{ sync_id: "a", email: "a@example.test", status: "SENT", quote_sent_at: "2026-12-01T00:00:00Z" }];
  const list = (log) => previewDueFollowUps(jobs, s, evening, countSentToday(log, s, evening)).length;
  assert.deepEqual([list([]), list([{ sent_at: "2026-12-11T15:00:00Z" }])], [1, 0]);
  assert.match(read("website/dashboard.html"), /const sentToday = countSentToday\(followUpLog, s, nowForPreview\);/);
});
